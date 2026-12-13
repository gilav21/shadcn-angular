import { describe, expect, it } from 'vitest';
import type { SchedulerAdapter } from './adapter';
import { apptAdapter, bookingAdapter, lectureAdapter, shiftAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS, CLINIC_ZONE, jerusalem } from './__fixtures__/clinic-appointments';
import type { Appt } from './__fixtures__/clinic-appointments';
import { CONTRACTS, ROSTER_SHIFTS, ROSTER_ZONE, WORKERS, berlin } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import { PLANT_BOOKINGS, PLANT_ZONE, THEATRE_BOOKINGS, plantTime } from './__fixtures__/plant-and-theatre';
import type { Booking } from './__fixtures__/plant-and-theatre';
import { TIMETABLE_LECTURES, TIMETABLE_ZONE, berlinDate } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';
import type { Interval } from './markings';
import { consecutive, coveredBy, eligible, eligibleKeys, linked, overlapPairs } from './rule-pairs';
import { formatSpan, validateSchedule } from './rules';
import type { SchedulerRule, SchedulerViolation, ValidateScheduleOptions } from './rules';

const iso = (at: number): string => new Date(at).toISOString();

function check<T>(items: readonly T[], adapter: SchedulerAdapter<T>, rules: readonly SchedulerRule<T>[], range: Interval, zone: string, extra: Partial<ValidateScheduleOptions<T>> = {}): SchedulerViolation[] {
    return validateSchedule(items, { adapter, rules, range, timeZone: zone, weekStartsOn: 1, ...extra }).violations;
}

/** Key, range, value and the ids of the items, in a stable order. */
const rows = (violations: readonly SchedulerViolation[]) => violations.map(v => [v.key, iso(v.range?.start ?? Number.NaN), iso(v.range?.end ?? Number.NaN), v.value, v.occurrenceKeys.map(key => key.split('@')[0]).sort((a, b) => a.localeCompare(b))]);

const plantWeek = { start: plantTime(16, 0), end: plantTime(23, 0) };

