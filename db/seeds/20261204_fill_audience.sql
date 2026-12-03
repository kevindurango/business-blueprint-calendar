-- Fill in the audience of existing calendar events from the "Rules for event".
-- Only events with no audience yet are changed; nothing already set is overwritten. Safe to re-run.
-- Multi-day conferences (Masterclass, Business Blueprint and Round Table days in one event) mix Platinum and
-- All days, so they're left without an audience.

begin;

update public.custom_events set audience = 'platinum'
where audience is null and team_kind is null and day_categories is null
  and category in ('dale', 'masterclass', 'roundtable', 'onlineroundtable');

update public.custom_events set audience = 'all'
where audience is null and team_kind is null and day_categories is null
  and category in ('workshop', 'deepdive', 'marketingmonday', 'funwithai', 'blueprint');

commit;

-- Check: events per type and audience
select category, coalesce(audience, '(not set)') as audience, count(*)
from public.custom_events
where team_kind is null
  and category in ('dale', 'masterclass', 'roundtable', 'onlineroundtable', 'workshop', 'deepdive', 'marketingmonday', 'funwithai', 'blueprint')
group by 1, 2 order by 1, 2;
