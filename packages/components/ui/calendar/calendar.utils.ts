/** Date arithmetic and `Intl` helpers shared by the calendar and the date pickers. */

/** First column of a week as a `Date.getDay()` index. */
export type CalendarWeekStart = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** The years the year select offers, both ends included. */
export interface CalendarYearRange {
  from: number;
  to: number;
}

/** How far the year select reaches from a bound it was not given. */
const YEAR_SPAN = 100;

/**
 * The years to offer when no explicit range is given: from `min` to `max`. A
 * missing end is {@link YEAR_SPAN} years from the other one and never leaves
 * the current year out; with neither, the last hundred years.
 */
export function yearRangeFor(min: Date | null, max: Date | null, currentYear: number): CalendarYearRange {
  const first = min?.getFullYear();
  const last = max?.getFullYear();
  return {
    from: first ?? Math.min(currentYear, (last ?? currentYear) - YEAR_SPAN),
    to: last ?? Math.max(currentYear, first === undefined ? currentYear : first + YEAR_SPAN),
  };
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

/** The time of day of `date` as `HH:mm`; an invalid date has none (`''`). */
export function timeOfDay(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * A copy of `day` at `time` (`H:mm` or `HH:mm`); an empty, unreadable or out-of-range time
 * (`24:00`, `12:60`) gives the start of the day, so the result is always on `day`.
 */
export function atTime(day: Date, time: string): Date {
  const [, hours, minutes] = /^(\d{1,2}):(\d{2})/.exec(time) ?? [];
  const valid = Number(hours) < 24 && Number(minutes) < 60;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), valid ? Number(hours) : 0, valid ? Number(minutes) : 0);
}

/**
 * `range` with its ends in day order, as a new object. A range with an end missing is
 * as given. Every reader of a range a form or a binding wrote goes through this once, so
 * a range stored end-before-start looks the same everywhere.
 */
export function orderRange<T extends { start: Date | null; end: Date | null }>(range: T): T {
  const { start, end } = range;
  if (start && end && startOfDay(end) < startOfDay(start)) return { ...range, start: end, end: start };
  return { ...range };
}

/** `date` moved into the `min`…`max` days; the same instance when it is already inside. */
export function clampDay(date: Date, min: Date | null, max: Date | null): Date {
  if (min && startOfDay(date) < min) return min;
  if (max && startOfDay(date) > max) return max;
  return date;
}

/** `date` moved into the years of `range`: to its first January or its last December. */
export function clampYear(date: Date, range: CalendarYearRange | undefined): Date {
  if (range && date.getFullYear() < range.from) return new Date(range.from, 0, 1);
  if (range && date.getFullYear() > range.to) return new Date(range.to, 11, 1);
  return date;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Same day of another month, or that month's last day when it is shorter. */
function addMonths(date: Date, months: number): Date {
  const lastDay = new Date(date.getFullYear(), date.getMonth() + months + 1, 0);
  return new Date(lastDay.getFullYear(), lastDay.getMonth(), Math.min(date.getDate(), lastDay.getDate()));
}

export interface GridKeyContext {
  /** `1` when the next day is to the right, `-1` in a right-to-left grid. */
  readonly inlineStep: 1 | -1;
  readonly weekStartsOn: CalendarWeekStart;
}

/**
 * The day a key moves to from `day`, following the WAI-ARIA date picker grid
 * pattern, or `null` for a key the grid does not handle.
 */
export function dayForKey(day: Date, key: string, shiftKey: boolean, context: GridKeyContext): Date | null {
  const intoWeek = (day.getDay() - context.weekStartsOn + 7) % 7;
  const months = shiftKey ? 12 : 1;
  switch (key) {
    case 'ArrowRight': return addDays(day, context.inlineStep);
    case 'ArrowLeft': return addDays(day, -context.inlineStep);
    case 'ArrowUp': return addDays(day, -7);
    case 'ArrowDown': return addDays(day, 7);
    case 'Home': return addDays(day, -intoWeek);
    case 'End': return addDays(day, 6 - intoWeek);
    case 'PageUp': return addMonths(day, -months);
    case 'PageDown': return addMonths(day, months);
    default: return null;
  }
}

/** `id` as a tag dates can be formatted in, or `undefined`: it may be `he_IL`, `''` or a made-up name. */
function supportedTag(id: string): string | undefined {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(id.replaceAll('_', '-'))[0];
  } catch {
    // Thrown for a string that is not a language tag at all.
    return undefined;
  }
}

/**
 * The tag to format dates in: `locale`, else the app's `UI_LOCALE_ID`, else
 * English. It is pinned to the Gregorian calendar the grid shows, which `th`
 * or `fa` would otherwise not use, unless `locale` itself names a calendar
 * (`-u-ca-…`).
 */
export function dateLocale(locale: string | undefined, appLocale: string): string {
  const explicit = locale ? supportedTag(locale) : undefined;
  if (explicit && new Intl.Locale(explicit).calendar) return explicit;
  return new Intl.Locale(explicit ?? supportedTag(appLocale) ?? 'en', { calendar: 'gregory' }).toString();
}
