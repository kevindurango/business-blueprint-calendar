-- Dale Direct is always 2–3pm Sydney time. Sets the time on every Dale Direct event saved in the calendar
-- (built-in ones are updated in the app). Only the time changes. Safe to re-run.
update public.custom_events
set time = '14:00 – 15:00 (Sydney time)'
where category = 'dale' and team_kind is null
  and time is distinct from '14:00 – 15:00 (Sydney time)';

-- Check: every Dale Direct event and its time
select time, count(*) from public.custom_events where category = 'dale' and team_kind is null group by 1;
