-- Command Centre: people, projects, milestones, tasks, notes, activity and today's focus.
-- Lives in the calendar's database so projects can link straight to calendar events.
--
-- Access (enforced here, not just in the page):
--   * Admins (calendar role 'admin') read and write everything, including restricted (management-only) rows.
--   * Team members are people whose email matches a confirmed sign-in. They read non-restricted work and
--     change only their own tasks, through the checked cc_* functions at the bottom of this file.
--   * Nobody else (including visitors who aren't signed in) can read anything.

-- ---------- Tables ----------

CREATE TABLE public.cc_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  role_title text NOT NULL DEFAULT '' CHECK (length(role_title) <= 300),
  email text UNIQUE CHECK (email IS NULL OR email = lower(trim(email))),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.cc_projects (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  goal text NOT NULL DEFAULT '' CHECK (length(goal) <= 2000),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  lead_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  start date,
  target date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','on_hold','completed','cancelled')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('critical','high','normal','low')),
  activation_lead_days integer CHECK (activation_lead_days BETWEEN 0 AND 365),
  restricted boolean NOT NULL DEFAULT false,
  health text CHECK (health IN ('on_track','at_risk','off_track')),
  health_reviewed boolean NOT NULL DEFAULT false,
  health_at timestamptz,
  health_by text,
  source text NOT NULL DEFAULT 'admin' CHECK (source IN ('hub','admin','workflow')),
  workflow text,
  event jsonb,                 -- calendar event this project delivers: {key,title,start,end,source}
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CHECK (target IS NULL OR start IS NULL OR target >= start)
);

CREATE TABLE public.cc_milestones (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  project_id text NOT NULL REFERENCES public.cc_projects(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  deliverable text NOT NULL DEFAULT '' CHECK (length(deliverable) <= 2000),
  owner_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  due date,
  planned_start date,          -- "start" carried over from Project Hub; shown, but doesn't schedule work
  work_start date,             -- schedules the milestone's tasks (minus the project's activation lead)
  active_from date,            -- overrides the calculated activation date
  status text NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started','in_progress','blocked','awaiting_approval','complete','done','cancelled')),
  sort integer NOT NULL DEFAULT 0,
  restricted boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT 'admin' CHECK (source IN ('hub','admin','workflow','team')),
  created_by_person uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);

CREATE TABLE public.cc_tasks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 4000),
  person_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  project_id text REFERENCES public.cc_projects(id) ON DELETE SET NULL,
  milestone_id text REFERENCES public.cc_milestones(id) ON DELETE SET NULL,
  due date,
  active_from date,
  status text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started','in_progress','blocked','done')),
  status_at timestamptz,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('critical','high','normal','low')),
  blocked_reason text NOT NULL DEFAULT '' CHECK (length(blocked_reason) <= 1000),
  completed_at timestamptz,
  completed_by text NOT NULL DEFAULT '',
  restricted boolean NOT NULL DEFAULT false,
  via_project boolean NOT NULL DEFAULT false,   -- restricted because its project is
  follow_up jsonb,                              -- {kind: decision|action, personId}
  removed boolean NOT NULL DEFAULT false,
  removed_at timestamptz,
  removed_by text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'admin' CHECK (source IN ('hub','admin','team','workflow')),
  created_by uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  on_behalf_of uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  -- workflow-generated tasks
  original_due date,
  revised_due date,
  revised_by text,
  needs_confirmation boolean NOT NULL DEFAULT false,
  owner_role text,
  component text,
  source_ref text,
  source_label text,
  source_flag text,
  rule text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);

-- Progress notes on tasks, and management-only notes on projects.
CREATE TABLE public.cc_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id text REFERENCES public.cc_tasks(id) ON DELETE CASCADE,
  project_id text REFERENCES public.cc_projects(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(trim(text)) BETWEEN 1 AND 4000),
  internal boolean NOT NULL DEFAULT false,      -- admin only; project notes are always internal
  by_label text NOT NULL DEFAULT '',
  by_user uuid DEFAULT auth.uid(),
  on_behalf_of uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  CHECK ((task_id IS NULL) <> (project_id IS NULL)),
  CHECK (task_id IS NOT NULL OR internal)
);

-- History ("Marked done", "Reassigned from … to …") for tasks and projects.
CREATE TABLE public.cc_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id text REFERENCES public.cc_tasks(id) ON DELETE CASCADE,
  project_id text REFERENCES public.cc_projects(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 600),
  by_label text NOT NULL DEFAULT '',
  by_user uuid DEFAULT auth.uid(),
  as_admin boolean NOT NULL DEFAULT false,
  internal boolean NOT NULL DEFAULT false,
  on_behalf_of uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  CHECK ((task_id IS NULL) <> (project_id IS NULL))
);

