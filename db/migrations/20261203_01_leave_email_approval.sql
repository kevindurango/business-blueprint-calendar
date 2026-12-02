-- Approving leave by email (through n8n).
--
-- n8n emails the leave reviewers when a request is submitted (a Supabase database webhook on custom_events
-- tells it). When a reviewer replies with an approval, n8n calls approve_leave_by_email with the reviewer's
-- email address. Only the service role (n8n's secret key) can call it, and it only accepts the same people
-- who can approve in the app.

-- One list of reviewers, used by the app (can_review_leave) and by email approval.
CREATE OR REPLACE FUNCTION public.leave_reviewer_emails() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT ARRAY['monica@businessblueprint.com', 'joshua@businessblueprint.com']::text[];
$$;

CREATE OR REPLACE FUNCTION public.can_review_leave() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL
                 AND lower(email) = ANY (public.leave_reviewer_emails()));
$$;

CREATE OR REPLACE FUNCTION public.approve_leave_by_email(p_event_id text, p_reviewer_email text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE entry public.custom_events; reviewer text := lower(trim(coalesce(p_reviewer_email, '')));
BEGIN
  IF NOT (reviewer = ANY (public.leave_reviewer_emails())) THEN
    RETURN jsonb_build_object('status', 'not_a_reviewer');
  END IF;
  SELECT * INTO entry FROM public.custom_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR entry.team_kind IS DISTINCT FROM 'leave' THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF entry.leave_status IS DISTINCT FROM 'pending' THEN
    -- Already approved or declined (in the app or by an earlier email): change nothing.
    RETURN jsonb_build_object('status', 'already_' || coalesce(entry.leave_status, 'reviewed'),
      'person_name', entry.person_name, 'start', entry.date, 'end', coalesce(entry.end_date, entry.date));
  END IF;
  PERFORM set_config('app.team_write', 'allowed', true);
  UPDATE public.custom_events SET leave_status = 'approved' WHERE series_id = entry.series_id;
  IF entry.owner_id IS NOT NULL THEN
    INSERT INTO public.leave_notifications (user_id, event_id, start_date, end_date, status)
    VALUES (entry.owner_id, entry.id, entry.date, coalesce(entry.end_date, entry.date), 'approved');
  END IF;
  RETURN jsonb_build_object('status', 'approved', 'person_name', entry.person_name,
    'start', entry.date, 'end', coalesce(entry.end_date, entry.date), 'approved_by', reviewer);
END $$;

REVOKE ALL ON FUNCTION public.approve_leave_by_email(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_leave_by_email(text, text) TO service_role;
REVOKE ALL ON FUNCTION public.leave_reviewer_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_reviewer_emails() TO authenticated, service_role;
