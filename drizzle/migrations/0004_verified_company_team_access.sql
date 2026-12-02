CREATE OR REPLACE FUNCTION public.is_team_member() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL AND lower(split_part(email,'@',2))='businessblueprint.com'); $$;
REVOKE ALL ON FUNCTION public.is_team_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_team_member() TO authenticated;
CREATE OR REPLACE FUNCTION public.grant_editor_for_approved_email() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN NEW; END $$;
COMMENT ON FUNCTION public.grant_editor_for_approved_email() IS 'Automatic role assignment disabled; administrators and editors are assigned manually.';
DO $block$ DECLARE definition text; BEGIN
SELECT pg_get_functiondef('public.save_team_entry(text,text,text,date,date,text,text,uuid)'::regprocedure) INTO definition;
IF position('IF NOT public.is_team_member()' in definition)=0 THEN RAISE EXCEPTION 'Unexpected team write function'; END IF;
definition:=replace(definition,'IF NOT public.is_team_member() THEN','IF NOT (public.is_team_member() OR public.can_edit_events(auth.uid())) THEN');
EXECUTE definition;
END $block$;