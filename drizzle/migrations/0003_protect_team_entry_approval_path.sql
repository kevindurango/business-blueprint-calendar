CREATE OR REPLACE FUNCTION public.guard_team_entry_path() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF current_user NOT IN ('postgres','service_role','supabase_admin') AND current_setting('app.team_write',true) IS DISTINCT FROM 'allowed' AND (NEW.team_kind IS NOT NULL OR NEW.category IN ('teambirthday','teamonleave','teamtravel','daletravel','deantravel','teamaway') OR (TG_OP='UPDATE' AND OLD.team_kind IS NOT NULL)) THEN RAISE EXCEPTION 'Use the team entry form'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_team_entry_path BEFORE INSERT OR UPDATE ON public.custom_events FOR EACH ROW EXECUTE FUNCTION public.guard_team_entry_path();