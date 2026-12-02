CREATE OR REPLACE FUNCTION public.get_removed_event_keys()
RETURNS SETOF text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT key FROM public.event_deletions $$;
REVOKE ALL ON FUNCTION public.get_removed_event_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_removed_event_keys() TO anon, authenticated;
DROP POLICY IF EXISTS "Public can read removed event keys" ON public.event_deletions;
REVOKE SELECT ON public.event_deletions FROM anon;