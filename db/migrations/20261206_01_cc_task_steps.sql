-- Command Centre: sequential steps under a task.
-- A main task can be broken into steps. Each step is an ordinary task (its own owner, due date, status, notes
-- and history) linked to the main task, so it shows in its owner's worklist like any other task. A step can wait
-- for other steps: while any of them isn't done it is locked (it can't be started or completed by the team) and
-- it becomes active automatically when the last one is completed. Some steps need evidence (a link or a note)
-- before they can be marked done. Existing tasks have no steps or prerequisites and behave exactly as before.
-- Safe to re-run.

-- ---------- Columns ----------
ALTER TABLE public.cc_tasks ADD COLUMN IF NOT EXISTS parent_id text REFERENCES public.cc_tasks(id) ON DELETE SET NULL;
ALTER TABLE public.cc_tasks ADD COLUMN IF NOT EXISTS step_order integer;
-- Evidence needed to finish: 'link', 'note' or 'any' (a link or a note). NULL = none needed.
ALTER TABLE public.cc_tasks ADD COLUMN IF NOT EXISTS evidence text CHECK (evidence IS NULL OR evidence IN ('link','note','any'));
-- When a step became workable (its prerequisites were all done), and when work first started.
ALTER TABLE public.cc_tasks ADD COLUMN IF NOT EXISTS activated_at timestamptz;
ALTER TABLE public.cc_tasks ADD COLUMN IF NOT EXISTS started_at timestamptz;
CREATE INDEX IF NOT EXISTS cc_tasks_parent_idx ON public.cc_tasks(parent_id);

-- ---------- Which step waits for which ----------
CREATE TABLE IF NOT EXISTS public.cc_task_deps (
  task_id text NOT NULL REFERENCES public.cc_tasks(id) ON DELETE CASCADE,
  depends_on text NOT NULL REFERENCES public.cc_tasks(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, depends_on),
  CHECK (task_id <> depends_on)
);
CREATE INDEX IF NOT EXISTS cc_task_deps_on_idx ON public.cc_task_deps(depends_on);
ALTER TABLE public.cc_task_deps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cc_admin_all ON public.cc_task_deps;
CREATE POLICY cc_admin_all ON public.cc_task_deps FOR ALL TO authenticated
  USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
-- The team can see what a visible task is waiting for (to show "Waiting for …").
DROP POLICY IF EXISTS cc_team_read ON public.cc_task_deps;
CREATE POLICY cc_team_read ON public.cc_task_deps FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.cc_tasks t WHERE t.id = task_id AND NOT t.restricted AND NOT t.removed));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cc_task_deps TO authenticated;

-- ---------- Completion evidence (a link or a note) ----------
CREATE TABLE IF NOT EXISTS public.cc_task_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id text NOT NULL REFERENCES public.cc_tasks(id) ON DELETE CASCADE,
  url text CHECK (url IS NULL OR (url ~* '^https?://' AND length(url) <= 2000)),
  note text CHECK (note IS NULL OR length(note) <= 4000),
  by_label text NOT NULL DEFAULT '',
  by_user uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT now(),
  CHECK (coalesce(length(trim(url)), 0) > 0 OR coalesce(length(trim(note)), 0) > 0)
);
CREATE INDEX IF NOT EXISTS cc_task_evidence_task_idx ON public.cc_task_evidence(task_id);
ALTER TABLE public.cc_task_evidence ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cc_admin_all ON public.cc_task_evidence;
CREATE POLICY cc_admin_all ON public.cc_task_evidence FOR ALL TO authenticated
  USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
-- Evidence is visible to the step's owner and to the owners of the steps that wait for it.
DROP POLICY IF EXISTS cc_team_read ON public.cc_task_evidence;
CREATE POLICY cc_team_read ON public.cc_task_evidence FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.cc_tasks t WHERE t.id = task_id AND NOT t.removed AND NOT t.restricted
            AND t.person_id = public.cc_my_person())
    OR EXISTS (SELECT 1 FROM public.cc_task_deps d JOIN public.cc_tasks n ON n.id = d.task_id
               WHERE d.depends_on = cc_task_evidence.task_id AND NOT n.removed AND NOT n.restricted
                 AND n.person_id = public.cc_my_person())));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cc_task_evidence TO authenticated;

