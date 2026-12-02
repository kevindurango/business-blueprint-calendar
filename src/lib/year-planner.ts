import { parseISO } from "date-fns";
import { seriesIdOf, type CalendarEvent } from "@/lib/events";

/** Shared Wall Planner layout rules, used by the on-screen year view (and so the PDF) and the Word export. */
export type ByDate = Record<string, CalendarEvent[]>;

/** Day columns per month row: weekday-aligned, Monday first. */
export const PLANNER_COLS = 37;
export const PLANNER_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const isoOf = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Monday-based column offset of the 1st of the month. */
export const monthOffset = (year: number, month: number) => (new Date(year, month, 1).getDay() + 6) % 7;

/** Does `date` carry an occurrence belonging to the same series as `e`? */
export const hasSeriesOn = (byDate: ByDate, e: CalendarEvent, date: string) =>
  (byDate[date] ?? []).some((other) => seriesIdOf(other) === seriesIdOf(e));

/** How many consecutive days of this event's series run from `day` inside the month row. */
export function runLength(e: CalendarEvent, byDate: ByDate, year: number, month: number, day: number, total: number) {
  let span = 1;
  while (day + span <= total && hasSeriesOn(byDate, e, isoOf(year, month, day + span))) span += 1;
  if (e.endDate) {
    const end = parseISO(e.endDate);
    const lastDay = end.getFullYear() === year && end.getMonth() === month ? end.getDate() : total;
    span = Math.max(span, lastDay - day + 1);
  }
  return Math.max(1, Math.min(span, total - day + 1));
}

/** True when a multi-day event's spanning label starts on this day. */
export function labelStartsOn(e: CalendarEvent, byDate: ByDate, year: number, month: number, day: number) {
  const multiDay =
    (!!e.endDate && e.endDate !== e.date) ||
    hasSeriesOn(byDate, e, isoOf(year, month, day - 1)) ||
    hasSeriesOn(byDate, e, isoOf(year, month, day + 1));
  return Boolean(e.short && multiDay && (day === 1 || !hasSeriesOn(byDate, e, isoOf(year, month, day - 1))));
}
