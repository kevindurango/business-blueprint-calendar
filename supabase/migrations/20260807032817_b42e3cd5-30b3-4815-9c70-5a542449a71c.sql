-- 1. custom_events: hide creator identity + audit columns from the public
REVOKE SELECT ON public.custom_events FROM anon;
GRANT SELECT (id, title, date, end_date, time, location, category, day_categories, description, url, action_label, speaker, short) ON public.custom_events TO anon;

-- 2. event_deletions: audit rows private, expose only keys via a view
REVOKE SELECT ON public.event_deletions FROM anon;
DROP POLICY IF EXISTS "Anyone can view removed events" ON public.event_deletions;
CREATE POLICY "Editors can view removed events" ON public.event_deletions
  FOR SELECT TO authenticated USING (public.can_edit_events(auth.uid()));

CREATE OR REPLACE VIEW public.event_deletion_keys
  WITH (security_invoker = false) AS
  SELECT key FROM public.event_deletions;
GRANT SELECT ON public.event_deletion_keys TO anon, authenticated;

-- 3. Lock down SECURITY DEFINER functions
REVOKE EXECUTE ON FUNCTION public.can_edit_events(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.grant_editor_for_approved_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_edit_events(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.grant_editor_for_approved_email() TO service_role;

-- 4. Add joy@businessblueprint.com as an approved editor
CREATE OR REPLACE FUNCTION public.grant_editor_for_approved_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL
     AND lower(NEW.email) IN ('monica@businessblueprint.com', 'joshua@businessblueprint.com', 'joy@businessblueprint.com') THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'editor'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'editor'::public.app_role FROM auth.users
WHERE lower(email) = 'joy@businessblueprint.com' AND email_confirmed_at IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;