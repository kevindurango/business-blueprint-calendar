-- Command Centre: gates. A gate is a prerequisite done by someone outside our team (e.g. the NZ team) that one
-- of our tasks waits for. A gate has only a name and a status (pending or confirmed). It isn't a task: it never
-- appears in task lists, assignments, due dates, overdue alerts, workload or progress counts. A task behind a
-- pending gate stays locked (the team can't start or complete it). An admin or the project's lead (the event
-- owner) confirms the gate when the other team says it's done, and the task unlocks.
-- Existing tasks, steps and their locks are unchanged. Safe to re-run.

CREATE TABLE IF NOT EXISTS public.cc_gates (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.cc_projects(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 300),
  source text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed')),
  confirmed_at timestamptz,
  confirmed_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cc_gates_project_idx ON public.cc_gates(project_id);

CREATE TABLE IF NOT EXISTS public.cc_task_gates (
  task_id text NOT NULL REFERENCES public.cc_tasks(id) ON DELETE CASCADE,
  gate_id text NOT NULL REFERENCES public.cc_gates(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, gate_id)
);
CREATE INDEX IF NOT EXISTS cc_task_gates_gate_idx ON public.cc_task_gates(gate_id);

ALTER TABLE public.cc_gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_task_gates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cc_admin_all ON public.cc_gates;
CREATE POLICY cc_admin_all ON public.cc_gates FOR ALL TO authenticated
  USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
DROP POLICY IF EXISTS cc_admin_all ON public.cc_task_gates;
CREATE POLICY cc_admin_all ON public.cc_task_gates FOR ALL TO authenticated
  USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
-- The team can see a gate's name and status on projects they can see (to show what a locked task waits for).
DROP POLICY IF EXISTS cc_team_read ON public.cc_gates;
CREATE POLICY cc_team_read ON public.cc_gates FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.cc_projects p WHERE p.id = project_id AND NOT p.restricted));
DROP POLICY IF EXISTS cc_team_read ON public.cc_task_gates;
CREATE POLICY cc_team_read ON public.cc_task_gates FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.cc_tasks t WHERE t.id = task_id AND NOT t.restricted AND NOT t.removed));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cc_gates, public.cc_task_gates TO authenticated;

-- ---------- Locks now include pending gates ----------
CREATE OR REPLACE FUNCTION public.cc_task_locked(p_task text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.cc_task_deps d JOIN public.cc_tasks p ON p.id = d.depends_on
    WHERE d.task_id = p_task AND NOT p.removed AND p.status <> 'done')
  OR EXISTS (
    SELECT 1 FROM public.cc_task_gates tg JOIN public.cc_gates g ON g.id = tg.gate_id
    WHERE tg.task_id = p_task AND g.status <> 'confirmed');
$$;

