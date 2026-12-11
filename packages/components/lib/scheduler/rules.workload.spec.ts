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
 * 4,800 shifts. Real violations ride along: every tenth worker is double-booked
 * on day 10, every seventh turns a late into an early (8 h rest), the six-day
 * weeks run 48 h against a 40 h cap, and 20 shifts are unassigned, half of
 * them 12 h long.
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

/** Times `work` once cold, then as the best p95 of 3 passes, logging every pass to stderr (no-console allows only `error`). */
function measure(label: string, work: () => unknown, runs: number): number {
    const coldStart = performance.now();
    work();
    const cold = performance.now() - coldStart;
    const passes = [1, 2, 3].map(() => p95(work, runs));
    console.error(`[workload] ${label}: cold ${cold.toFixed(2)} ms, warm p95 per pass ${passes.map(ms => ms.toFixed(2)).join(' ms, ')} ms`);
    return Math.min(...passes);
}

const shiftOccurrences = (): Occurrence<Shift>[] => toOccurrences(roster(), shiftAdapter, MONTH, ZONE).occurrences;

describe('scheduler rules workload (T-21, §3.2)', () => {
    it('expands 2,000 items (300 recurring) over a month within 40 ms p95', () => {
        const events = calendar();
        const { occurrences } = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, MONTH, ZONE);
        expect(occurrences.length).toBeGreaterThan(3500);
        const best = measure(`toOccurrences 2,000 items / 1 month (${occurrences.length} occurrences)`, () => toOccurrences(events, SCHEDULER_EVENT_ADAPTER, MONTH, ZONE), 20);
        expect(best).toBeLessThan(40);
    });

    it('evaluates 6 built-in rules over ~5,000 occurrences and 200 keys, violations included, within 30 ms p95', () => {
        const occurrences = shiftOccurrences();
        const { violations } = evaluateRules(occurrences, ROSTER_RULES, OPTIONS);
        // The workload is real: every rule finds something to report.
        expect(occurrences.length).toBeGreaterThan(4800);
        expect(new Set(violations.map(v => v.ruleId)).size).toBe(ROSTER_RULES.length);
        const best = measure(`evaluateRules 6 rules / ${occurrences.length} occurrences (${violations.length} violations)`, () => evaluateRules(occurrences, ROSTER_RULES, OPTIONS), 20);
        expect(best).toBeLessThan(30);
    });

    it('previews one moved shift on the same state within 2 ms p95', () => {
        const occurrences = shiftOccurrences();
        const state = { occurrences, rules: ROSTER_RULES, options: OPTIONS };
        const moved = occurrences.find(o => o.key === 'w010-extra');
        if (!moved) throw new Error('the roster has no w010-extra');
        const day = 86_400_000;
        // w010's extra shift dragged onto the next day, w010's day off: the double booking goes away.
        const delta = { remove: [moved.key], add: [{ ...moved, start: moved.start + day, end: moved.end + day }] };
        const diff = previewChange(state, delta);
        expect(diff.removed.filter(v => v.key === 'w010').map(v => v.ruleId)).toContain('noDoubleBooking:worker');
        const best = measure('previewChange one moved shift', () => previewChange(state, delta), 200);
        expect(best).toBeLessThan(2);
    });

    it('reads a rolling 7-day window over ~5,000 occurrences and 200 keys within 30 ms p95', () => {
        const occurrences = shiftOccurrences();
        const rolling = defineRule<Shift>({ id: 'rolling-48h', groupBy: 'worker', measure: { total: 'minutes' }, window: { rolling: { days: 7 } }, levels: [{ above: 48 * 60, severity: 'error' }] });
        const { violations } = evaluateRules(occurrences, [rolling], OPTIONS);
        expect(violations.length).toBeGreaterThan(0);
        const best = measure(`rolling 7 days / ${occurrences.length} occurrences (${violations.length} violations)`, () => evaluateRules(occurrences, [rolling], OPTIONS), 20);
        expect(best).toBeLessThan(30);
    });

    it('finds free slots for 50 workers over a week, blocks included, within 20 ms p95', () => {
        const week: Interval = { start: Date.parse('2026-02-08T23:00:00+00:00'), end: Date.parse('2026-02-15T23:00:00+00:00') };
        const keys = Array.from({ length: 50 }, (...[, index]: [unknown, number]) => `w${String(index).padStart(3, '0')}`);
        const { occurrences } = toOccurrences(roster(), shiftAdapter, week, ZONE);
        const vacations: SchedulerMarking[] = keys.filter((...[, index]) => index % 9 === 0).map(key => ({ id: `vacation-${key}`, start: cet(11, 0), end: cet(13, 0), effect: 'block', dimension: 'worker', keys: [key] }));
        const run = (mode: 'all' | 'any') => findFreeSlots({ occurrences, dimension: 'worker', keys, duration: 60, range: week, zone: ZONE, markings: vacations, mode });
        expect(run('any').length).toBeGreaterThan(0);
        const best = Math.max(measure('findFreeSlots 50 keys / 1 week, all', () => run('all'), 40), measure('findFreeSlots 50 keys / 1 week, any', () => run('any'), 40));
        expect(best).toBeLessThan(20);
    });
});
