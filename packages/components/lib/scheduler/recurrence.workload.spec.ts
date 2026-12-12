import { describe, expect, it } from 'vitest';
import { expandRecurrence } from './recurrence';
import type { RecurrenceOverride, RecurrenceSource } from './types';
import { fromZoned } from './zoned';

const ZONES = ['America/New_York', 'Europe/London', 'Asia/Jerusalem', 'Australia/Sydney', 'Asia/Tokyo'];

/** The rule shapes a calendar holds, from a daily standup to a yearly holiday. */
const RULES = [
    'FREQ=DAILY',
    'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
    'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH',
    'FREQ=MONTHLY;BYDAY=2MO',
    'FREQ=MONTHLY;BYMONTHDAY=-1',
    'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
    'FREQ=YEARLY;BYMONTH=3;BYDAY=-1FR',
    'FREQ=DAILY;COUNT=400',
    'FREQ=WEEKLY;BYDAY=WE;UNTIL=20280101T000000Z',
    'FREQ=YEARLY',
];

/**
 * 500 series as a busy shared calendar has them: started over the last three
 * years in five zones, one hour long, some with EXDATEs and a moved occurrence.
 */
function calendar(): { sources: RecurrenceSource[]; overrides: RecurrenceOverride[] } {
    const sources: RecurrenceSource[] = [];
    const overrides: RecurrenceOverride[] = [];
    for (let index = 0; index < 500; index++) {
        const timeZone = ZONES[index % ZONES.length];
        const start = fromZoned({ year: 2024 + (index % 3), month: 1 + (index % 12), day: 1 + (index % 28), hour: 8 + (index % 10), minute: (index % 4) * 15, second: 0 }, timeZone);
        const seriesId = `s${index}`;
        const exdates = index % 4 === 0 ? [start + 7 * 86_400_000, start + 14 * 86_400_000] : undefined;
        sources.push({ seriesId, start, end: start + 3_600_000, allDay: false, timeZone, rrule: RULES[index % RULES.length], exdates });
        if (index % 10 === 0) overrides.push({ seriesId, recurrenceId: start, start: start + 3_600_000, end: start + 7_200_000, ref: seriesId });
    }
    return { sources, overrides };
}

/** The 95th-percentile duration, in milliseconds, of `runs` calls to `work`. */
function p95(work: () => unknown, runs: number): number {
    const times: number[] = [];
    for (let run = 0; run < runs; run++) {
        const started = performance.now();
        work();
        times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    return times[Math.ceil(runs * 0.95) - 1];
}

describe('expandRecurrence workload', () => {
    // §2.3: 500 recurring series over a month, < 30 ms p95, as the best of 3 passes with every pass logged.
    it('expands 500 recurring series over a month within 30 ms p95', () => {
        const { sources, overrides } = calendar();
        const month = { start: Date.UTC(2026, 10, 1), end: Date.UTC(2026, 11, 1) };
        // The first call fills the per-zone offset cache, as a first render would: timed apart from the warm passes.
        const coldStart = performance.now();
        const { occurrences, truncated } = expandRecurrence(sources, overrides, month);
        const cold = performance.now() - coldStart;
        // The workload is real: thousands of occurrences, none dropped by the cap.
        expect(truncated).toBe(false);
        expect(occurrences.length).toBeGreaterThan(3000);

        const passes = [1, 2, 3].map(() => p95(() => expandRecurrence(sources, overrides, month), 40));
        // stderr, which the reporter always shows (no-console allows only `error`).
        const logged = passes.map(ms => ms.toFixed(2)).join(' ms, ');
        console.error(`[workload] expandRecurrence 500 series / 1 month (${occurrences.length} occurrences): cold ${cold.toFixed(2)} ms, warm p95 per pass ${logged} ms`);
        expect(Math.min(...passes)).toBeLessThan(30);
    });
});
