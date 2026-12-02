import { categoryById, groupOf, type CalendarEvent } from "@/lib/events";

/** Channels remain in the existing structured description for saved-event compatibility. */
export function marketingPlatforms(event: CalendarEvent): string[] {
  const category = categoryById[event.category];
  if (!category || groupOf(category) !== "marketing") return [];
  const line = event.description.split("\n").find((value) => /^platforms:/i.test(value.trim()));
  return line ? line.slice(line.indexOf(":") + 1).split(",").map((value) => value.trim()).filter(Boolean) : [];
}

export function eventBadgeLabel(event: CalendarEvent): string {
  const platforms = marketingPlatforms(event);
  return [event.title, platforms.join(", ")].filter(Boolean).join(" · ");
}

export function eventTimeLabel(event: CalendarEvent): string {
  return [event.time, marketingPlatforms(event).join(", ")].filter(Boolean).join(" · ");
}

/** Marketing links point at Drive copy/assets, so the detail button reads accordingly. */
export function eventActionLabel(event: CalendarEvent): string {
  const category = categoryById[event.category];
  if (category && groupOf(category) === "marketing") return "📄 View Copy / Drive Folder";
  return event.actionLabel ?? "Open link";
}

export function eventPreviewLabel(event: CalendarEvent): string {
  const platforms = marketingPlatforms(event);
  const location = platforms.includes(event.location) ? "" : event.location;
  return [eventTimeLabel(event), location].filter(Boolean).join(" · ");
}