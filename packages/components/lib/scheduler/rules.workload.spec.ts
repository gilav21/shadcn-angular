import { describe, expect, it } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER } from './adapter';
import { findFreeSlots } from './free-slots';
import type { Interval, SchedulerMarking } from './markings';
import { toOccurrences } from './occurrences';
import type { Occurrence } from './occurrences';
import { evaluateRules, previewChange } from './rules';
import type { RulesOptions, SchedulerRule } from './rules';
import { defineRule, duration, maxMinutesPerPeriod, maxPerPeriod, minGap, noDoubleBooking, requireDimension } from './rules-builtin';
import { shiftAdapter } from './__fixtures__/adapters';
import type { Shift } from './__fixtures__/hospital-roster';
import type { SchedulerEvent } from './types';

const ZONE = 'Europe/Berlin';
/** Four CET weeks, Mon Feb 2 – Mon Mar 2 2026: no DST change inside. */
const MONTH: Interval = { start: Date.parse('2026-02-01T23:00:00+00:00'), end: Date.parse('2026-03-01T23:00:00+00:00') };
const WARDS = ['ward-a', 'ward-b', 'ward-c', 'ward-d'];
const KINDS = [[6, 14], [14, 22], [22, 30]] as const;

const pad = (value: number): string => String(value).padStart(2, '0');

/** A Berlin wall time in February 2026 (CET) as the roster stores it; day 29+ and hour 24+ roll over. */
function cet(day: number, hour: number): string {
    const wall = new Date(Date.UTC(2026, 1, day, hour));
    return `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}T${pad(wall.getUTCHours())}:00:00+01:00`;
}

/** One worker's month: their rota, plus the extra shifts that break the rules. */
function workerShifts(worker: number): Shift[] {
    const workerId = `w${String(worker).padStart(3, '0')}`;
    const wardId = WARDS[worker % WARDS.length];
    const [from, to] = KINDS[worker % KINDS.length];
    const shifts: Shift[] = [];
    for (let day = 2; day < 30; day++) {
        if ((day + worker) % 7 === 0) continue;
        shifts.push({ id: `${workerId}-${day}`, workerId, wardId, startsAt: cet(day, from), endsAt: cet(day, to), role: worker % 5 === 0 ? 'doctor' : 'nurse', breakMin: 30 });
    }
    if (worker % 10 === 0) shifts.push({ id: `${workerId}-extra`, workerId, wardId, startsAt: cet(10, from + 2), endsAt: cet(10, to + 2), role: 'nurse', breakMin: 30 });
    if (worker % 7 === 3 && from === 14) shifts.push({ id: `${workerId}-early`, workerId, wardId, startsAt: cet(12, 6), endsAt: cet(12, 12), role: 'nurse', breakMin: 0 });
    return shifts;
}

/**
 * 200 workers on three rotating shifts, six days in seven, over four weeks: about
 * 4,850 shifts. Real violations ride along: every tenth worker takes an extra
 * shift on day 10, a double booking for the 18 of them who work that day; the
 * late-shift workers numbered 3 mod 7 add an early on day 12, two hours before
 * their late; the six-day weeks run 48 h against a 40 h cap; and 20 shifts are
 * unassigned, half of them 12 h long.
 */
function roster(): Shift[] {
    const shifts = Array.from({ length: 200 }, (...[, worker]: [unknown, number]) => workerShifts(worker)).flat();
    for (let open = 0; open < 20; open++) {
        shifts.push({ id: `open-${open}`, workerId: null, wardId: WARDS[open % WARDS.length], startsAt: cet(3 + open, 8), endsAt: cet(3 + open, open % 2 === 0 ? 16 : 20), role: 'nurse', breakMin: 30 });
    }
    return shifts;
}

/** The six rules a ward roster runs with. */
const ROSTER_RULES: readonly SchedulerRule<Shift>[] = [
    noDoubleBooking({ dimension: 'worker', severity: 'error' }),
    minGap({ dimension: 'worker', minutes: 11 * 60 }),
    maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60 }),
    maxPerPeriod({ dimension: 'worker', period: 'day', measure: 'count', max: 1 }),
    duration({ min: 4 * 60, max: 10 * 60 }),
    requireDimension({ dimension: 'worker', severity: 'info' }),
];

