// Loading and saving Command Centre data. Admins write the cc_* tables directly (row-level security
// allows it); team members' changes go through the checked cc_* database functions.
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Activity, CcData, Focus, Milestone, Note, Person, Project, Task } from "./types";

// The generated database types don't include the Command Centre tables yet.
const db = supabase as unknown as SupabaseClient;

export const CC_QUERY_KEY = ["command-centre"] as const;

async function rows<T>(table: string): Promise<T[]> {
  const { data, error } = await db.from(table).select("*");
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

export interface CcLoad extends CcData {
  byLabel: string;
}

async function loadAll(): Promise<CcLoad | null> {
  const [admin, me, label] = await Promise.all([
    db.rpc("cc_is_admin"),
    db.rpc("cc_my_person"),
    db.rpc("cc_by_label"),
  ]);
  if (admin.error) throw new Error(admin.error.message);
  const isAdmin = Boolean(admin.data);
  const myPersonId = (me.data as string | null) ?? null;
  if (!isAdmin && !myPersonId) return null; // signed in, but not on the team list
  const [people, projects, milestones, tasks, notes, activity, focus] = await Promise.all([
    rows<Person>("cc_people"),
    rows<Project>("cc_projects"),
    rows<Milestone>("cc_milestones"),
    rows<Task>("cc_tasks"),
    rows<Note>("cc_notes"),
    rows<Activity>("cc_activity"),
    rows<Focus>("cc_focus"),
  ]);
  return {
    isAdmin,
    myPersonId,
    byLabel: (label.data as string) || (isAdmin ? "Admin" : "Team member"),
    people,
    projects,
    milestones,
    tasks: tasks.filter((t) => !t.removed),
    removed: tasks
      .filter((t) => t.removed)
      .sort((a, b) => (b.removed_at ?? "").localeCompare(a.removed_at ?? "")),
    notes,
    activity,
    focus,
  };
}

export function useCcData(enabled: boolean) {
  return useQuery({
    queryKey: CC_QUERY_KEY,
    queryFn: loadAll,
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function useRefresh() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: CC_QUERY_KEY }), [qc]);
}