describe('pair rules (T-37)', () => {
    it('maintenance overlaps nothing while production jobs stack; the level reads how many pairs conflict', () => {
        const exclusive = overlapPairs<Booking>({
            groupBy: 'resource', conflict: (a, b) => a.kind === 'maintenance' || b.kind === 'maintenance',
            levels: [{ atLeast: 1, severity: 'warning' }, { atLeast: 2, severity: 'error' }],
        });
        const found = check(PLANT_BOOKINGS, bookingAdapter, [exclusive], plantWeek, PLANT_ZONE);
        // Service on M1 meets both jobs (two pairs, one run where they conflict); the jobs' own overlap is fine.
        // M2's two slots inside one job are two conflicts; Tuesday's job starting as service ends is none.
        expect(rows(found)).toEqual([
            ['M1', iso(plantTime(16, 11)), iso(plantTime(16, 13)), 2, ['job-1', 'job-2', 'service-1']],
            ['M2', iso(plantTime(16, 9)), iso(plantTime(16, 10)), 1, ['job-3', 'service-3']],
            ['M2', iso(plantTime(16, 10, 30)), iso(plantTime(16, 11)), 1, ['job-3', 'service-4']],
        ]);
        expect([found[0].severity, found[0].message]).toEqual(['error', `overlapPairs:resource, ${formatSpan(found[0].range ?? plantWeek, PLANT_ZONE, 'en')}`]);
        // A conflict that starts as another ends is a run of its own.
        const backToBack: Booking = { id: 'service-5', resource: 'M2', kind: 'maintenance', start: plantTime(16, 11), end: plantTime(16, 11, 30) };
        expect(rows(check([...PLANT_BOOKINGS, backToBack], bookingAdapter, [exclusive], plantWeek, PLANT_ZONE)).slice(2)).toEqual([
            ['M2', iso(plantTime(16, 10, 30)), iso(plantTime(16, 11)), 1, ['job-3', 'service-4']],
            ['M2', iso(plantTime(16, 11)), iso(plantTime(16, 11, 30)), 1, ['job-3', 'service-5']],
        ]);
        // A zero-length inspection as a job starts meets it, as the overlap measures count an instant.
        const inspection: Booking = { id: 'inspection-1', resource: 'M2', kind: 'maintenance', start: plantTime(16, 8), end: plantTime(16, 8) };
        const job3 = PLANT_BOOKINGS.filter(each => each.id === 'job-3');
        expect(rows(check([...job3, inspection], bookingAdapter, [exclusive], plantWeek, PLANT_ZONE))).toEqual([['M2', iso(plantTime(16, 8)), iso(plantTime(16, 8)), 1, ['inspection-1', 'job-3']]]);
        // Two instants at once meet as well: the shift handover logged at the inspection's minute.
        const handover: Booking = { id: 'handover-1', resource: 'M2', kind: 'production', start: plantTime(16, 8), end: plantTime(16, 8) };
        expect(rows(check([inspection, handover], bookingAdapter, [exclusive], plantWeek, PLANT_ZONE))).toEqual([['M2', iso(plantTime(16, 8)), iso(plantTime(16, 8)), 1, ['handover-1', 'inspection-1']]]);
        // Conflicts at one instant are one run, counting all its pairs: a sign-off logged then too makes two.
        const signOff: Booking = { ...handover, id: 'sign-off-1' };
        expect(rows(check([inspection, handover, signOff], bookingAdapter, [exclusive], plantWeek, PLANT_ZONE))).toEqual([['M2', iso(plantTime(16, 8)), iso(plantTime(16, 8)), 2, ['handover-1', 'inspection-1', 'sign-off-1']]]);
    });

    it('an exam clashes with a lecture of its own group only', () => {
        const midterm = (code: string, group: string, at: string): Lecture => ({ code, title: 'Midterm', kind: 'exam', roomIds: ['R2'], teacherIds: [], groupId: group, slot: { begin: berlinDate('2026-05-04', at), minutes: 90 }, rule: '' });
        // Mon 4 May: g1 sits a midterm during its MA201 lecture; g2's is at 09:00, when only g1 has a lecture.
        const lectures = [...TIMETABLE_LECTURES, midterm('MID-g1', 'g1', '11:00'), midterm('MID-g2', 'g2', '09:00')];
        const clash = overlapPairs<Lecture>({ groupBy: 'group', conflict: (a, b) => a.kind !== b.kind });
        const week = { start: berlinDate('2026-05-04', '00:00').getTime(), end: berlinDate('2026-05-11', '00:00').getTime() };
        expect(rows(check(lectures, lectureAdapter, [clash], week, TIMETABLE_ZONE)))
            .toEqual([['g1', iso(berlinDate('2026-05-04', '11:00').getTime()), iso(berlinDate('2026-05-04', '12:30').getTime()), 1, ['MA201', 'MID-g1']]]);
    });

    it('no early shift right after a late one, within a day of it', () => {
        const kind = (shift: Shift): string => ({ '06': 'early', '14': 'late' })[shift.startsAt.slice(11, 13)] ?? 'other';
        const extra = (id: string, day: number): Shift => ({ ...ROSTER_SHIFTS.find(shift => shift.id === `w03-${day}-late`) ?? ROSTER_SHIFTS[0], id, startsAt: berlin(day, 6), endsAt: berlin(day, 14) });
        // w03 works lates: an early on Wed after Tuesday's late breaks the rotation; one on Mon 23 follows a weekend off.
        const shifts = [...ROSTER_SHIFTS, extra('w03-18-early', 18), extra('w03-23-early', 23)];
        const rotation = consecutive<Shift>({ groupBy: 'worker', forbid: (previous, next) => kind(previous) === 'late' && kind(next) === 'early' });
        const twoWeeks = { start: Date.parse(berlin(16, 0)), end: Date.parse(berlin(28, 0)) };
        expect(rows(check(shifts, shiftAdapter, [rotation], twoWeeks, ROSTER_ZONE))).toEqual([['w03', iso(Date.parse(berlin(17, 14))), iso(Date.parse(berlin(18, 14))), 1, ['w03-17-late', 'w03-18-early']]]);
    });

    it('a follow-up a week after its first visit: day 5 is flagged, day 10 accepted, and one before the visit flagged', () => {
        const followUp = (day: number): Appt[] => CLINIC_APPOINTMENTS.map(appt => (appt.apptId === 'appt-11' ? { ...appt, start: jerusalem(day, 11), end: jerusalem(day, 11, 20) } : appt));
        const afterAWeek = linked<Appt>({ link: appt => appt.parentId, gap: { atLeast: { days: 7 } }, order: 'after' });
        const twoWeeks = { start: jerusalem(6, 0), end: jerusalem(20, 0) };
        const firstVisit = jerusalem(6, 10);
        expect(rows(check(followUp(11), apptAdapter, [afterAWeek], twoWeeks, CLINIC_ZONE))).toEqual([[undefined, iso(firstVisit), iso(jerusalem(11, 11, 20)), 1, ['appt-10', 'appt-11']]]);
        expect(check(followUp(16), apptAdapter, [afterAWeek], twoWeeks, CLINIC_ZONE)).toEqual([]);
        expect(rows(check(followUp(5), apptAdapter, [afterAWeek], twoWeeks, CLINIC_ZONE))).toEqual([[undefined, iso(jerusalem(5, 11)), iso(jerusalem(6, 10, 30)), 1, ['appt-10', 'appt-11']]]);
    });

    it('a lab within 2 h of its weekly lecture, either side: the nearest class counts', () => {
        const lab = (code: string, date: string, at: string, minutes: number): Lecture & { lectureOf: string } => ({ code, title: 'Lab', kind: 'lecture', roomIds: ['R3'], teacherIds: [], groupId: 'g1', slot: { begin: berlinDate(date, at), minutes }, rule: '', lectureOf: 'CS101' });
        // CS101 runs Mondays 09:00-10:30: a lab at 11:00 is close, one ending 2 h 15 min before it or starting 2 h 30 min after it is not.
        // The second week's lab is measured against that week's class, not the first.
        const labs = [lab('LAB-1', '2026-05-04', '11:00', 60), lab('LAB-2', '2026-05-04', '06:00', 45), lab('LAB-3', '2026-05-11', '13:00', 60)];
        const nearLecture = linked<Lecture>({ link: lecture => ('lectureOf' in lecture ? String(lecture.lectureOf) : undefined), gap: { atMost: { hours: 2 } } });
        const twoWeeks = { start: berlinDate('2026-05-04', '00:00').getTime(), end: berlinDate('2026-05-18', '00:00').getTime() };
        const at = (date: string, time: string): string => iso(berlinDate(date, time).getTime());
        expect(rows(check([...TIMETABLE_LECTURES, ...labs], lectureAdapter, [nearLecture], twoWeeks, TIMETABLE_ZONE)))
            .toEqual([[undefined, at('2026-05-04', '06:00'), at('2026-05-04', '10:30'), 1, ['CS101', 'LAB-2']], [undefined, at('2026-05-11', '09:00'), at('2026-05-11', '14:00'), 1, ['CS101', 'LAB-3']]]);
        // After the lecture: a lab starting while it still runs breaks the order, however close.
        const afterLecture = linked<Lecture>({ link: lecture => ('lectureOf' in lecture ? String(lecture.lectureOf) : undefined), gap: { atMost: { hours: 2 } }, order: 'after' });
        const during = [labs[0], lab('LAB-4', '2026-05-04', '10:00', 60)];
        expect(check([...TIMETABLE_LECTURES, ...during], lectureAdapter, [afterLecture], twoWeeks, TIMETABLE_ZONE).map(v => v.occurrenceKeys.map(key => key.split('@')[0]))).toEqual([['CS101', 'LAB-4']]);
    });

    it('a nurse without ICU training is ineligible for the ICU ward, and the picker leaves them out', () => {
        const trained = (record: unknown): boolean => typeof record === 'object' && record !== null && 'icu' in record && record.icu === true;
        const icu = { dimension: 'worker', allowed: (shift: Shift, ...[, record]: [string, unknown]) => shift.wardId !== 'ward-b' || trained(record) };
        const week = { start: Date.parse(berlin(16, 0)), end: Date.parse(berlin(23, 0)) };
        const found = check(ROSTER_SHIFTS, shiftAdapter, [eligible<Shift>({ ...icu, severity: 'error' })], week, ROSTER_ZONE, { keyData: (...[, worker]) => CONTRACTS[worker] });
        expect(found.map(v => [v.key, v.dimension, v.severity, v.occurrenceKeys])).toEqual([16, 17, 18, 19, 20].map(day => ['w05', 'worker', 'error', [`w05-${day}-early`]]));
        expect(found[0].message).toBe(`w05 is not eligible, ${formatSpan({ start: Date.parse(berlin(16, 6)), end: Date.parse(berlin(16, 14)) }, ROSTER_ZONE, 'en')}`);
        const icuShift = ROSTER_SHIFTS.find(shift => shift.id === 'w05-16-early') ?? ROSTER_SHIFTS[0];
        const record = (worker: string): unknown => CONTRACTS[worker];
        expect(eligibleKeys(icu, icuShift, WORKERS, { record })).toEqual(WORKERS.filter(worker => worker !== 'w05'));
        // The picker selects as the rule does: a rule for the ICU ward alone, or for another item type, lets anyone on other shifts.
        const onIcu = { ...icu, allowed: (...[, , record]: [Shift, string, unknown]) => trained(record), when: (shift: Shift) => shift.wardId === 'ward-b' };
        const wardA = ROSTER_SHIFTS.find(shift => shift.wardId === 'ward-a') ?? ROSTER_SHIFTS[0];
        expect([eligibleKeys(onIcu, wardA, WORKERS, { record }), eligibleKeys(onIcu, icuShift, WORKERS, { record }).length]).toEqual([[...WORKERS], 11]);
        const forVisits = { ...onIcu, types: ['visit'] };
        expect([eligibleKeys(forVisits, icuShift, WORKERS, { record, type: 'shift' }), eligibleKeys(forVisits, icuShift, WORKERS, { record }), eligibleKeys({ ...onIcu, types: ['shift'] }, icuShift, WORKERS, { record, type: 'shift' }).length])
            .toEqual([[...WORKERS], [...WORKERS], 11]);
        expect(check(ROSTER_SHIFTS, shiftAdapter, [eligible<Shift>(forVisits)], week, ROSTER_ZONE, { keyData: (...[, worker]) => CONTRACTS[worker] })).toEqual([]);
        // An item type that keeps the rule to visits does so for the picker too.
        const itemTypes = [{ id: 'visit', label: 'Visit', rules: ['eligible:worker'] }];
        expect([eligibleKeys(onIcu, icuShift, WORKERS, { record, type: 'shift', itemTypes }), eligibleKeys(onIcu, icuShift, WORKERS, { record, type: 'visit', itemTypes }).length]).toEqual([[...WORKERS], 11]);
    });

    it('a surgery is covered by an anaesthetist for all of it, or flagged', () => {
        const anaesthetised = coveredBy<Booking>({ groupBy: 'resource', items: booking => booking.kind === 'surgery', by: booking => booking.kind === 'anaesthesia' });
        const found = check(THEATRE_BOOKINGS, bookingAdapter, [anaesthetised], plantWeek, PLANT_ZONE);
        // Surgery 2 loses its anaesthetist at 11:30; surgery 3 never has one.
        expect(rows(found)).toEqual([
            ['T1', iso(plantTime(16, 10, 30)), iso(plantTime(16, 12)), 0, ['anaesthesia-2', 'surgery-2']],
            ['T2', iso(plantTime(16, 13)), iso(plantTime(16, 15)), 0, ['surgery-3']],
        ]);
        expect(found[1].message).toBe(`0 of at least 1 covering, ${formatSpan({ start: plantTime(16, 13), end: plantTime(16, 15) }, PLANT_ZONE, 'en')}`);
        // An anaesthetist on call in T1 from 13:00 covers T2's surgery only when the pool serves every theatre (no groupBy).
        const onCall: Booking = { id: 'anaesthesia-3', resource: 'T1', kind: 'anaesthesia', start: plantTime(16, 13), end: plantTime(16, 15) };
        const pooled = coveredBy<Booking>({ items: booking => booking.kind === 'surgery', by: booking => booking.kind === 'anaesthesia' });
        const withOnCall = [...THEATRE_BOOKINGS, onCall];
        expect(check(withOnCall, bookingAdapter, [anaesthetised], plantWeek, PLANT_ZONE).map(v => v.occurrenceKeys[0])).toEqual(['surgery-2', 'surgery-3']);
        expect(check(withOnCall, bookingAdapter, [pooled], plantWeek, PLANT_ZONE).map(v => [v.ruleId, v.key, v.occurrenceKeys[0]])).toEqual([['coveredBy', undefined, 'surgery-2']]);
        // An item both covered and covering does not cover itself.
        const byAnyone = coveredBy<Booking>({ groupBy: 'resource', items: booking => booking.kind === 'surgery', by: booking => booking.kind !== 'production' });
        expect(rows(check(THEATRE_BOOKINGS, bookingAdapter, [byAnyone], plantWeek, PLANT_ZONE)).map(row => row[0])).toEqual(['T1', 'T2']);
        // The team's time-out, a zero-length entry as the anaesthetist arrives, is covered.
        const timeOut: Booking = { id: 'time-out-1', resource: 'T1', kind: 'surgery', start: plantTime(16, 8), end: plantTime(16, 8) };
        expect(check([...THEATRE_BOOKINGS, timeOut], bookingAdapter, [anaesthetised], plantWeek, PLANT_ZONE).map(v => v.occurrenceKeys[0])).toEqual(['surgery-2', 'surgery-3']);
        // So is one held at an anaesthetist's zero-length sign-in at that instant; a surgery with time is not covered by one.
        const signIn: Booking = { id: 'sign-in-1', resource: 'T2', kind: 'anaesthesia', start: plantTime(16, 13), end: plantTime(16, 13) };
        const t2TimeOut: Booking = { ...timeOut, id: 'time-out-2', resource: 'T2', start: plantTime(16, 13), end: plantTime(16, 13) };
        expect(check([...THEATRE_BOOKINGS, signIn, t2TimeOut], bookingAdapter, [anaesthetised], plantWeek, PLANT_ZONE).map(v => v.occurrenceKeys[0])).toEqual(['surgery-2', 'surgery-3']);
        // A view from 11:45 still sees surgery 2's anaesthetist, who left before it.
        const lateView = { start: plantTime(16, 11, 45), end: plantWeek.end };
        expect(rows(check(THEATRE_BOOKINGS, bookingAdapter, [anaesthetised], lateView, PLANT_ZONE))[0]).toEqual(['T1', iso(plantTime(16, 10, 30)), iso(plantTime(16, 12)), 0, ['anaesthesia-2', 'surgery-2']]);
    });
});
