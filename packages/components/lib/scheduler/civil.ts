/**
 * Epoch milliseconds of a wall-clock time read as UTC. `Date.UTC` maps years
 * 0-99 to 1900-1999; `setUTCFullYear` does not. Every civil date this library
 * turns into an instant goes through here. Internal: not re-exported by the
 * scheduler barrel.
 */
export function utcOf(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, millisecond = 0): number {
    // The fast path for the years `Date.UTC` reads as written; expansion calls this per candidate day.
    if (year >= 100) return Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, millisecond);
    return date.getTime();
}
