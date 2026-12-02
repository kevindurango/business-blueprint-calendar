#!/usr/bin/env python3
"""Turn a Command Centre export (its data/ folder) into one SQL file for Supabase's SQL Editor.

Usage:
    python3 scripts/command-centre-import.py <path-to-export>/data > command-centre-import.sql

The output contains the team's real (and restricted) data: never commit it. Run it once in
Supabase -> SQL Editor after db/migrations/20261202_01_command_centre.sql. It's safe to re-run:
existing rows are skipped, nothing is overwritten or deleted.

Not imported: claims/ and linkreq/ (Claude account ids; people are linked by email instead),
checkins/ (legacy, unused) and mgmt/inbox (never shown).
"""
import glob
import json
import os
import sys

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def docs(pattern):
    out = []
    for p in sorted(glob.glob(os.path.join(DATA, pattern))):
        d = load(p)
        d["_id"] = os.path.splitext(os.path.basename(p))[0]
        out.append(d)
    return out


def date(v):
    return v[:10] if isinstance(v, str) and len(v) >= 10 and v[4] == "-" else None


def ts(v):
    return v if isinstance(v, str) and len(v) >= 10 else None


snapshot = load(os.path.join(DATA, "meta", "snapshot.json"))
people = [
    {"id": p["id"], "name": p["name"], "role_title": p.get("role") or "", "email": None, "active": True}
    for p in snapshot["people"]
]
person_ids = {p["id"] for p in people}


def pid(v):
    return v if v in person_ids else None


health = {}
health_path = os.path.join(DATA, "mgmt", "health.json")
if os.path.exists(health_path):
    health = load(health_path).get("byProject", {})

projects, milestones, tasks, notes, activity = [], [], [], [], []

for restricted, pattern in ((False, "projects/*.json"), (True, "mgmt/restricted/projects/*.json")):
    for d in docs(pattern):
        h = health.get(d["_id"]) or {}
        projects.append({
            "id": d["_id"], "name": d["name"], "goal": d.get("goal") or "", "description": d.get("description") or "",
            "lead_id": pid(d.get("leadId")), "start": date(d.get("start")), "target": date(d.get("target")),
            "status": d.get("status") or "active", "priority": d.get("priority") or "normal",
            "activation_lead_days": d.get("activationLeadDays"), "restricted": restricted or bool(d.get("restricted")),
            "health": h.get("health"), "health_reviewed": bool(h.get("reviewed")), "health_at": ts(h.get("at")),
            "health_by": h.get("by"), "source": d.get("source") or "admin", "workflow": d.get("workflow"),
            "event": d.get("event"), "created_at": ts(d.get("createdAt")) or ts(h.get("at")),
            "updated_at": ts(d.get("updatedAt")) or ts(d.get("createdAt")) or ts(h.get("at")), "updated_by": "",
        })
        for l in d.get("log") or []:
            if l.get("text"):
                activity.append({"project_id": d["_id"], "task_id": None, "text": l["text"][:600], "by_label": l.get("by") or "",
                                 "as_admin": True, "internal": False, "on_behalf_of": None, "at": ts(l.get("at"))})
project_ids = {p["id"] for p in projects}

for restricted, pattern in ((False, "milestones/*.json"), (True, "mgmt/restricted/milestones/*.json")):
    for d in docs(pattern):
        if d.get("projectId") not in project_ids:
            continue
        milestones.append({
            "id": d["_id"], "project_id": d["projectId"], "name": d["name"], "description": d.get("description") or "",
            "deliverable": d.get("deliverable") or "", "owner_id": pid(d.get("ownerId")), "due": date(d.get("due")),
            "planned_start": date(d.get("start")), "work_start": date(d.get("workStart")),
            "active_from": date(d.get("activeFrom")), "status": d.get("status") or "not_started", "sort": d.get("sort") or 0,
            "restricted": restricted or bool(d.get("restricted")), "source": d.get("source") or "admin",
            "created_by_person": pid(d.get("createdByPerson")), "created_at": ts(d.get("createdAt")),
            "updated_at": ts(d.get("updatedAt")) or ts(d.get("createdAt")), "updated_by": d.get("updatedBy") or "",
        })
milestone_ids = {m["id"] for m in milestones}

for restricted, pattern in ((False, "tasks/*.json"), (True, "mgmt/restricted/tasks/*.json")):
    for d in docs(pattern):
        tid = d["_id"]
        tasks.append({
            "id": tid, "title": d["title"], "description": d.get("description") or "", "person_id": pid(d.get("personId")),
            "project_id": d.get("projectId") if d.get("projectId") in project_ids else None,
            "milestone_id": d.get("milestoneId") if d.get("milestoneId") in milestone_ids else None,
            "due": date(d.get("due")), "active_from": date(d.get("activeFrom")), "status": d.get("status") or "not_started",
            "status_at": ts(d.get("statusAt")), "priority": d.get("priority") or "normal",
            "blocked_reason": d.get("blockedReason") or "", "completed_at": ts(d.get("completedAt")),
            "completed_by": d.get("completedBy") or "", "restricted": restricted or bool(d.get("restricted")),
            "via_project": bool(d.get("viaProject")), "follow_up": d.get("followUp"), "removed": bool(d.get("removed")),
            "removed_at": ts(d.get("removedAt")), "removed_by": d.get("removedBy") or "", "source": d.get("source") or "admin",
            "created_by": pid(d.get("createdBy")) or pid(d.get("createdByPerson")), "on_behalf_of": pid(d.get("onBehalfOf")),
            "original_due": date(d.get("originalDue")), "revised_due": date(d.get("revisedDue")), "revised_by": d.get("revisedBy"),
            "needs_confirmation": bool(d.get("needsConfirmation")), "owner_role": d.get("ownerRole"),
            "component": d.get("component"), "source_ref": d.get("sourceRef"), "source_label": d.get("sourceLabel"),
            "source_flag": d.get("sourceFlag"), "rule": d.get("rule"), "created_at": ts(d.get("createdAt")),
            "updated_at": ts(d.get("updatedAt")) or ts(d.get("createdAt")), "updated_by": d.get("updatedBy") or "",
        })
        for n in d.get("notes") or []:
            if (n.get("text") or "").strip():
                notes.append({"task_id": tid, "project_id": None, "text": n["text"][:4000], "internal": bool(n.get("internal")),
                              "by_label": n.get("by") or "", "on_behalf_of": pid(n.get("onBehalfOf")), "at": ts(n.get("at"))})
        for l in d.get("log") or []:
            if l.get("text"):
                activity.append({"task_id": tid, "project_id": None, "text": l["text"][:600], "by_label": l.get("by") or "",
                                 "as_admin": bool(l.get("asAdmin")), "internal": bool(l.get("internal")),
                                 "on_behalf_of": pid(l.get("onBehalfOf")), "at": ts(l.get("at"))})

