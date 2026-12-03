-- Command Centre: approved leave from the team calendar, so generated task deadlines can be moved off
-- days the assignee is away. Admins only. Returns the leave dates, the name on the entry and the email of
-- the account that entered it (to match it to a Command Centre person). Nothing is stored or changed.
-- Leave with no status predates leave approval and counts as approved (as on the calendar).
CREATE OR REPLACE FUNCTION public.cc_approved_leave()
RETURNS TABLE (person_name text, owner_email text, start_date date, end_date date)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT e.person_name, lower(u.email::text), e.date, coalesce(e.end_date, e.date)
  FROM public.custom_events e
  LEFT JOIN auth.users u ON u.id = e.owner_id
  WHERE public.cc_is_admin()
    AND e.team_kind = 'leave'
    AND coalesce(e.leave_status, 'approved') = 'approved'
    AND coalesce(e.end_date, e.date) >= current_date - 30;
$$;

REVOKE ALL ON FUNCTION public.cc_approved_leave() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_approved_leave() TO authenticated;
