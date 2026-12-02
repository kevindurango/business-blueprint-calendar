REVOKE ALL ON FUNCTION public.grant_editor_for_approved_email() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
REVOKE ALL ON FUNCTION public.can_edit_events(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_events(uuid) TO authenticated;