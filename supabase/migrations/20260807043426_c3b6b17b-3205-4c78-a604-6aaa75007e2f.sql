ALTER TABLE public.custom_events
ADD COLUMN series_id text;

UPDATE public.custom_events
SET series_id = id
WHERE series_id IS NULL;

INSERT INTO public.custom_events (
  id,
  series_id,
  title,
  date,
  end_date,
  time,
  location,
  category,
  day_categories,
  description,
  url,
  action_label,
  speaker,
  short,
  created_by,
  created_at,
  updated_at
)
SELECT
  ce.id || '--' || to_char(day_value, 'YYYY-MM-DD'),
  ce.series_id,
  ce.title,
  day_value::date,
  NULL,
  ce.time,
  ce.location,
  COALESCE(ce.day_categories[(day_value::date - ce.date) + 1], ce.category),
  NULL,
  ce.description,
  ce.url,
  ce.action_label,
  ce.speaker,
  ce.short,
  ce.created_by,
  ce.created_at,
  ce.updated_at
FROM public.custom_events ce
CROSS JOIN LATERAL generate_series(ce.date + 1, ce.end_date, interval '1 day') AS day_value
WHERE ce.end_date IS NOT NULL
  AND ce.end_date > ce.date
ON CONFLICT (id) DO NOTHING;

UPDATE public.custom_events
SET
  end_date = NULL,
  category = COALESCE(day_categories[1], category),
  day_categories = NULL
WHERE end_date IS NOT NULL
  AND end_date > date;

ALTER TABLE public.custom_events
ALTER COLUMN series_id SET NOT NULL;

CREATE INDEX custom_events_series_id_idx
ON public.custom_events (series_id);

GRANT SELECT (series_id) ON public.custom_events TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.custom_events TO authenticated;
GRANT ALL ON public.custom_events TO service_role;