-- What a locked task is waiting for, for messages: unfinished tasks and pending gates.
CREATE OR REPLACE FUNCTION public.cc_task_waiting_text(p_task text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT nullif(concat_ws(', ',
    (SELECT string_agg('"' || left(p.title, 80) || '"', ', ' ORDER BY p.step_order, p.title)
       FROM public.cc_task_deps d JOIN public.cc_tasks p ON p.id = d.depends_on
      WHERE d.task_id = p_task AND NOT p.removed AND p.status <> 'done'),
    (SELECT string_agg('confirmation of "' || left(g.name, 80) || '"', ', ' ORDER BY g.name)
       FROM public.cc_task_gates tg JOIN public.cc_gates g ON g.id = tg.gate_id
      WHERE tg.task_id = p_task AND g.status <> 'confirmed')), '');
$$;

-- Activation timestamps: steps as before, and now also any task that waits for a task or a gate.
CREATE OR REPLACE FUNCTION public.cc_refresh_step(p_task text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks; locked boolean; has_deps boolean; has_gates boolean;
BEGIN
  SELECT * INTO t FROM public.cc_tasks WHERE id = p_task;
  IF NOT FOUND OR t.removed OR t.status = 'done' THEN RETURN; END IF;
  has_deps := EXISTS (SELECT 1 FROM public.cc_task_deps WHERE task_id = p_task);
  has_gates := EXISTS (SELECT 1 FROM public.cc_task_gates WHERE task_id = p_task);
  IF t.parent_id IS NULL AND NOT has_deps AND NOT has_gates THEN RETURN; END IF;
  locked := public.cc_task_locked(p_task);
  IF NOT locked AND t.activated_at IS NULL THEN
    UPDATE public.cc_tasks SET activated_at = now() WHERE id = p_task;
    IF has_deps OR has_gates THEN
      INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
      VALUES (p_task, CASE WHEN has_gates THEN 'Now active: everything it was waiting for is done or confirmed'
                           ELSE 'Now active: the previous step is done' END, 'Command Centre', false);
    END IF;
  ELSIF locked AND t.activated_at IS NOT NULL AND t.status = 'not_started' THEN
    UPDATE public.cc_tasks SET activated_at = NULL WHERE id = p_task;
    INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
    VALUES (p_task, CASE WHEN has_gates THEN 'Locked again: waiting for a previous step or a confirmation'
                         ELSE 'Waiting again for a previous step' END, 'Command Centre', false);
  END IF;
END $$;

-- ---------- Confirm (or un-confirm) a gate: admins, or the project's lead ----------
CREATE OR REPLACE FUNCTION public.cc_set_gate(p_gate text, p_confirmed boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g public.cc_gates; pr public.cc_projects; who text := public.cc_by_label(); is_admin boolean := public.cc_is_admin();
  r record; next_status text := CASE WHEN p_confirmed THEN 'confirmed' ELSE 'pending' END;
BEGIN
  SELECT * INTO g FROM public.cc_gates WHERE id = p_gate;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gate not found'; END IF;
  SELECT * INTO pr FROM public.cc_projects WHERE id = g.project_id;
  IF NOT is_admin AND (public.cc_my_person() IS NULL OR pr.lead_id IS DISTINCT FROM public.cc_my_person()) THEN
    RAISE EXCEPTION 'Only an admin or the project lead can confirm this.';
  END IF;
  IF g.status = next_status THEN RETURN; END IF;
  UPDATE public.cc_gates SET status = next_status,
    confirmed_at = CASE WHEN p_confirmed THEN now() ELSE NULL END,
    confirmed_by = CASE WHEN p_confirmed THEN who ELSE '' END
  WHERE id = p_gate;
  INSERT INTO public.cc_activity (project_id, text, by_label, as_admin)
  VALUES (g.project_id, left(CASE WHEN p_confirmed THEN 'Confirmed: ' ELSE 'Back to pending: ' END || g.name, 600), who, is_admin);
  FOR r IN SELECT task_id FROM public.cc_task_gates WHERE gate_id = p_gate LOOP
    INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
    VALUES (r.task_id, left(CASE WHEN p_confirmed THEN 'Confirmed by ' || who || ': ' ELSE 'No longer confirmed: ' END || g.name, 600), who, is_admin);
    PERFORM public.cc_refresh_step(r.task_id);
  END LOOP;
END $$;

-- ---------- Status changes: locked messages include gates ----------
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
    waiting := public.cc_task_waiting_text(p_task);
    IF NOT is_admin THEN
      IF EXISTS (SELECT 1 FROM public.cc_task_gates tg JOIN public.cc_gates g ON g.id = tg.gate_id
                 WHERE tg.task_id = p_task AND g.status <> 'confirmed') THEN
        RAISE EXCEPTION 'This task is waiting for %', waiting;
      END IF;
      RAISE EXCEPTION 'This task is waiting for a previous step: %', waiting;
    END IF;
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
    activated_at = CASE WHEN locked THEN coalesce(activated_at, now()) ELSE activated_at END,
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

REVOKE ALL ON FUNCTION public.cc_task_waiting_text(text), public.cc_set_gate(text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cc_task_waiting_text(text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.cc_set_gate(text, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.cc_task_locked(text), public.cc_refresh_step(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cc_set_task_status(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_set_task_status(text,text,text) TO authenticated;
