// Dates for the Command Centre. The business runs on Manila time; due dates are plain YYYY-MM-DD.

export const TZ = "Asia/Manila";

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });

/** Today's date in Manila (YYYY-MM-DD). Recomputed on each call, so a page left open rolls over at midnight. */
export const today = () => dayFmt.format(new Date());

/** The Manila calendar date of a timestamp (so work done at 7am Manila counts on that day, not the UTC day before). */
export const manilaDate = (iso: string | null | undefined) =>
  iso ? dayFmt.format(new Date(iso)) : null;

const toUtc = (d: string) => Date.parse(d.slice(0, 10) + "T00:00:00Z");

/** Whole days from today to `d` (negative = past). Timestamps are converted to their Manila date first. */
export function dayDiff(d: string | null | undefined, now = today()): number | null {
  if (!d) return null;
  const date = d.length > 10 ? manilaDate(d)! : d;
  return Math.round((toUtc(date) - toUtc(now)) / 864e5);
}

export function addDays(d: string, n: number): string {
  return new Date(toUtc(d) + n * 864e5).toISOString().slice(0, 10);
}

/** e.g. "Wed 2 Dec" (no year). */
export const fmtDate = (d: string | null | undefined) =>
  d
    ? new Date(toUtc(d.length > 10 ? manilaDate(d)! : d)).toLocaleDateString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      })
    : "";

/** e.g. "Wed 2 Dec 2026". */
export const fmtDateYear = (d: string | null | undefined) =>
  d ? `${fmtDate(d)} ${(d.length > 10 ? manilaDate(d)! : d).slice(0, 4)}` : "";

/** e.g. "2 Dec, 1:05 pm" in Manila time. */
export const fmtTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-AU", {
        timeZone: TZ,
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

export const isMonday = (d = today()) => new Date(toUtc(d)).getUTCDay() === 1;

export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export const isWeekend = (d: string) => {
  const day = new Date(toUtc(d)).getUTCDay();
  return day === 0 || day === 6;
};

/** Work is only scheduled Monday to Friday: a Saturday or Sunday moves back to the Friday before. */
export function toWeekday(d: string): string {
  const day = new Date(toUtc(d)).getUTCDay();
  return day === 6 ? addDays(d, -1) : day === 0 ? addDays(d, -2) : d;
}
