<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep channel-aware badge and time formatting in `src/lib/event-presentation.ts`, reading the existing structured description, so month, agenda, and detail views stay consistent without changing storage.
- Store marketing release dates and single release times in the existing event date/time fields so creation and editing remain compatible with saved calendar events.
- Word export lives in src/lib/export-docx.ts and builds from the same filtered day map as the screen; why: it mirrors the PDF without screenshotting.
- Calendar audience filtering lives in `src/lib/calendar-views.ts` and consumes shared event records; why: switching calendars must never copy events.
- Team writes and leave decisions use authenticated server functions backed by transactional, caller-checked database functions; why: ownership, approval and notification rules must not depend on browser controls.
- Team email eligibility is centralized in the database's `is_verified_team_email` and consumed by `is_team_member`; why: confirmed-domain authorization and its live SQL tests must evaluate the same rule independently of administrator roles.
- Master absence markers use a separate day map from colored events; why: leave and travel must not become colored planner bands.
- Team display formatting and week segmentation live in `src/lib/team-presentation.ts`, with a dedicated Team month grid; why: continuous row-bounded bars must not change ordinary calendar layouts or stored events.
- Calendar color inventories live in `src/lib/calendar-colors.ts` and count accessible event-day stripes before color filtering; why: view/year-specific filters remain available when their colors are switched off.
