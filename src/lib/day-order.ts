// How events stack within one day, and the short city label shown on sales events in the year view.
import { seriesIdOf, type CalendarEvent } from "@/lib/events";
import { ruleFor } from "@/lib/event-rules";

/** Minutes after midnight of an event's start, from its time text ("10:00 – 11:30 (Sydney time)",
 *  "1:00pm AEST", "09:00"), else the default start for its type. Null when unknown or all day. */
export function startMinutes(e: CalendarEvent): number | null {
  const text = (e.time ?? "").trim();
  const m = text.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/i);
  if (m && !/^all\b/i.test(text)) {
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    const ap = m[3]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h <= 23 && min <= 59 && (m[2] !== undefined || ap)) return h * 60 + min;
  }
  if (/^all\b/i.test(text)) return null;
  const rule = ruleFor(e.category);
  if (rule?.start && !(rule.start === "09:00" && rule.end === "17:00")) {
    const [h, mm] = rule.start.split(":").map(Number);
    return h * 60 + mm;
  }
  return null;
}

const isMultiDay = (e: CalendarEvent) => !!e.endDate && e.endDate !== e.date;

/** Order within a day: events running over several days first (so their bands line up from day to day),
 *  then all-day events, then by start time (morning on top, afternoon below), then events with no time;
 *  team entries (leave, travel, birthdays) last. Ties keep their existing order. */
export function sortDay(
  list: CalendarEvent[],
  /** Also multi-day: events saved as separate days in a series (the day before or after has one too). */
  continues: (e: CalendarEvent) => boolean = () => false,
): CalendarEvent[] {
  const rank = (e: CalendarEvent): [number, number, string] => {
    if (e.teamKind) return [4, 0, ""];
    if (isMultiDay(e) || continues(e)) return [0, 0, `${isMultiDay(e) ? e.date : ""}|${seriesIdOf(e)}`];
    const mins = startMinutes(e);
    if (mins !== null) return [2, mins, ""];
    return /^all\b/i.test(e.time ?? "") ? [1, 0, ""] : [3, 0, ""];
  };
  return list
    .map((e, i) => ({ e, i, r: rank(e) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.r[2].localeCompare(b.r[2]) || a.i - b.i)
    .map((x) => x.e);
}

// ----- City labels for sales events (as on the printed Master Calendar: "Akl N", "Chch", "Online") -----

const CITY_CATEGORIES = new Set(["nzevents", "ausevents"]);
const CITY_SHORT: [RegExp, string][] = [
  [/^auckland\s+(north|n)\b/i, "Akl N"],
  [/^auckland\s+(central|city|c)\b/i, "Akl C"],
  [/^auckland\b/i, "Akl"],
  [/^christchurch\b/i, "Chch"],
  [/^hamilton\b/i, "Ham"],
  [/^tauranga\b/i, "Tau"],
  [/^rotorua\b/i, "Rot"],
  [/^napier\b/i, "Npe"],
  [/^new plymouth\b/i, "Npl"],
  [/^dunedin\b/i, "Dun"],
  [/^wellington\b/i, "Wlg"],
  [/^palmerston north\b/i, "PN"],
  [/^queenstown\b/i, "Qtn"],
  [/^nelson\b/i, "Nsn"],
  [/^parramatta\b/i, "Par"],
  [/^melbourne\b/i, "Mel"],
  [/^brisbane\b/i, "Bris"],
  [/^sydney\b/i, "Syd"],
  [/^adelaide\b/i, "Ade"],
  [/^perth\b/i, "Per"],
  [/^gold coast\b/i, "GC"],
  [/^canberra\b/i, "Cbr"],
  [/^hobart\b/i, "Hob"],
  [/^darwin\b/i, "Dar"],
];

/** The short city shown inside a sales event's cell, e.g. "Akl N", "Syd?" or "Online". */
export function cityLabel(e: CalendarEvent): string | null {
  if (!CITY_CATEGORIES.has(e.category)) return null;
  let city = (e.location ?? "").trim();
  if (!city) city = (e.title.split(/\s+[—-]\s+/)[1] ?? "").trim();
  if (!city) return null;
  const tbc = /\(?\b(tbc|tba|to be confirmed)\b\)?/i.test(city);
  city = city.replace(/\(?\b(tbc|tba|to be confirmed)\b\)?/gi, "").trim();
  for (const [re, short] of CITY_SHORT) if (re.test(city)) return short + (tbc ? "?" : "");
  if (/^online\b/i.test(city)) return "Online";
  return city.slice(0, 8) + (tbc ? "?" : "");
}
