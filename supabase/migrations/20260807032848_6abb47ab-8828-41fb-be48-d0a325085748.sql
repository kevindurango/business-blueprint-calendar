DROP VIEW IF EXISTS public.event_deletion_keys;

CREATE POLICY "Public can read removed event keys" ON public.event_deletions
  FOR SELECT TO anon USING (true);

GRANT SELECT (key) ON public.event_deletions TO anon;