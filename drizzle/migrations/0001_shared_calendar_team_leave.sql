ALTER TABLE public.custom_events ADD COLUMN show_in text[] NOT NULL DEFAULT ARRAY['operations','members','aus','nz']::text[], ADD COLUMN team_kind text, ADD COLUMN owner_id uuid, ADD COLUMN person_name text NOT NULL DEFAULT '', ADD COLUMN leave_status text, ADD COLUMN revision integer NOT NULL DEFAULT 1;
GRANT SELECT(show_in,team_kind,owner_id,person_name,leave_status,revision) ON public.custom_events TO anon, authenticated;
UPDATE public.custom_events SET team_kind=CASE WHEN category='teambirthday' THEN 'birthday' WHEN category='teamonleave' THEN 'leave' ELSE 'travel' END, owner_id=created_by, person_name=title, leave_status=CASE WHEN category='teamonleave' THEN 'approved' ELSE NULL END WHERE category IN ('teambirthday','teamonleave','daletravel','deantravel','teamaway');
INSERT INTO public.user_roles(user_id,role) SELECT user_id,'admin'::public.app_role FROM public.user_roles r WHERE role='editor' AND NOT EXISTS(SELECT 1 FROM public.user_roles a WHERE a.user_id=r.user_id AND a.role='admin');
CREATE OR REPLACE FUNCTION public.is_team_member() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT auth.uid() IS NOT NULL AND (public.can_edit_events(auth.uid()) OR EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL AND lower(email) LIKE '%@businessblueprint.com') OR public.has_role(auth.uid(),'user'::public.app_role)); $$;
CREATE OR REPLACE FUNCTION public.can_review_leave() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL AND lower(email) IN ('monica@businessblueprint.com','joshua@businessblueprint.com')); $$;
REVOKE ALL ON FUNCTION public.is_team_member(), public.can_review_leave() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_team_member(), public.can_review_leave() TO authenticated;
DROP POLICY "Anyone can view events" ON public.custom_events;
CREATE POLICY "Public non-declined calendar events" ON public.custom_events FOR SELECT TO anon,authenticated USING (leave_status IS DISTINCT FROM 'declined');
CREATE POLICY "Requesters can read declined leave" ON public.custom_events FOR SELECT TO authenticated USING (owner_id=auth.uid());
CREATE TABLE public.leave_notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, event_id text NOT NULL, start_date date NOT NULL, end_date date NOT NULL, status text NOT NULL, dismissed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT,UPDATE ON public.leave_notifications TO authenticated;
GRANT ALL ON public.leave_notifications TO service_role;
ALTER TABLE public.leave_notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own leave notifications" ON public.leave_notifications FOR SELECT TO authenticated USING(user_id=auth.uid());
CREATE POLICY "Dismiss own leave notifications" ON public.leave_notifications FOR UPDATE TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
REVOKE UPDATE ON public.leave_notifications FROM authenticated;
GRANT UPDATE(dismissed_at) ON public.leave_notifications TO authenticated;
CREATE OR REPLACE FUNCTION public.validate_calendar_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NOT (NEW.show_in <@ ARRAY['operations','members','aus','nz']::text[]) THEN RAISE EXCEPTION 'Invalid calendar selection'; END IF;
 IF NEW.end_date IS NOT NULL AND (NEW.end_date<NEW.date OR NEW.end_date>NEW.date+365) THEN RAISE EXCEPTION 'Choose a date range of up to one year'; END IF;
 IF NEW.team_kind IS NOT NULL AND NEW.team_kind NOT IN ('birthday','leave','travel') THEN RAISE EXCEPTION 'Invalid team event type'; END IF;
 IF NEW.leave_status IS NOT NULL AND (NEW.team_kind IS DISTINCT FROM 'leave' OR NEW.leave_status NOT IN ('pending','approved','declined')) THEN RAISE EXCEPTION 'Invalid leave status'; END IF;
 IF current_user NOT IN ('postgres','service_role','supabase_admin') AND current_setting('app.team_write',true) IS DISTINCT FROM 'allowed' THEN
  IF TG_OP='INSERT' AND NEW.team_kind='leave' AND NEW.leave_status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Leave requires approval'; END IF;
  IF TG_OP='UPDATE' AND (NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.team_kind IS DISTINCT FROM OLD.team_kind OR NEW.leave_status IS DISTINCT FROM OLD.leave_status OR (OLD.team_kind='leave' AND (NEW.date IS DISTINCT FROM OLD.date OR NEW.end_date IS DISTINCT FROM OLD.end_date OR NEW.description IS DISTINCT FROM OLD.description OR NEW.person_name IS DISTINCT FROM OLD.person_name))) THEN RAISE EXCEPTION 'Use the team entry form to change leave'; END IF;
 END IF;
 RETURN NEW;
 END $$;