function check(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

export interface Actor {
  byLabel: string;
  isAdmin: boolean;
  /** Set when an admin acts inside someone else's worklist preview. */
  onBehalfOf: string | null;
}

export const who = (a: Actor, onBehalfName?: string) =>
  a.byLabel + (a.onBehalfOf && onBehalfName ? ` for ${onBehalfName}` : "");

export async function logTask(a: Actor, taskId: string, text: string) {
  check(
    await db.from("cc_activity").insert({
      task_id: taskId,
      text: text.slice(0, 600),
      by_label: a.byLabel,
      as_admin: a.isAdmin,
      on_behalf_of: a.onBehalfOf,
    }),
  );
}
export async function logProject(a: Actor, projectId: string, text: string) {
  check(
    await db.from("cc_activity").insert({
      project_id: projectId,
      text: text.slice(0, 600),
      by_label: a.byLabel,
      as_admin: a.isAdmin,
    }),
  );
}

// ----- Tasks -----

export async function setStatus(taskId: string, status: string, reason = "") {
  check(await db.rpc("cc_set_task_status", { p_task: taskId, p_status: status, p_reason: reason }));
}

export async function addNote(a: Actor, taskId: string, text: string, internal: boolean) {
  if (internal) {
    if (!a.isAdmin) throw new Error("Only admins can add internal notes.");
    check(
      await db.from("cc_notes").insert({
        task_id: taskId,
        text,
        internal: true,
        by_label: a.byLabel,
        on_behalf_of: a.onBehalfOf,
      }),
    );
    return;
  }
  check(await db.rpc("cc_add_task_note", { p_task: taskId, p_text: text }));
}

/** Admin edit of a task's fields, with one history line. */
export async function updateTask(
  a: Actor,
  taskId: string,
  patch: Partial<Task>,
  logText?: string,
  byName?: string,
) {
  check(
    await db
      .from("cc_tasks")
      .update({ ...patch, updated_by: who(a, byName) })
      .eq("id", taskId),
  );
  if (logText) await logTask(a, taskId, logText);
}

export async function createTask(a: Actor, fields: Partial<Task>, logText: string) {
  const { data, error } = await db
    .from("cc_tasks")
    .insert({
      status: "not_started",
      priority: "normal",
      source: "admin",
      ...fields,
      updated_by: a.byLabel,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await logTask(a, data.id as string, logText);
  return data.id as string;
}

export async function removeTask(a: Actor, t: Task) {
  if (!a.isAdmin) return check(await db.rpc("cc_remove_my_task", { p_task: t.id }));
  await updateTask(
    a,
    t.id,
    { removed: true, removed_at: new Date().toISOString(), removed_by: a.byLabel },
    "Removed this task",
  );
}

export async function restoreTask(a: Actor, t: Task) {
  await updateTask(
    a,
    t.id,
    { removed: false, removed_at: null, removed_by: "" },
    "Restored this task",
  );
}

export async function editTaskText(a: Actor, t: Task, title: string, description: string) {
  if (!a.isAdmin)
    return check(
      await db.rpc("cc_edit_my_task", { p_task: t.id, p_title: title, p_description: description }),
    );
  await updateTask(a, t.id, { title, description }, "Edited the title or description");
}

export async function addMyTask(fields: {
  title: string;
  description: string;
  due: string | null;
  priority: string;
  projectId: string;
  milestoneId: string;
}) {
  check(
    await db.rpc("cc_add_my_task", {
      p_title: fields.title,
      p_description: fields.description,
      p_due: fields.due || null,
      p_priority: fields.priority,
      p_project: fields.projectId,
      p_milestone: fields.milestoneId,
    }),
  );
}

export async function setFocus(personId: string, date: string, ids: string[] | null) {
  check(await db.rpc("cc_set_focus", { p_person: personId, p_date: date, p_ids: ids }));
}

// ----- Projects, milestones, people (admin only) -----

export async function saveProject(
  a: Actor,
  id: string | null,
  fields: Partial<Project>,
  logText: string,
) {
  if (id) {
    check(
      await db
        .from("cc_projects")
        .update({ ...fields, updated_by: a.byLabel })
        .eq("id", id),
    );
    if (logText) await logProject(a, id, logText);
    return id;
  }
  const { data, error } = await db
    .from("cc_projects")
    .insert({ source: "admin", ...fields, updated_by: a.byLabel })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await logProject(a, data.id as string, logText);
  return data.id as string;
}

/** Restricting a project also restricts its milestones and the tasks that are only restricted through it. */
export async function setProjectRestricted(a: Actor, projectId: string, restricted: boolean) {
  check(
    await db.from("cc_projects").update({ restricted, updated_by: a.byLabel }).eq("id", projectId),
  );
  check(await db.from("cc_milestones").update({ restricted }).eq("project_id", projectId));
  if (restricted)
    check(
      await db
        .from("cc_tasks")
        .update({ restricted: true, via_project: true })
        .eq("project_id", projectId)
        .eq("restricted", false),
    );
  else
    check(
      await db
        .from("cc_tasks")
        .update({ restricted: false, via_project: false })
        .eq("project_id", projectId)
        .eq("via_project", true),
    );
  await logProject(
    a,
    projectId,
    restricted ? "Made restricted (management only)" : "Made visible to the team",
  );
}

export async function setHealth(a: Actor, projectId: string, health: string, label: string) {
  check(
    await db
      .from("cc_projects")
      .update({
        health,
        health_reviewed: true,
        health_at: new Date().toISOString(),
        health_by: a.byLabel,
      })
      .eq("id", projectId),
  );
  await logProject(a, projectId, `Status set to ${label}`);
}

export async function addProjectNote(a: Actor, projectId: string, text: string) {
  check(
    await db
      .from("cc_notes")
      .insert({ project_id: projectId, text, internal: true, by_label: a.byLabel }),
  );
}

export async function saveMilestone(
  a: Actor,
  id: string | null,
  projectId: string,
  fields: Partial<Milestone>,
  projectRestricted: boolean,
  sort: number,
) {
  if (id) {
    check(
      await db
        .from("cc_milestones")
        .update({ ...fields, updated_by: a.byLabel })
        .eq("id", id),
    );
    await logProject(a, projectId, `Edited milestone: ${fields.name}`);
  } else {
    check(
      await db.from("cc_milestones").insert({
        ...fields,
        project_id: projectId,
        source: "admin",
        restricted: projectRestricted,
        sort,
        updated_by: a.byLabel,
      }),
    );
    await logProject(a, projectId, `Added milestone: ${fields.name}`);
  }
}

export async function savePerson(id: string | null, fields: Partial<Person>) {
  const clean = { ...fields, email: fields.email ? fields.email.trim().toLowerCase() : null };
  const res = id
    ? await db.from("cc_people").update(clean).eq("id", id)
    : await db.from("cc_people").insert(clean);
  if (res.error?.code === "23505")
    throw new Error("Someone else on the team list already has that email.");
  check(res);
}
