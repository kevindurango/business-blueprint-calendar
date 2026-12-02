import { audienceLabel, showInOf, teamKindOf } from "@/lib/calendar-views";
import type { CalendarEvent } from "@/lib/events";

export function CalendarAudienceTags({ event, compact = false }: { event: CalendarEvent; compact?: boolean }) {
  if (teamKindOf(event)) return null;
  return <span className="flex flex-wrap gap-1" aria-label="Shown in calendars">
    {showInOf(event).map((id) => <span key={id} title={audienceLabel(id)} className={`audience-tag audience-${id} ${compact ? "audience-compact" : ""}`}>{compact ? audienceLabel(id).slice(0, 1) : audienceLabel(id)}</span>)}
  </span>;
}