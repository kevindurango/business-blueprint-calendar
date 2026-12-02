CREATE OR REPLACE FUNCTION public.grant_editor_for_approved_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL
     AND lower(NEW.email) IN ('monica@businessblueprint.com', 'joshua@businessblueprint.com', 'joy@businessblueprint.com', 'irvin@businessblueprint.com', 'mjtorres082898@gmail.com') THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'editor'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'editor'::public.app_role FROM auth.users
WHERE lower(email) = 'mjtorres082898@gmail.com' AND email_confirmed_at IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;