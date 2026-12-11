/**
 * T-34: what the built-in presets report on the three fixtures, reduced to
 * what a refactor must keep: rule, key, value, bound, unit, severity,
 * actions, level label, items, range, message and rule label. `preset-report.snapshot.ts`
 * holds the report the presets gave before they became `defineRule` presets.
 * Every space in a message is a plain one: date ranges come with thin spaces
 * in Node and plain ones in Chromium, and the snapshot is read in both.
 */
import type { SchedulerAdapter } from '../adapter';
import type { Interval } from '../markings';
import { toOccurrences } from '../occurrences';
import { evaluateRules } from '../rules';
import type { SchedulerRule } from '../rules';
import { concurrency, coverage, duration, maxMinutesPerPeriod, maxPerPeriod, minGap, noDoubleBooking, overlapRules } from '../rules-builtin';
import { apptAdapter, lectureAdapter, shiftAdapter } from './adapters';
import { CLINIC_APPOINTMENTS, CLINIC_ZONE, jerusalem } from './clinic-appointments';
import type { Appt } from './clinic-appointments';
import { ROSTER_SHIFTS, ROSTER_ZONE, WARDS } from './hospital-roster';
import type { Shift } from './hospital-roster';
import { GROUP_SIZE, ROOM_SEATS, TIMETABLE_LECTURES, TIMETABLE_ZONE } from './university-timetable';
import type { Lecture } from './university-timetable';

/** One violation as T-34 compares it. */
export type PresetLine = [string, string | null, number | null, number | null, string | null, string, string[], string | null, string[], number | null, number | null, string, string | null];

function report<T>(items: readonly T[], rules: readonly SchedulerRule<T>[], adapter: SchedulerAdapter<T>, zone: string, range: Interval, keys?: (dimension: string) => readonly string[]): PresetLine[] {
    const { occurrences } = toOccurrences(items, adapter, range, zone);
    return evaluateRules(occurrences, rules, { adapter, zone, range, weekStartsOn: 1, keys }).violations.map(v => [
        v.ruleId, v.key ?? null, v.value ?? null, v.bound ?? null, v.unit ?? null, v.severity, [...v.actions], v.level?.label ?? null,
        [...v.occurrenceKeys], v.range?.start ?? null, v.range?.end ?? null, v.message.replaceAll(/\s/g, ' '), v.ruleLabel ?? null,
    ]);
}

const ROSTER_RANGE = { start: Date.parse('2026-03-15T23:00:00Z'), end: Date.parse('2026-03-29T00:00:00Z') };
const TIMETABLE_RANGE = { start: Date.parse('2026-03-01T23:00:00Z'), end: Date.parse('2026-03-15T23:00:00Z') };
const CLINIC_RANGE = { start: jerusalem(6, 0), end: jerusalem(13, 0) };

/** Night (22–06) needs two on a ward, the day one, read in the roster's zone. */
const nightOrDay = (...[, at]: [string, number]): number => {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: ROSTER_ZONE }).format(at));
    return hour >= 22 || hour < 6 ? 2 : 1;
};

export function rosterRules(): SchedulerRule<Shift>[] {
    return [
        noDoubleBooking<Shift>({ dimension: 'worker', severity: 'error' }),
        minGap<Shift>({ dimension: 'worker', minutes: 11 * 60 }),
        minGap<Shift>({ id: 'rest-by-ward', label: 'Rest', severity: 'info', dimension: 'worker', minutes: (previous, next) => (previous.wardId === next.wardId ? 11 * 60 : 12 * 60) }),
        minGap<Shift>({ id: 'rest-levels', dimension: 'worker', levels: [{ below: 9 * 60, severity: 'error', label: 'critical' }, { below: 11 * 60, severity: 'warning', label: 'short' }], combine: 'all' }),
        maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 40 * 60, severity: 'error', label: 'Weekly hours' }),
        maxMinutesPerPeriod<Shift>({ id: 'week-levels', dimension: 'worker', period: 'week', levels: [{ atLeast: 38 * 60, severity: 'warning', label: 'near' }, { above: 45 * 60, severity: 'error', label: 'over' }] }),
        maxPerPeriod<Shift>({ dimension: 'worker', period: 'day', measure: 'count', max: 1 }),
        coverage<Shift>({ dimension: 'ward', min: nightOrDay, label: 'Staffing' }),
        duration<Shift>({ min: 5 * 60, max: 8 * 60 }),
    ];
}

export function timetableRules(): SchedulerRule<Lecture>[] {
    return [
        concurrency<Lecture>({ dimension: 'room', weight: lecture => GROUP_SIZE[lecture.groupId], levels: [{ atLeast: room => ROOM_SEATS[room] + 1, severity: 'error' }] }),
        concurrency<Lecture>({ id: 'busy-teachers', dimension: 'teacher', levels: [{ atLeast: 2, severity: 'warning', label: 'shared' }, { atLeast: 3, severity: 'error', label: 'crowded' }], combine: 'all' }),
        noDoubleBooking<Lecture>({ dimension: 'teacher' }),
        maxPerPeriod<Lecture>({ dimension: 'group', period: 'day', measure: 'count', max: 1, severity: 'info', label: 'One exam a day' }),
    ];
}

export function clinicRules(): SchedulerRule<Appt>[] {
    return [
        ...overlapRules<Appt>({ doctor: { markAt: 2, blockAt: 3 } }),
        duration<Appt>({ levels: [{ below: 20, severity: 'info', label: 'short' }, { above: 40, severity: 'warning', label: 'long' }] }),
        maxPerPeriod<Appt>({ dimension: 'doctor', period: 'day', measure: 'count', levels: [{ atLeast: 3, severity: 'warning' }] }),
        coverage<Appt>({ dimension: 'doctor', min: 1 }),
    ];
}

/** The report of every preset case, by fixture. */
export function presetReport(): Record<string, PresetLine[]> {
    return {
        roster: report(ROSTER_SHIFTS, rosterRules(), shiftAdapter, ROSTER_ZONE, ROSTER_RANGE, dimension => (dimension === 'ward' ? WARDS : [])),
        timetable: report(TIMETABLE_LECTURES, timetableRules(), lectureAdapter, TIMETABLE_ZONE, TIMETABLE_RANGE),
        clinic: report(CLINIC_APPOINTMENTS, clinicRules(), apptAdapter, CLINIC_ZONE, CLINIC_RANGE),
    };
}