-- Today's focus: up to 5 task ids per person per day; ids NULL = "use the suggestion".
CREATE TABLE public.cc_focus (
  person_id uuid NOT NULL REFERENCES public.cc_people(id) ON DELETE CASCADE,
  date date NOT NULL,
  ids text[] CHECK (ids IS NULL OR cardinality(ids) <= 5),
  at timestamptz NOT NULL DEFAULT now(),
  by_label text NOT NULL DEFAULT '',
  on_behalf_of uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  PRIMARY KEY (person_id, date)
);

-- Admin-only reference data (event reference, workflow templates, event-type tiers, workflow drafts).
CREATE TABLE public.cc_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX cc_tasks_person_idx ON public.cc_tasks (person_id) WHERE NOT removed;
CREATE INDEX cc_tasks_project_idx ON public.cc_tasks (project_id);
CREATE INDEX cc_tasks_milestone_idx ON public.cc_tasks (milestone_id);
CREATE INDEX cc_milestones_project_idx ON public.cc_milestones (project_id);
CREATE INDEX cc_notes_task_idx ON public.cc_notes (task_id);
CREATE INDEX cc_notes_project_idx ON public.cc_notes (project_id);
CREATE INDEX cc_activity_task_idx ON public.cc_activity (task_id);
CREATE INDEX cc_activity_project_idx ON public.cc_activity (project_id);

CREATE TRIGGER cc_people_updated_at BEFORE UPDATE ON public.cc_people FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER cc_projects_updated_at BEFORE UPDATE ON public.cc_projects FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER cc_milestones_updated_at BEFORE UPDATE ON public.cc_milestones FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER cc_tasks_updated_at BEFORE UPDATE ON public.cc_tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------- Who is calling ----------

CREATE OR REPLACE FUNCTION public.cc_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'::public.app_role);
$$;

-- The Command Centre person whose email matches the caller's confirmed sign-in email.
CREATE OR REPLACE FUNCTION public.cc_my_person() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id FROM public.cc_people p
  JOIN auth.users u ON u.id = auth.uid()
  WHERE p.active AND p.email IS NOT NULL AND u.email_confirmed_at IS NOT NULL
    AND p.email = lower(u.email)
  LIMIT 1;
$$;

-- Admins, plus anyone linked to a person, may open the Command Centre.
CREATE OR REPLACE FUNCTION public.cc_can_view() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.cc_is_admin() OR public.cc_my_person() IS NOT NULL;
$$;

-- Label used in history, e.g. "Monica (Admin)" or "Albert Adalid".
CREATE OR REPLACE FUNCTION public.cc_by_label() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN public.cc_is_admin() THEN coalesce(split_part((SELECT name FROM public.cc_people WHERE id = public.cc_my_person()), ' ', 1), 'Admin') || ' (Admin)'
    ELSE coalesce((SELECT name FROM public.cc_people WHERE id = public.cc_my_person()), 'Team member')
  END;
$$;

REVOKE ALL ON FUNCTION public.cc_is_admin(), public.cc_my_person(), public.cc_can_view(), public.cc_by_label() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cc_is_admin(), public.cc_my_person(), public.cc_can_view(), public.cc_by_label() TO authenticated;

-- ---------- Row-level security ----------

ALTER TABLE public.cc_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_focus ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cc_people, public.cc_projects, public.cc_milestones, public.cc_tasks, public.cc_notes,
  public.cc_activity, public.cc_focus, public.cc_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cc_people, public.cc_projects, public.cc_milestones, public.cc_tasks,
  public.cc_notes, public.cc_activity, public.cc_focus, public.cc_settings TO authenticated;
GRANT ALL ON public.cc_people, public.cc_projects, public.cc_milestones, public.cc_tasks, public.cc_notes,
  public.cc_activity, public.cc_focus, public.cc_settings TO service_role;

-- Admins: everything.
CREATE POLICY cc_admin_all ON public.cc_people FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
CREATE POLICY cc_admin_all ON public.cc_projects FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
CREATE POLICY cc_admin_all ON public.cc_milestones FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
CREATE POLICY cc_admin_all ON public.cc_tasks FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
CREATE POLICY cc_admin_all ON public.cc_notes FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
CREATE POLICY cc_admin_all ON public.cc_activity FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
CREATE POLICY cc_admin_all ON public.cc_focus FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
CREATE POLICY cc_admin_all ON public.cc_settings FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());

