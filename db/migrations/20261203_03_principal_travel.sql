-- Dale's and Dean's travel keeps its own type when saved from the team entry form.
-- Before, every travel entry saved there became general team travel ('teamtravel'), so editing one of Dale's
-- trips would turn it into an absence circle. Now a travel entry whose name starts with "Dale" or "Dean" is saved
-- as 'daletravel' / 'deantravel', which the calendar draws as a black line across the days on the Master view.

DO $block$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('public.save_team_entry(text,text,text,date,date,text,text,uuid)'::regprocedure) INTO definition;
  IF position('ELSE ''teamtravel'' END' in definition) = 0 THEN
    RAISE EXCEPTION 'Unexpected save_team_entry definition';
  END IF;
  definition := replace(definition, 'ELSE ''teamtravel'' END',
    'ELSE CASE lower(split_part(trim(p_name), '' '', 1)) WHEN ''dale'' THEN ''daletravel'' WHEN ''dean'' THEN ''deantravel'' ELSE ''teamtravel'' END END');
  EXECUTE definition;
END $block$;
