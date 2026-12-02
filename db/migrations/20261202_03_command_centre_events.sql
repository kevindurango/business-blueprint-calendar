-- Command Centre stage 2: workflow drafts for calendar events, and the date rule behind each generated task
-- (so tasks can be recalculated when their calendar event moves).

CREATE TABLE public.cc_event_drafts (
  key text PRIMARY KEY,                       -- proposal key: calendar event key, or ww-month-YYYY-MM
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
  event_key text NOT NULL,
  workflow text NOT NULL,
  owners jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {taskKey: personId}
  excluded jsonb NOT NULL DEFAULT '{}'::jsonb, -- {taskKey: true}
  lead_days integer NOT NULL DEFAULT 7 CHECK (lead_days BETWEEN 0 AND 365),
  project_id text REFERENCES public.cc_projects(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  approved_at timestamptz
);

ALTER TABLE public.cc_event_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cc_event_drafts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cc_event_drafts TO authenticated;
GRANT ALL ON public.cc_event_drafts TO service_role;
CREATE POLICY cc_admin_all ON public.cc_event_drafts FOR ALL TO authenticated
  USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());

-- How a workflow task's due date was worked out: {"k": before|day|after|first|month1|prev26|q4prev, "d": n,
-- "session": "YYYY-MM-DD" | null}. Null for tasks that weren't generated from a workflow.
ALTER TABLE public.cc_tasks ADD COLUMN due_rule jsonb;