-- Team members: read-only, standard (non-restricted) work. All their changes go through the functions below.
CREATE POLICY cc_team_read ON public.cc_people FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND active);
CREATE POLICY cc_team_read ON public.cc_projects FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND NOT restricted AND status <> 'cancelled');
CREATE POLICY cc_team_read ON public.cc_milestones FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND NOT restricted);
CREATE POLICY cc_team_read ON public.cc_tasks FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND NOT restricted AND NOT removed);
CREATE POLICY cc_team_read ON public.cc_notes FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND NOT internal AND task_id IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.cc_tasks t WHERE t.id = task_id AND NOT t.restricted AND NOT t.removed));
CREATE POLICY cc_team_read ON public.cc_activity FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND NOT internal AND task_id IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.cc_tasks t WHERE t.id = task_id AND NOT t.restricted AND NOT t.removed));
CREATE POLICY cc_team_read ON public.cc_focus FOR SELECT TO authenticated
  USING (person_id = public.cc_my_person());

-- ---------- Team member actions (checked; admins may call them too) ----------

-- The task the caller may change: assigned to their person and not restricted (admins: any task).
CREATE OR REPLACE FUNCTION public.cc_assert_task(p_task text) RETURNS public.cc_tasks
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks;
BEGIN
  SELECT * INTO t FROM public.cc_tasks WHERE id = p_task AND NOT removed;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found'; END IF;
  IF public.cc_is_admin() THEN RETURN t; END IF;
  IF t.restricted OR t.person_id IS DISTINCT FROM public.cc_my_person() OR public.cc_my_person() IS NULL THEN
    RAISE EXCEPTION 'You can only update your own tasks.';
  END IF;
  RETURN t;
END $$;