-- ---------- Locks and activation ----------

-- A task is locked while any task it waits for (and that hasn't been removed) isn't done.
CREATE OR REPLACE FUNCTION public.cc_task_locked(p_task text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.cc_task_deps d JOIN public.cc_tasks p ON p.id = d.depends_on
    WHERE d.task_id = p_task AND NOT p.removed AND p.status <> 'done');
$$;

-- Record when a step becomes workable, or that it's waiting again (a prerequisite was reopened or added
-- before work started). Activation history stays in the task's activity.
CREATE OR REPLACE FUNCTION public.cc_refresh_step(p_task text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks; locked boolean; has_deps boolean;
BEGIN
  SELECT * INTO t FROM public.cc_tasks WHERE id = p_task;
  IF NOT FOUND OR t.parent_id IS NULL OR t.removed OR t.status = 'done' THEN RETURN; END IF;
  locked := public.cc_task_locked(p_task);
  has_deps := EXISTS (SELECT 1 FROM public.cc_task_deps WHERE task_id = p_task);
  IF NOT locked AND t.activated_at IS NULL THEN
    UPDATE public.cc_tasks SET activated_at = now() WHERE id = p_task;
    IF has_deps THEN
      INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
      VALUES (p_task, 'Now active: the previous step is done', 'Command Centre', false);
    END IF;
  ELSIF locked AND t.activated_at IS NOT NULL AND t.status = 'not_started' THEN
    UPDATE public.cc_tasks SET activated_at = NULL WHERE id = p_task;
    INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
    VALUES (p_task, 'Waiting again for a previous step', 'Command Centre', false);
  END IF;
END $$;

-- The main task follows its steps: done when every step is done, in progress once any has started.
CREATE OR REPLACE FUNCTION public.cc_refresh_parent(p_parent text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE total int; done int; started int; cur public.cc_tasks; next_status text;
BEGIN
  SELECT * INTO cur FROM public.cc_tasks WHERE id = p_parent;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT count(*), count(*) FILTER (WHERE status = 'done'), count(*) FILTER (WHERE status <> 'not_started')
    INTO total, done, started FROM public.cc_tasks WHERE parent_id = p_parent AND NOT removed;
  IF total = 0 THEN RETURN; END IF;
  next_status := CASE WHEN done = total THEN 'done' WHEN started > 0 THEN 'in_progress' ELSE 'not_started' END;
  IF next_status = cur.status OR (cur.status = 'blocked' AND next_status <> 'done') THEN RETURN; END IF;
  UPDATE public.cc_tasks SET status = next_status, status_at = now(),
    started_at = CASE WHEN next_status <> 'not_started' THEN coalesce(started_at, now()) ELSE started_at END,
    completed_at = CASE WHEN next_status = 'done' THEN now() ELSE NULL END,
    completed_by = CASE WHEN next_status = 'done' THEN 'All steps done' ELSE '' END,
    blocked_reason = ''
  WHERE id = p_parent;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin) VALUES (p_parent,
    CASE next_status WHEN 'done' THEN 'Done: every step is complete'
      WHEN 'in_progress' THEN CASE WHEN cur.status = 'done' THEN 'Reopened: a step was reopened or added' ELSE 'In progress: work on the steps has started' END
      ELSE 'Not started' END,
    'Command Centre', false);
END $$;

CREATE OR REPLACE FUNCTION public.cc_tasks_step_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d record;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.removed IS DISTINCT FROM OLD.removed THEN
    FOR d IN SELECT task_id FROM public.cc_task_deps WHERE depends_on = NEW.id LOOP
      PERFORM public.cc_refresh_step(d.task_id);
    END LOOP;
    IF NEW.parent_id IS NOT NULL THEN PERFORM public.cc_refresh_parent(NEW.parent_id); END IF;
  END IF;
  IF NEW.parent_id IS DISTINCT FROM OLD.parent_id AND OLD.parent_id IS NOT NULL THEN
    PERFORM public.cc_refresh_parent(OLD.parent_id);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS cc_tasks_steps ON public.cc_tasks;
CREATE TRIGGER cc_tasks_steps AFTER UPDATE OF status, removed, parent_id ON public.cc_tasks
  FOR EACH ROW EXECUTE FUNCTION public.cc_tasks_step_trigger();

CREATE OR REPLACE FUNCTION public.cc_task_deps_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.cc_refresh_step(CASE WHEN TG_OP = 'DELETE' THEN OLD.task_id ELSE NEW.task_id END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS cc_task_deps_refresh ON public.cc_task_deps;
CREATE TRIGGER cc_task_deps_refresh AFTER INSERT OR DELETE ON public.cc_task_deps
  FOR EACH ROW EXECUTE FUNCTION public.cc_task_deps_trigger();

-- ---------- Admin: add a step ----------
-- Inserted with its prerequisites in one go, so it starts locked (or active) without a false activation.
CREATE OR REPLACE FUNCTION public.cc_add_step(p_parent text, p_title text, p_description text, p_person uuid,
  p_due date, p_evidence text, p_after text[])
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE par public.cc_tasks; new_id text; who text := public.cc_by_label(); n int; dep text;
BEGIN
  IF NOT public.cc_is_admin() THEN RAISE EXCEPTION 'Only admins can add steps.'; END IF;
  SELECT * INTO par FROM public.cc_tasks WHERE id = p_parent AND NOT removed;
  IF NOT FOUND THEN RAISE EXCEPTION 'Main task not found'; END IF;
  IF par.parent_id IS NOT NULL THEN RAISE EXCEPTION 'A step can''t have its own steps.'; END IF;
  IF length(trim(coalesce(p_title,''))) = 0 THEN RAISE EXCEPTION 'Give the step a title'; END IF;
  SELECT coalesce(max(step_order), 0) + 1 INTO n FROM public.cc_tasks WHERE parent_id = p_parent;
  INSERT INTO public.cc_tasks (title, description, person_id, project_id, milestone_id, due, original_due,
      status, priority, restricted, via_project, source, parent_id, step_order, evidence, updated_by)
  VALUES (left(trim(p_title), 300), left(coalesce(p_description, ''), 4000), p_person, par.project_id,
      par.milestone_id, p_due, p_due, 'not_started', par.priority, par.restricted, par.via_project, 'admin',
      p_parent, n, nullif(p_evidence, ''), who)
  RETURNING id INTO new_id;
  FOREACH dep IN ARRAY coalesce(p_after, '{}') LOOP
    IF EXISTS (SELECT 1 FROM public.cc_tasks WHERE id = dep AND parent_id = p_parent) THEN
      INSERT INTO public.cc_task_deps (task_id, depends_on) VALUES (new_id, dep) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
  VALUES (new_id, 'Added as step ' || n || ' of "' || left(par.title, 200) || '"', who, true);
  PERFORM public.cc_refresh_step(new_id);
  PERFORM public.cc_refresh_parent(p_parent);
  RETURN new_id;
END $$;

-- ---------- Status changes: locks, evidence and start time ----------
CREATE OR REPLACE FUNCTION public.cc_set_task_status(p_task text, p_status text, p_reason text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks; who text := public.cc_by_label(); txt text; me uuid := public.cc_my_person();
  is_admin boolean := public.cc_is_admin(); locked boolean; waiting text; missing boolean := false;
BEGIN
  t := public.cc_assert_task(p_task);
  IF p_status NOT IN ('not_started','in_progress','blocked','done') THEN RAISE EXCEPTION 'Unknown status'; END IF;
  IF p_status = 'blocked' AND length(trim(coalesce(p_reason,''))) = 0 THEN RAISE EXCEPTION 'Say what is blocking it'; END IF;
  IF t.status = p_status AND p_status <> 'blocked' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.cc_tasks WHERE parent_id = p_task AND NOT removed) AND NOT is_admin THEN
    RAISE EXCEPTION 'This task follows its steps.';
  END IF;
  -- Locked: the team can't start, block or complete it; an admin can, recorded as an override.
  locked := p_status <> 'not_started' AND public.cc_task_locked(p_task);
  IF locked THEN
    SELECT string_agg('"' || left(p.title, 80) || '"', ', ' ORDER BY p.step_order) INTO waiting
    FROM public.cc_task_deps d JOIN public.cc_tasks p ON p.id = d.depends_on
    WHERE d.task_id = p_task AND NOT p.removed AND p.status <> 'done';
    IF NOT is_admin THEN RAISE EXCEPTION 'This task is waiting for a previous step: %', waiting; END IF;
  END IF;
  -- Evidence required before done.
  IF p_status = 'done' AND t.evidence IS NOT NULL THEN
    missing := NOT EXISTS (SELECT 1 FROM public.cc_task_evidence e WHERE e.task_id = p_task
      AND ((t.evidence IN ('link','any') AND coalesce(length(trim(e.url)), 0) > 0)
        OR (t.evidence IN ('note','any') AND coalesce(length(trim(e.note)), 0) > 0)));
    IF missing AND NOT is_admin THEN
      RAISE EXCEPTION 'Add the required % before marking this done.',
        CASE t.evidence WHEN 'link' THEN 'link' WHEN 'note' THEN 'note' ELSE 'link or note' END;
    END IF;
  END IF;
  UPDATE public.cc_tasks SET
    status = p_status,
    blocked_reason = CASE WHEN p_status = 'blocked' THEN left(trim(p_reason), 1000) ELSE '' END,
    completed_at = CASE WHEN p_status = 'done' THEN now() ELSE NULL END,
    completed_by = CASE WHEN p_status = 'done' THEN who ELSE '' END,
    started_at = CASE WHEN p_status = 'in_progress' THEN coalesce(started_at, now()) ELSE started_at END,
    activated_at = CASE WHEN locked AND parent_id IS NOT NULL THEN coalesce(activated_at, now()) ELSE activated_at END,
    status_at = now(), updated_by = who
  WHERE id = p_task;
  txt := CASE p_status
    WHEN 'done' THEN CASE WHEN is_admin AND t.person_id IS DISTINCT FROM me AND t.person_id IS NOT NULL
                          THEN 'Marked done on ' || split_part((SELECT name FROM public.cc_people WHERE id = t.person_id), ' ', 1) || '''s behalf'
                          ELSE 'Marked done' END
    WHEN 'blocked' THEN 'Marked blocked: ' || left(trim(p_reason), 500)
    ELSE 'Status changed to ' || CASE p_status WHEN 'in_progress' THEN 'In progress' ELSE 'Not started' END
  END;
  IF locked THEN txt := txt || ' (admin override: was waiting for ' || waiting || ')'; END IF;
  IF missing THEN txt := txt || ' (admin override: required evidence not added)'; END IF;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin) VALUES (p_task, left(txt, 600), who, is_admin);
END $$;

-- ---------- Team: add evidence to your own task ----------
CREATE OR REPLACE FUNCTION public.cc_add_task_evidence(p_task text, p_url text, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who text := public.cc_by_label(); u text := nullif(trim(coalesce(p_url, '')), ''); n text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  PERFORM public.cc_assert_task(p_task);
  IF u IS NULL AND n IS NULL THEN RAISE EXCEPTION 'Add a link or a note'; END IF;
  IF u IS NOT NULL AND u !~* '^https?://' THEN RAISE EXCEPTION 'Links start with https://'; END IF;
  INSERT INTO public.cc_task_evidence (task_id, url, note, by_label) VALUES (p_task, left(u, 2000), left(n, 4000), who);
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
  VALUES (p_task, 'Added completion evidence (' || CASE WHEN u IS NOT NULL AND n IS NOT NULL THEN 'link and note'
    WHEN u IS NOT NULL THEN 'link' ELSE 'note' END || ')', who, public.cc_is_admin());
END $$;

REVOKE ALL ON FUNCTION public.cc_task_locked(text), public.cc_refresh_step(text), public.cc_refresh_parent(text),
  public.cc_tasks_step_trigger(), public.cc_task_deps_trigger(),
  public.cc_add_step(text,text,text,uuid,date,text,text[]), public.cc_add_task_evidence(text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cc_add_step(text,text,text,uuid,date,text,text[]),
  public.cc_add_task_evidence(text,text,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.cc_set_task_status(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_set_task_status(text,text,text) TO authenticated;
