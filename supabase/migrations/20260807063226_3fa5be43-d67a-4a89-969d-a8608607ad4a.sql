CREATE TABLE public.event_categories (
  id text PRIMARY KEY,
  label text NOT NULL,
  color text NOT NULL,
  text_theme text NOT NULL DEFAULT 'light',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.event_categories TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_categories TO authenticated;
GRANT ALL ON public.event_categories TO service_role;
ALTER TABLE public.event_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view event types" ON public.event_categories FOR SELECT USING (true);
CREATE POLICY "Editors can add event types" ON public.event_categories
  FOR INSERT TO authenticated WITH CHECK (public.can_edit_events(auth.uid()));
CREATE POLICY "Editors can update event types" ON public.event_categories
  FOR UPDATE TO authenticated USING (public.can_edit_events(auth.uid()))
  WITH CHECK (public.can_edit_events(auth.uid()));
CREATE POLICY "Editors can delete event types" ON public.event_categories
  FOR DELETE TO authenticated USING (public.can_edit_events(auth.uid()));