CREATE OR REPLACE FUNCTION public.cc_set_task_status(p_task text, p_status text, p_reason text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks; who text := public.cc_by_label(); txt text; me uuid := public.cc_my_person();
BEGIN
  t := public.cc_assert_task(p_task);
  IF p_status NOT IN ('not_started','in_progress','blocked','done') THEN RAISE EXCEPTION 'Unknown status'; END IF;
  IF p_status = 'blocked' AND length(trim(coalesce(p_reason,''))) = 0 THEN RAISE EXCEPTION 'Say what is blocking it'; END IF;
  IF t.status = p_status AND p_status <> 'blocked' THEN RETURN; END IF;
  UPDATE public.cc_tasks SET
    status = p_status,
    blocked_reason = CASE WHEN p_status = 'blocked' THEN left(trim(p_reason), 1000) ELSE '' END,
    completed_at = CASE WHEN p_status = 'done' THEN now() ELSE NULL END,
    completed_by = CASE WHEN p_status = 'done' THEN who ELSE '' END,
    status_at = now(), updated_by = who
  WHERE id = p_task;
  txt := CASE p_status
    WHEN 'done' THEN CASE WHEN public.cc_is_admin() AND t.person_id IS DISTINCT FROM me AND t.person_id IS NOT NULL
                          THEN 'Marked done on ' || split_part((SELECT name FROM public.cc_people WHERE id = t.person_id), ' ', 1) || '''s behalf'
                          ELSE 'Marked done' END
    WHEN 'blocked' THEN 'Marked blocked: ' || left(trim(p_reason), 500)
    ELSE 'Status changed to ' || CASE p_status WHEN 'in_progress' THEN 'In progress' ELSE 'Not started' END
  END;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin) VALUES (p_task, txt, who, public.cc_is_admin());
END $$;

CREATE OR REPLACE FUNCTION public.cc_add_task_note(p_task text, p_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who text := public.cc_by_label();
BEGIN
  PERFORM public.cc_assert_task(p_task);
  IF length(trim(coalesce(p_text,''))) = 0 THEN RAISE EXCEPTION 'Write a note first'; END IF;
  INSERT INTO public.cc_notes (task_id, text, by_label) VALUES (p_task, left(trim(p_text), 4000), who);
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin) VALUES (p_task, 'Added a progress note', who, public.cc_is_admin());
END $$;

-- A team member adds a task for themselves (standard projects and milestones only).
CREATE OR REPLACE FUNCTION public.cc_add_my_task(p_title text, p_description text, p_due date, p_priority text,
  p_project text, p_milestone text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := public.cc_my_person(); proj text := nullif(p_project, ''); ms text := nullif(p_milestone, ''); new_id text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Your sign-in isn''t linked to anyone on the team list. Ask an admin.'; END IF;
  IF length(trim(coalesce(p_title,''))) = 0 THEN RAISE EXCEPTION 'Give the task a title'; END IF;
  IF ms IS NOT NULL THEN
    SELECT project_id INTO proj FROM public.cc_milestones WHERE id = ms AND NOT restricted AND status <> 'cancelled';
    IF NOT FOUND THEN ms := NULL; proj := nullif(p_project, ''); END IF;
  END IF;
  IF proj IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cc_projects WHERE id = proj AND NOT restricted) THEN proj := NULL; END IF;
  INSERT INTO public.cc_tasks (title, description, person_id, project_id, milestone_id, due, priority, source, created_by, updated_by)
  VALUES (left(trim(p_title), 300), left(coalesce(p_description,''), 4000), me, proj, ms, p_due,
          CASE WHEN p_priority IN ('critical','high','normal','low') THEN p_priority ELSE 'normal' END,
          'team', me, public.cc_by_label())
  RETURNING id INTO new_id;
  INSERT INTO public.cc_activity (task_id, text, by_label) VALUES (new_id, 'Added this task', public.cc_by_label());
  RETURN new_id;
END $$;

-- A team member edits or removes a task they added themselves.
CREATE OR REPLACE FUNCTION public.cc_edit_my_task(p_task text, p_title text, p_description text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks;
BEGIN
  t := public.cc_assert_task(p_task);
  IF NOT public.cc_is_admin() AND (t.source <> 'team' OR t.created_by IS DISTINCT FROM public.cc_my_person()) THEN
    RAISE EXCEPTION 'Only tasks you added yourself can be edited. Ask an admin.';
  END IF;
  IF length(trim(coalesce(p_title,''))) = 0 THEN RAISE EXCEPTION 'Give the task a title'; END IF;
  UPDATE public.cc_tasks SET title = left(trim(p_title), 300), description = left(coalesce(p_description,''), 4000),
    updated_by = public.cc_by_label() WHERE id = p_task;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin) VALUES (p_task, 'Edited the title or description', public.cc_by_label(), public.cc_is_admin());
END $$;

CREATE OR REPLACE FUNCTION public.cc_remove_my_task(p_task text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks;
BEGIN
  t := public.cc_assert_task(p_task);
  IF NOT public.cc_is_admin() AND (t.source <> 'team' OR t.created_by IS DISTINCT FROM public.cc_my_person()) THEN
    RAISE EXCEPTION 'Only tasks you added yourself can be removed. Ask an admin.';
  END IF;
  UPDATE public.cc_tasks SET removed = true, removed_at = now(), removed_by = public.cc_by_label() WHERE id = p_task;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin) VALUES (p_task, 'Removed this task', public.cc_by_label(), public.cc_is_admin());
END $$;

-- Today's focus for the caller (team) or anyone (admin). p_ids NULL = use the suggestion.
CREATE OR REPLACE FUNCTION public.cc_set_focus(p_person uuid, p_date date, p_ids text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := public.cc_my_person();
BEGIN
  IF NOT public.cc_is_admin() AND (me IS NULL OR p_person IS DISTINCT FROM me) THEN
    RAISE EXCEPTION 'You can only set your own focus.';
  END IF;
  IF p_ids IS NOT NULL AND cardinality(p_ids) > 5 THEN p_ids := p_ids[1:5]; END IF;
  IF p_ids IS NOT NULL AND EXISTS (
       SELECT 1 FROM unnest(p_ids) i LEFT JOIN public.cc_tasks t ON t.id = i
       WHERE t.id IS NULL OR t.person_id IS DISTINCT FROM p_person OR (t.restricted AND NOT public.cc_is_admin())) THEN
    RAISE EXCEPTION 'Focus can only include that person''s own tasks.';
  END IF;
  INSERT INTO public.cc_focus (person_id, date, ids, at, by_label, on_behalf_of)
  VALUES (p_person, p_date, p_ids, now(), public.cc_by_label(), CASE WHEN p_person IS DISTINCT FROM me THEN p_person END)
  ON CONFLICT (person_id, date) DO UPDATE SET ids = EXCLUDED.ids, at = EXCLUDED.at, by_label = EXCLUDED.by_label,
    on_behalf_of = EXCLUDED.on_behalf_of;
END $$;

REVOKE ALL ON FUNCTION public.cc_assert_task(text), public.cc_set_task_status(text,text,text), public.cc_add_task_note(text,text),
  public.cc_add_my_task(text,text,date,text,text,text), public.cc_edit_my_task(text,text,text), public.cc_remove_my_task(text),
  public.cc_set_focus(uuid,date,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cc_set_task_status(text,text,text), public.cc_add_task_note(text,text),
  public.cc_add_my_task(text,text,date,text,text,text), public.cc_edit_my_task(text,text,text), public.cc_remove_my_task(text),
  public.cc_set_focus(uuid,date,text[]) TO authenticated;
