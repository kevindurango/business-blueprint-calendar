---
brand: business-blueprint
type: guide
status: draft
owner: Kevin
updated: 2026-12-02
---

# Command Centre

The Command Centre (projects, milestones, team worklists) lives at `/command` in the calendar app and uses the
calendar's Supabase database. It's a rebuild of Monica's Claude artifact (version 13); the original's behaviour is
described in `business-blueprint-command-centre/docs/REBUILD-SPEC.md`.

## Setting it up on a Supabase project

1. **Tables and access rules:** run `db/migrations/20261202_01_command_centre.sql` in Supabase → SQL Editor.
   (New projects get it automatically from `scripts/setup-database.sh`.)
2. **Existing data (optional):** generate the import from a Command Centre export and run it in the SQL Editor:
   ```bash
   python3 scripts/command-centre-import.py <export>/data > command-centre-import.sql
   ```
   The output includes restricted, management-only work. Never commit or share it. It's safe to re-run.
3. **Admins** are the calendar's admins (`user_roles.role = 'admin'`).
4. **Everyone else:** an admin opens Command Centre → **Team list** and sets each person's sign-in email. When that
   person signs in to the calendar with that email (confirmed), they get their worklist.

## Who can see and change what

| | Admin | Team member (email on the team list) | Anyone else |
|---|---|---|---|
| See | Everything, including restricted projects, internal notes, Future work | Their own work, the team's standard work, standard projects | Nothing |
| Change | Everything | Status, blocked reason and notes on their own tasks; tasks they add; today's focus | Nothing |

This is enforced by the database (row-level security and checked `cc_*` functions), not just the page.

## Differences from the Claude artifact

- **Sign-in:** people are linked by email on the Team list instead of the "pick your name, Monica approves" flow
  (which existed only because Claude accounts had no email). The Sign-ins tab is replaced by **Team list**, which can
  also add people and change roles. Admin rights come from the calendar's admin role.
- **Team members update tasks directly** (checked by the database) instead of through a private overlay that was merged
  in when the page loaded. Team members can edit or remove tasks they added at any time.
- **Restricted** is a flag on each project, milestone and task instead of separate storage.
- **Fixed quirks:** dates use Manila time throughout (work done before 8am Manila counts on the right day); "today"
  rolls over at midnight; "Done (14 days)" and "Done recently" really are the last 14 days; a chosen focus skips done
  and scheduled tasks; team members' notes and added tasks are recorded in the history.
- **Project Hub milestone starts** are kept as "planned start" and shown on the milestone, but don't schedule work,
  exactly as before. Copy one into **Work starts** to schedule that milestone's tasks.
- **Not yet rebuilt:** Events & workflows (stage 2, linking projects to calendar events) and the meeting inbox.
