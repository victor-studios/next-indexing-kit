/** What a page may give as its last-modified value. */
export type LastModified = string | number | Date | null | undefined;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
/** A value may be this far ahead of the clock before it is treated as a mistake (time zones, clock drift). */
const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000;
/** A number below this is a Unix time in seconds (1.7e9 today), not milliseconds: 1e11 ms is March 1973. */
const FIRST_PLAUSIBLE_MS = 1e11;

function realDay(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * A `<lastmod>` value that is safe to publish, or undefined when there is no real one.
 *
 * - `"2026-03-09"` stays a date. `"2026-03-09T10:00:00Z"` stays a date and time.
 * - A `Date` or a number of milliseconds becomes an ISO date and time.
 * - Anything else is dropped: an empty value, text that is not a date, a day that does not exist
 *   (`2026-02-30`), zero, a negative number, a number that looks like Unix seconds rather than
 *   milliseconds (before 1973), and a moment more than a day in the future.
 *
 * It never falls back to "now". A sitemap that stamps every URL with the build time teaches search
 * engines to ignore its dates.
 */
export function realLastmod(value: LastModified, now: Date = new Date()): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const limit = now.getTime() + FUTURE_TOLERANCE_MS;

  if (typeof value === "string") {
    const text = value.trim();
    const day = DATE_ONLY.exec(text);
    if (day) {
      if (!realDay(Number(day[1]), Number(day[2]), Number(day[3]))) return undefined;
      return Date.parse(`${text}T00:00:00Z`) > limit ? undefined : text;
    }
    const moment = DATE_TIME.exec(text);
    if (!moment || !realDay(Number(moment[1]), Number(moment[2]), Number(moment[3]))) return undefined;
    const time = Date.parse(text);
    return Number.isNaN(time) || time > limit ? undefined : text;
  }

  const time = value instanceof Date ? value.getTime() : value;
  if (typeof time !== "number" || !Number.isFinite(time) || time < FIRST_PLAUSIBLE_MS || time > limit) return undefined;
  return new Date(time).toISOString();
}

/** The latest real value in the list, if there is one. Dates and date-times are compared as moments. */
export function latestLastmod(values: LastModified[], now: Date = new Date()): string | undefined {
  let best: string | undefined;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    const real = realLastmod(value, now);
    if (!real) continue;
    const time = Date.parse(DATE_ONLY.test(real) ? `${real}T00:00:00Z` : real);
    if (time > bestTime) {
      best = real;
      bestTime = time;
    }
  }
  return best;
}
