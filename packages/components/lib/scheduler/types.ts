/**
 * Shared types and errors of the scheduler time library. Pure TypeScript: no
 * Angular, no DOM, so every module here runs unchanged on a Node server.
 */

/** Day of week, JavaScript numbering: 0 = Sunday … 6 = Saturday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** An instant: epoch milliseconds, a `Date`, or an ISO 8601 string with `Z` or an offset. */
export type InstantInput = number | string | Date;

/** Wall-clock fields of an instant in one zone. `month` is 1-12. */
export interface ZonedParts {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
    millisecond: number;
}

/** A wall-clock time to resolve in a zone; the time-of-day fields default to 0. */
export type WallTimeInput = Pick<ZonedParts, 'year' | 'month' | 'day'>
    & Partial<Pick<ZonedParts, 'hour' | 'minute' | 'second' | 'millisecond'>>;

/** ISO 8601 week-numbering year and week (1-53). */
export interface IsoWeek {
    year: number;
    week: number;
}

/**
 * Resolves the UTC offset of a zone at an instant. The default implementation
 * uses `Intl.DateTimeFormat`; a Temporal-backed provider can replace it
 * without touching any caller.
 */
export interface ZoneOffsetProvider {
    /**
     * Offset in milliseconds to ADD to UTC to get the zone's wall clock.
     * Milliseconds, not minutes, so historical offsets with seconds (local mean
     * time) stay exact; the public `zoneOffset` reports whole minutes.
     */
    offsetAt(epochMs: number, zone: string): number;
}

/**
 * Thrown for a zone the platform's `Intl` does not know.
 *
 * @example
 * try { zonedParts(Date.now(), 'Europe/Jeruslem'); } catch (error) { if (error instanceof TimeZoneError) console.warn(error.zone); }
 */
export class TimeZoneError extends Error {
    constructor(readonly zone: string) {
        super(`Unknown time zone "${zone}" — Intl.supportedValuesOf("timeZone") lists the valid ones`);
        this.name = 'TimeZoneError';
    }
}

/** Recurrence frequencies the library expands (RFC 5545 §3.3.10). */
export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/** One `BYDAY` entry: a weekday, with an ordinal (`2TU` → 2, `-1FR` → -1) when given. */
export interface ByDay {
    weekday: Weekday;
    ordinal?: number;
}

/**
 * The `UNTIL` bound, in the form the rule wrote it: a DATE (inclusive of that
 * whole day), a UTC DATE-TIME (`…Z`), or a local DATE-TIME read in the
 * series' zone.
 */
export type RRuleUntil =
    | { kind: 'date'; year: number; month: number; day: number }
    | { kind: 'utc'; epoch: number }
    | { kind: 'local'; year: number; month: number; day: number; hour: number; minute: number; second: number };

/**
 * A parsed RFC 5545 RRULE. Only the parts the rule wrote are present, so
 * `parseRRule(formatRRule(rule))` deep-equals `rule`.
 */
export interface RRule {
    freq: Frequency;
    interval?: number;
    count?: number;
    until?: RRuleUntil;
    byDay?: ByDay[];
    byMonthDay?: number[];
    byMonth?: number[];
    bySetPos?: number[];
    /** Week start for `WEEKLY` periods; RFC default Monday. */
    wkst?: Weekday;
}

/** Why a rule was rejected. */
export type RRuleErrorReason = 'invalid' | 'unsupported' | 'missing';

/** The RRULE parts the library supports, in the order `formatRRule` writes them. */
export const SUPPORTED_RRULE_PARTS = ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS', 'WKST'] as const;

/**
 * Thrown for a malformed or unsupported RRULE; `part` names the offending part.
 *
 * @example
 * try { parseRRule('FREQ=DAILY;BYHOUR=9'); } catch (error) { if (error instanceof RRuleError) console.warn(error.part, error.reason); } // 'BYHOUR' 'unsupported'
 */
export class RRuleError extends Error {
    constructor(readonly part: string, readonly reason: RRuleErrorReason, detail: string) {
        super(reason === 'unsupported'
            ? `${part} is not supported; supported parts: ${SUPPORTED_RRULE_PARTS.join(', ')}`
            : `${part}: ${detail}`);
        this.name = 'RRuleError';
    }
}

/**
 * What the recurrence engine reads from a series: neutral data, never the
 * developer's own type (the model spec's adapter produces it).
 *
 * Timed series keep their wall-clock time in `timeZone`. An all-day series
 * (`allDay: true`) is zone-less: `start`/`end` are UTC midnights of its dates
 * and it is expanded in UTC, so it never shifts between zones.
 */
export interface RecurrenceSource {
    /** Identifies the series; overrides point back at it. */
    seriesId: string;
    /** First occurrence (DTSTART), epoch ms. */
    start: number;
    /** End of the first occurrence, epoch ms, exclusive. Every occurrence keeps `end - start`. */
    end: number;
    allDay: boolean;
    /** IANA zone the wall-clock rule is evaluated in (ignored when `allDay`). */
    timeZone: string;
    /** RFC 5545 RRULE value, without the `RRULE:` prefix. */
    rrule?: string;
    /** Original starts removed from the series (EXDATE), epoch ms. */
    exdates?: number[];
    /** Extra starts added to the series (RDATE), epoch ms. */
    rdates?: number[];
}

/** A moved or edited single occurrence (RECURRENCE-ID). */
export interface RecurrenceOverride {
    seriesId: string;
    /** The original start of the occurrence it replaces, epoch ms. */
    recurrenceId: number;
    start: number;
    end: number;
    /** The caller's own object, handed back on the occurrence. */
    ref: unknown;
}

/** One expanded occurrence. */
export interface ExpandedOccurrence {
    seriesId: string;
    /** Start the rule generated (the override's `recurrenceId` when overridden). */
    originalStart: number;
    start: number;
    end: number;
    /** The override's `ref`, when an override replaced this occurrence. */
    override?: unknown;
}

/** A half-open time range `[start, end)`, epoch ms. */
export interface TimeWindow {
    start: number;
    end: number;
}

/** Result of `expandRecurrence`. */
export interface ExpansionResult {
    /** Occurrences overlapping the window, sorted by start, then series. */
    occurrences: ExpandedOccurrence[];
    /** True when a cap stopped the expansion: the list is incomplete. */
    truncated: boolean;
}
