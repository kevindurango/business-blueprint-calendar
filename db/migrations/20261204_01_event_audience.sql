-- Who an event is for: everyone ('all') or Platinum members only ('platinum'). Set from the "Rules for event"
-- defaults in the Add event form, editable per event, and shown on the event's details.
ALTER TABLE public.custom_events ADD COLUMN IF NOT EXISTS audience text
  CHECK (audience IS NULL OR audience IN ('all', 'platinum'));

-- Visitors read the calendar through column-level grants; include the new column.
GRANT SELECT (audience) ON public.custom_events TO anon, authenticated;