const OPTIONS: RulesOptions<Shift> = { adapter: shiftAdapter, zone: ZONE, range: MONTH, weekStartsOn: 1, now: MONTH.start };

const RRULES = ['FREQ=DAILY', 'FREQ=WEEKLY;BYDAY=MO,WE,FR', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', 'FREQ=MONTHLY;BYDAY=1MO', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;COUNT=40'];

/** A shared team calendar: 1,700 one-off meetings and 300 series, some with EXDATEs. */
function calendar(): SchedulerEvent[] {
    const events: SchedulerEvent[] = [];
    for (let index = 0; index < 2000; index++) {
        const day = 2 + (index % 27);
        const hour = 8 + (index % 9);
        const recurring = index < 300;
        events.push({
            id: `e${index}`,
            title: recurring ? `Series ${index}` : `Meeting ${index}`,
            start: cet(day, hour),
            end: cet(day, hour + 1),
            timeZone: ZONE,
            calendarId: `team-${index % 40}`,
            rrule: recurring ? RRULES[index % RRULES.length] : undefined,
            exdates: recurring && index % 4 === 0 ? [cet(day + 7, hour)] : undefined,
        });
    }
    return events;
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

/**
 * Times the first call to `work` (cold) apart from the best p95 of 3 warm passes, logging
 * every pass to stderr (no-console allows only `error`). Returns the first call's result,
 * so the test checks the very output it timed.
 */
function measure<R>(label: (result: R) => string, work: () => R, runs: number): { result: R; best: number } {
    const coldStart = performance.now();
    const result = work();
    const cold = performance.now() - coldStart;
    const passes = [1, 2, 3].map(() => p95(work, runs));
    console.error(`[workload] ${label(result)}: cold ${cold.toFixed(2)} ms, warm p95 per pass ${passes.map(ms => ms.toFixed(2)).join(' ms, ')} ms`);
    return { result, best: Math.min(...passes) };
}

const shiftOccurrences = (): Occurrence<Shift>[] => toOccurrences(roster(), shiftAdapter, MONTH, ZONE).occurrences;

describe('scheduler rules workload (T-21, §3.2)', () => {
    it('expands 2,000 items (300 recurring) over a month within 40 ms p95', () => {
        const events = calendar();
        const { result, best } = measure(({ occurrences }) => `toOccurrences 2,000 items / 1 month (${occurrences.length} occurrences)`, () => toOccurrences(events, SCHEDULER_EVENT_ADAPTER, MONTH, ZONE), 20);
        // The series are expanded, not copied: the daily series e0 has one occurrence per day of its four weeks.
        expect(result.occurrences.length).toBeGreaterThan(3500);
        expect(result.occurrences.filter(o => o.id === 'e0')).toHaveLength(27);
        expect(best).toBeLessThan(40);
    });

    it('evaluates 6 built-in rules over ~5,000 occurrences and 200 keys, violations included, within 30 ms p95', () => {
        const occurrences = shiftOccurrences();
        const { result, best } = measure(({ violations }) => `evaluateRules 6 rules / ${occurrences.length} occurrences (${violations.length} violations)`, () => evaluateRules(occurrences, ROSTER_RULES, OPTIONS), 20);
        // The workload is real: every rule finds something to report.
        expect(occurrences.length).toBeGreaterThan(4800);
        expect(new Set(result.violations.map(v => v.ruleId)).size).toBe(ROSTER_RULES.length);
        // The range texts are kept between calls, so a warm pass reuses them. A fresh private-use locale tag
        // per call (English all the same) names every range anew, as the first evaluation after a load does.
        let call = 0;
        const fresh = measure(() => 'evaluateRules 6 rules, no range text kept', () => evaluateRules(occurrences, ROSTER_RULES, { ...OPTIONS, locale: `en-x-call${call++}` }), 20);
        expect(fresh.result.violations.map(v => v.message)).toEqual(result.violations.map(v => v.message));
        expect(Math.max(best, fresh.best)).toBeLessThan(30);
    });

    it('previews one moved shift on the same state within 2 ms p95', () => {
        const occurrences = shiftOccurrences();
        const state = { occurrences, rules: ROSTER_RULES, options: OPTIONS };
        const moved = occurrences.find(o => o.key === 'w010-extra');
        if (!moved) throw new Error('the roster has no w010-extra');
        const day = 86_400_000;
        // w010's extra shift dragged onto the next day, w010's day off: the double booking goes away.
        const delta = { remove: [moved.key], add: [{ ...moved, start: moved.start + day, end: moved.end + day }] };
        const { result, best } = measure(() => 'previewChange one moved shift', () => previewChange(state, delta), 200);
        expect(result.removed.filter(v => v.key === 'w010').map(v => v.ruleId)).toContain('noDoubleBooking:worker');
        expect(best).toBeLessThan(2);
    });

    it('reads a rolling 7-day window over ~5,000 occurrences and 200 keys within 30 ms p95', () => {
        const occurrences = shiftOccurrences();
        const rolling = defineRule<Shift>({ id: 'rolling-48h', groupBy: 'worker', measure: { total: 'minutes' }, window: { rolling: { days: 7 } }, levels: [{ above: 48 * 60, severity: 'error' }] });
        const { result, best } = measure(({ violations }) => `rolling 7 days / ${occurrences.length} occurrences (${violations.length} violations)`, () => evaluateRules(occurrences, [rolling], OPTIONS), 20);
        // The windows roll: w000's run over 48 h spans Wednesday to the Tuesday two weeks on, across two calendar weeks.
        const w000 = result.violations.find(v => v.key === 'w000');
        expect(w000?.range).toEqual({ start: Date.parse('2026-02-04T05:00:00Z'), end: Date.parse('2026-02-17T13:00:00Z') });
        expect(best).toBeLessThan(30);
    });

    it('finds free slots for 50 workers over a week, blocks included, within 20 ms p95', () => {
        const week: Interval = { start: Date.parse('2026-02-08T23:00:00+00:00'), end: Date.parse('2026-02-15T23:00:00+00:00') };
        // The early-shift workers (06–14), so all 50 share free evenings; every ninth is on vacation Feb 11–12.
        const keys = Array.from({ length: 50 }, (...[, index]: [unknown, number]) => `w${String(index * 3).padStart(3, '0')}`);
        const { occurrences } = toOccurrences(roster(), shiftAdapter, week, ZONE);
        const vacations: SchedulerMarking[] = keys.filter((...[, index]) => index % 9 === 0).map(key => ({ id: `vacation-${key}`, start: cet(11, 0), end: cet(13, 0), effect: 'block', dimension: 'worker', keys: [key] }));
        const vacation: Interval = { start: Date.parse(cet(11, 0)), end: Date.parse(cet(13, 0)) };
        const inVacation = (slot: Interval): boolean => slot.start < vacation.end && vacation.start < slot.end;
        const run = (mode: 'all' | 'any') => () => findFreeSlots({ occurrences, dimension: 'worker', keys, duration: 60, range: week, zone: ZONE, markings: vacations, mode });
        const all = measure(slots => `findFreeSlots 50 keys / 1 week, all (${slots.length} slots)`, run('all'), 40);
        const any = measure(slots => `findFreeSlots 50 keys / 1 week, any (${slots.length} slots)`, run('any'), 40);
        // All 50 are free together only outside the early shift and the vacation, and w000 is free in no vacation slot.
        const hour = 3_600_000;
        // The early shift (06–14 CET) of the CET day a slot starts on; a one-hour slot reaches no other day's early.
        const earlyOf = (slot: Interval): Interval => {
            const day = Math.floor((slot.start + hour) / (24 * hour)) * 24 * hour - hour;
            return { start: day + 6 * hour, end: day + 14 * hour };
        };
        const overlaps = (a: Interval, b: Interval): boolean => a.start < b.end && b.start < a.end;
        expect(all.result.length).toBeGreaterThan(0);
        expect(all.result.filter(slot => inVacation(slot) || overlaps(slot, earlyOf(slot)))).toEqual([]);
        expect(any.result.filter(slot => inVacation(slot) && slot.keys.includes('w000'))).toEqual([]);
        expect(any.result.some(slot => slot.keys.includes('w000'))).toBe(true);
        expect(Math.max(all.best, any.best)).toBeLessThan(20);
    });
});
