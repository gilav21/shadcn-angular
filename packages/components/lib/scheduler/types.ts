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

/** Thrown for a zone the platform's `Intl` does not know. */
export class TimeZoneError extends Error {
    constructor(readonly zone: string) {
        super(`Unknown time zone "${zone}" — Intl.supportedValuesOf("timeZone") lists the valid ones`);
        this.name = 'TimeZoneError';
    }
}
