import { format, parseISO } from "date-fns";
import { seriesIdOf, type CalendarEvent } from "./events";
import { teamKindOf } from "./calendar-views";
import type { ByDate } from "./year-planner";

export const teamFirstName = (event: CalendarEvent) =>
  (event.personName || event.title).trim().split(/\s+/)[0] || "Team";

export function teamAppearance(event: CalendarEvent): string {
  const kind = teamKindOf(event);
  if (kind === "birthday") return "team-birthday";
  if (kind === "travel") return "team-travel";
  if (event.leaveStatus === "pending") return "team-pending";
  if (event.leaveStatus === "declined") return "team-declined";
  return "team-approved";
}

export function teamDetailsHint(event: CalendarEvent): string {
  const kind = teamKindOf(event);
  const type = kind === "birthday" ? "Birthday" : kind === "travel" ? "Travel" : "Annual Leave";
  const start = format(parseISO(event.date), "d MMM yyyy");
  const end = event.endDate && event.endDate !== event.date ? ` – ${format(parseISO(event.endDate), "d MMM yyyy")}` : "";
  const status = kind === "leave" ? event.leaveStatus ?? "approved" : "No approval required";
  return `${event.personName || event.title} · ${type}\n${start}${end}\nStatus: ${status}`;
}

export type TeamWeekSegment = { event: CalendarEvent; start: number; span: number; lane: number; date: string };

/** Split at week boundaries and use stable lanes so a name never repeats within a bar. */
export function teamWeekSegments(dates: string[], byDate: ByDate): { segments: TeamWeekSegment[]; lanes: number } {
  const segments: TeamWeekSegment[] = [];
  const ends: number[] = [];
  for (const [start, date] of dates.entries()) {
    for (const event of byDate[date] ?? []) {
      const id = seriesIdOf(event);
      const previous = dates[start - 1];
      if (previous && (byDate[previous] ?? []).some((other) => seriesIdOf(other) === id)) continue;
      let span = 1;
      while (start + span < dates.length) {
        const next = dates[start + span];
        if (!next || !(byDate[next] ?? []).some((other) => seriesIdOf(other) === id)) break;
        span += 1;
      }
      let lane = ends.findIndex((end) => end <= start);
      if (lane < 0) lane = ends.length;
      ends[lane] = start + span;
      segments.push({ event, start, span, lane, date });
    }
  }
  return { segments, lanes: Math.max(1, ends.length) };
}