CREATE TRIGGER validate_calendar_entry BEFORE INSERT OR UPDATE ON public.custom_events FOR EACH ROW EXECUTE FUNCTION public.validate_calendar_entry();
CREATE OR REPLACE FUNCTION public.save_team_entry(p_id text,p_kind text,p_name text,p_start date,p_end date,p_note text,p_location text,p_owner uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE existing public.custom_events; entry_id text; entry_owner uuid; sid text; version integer; next_status text; admin_access boolean;
BEGIN
 IF NOT public.is_team_member() THEN RAISE EXCEPTION 'Team access required'; END IF;
 admin_access:=public.can_edit_events(auth.uid());
 IF p_kind NOT IN ('birthday','leave','travel') OR length(trim(p_name)) NOT BETWEEN 1 AND 150 OR length(p_note)>1000 OR length(p_location)>250 OR p_end<p_start OR p_end>p_start+365 THEN RAISE EXCEPTION 'Invalid team entry'; END IF;
 IF p_id IS NOT NULL THEN SELECT * INTO existing FROM public.custom_events WHERE id=p_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found'; END IF; END IF;
 IF p_id IS NOT NULL AND existing.team_kind IS NULL THEN RAISE EXCEPTION 'Not a team entry'; END IF;
 IF NOT admin_access AND (p_kind='birthday' OR (p_id IS NOT NULL AND (existing.owner_id IS DISTINCT FROM auth.uid() OR existing.team_kind='birthday'))) THEN RAISE EXCEPTION 'You can only change your own leave and travel'; END IF;
 IF p_owner IS NOT NULL AND NOT admin_access AND p_owner<>auth.uid() THEN RAISE EXCEPTION 'Cannot assign another owner'; END IF;
 entry_owner:=CASE WHEN admin_access THEN COALESCE(p_owner,existing.owner_id,auth.uid()) ELSE auth.uid() END;
 entry_id:=COALESCE(p_id,'custom-'||gen_random_uuid()::text); sid:=COALESCE(existing.series_id,entry_id); version:=COALESCE(existing.revision,0)+1; next_status:=CASE WHEN p_kind='leave' THEN 'pending' ELSE NULL END;
 PERFORM set_config('app.team_write','allowed',true);
 DELETE FROM public.custom_events WHERE series_id=sid AND id<>entry_id;
 INSERT INTO public.custom_events(id,series_id,title,date,end_date,time,location,category,description,created_by,show_in,team_kind,owner_id,person_name,leave_status,revision,short)
 VALUES(entry_id,sid,p_name,p_start,p_end,'All day',p_location,CASE p_kind WHEN 'birthday' THEN 'teambirthday' WHEN 'leave' THEN 'teamonleave' ELSE 'teamtravel' END,p_note,auth.uid(),ARRAY[]::text[],p_kind,entry_owner,p_name,next_status,version,upper(p_name))
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,date=excluded.date,end_date=excluded.end_date,time=excluded.time,location=excluded.location,category=excluded.category,description=excluded.description,team_kind=excluded.team_kind,owner_id=excluded.owner_id,person_name=excluded.person_name,leave_status=excluded.leave_status,revision=excluded.revision,short=excluded.short;
 RETURN jsonb_build_object('id',entry_id,'revision',version,'status',next_status);
END $$;
CREATE OR REPLACE FUNCTION public.delete_team_entry(p_id text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE entry public.custom_events; BEGIN
 SELECT * INTO entry FROM public.custom_events WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 IF entry.team_kind IS NULL OR NOT (public.can_edit_events(auth.uid()) OR (public.is_team_member() AND entry.owner_id=auth.uid() AND entry.team_kind IN ('leave','travel'))) THEN RAISE EXCEPTION 'Not allowed to delete this entry'; END IF;
 DELETE FROM public.custom_events WHERE series_id=entry.series_id;
END $$;
CREATE OR REPLACE FUNCTION public.review_team_leave(p_id text,p_revision integer,p_decision text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE entry public.custom_events; BEGIN
 IF NOT public.can_review_leave() THEN RAISE EXCEPTION 'Only Monica and Joshua can approve or decline leave'; END IF;
 IF p_decision NOT IN ('approved','declined') THEN RAISE EXCEPTION 'Invalid decision'; END IF;
 SELECT * INTO entry FROM public.custom_events WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR entry.team_kind IS DISTINCT FROM 'leave' OR entry.leave_status IS DISTINCT FROM 'pending' OR entry.revision<>p_revision THEN RAISE EXCEPTION 'This request has changed or already been reviewed'; END IF;
 PERFORM set_config('app.team_write','allowed',true);
 UPDATE public.custom_events SET leave_status=p_decision WHERE series_id=entry.series_id;
 IF entry.owner_id IS NOT NULL THEN INSERT INTO public.leave_notifications(user_id,event_id,start_date,end_date,status) VALUES(entry.owner_id,entry.id,entry.date,COALESCE(entry.end_date,entry.date),p_decision); END IF;
END $$;
CREATE OR REPLACE FUNCTION public.team_member_directory() RETURNS TABLE(user_id uuid,display_name text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF NOT public.can_edit_events(auth.uid()) THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 RETURN QUERY SELECT u.id,COALESCE(NULLIF(u.raw_user_meta_data->>'full_name',''),split_part(u.email,'@',1)) FROM auth.users u WHERE u.email_confirmed_at IS NOT NULL AND (lower(u.email) LIKE '%@businessblueprint.com' OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id));
END $$;
REVOKE ALL ON FUNCTION public.save_team_entry(text,text,text,date,date,text,text,uuid), public.delete_team_entry(text), public.review_team_leave(text,integer,text), public.team_member_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_team_entry(text,text,text,date,date,text,text,uuid), public.delete_team_entry(text), public.review_team_leave(text,integer,text), public.team_member_directory() TO authenticated;