for pattern, key in (("mgmt/internal/notes/*.json", "task_id"), ("mgmt/projnotes/notes/*.json", "project_id")):
    for d in docs(pattern):
        for n in d.get("notes") or []:
            if (n.get("text") or "").strip():
                notes.append({"task_id": d["_id"] if key == "task_id" else None,
                              "project_id": d["_id"] if key == "project_id" else None, "text": n["text"][:4000],
                              "internal": True, "by_label": n.get("by") or "", "on_behalf_of": None, "at": ts(n.get("at"))})

settings = []
for key, path in (("eventref", "mgmt/eventref.json"), ("eventtypes", "mgmt/eventtypes.json")):
    full = os.path.join(DATA, path)
    if os.path.exists(full):
        settings.append({"key": key, "value": load(full)})

admins = [p["name"] for p in snapshot["people"] if p.get("admin")]


def block(table, rows, cols, conflict):
    if not rows:
        return f"-- {table}: nothing to import\n"
    data = json.dumps(rows, ensure_ascii=False)
    tag = "$cc$"
    assert tag not in data
    col_list = ", ".join(cols)
    sel = ", ".join(f"coalesce({c}, now())" if c in ("created_at", "updated_at", "at") else c for c in cols)
    return (f"insert into public.{table} ({col_list})\nselect {sel}\n"
            f"from jsonb_populate_recordset(null::public.{table}, {tag}{data}{tag}::jsonb)\n{conflict};\n")


def cols(rows):
    return list(rows[0].keys()) if rows else []


# Notes and activity have generated ids, so "already imported" is checked by their content.
dedupe_notes = ("where not exists (select 1 from public.cc_notes x where x.task_id is not distinct from r.task_id "
                "and x.project_id is not distinct from r.project_id and x.text = r.text and x.at = r.at)")
dedupe_activity = ("where not exists (select 1 from public.cc_activity x where x.task_id is not distinct from r.task_id "
                   "and x.project_id is not distinct from r.project_id and x.text = r.text and x.at = r.at)")


def block_dedupe(table, rows, where):
    if not rows:
        return f"-- {table}: nothing to import\n"
    data = json.dumps(rows, ensure_ascii=False)
    assert "$cc$" not in data
    c = cols(rows)
    sel = ", ".join(f"coalesce(r.{x}, now())" if x == "at" else f"r.{x}" for x in c)
    return (f"insert into public.{table} ({', '.join(c)})\nselect {sel}\n"
            f"from jsonb_populate_recordset(null::public.{table}, $cc${data}$cc$::jsonb) r\n{where};\n")


out = [
    "-- Command Centre data import (CONFIDENTIAL: includes restricted, management-only work). Do not commit or share.",
    f"-- {len(people)} people, {len(projects)} projects, {len(milestones)} milestones, {len(tasks)} tasks, "
    f"{len(notes)} notes, {len(activity)} history entries, {len(settings)} reference documents.",
    "-- Run once in Supabase -> SQL Editor, after the Command Centre migration. Safe to re-run.",
    f"-- Admins in the old Command Centre: {', '.join(admins) or 'none listed'} (plus approved admins). Admin access here",
    "-- comes from the calendar's admin role, and each person's sign-in email is set on the People page.",
    "",
    "begin;",
    block("cc_people", people, cols(people), "on conflict (id) do nothing"),
    block("cc_projects", projects, cols(projects), "on conflict (id) do nothing"),
    block("cc_milestones", milestones, cols(milestones), "on conflict (id) do nothing"),
    block("cc_tasks", tasks, cols(tasks), "on conflict (id) do nothing"),
    block_dedupe("cc_notes", notes, dedupe_notes),
    block_dedupe("cc_activity", activity, dedupe_activity),
    block("cc_settings", settings, ["key", "value"], "on conflict (key) do nothing"),
    "commit;",
    "",
    f"-- Check: should show {len(people)}, {len(projects)}, {len(milestones)}, {len(tasks)}",
    "select (select count(*) from public.cc_people) as people, (select count(*) from public.cc_projects) as projects,",
    "       (select count(*) from public.cc_milestones) as milestones, (select count(*) from public.cc_tasks) as tasks;",
]
sys.stdout.write("\n".join(out) + "\n")
