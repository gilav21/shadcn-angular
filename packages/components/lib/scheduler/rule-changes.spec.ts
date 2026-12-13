import { describe, expect, it } from 'vitest';
import { lectureAdapter, shiftAdapter } from './__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_ZONE, berlin } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import { applySchedulerChange, deleteChange, updateChange } from './changes';
import type { SchedulerChange, SchedulerItemChange } from './changes';
import { TIMETABLE_LECTURES, TIMETABLE_ZONE, berlinDate } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';
import { defineSchedulerAdapter } from './adapter';
import { toOccurrences } from './occurrences';
import { applyWithRules, validateChange } from './rule-actions';
import { defineChangeRule, freezeBefore, lockPast, onlyWhen } from './rule-changes';
import { evaluationRange, previewChange, validateSchedule } from './rules';
import type { RulesOptions, SchedulerRule, ValidateScheduleOptions } from './rules';

const week = { start: Date.parse(berlin(16, 0)), end: Date.parse(berlin(23, 0)) };
const byId = (id: string): Shift => ROSTER_SHIFTS.find(shift => shift.id === id) ?? ROSTER_SHIFTS[0];

/** The shift moved two hours later. */
function moveLater(shift: Shift): SchedulerItemChange<Shift> {
    const later = (at: string): string => new Date(Date.parse(at) + 2 * 3_600_000).toISOString();
    return { kind: 'update', before: [shift], after: [{ ...shift, startsAt: later(shift.startsAt), endsAt: later(shift.endsAt) }] };
}

const options = (rules: readonly SchedulerRule<Shift>[], now: number): ValidateScheduleOptions<Shift> => ({ adapter: shiftAdapter, rules, range: week, timeZone: ROSTER_ZONE, weekStartsOn: 1, now });

describe('change rules (T-38)', () => {
    // w11's day shift on Wed 18 March starts at 08:00.
    const wednesday = byId('w11-18-day');

    it('a shift 47 h before its start is frozen and one 49 h before is not', async () => {
        const freeze = freezeBefore<Shift>({ hours: 48 });
        const at47 = await validateChange(ROSTER_SHIFTS, moveLater(wednesday), options([freeze], Date.parse(berlin(16, 9))));
        expect([at47.allowed, at47.refusedBy.map(v => [v.ruleId, v.occurrenceKeys]), at47.violationsAdded.map(v => v.ruleId)]).toEqual([false, [['freezeBefore', ['w11-18-day']]], ['freezeBefore']]);
        // Reassigning the shift without moving it is a change too; a freeze for doctors only lets a nurse's shift move.
        const reassigned: SchedulerItemChange<Shift> = { kind: 'update', before: [wednesday], after: [{ ...wednesday, workerId: 'w12' }] };
        const doctorsOnly = freezeBefore<Shift>({ hours: 48, when: shift => shift.role === 'doctor' });
        const nurse = byId('w02-18-early');
        const verdicts = await Promise.all([validateChange(ROSTER_SHIFTS, reassigned, options([freeze], Date.parse(berlin(16, 9)))), validateChange(ROSTER_SHIFTS, moveLater(nurse), options([doctorsOnly], Date.parse(berlin(16, 9))))]);
        expect(verdicts.map(verdict => verdict.allowed)).toEqual([false, true]);
        const at49 = await validateChange(ROSTER_SHIFTS, moveLater(wednesday), options([freeze], Date.parse(berlin(16, 7))));
        expect([at49.allowed, at49.refusedBy]).toEqual([true, []]);
    });

    it('a past item cannot be edited, nor anything put into the past; the future can', async () => {
        const lock = lockPast<Shift>();
        const now = Date.parse(berlin(17, 9));
        const verdicts = async (change: SchedulerItemChange<Shift>): Promise<boolean> => (await validateChange(ROSTER_SHIFTS, change, options([lock], now))).allowed;
        const monday = byId('w11-16-day');
        const intoThePast: SchedulerItemChange<Shift> = { kind: 'update', before: [wednesday], after: [{ ...wednesday, startsAt: berlin(16, 8), endsAt: berlin(16, 16) }] };
        const created = (day: number): SchedulerItemChange<Shift> => ({ kind: 'create', before: [], after: [{ ...wednesday, id: `new-${day}`, startsAt: berlin(day, 8), endsAt: berlin(day, 16) }] });
        expect(await Promise.all([verdicts(moveLater(monday)), verdicts({ kind: 'delete', before: [monday], after: [] }), verdicts(intoThePast), verdicts(created(16)), verdicts(moveLater(wednesday)), verdicts(created(19))]))
            .toEqual([false, false, false, false, true, true]);
        // Outside the range checked too: a server's range cannot let a change past.
        expect(await Promise.all([verdicts(created(10)), verdicts(created(26))])).toEqual([false, true]);
        const nextWeek = byId('w11-24-day');
        const reassigned = await validateChange(ROSTER_SHIFTS, { kind: 'update', before: [nextWeek], after: [{ ...nextWeek, workerId: 'w12' }] }, options([freezeBefore<Shift>({ hours: 48 })], Date.parse(berlin(23, 12))));
        expect(reassigned.refusedBy.map(v => v.occurrenceKeys)).toEqual([['w11-24-day']]);
    });

    it('an edit of one class of a series touches that class alone; an edit of all of it touches every class', async () => {
        // CS101 meets on Mondays; the 4 May class is past, the 11 May one is not.
        const now = berlinDate('2026-05-06', '12:00').getTime();
        const range = { start: berlinDate('2026-05-04', '00:00').getTime(), end: berlinDate('2026-05-18', '00:00').getTime() };
        const lectureOptions = { adapter: lectureAdapter, rules: [lockPast<Lecture>()], range, timeZone: TIMETABLE_ZONE, weekStartsOn: 1 as const, now };
        const { occurrences } = toOccurrences(TIMETABLE_LECTURES, lectureAdapter, range, TIMETABLE_ZONE);
        const occurrence = occurrences.find(each => each.id === 'CS101' && each.start > now) ?? occurrences[0];
        const renamed = { values: { title: 'Programming I' } };
        const changes: SchedulerChange<Lecture>[] = [
            deleteChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence, scope: 'this' }, TIMETABLE_ZONE),
            deleteChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence, scope: 'following' }, TIMETABLE_ZONE),
            updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence, scope: 'following', changes: renamed }, TIMETABLE_ZONE),
            updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence, scope: 'this', changes: renamed }, TIMETABLE_ZONE),
            updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence, scope: 'all', changes: renamed }, TIMETABLE_ZONE),
        ];
        // Renaming the series renames every past class, from its first in March, whatever range is checked;
        // the moved 16 March class keeps its own title. A change that calls itself scope `this` is judged by what it does.
        const classesBefore = (at: number): string[] => toOccurrences(TIMETABLE_LECTURES, lectureAdapter, { start: 0, end: at }, TIMETABLE_ZONE).occurrences
            .filter(each => each.id === 'CS101' && each.start < at).map(each => each.key);
        const pastClasses = classesBefore(now);
        expect(pastClasses.length).toBeGreaterThan(5);
        const master = TIMETABLE_LECTURES.find(lecture => lecture.code === 'CS101') ?? TIMETABLE_LECTURES[0];
        const mislabelled: SchedulerChange<Lecture> = { kind: 'update', scope: 'this', occurrenceKey: occurrence.key, before: [master], after: [{ ...master, title: 'Programming I' }] };
        const june = { start: berlinDate('2026-06-01', '00:00').getTime(), end: berlinDate('2026-06-08', '00:00').getTime() };
        const verdicts = await Promise.all([...changes, mislabelled].map(change => validateChange(TIMETABLE_LECTURES, change, { ...lectureOptions, range: june })));
        expect(verdicts.map(verdict => verdict.violationsAdded.flatMap(v => v.occurrenceKeys))).toEqual([[], [], [], [], pastClasses, pastClasses]);
        // The same delete through an adapter that reads the rule and dates with functions behind `patch`: the field it writes the cancelled date to is the series' shape, not an edit of the past classes.
        const viaFunctions = defineSchedulerAdapter<Lecture>({ ...lectureAdapter.config, recurrence: { ...lectureAdapter.config.recurrence, rrule: lecture => lecture.rule, exdates: lecture => lecture.exdates } });
        const cancelOne = deleteChange(TIMETABLE_LECTURES, viaFunctions, { occurrence, scope: 'this' }, TIMETABLE_ZONE);
        expect((await validateChange(TIMETABLE_LECTURES, cancelOne, { ...lectureOptions, adapter: viaFunctions, range: june })).violationsAdded).toEqual([]);
        // A new series that started in the past is refused too, and a rename of all of it is frozen up to the class 21 h away.
        const backdated = { kind: 'create' as const, before: [], after: [{ ...master, code: 'CS102', series: undefined }] };
        expect((await validateChange(TIMETABLE_LECTURES, backdated, { ...lectureOptions, range: june })).allowed).toBe(false);
        // Under `partial` the backdated series is dropped by its classes and a new exam beside it is kept.
        const exam: Lecture = { ...master, code: 'EX1', kind: 'exam', rule: '', slot: { begin: berlinDate('2026-06-02', '09:00'), minutes: 120 } };
        const both: SchedulerChange<Lecture> = { kind: 'batch', changes: [backdated, { kind: 'create', before: [], after: [exam] }] };
        const kept = await validateChange(TIMETABLE_LECTURES, both, { ...lectureOptions, range: june, batchPolicy: 'partial' });
        expect([kept.allowed, kept.dropped.map(lecture => lecture.code)]).toEqual([true, ['CS102']]);
        // A series edit is one edit: refused under `partial`, it is left out whole (never cut in two at the edit), and the exam beside it is kept.
        const noRenames: SchedulerRule<Lecture> = { id: 'no-renames', perItem: true, check: ctx => ctx.occurrences.filter(o => o.item.title === 'Programming I').map(o => ctx.violation({ occurrences: [o], actions: ['block'] })) };
        const createExam = { kind: 'create' as const, before: [], after: [exam] };
        const written = await Promise.all([changes[2], changes[3]].map(async edit => {
            const verdict = await validateChange(TIMETABLE_LECTURES, { kind: 'batch', changes: [edit, createExam] }, { ...lectureOptions, rules: [noRenames], batchPolicy: 'partial' });
            return [verdict.allowed, applySchedulerChange(TIMETABLE_LECTURES, verdict.change, lectureAdapter)];
        }));
        expect(written).toEqual([[true, [...TIMETABLE_LECTURES, exam]], [true, [...TIMETABLE_LECTURES, exam]]]);
        const sunday = berlinDate('2026-05-10', '12:00').getTime();
        // Renamed from its first class and checked over March alone, the series is still frozen up to Monday's class.
        const first = toOccurrences(TIMETABLE_LECTURES, lectureAdapter, { start: 0, end: sunday }, TIMETABLE_ZONE).occurrences.find(each => each.id === 'CS101') ?? occurrence;
        const fromFirst = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: first, scope: 'all', changes: renamed }, TIMETABLE_ZONE);
        const march = { start: berlinDate('2026-03-02', '00:00').getTime(), end: berlinDate('2026-03-09', '00:00').getTime() };
        const frozen = await validateChange(TIMETABLE_LECTURES, fromFirst, { ...lectureOptions, range: march, now: sunday, rules: [freezeBefore<Lecture>({ hours: 48 })] });
        expect(frozen.violationsAdded.flatMap(v => v.occurrenceKeys)).toEqual(classesBefore(sunday + 48 * 3_600_000));
        expect(frozen.violationsAdded.at(-1)?.occurrenceKeys).toEqual([`CS101@${berlinDate('2026-05-11', '09:00').getTime()}`]);
        // A daily class held since 2000 (over 9,000 of them) is judged to the end: the one within 48 h is still frozen.
        const since = (year: string): Lecture => ({ ...master, code: 'DAILY', series: undefined, rule: 'FREQ=DAILY', slot: { begin: berlinDate(`${year}-01-03`, '09:00'), minutes: 90 } });
        const renameAll = (daily: Lecture): SchedulerChange<Lecture> => {
            const firstClass = toOccurrences([daily], lectureAdapter, { start: 0, end: sunday }, TIMETABLE_ZONE).occurrences[0];
            return updateChange([daily], lectureAdapter, { occurrence: firstClass, scope: 'all', changes: renamed }, TIMETABLE_ZONE);
        };
        const freezeOptions = { ...lectureOptions, range: march, now: sunday, rules: [freezeBefore<Lecture>({ hours: 48 })] };
        const longRunning = await validateChange([since('2000')], renameAll(since('2000')), freezeOptions);
        expect(longRunning.violationsAdded.at(-1)?.occurrenceKeys).toEqual([`DAILY@${berlinDate('2026-05-12', '09:00').getTime()}`]);
        // One held since 1700 is too long to walk. A rule that reads it, though the part walked breaks none of it, refuses the change rather than let it past unjudged; a rule that reads only exams passes it.
        const soon = (types?: string[]): SchedulerRule<Lecture> => defineChangeRule<Lecture>({ id: 'soon', types, judgesAhead: { hours: 48 }, check: ({ before }) => before !== undefined && before.start > sunday && before.start < sunday + 48 * 3_600_000 });
        const unwalkable = await Promise.all([undefined, ['exam']].map(types => validateChange([since('1700')], renameAll(since('1700')), { ...freezeOptions, rules: [soon(types)] })));
        expect(unwalkable.map(verdict => [verdict.allowed, verdict.refusedBy?.map(violation => violation.ruleId)])).toEqual([[false, ['soon']], [true, []]]);
        // That one is not walked at all: a rule about exams says nothing of a lecture series (walked to the cap, seconds).
        const startedAt = performance.now();
        await validateChange([since('1700')], renameAll(since('1700')), { ...freezeOptions, rules: [soon(['exam'])] });
        expect(performance.now() - startedAt).toBeLessThan(1000);
        // Beside a new exam: a rule that reads only exams passes both, and under `partial` the series alone is left out.
        const newExam: Lecture = { ...master, code: 'EX9', kind: 'exam', series: undefined, rule: '', slot: { begin: berlinDate('2026-06-02', '09:00'), minutes: 120 } };
        const withExam: SchedulerChange<Lecture> = { kind: 'batch', changes: [renameAll(since('1700')), { kind: 'create', before: [], after: [newExam] }] };
        const [examsOnly, partial] = await Promise.all([
            validateChange([since('1700')], withExam, { ...freezeOptions, rules: [soon(['exam'])] }),
            validateChange([since('1700')], withExam, { ...freezeOptions, rules: [soon()], batchPolicy: 'partial' }),
        ]);
        expect([examsOnly.allowed, partial.allowed, partial.dropped.map(lecture => lecture.code)]).toEqual([true, true, ['DAILY']]);
        // One none of whose classes can be placed (its first cancelled, its rule never matching) is refused too, named by its first start.
        const firstStart = berlinDate('1700-01-03', '09:00');
        const never: Lecture = { ...since('1700'), rule: 'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30', exdates: [firstStart] };
        const neverRenamed = await validateChange([never], { kind: 'update', before: [never], after: [{ ...never, title: 'Programming I' }] }, { ...freezeOptions, rules: [soon()] });
        expect([neverRenamed.allowed, neverRenamed.refusedBy?.flatMap(violation => violation.occurrenceKeys)]).toEqual([false, [`DAILY@${firstStart.getTime()}`]]);
        // A rule that reports every class it judges as it was sees the one the user acted on, and only it, from any range.
        const judged = defineChangeRule<Lecture>({ id: 'seen', check: ({ before }) => before !== undefined, actions: ['mark'] });
        const seen = async (change: SchedulerChange<Lecture>, start: string, end: string): Promise<string[]> => {
            const verdict = await validateChange(TIMETABLE_LECTURES, change, { ...lectureOptions, range: { start: berlinDate(start, '00:00').getTime(), end: berlinDate(end, '00:00').getTime() }, rules: [judged] });
            return verdict.violationsAdded.flatMap(v => v.occurrenceKeys);
        };
        expect([await seen(changes[0], '2026-06-01', '2026-06-08'), await seen(changes[3], '2026-06-01', '2026-06-08')]).toEqual([[occurrence.key], [occurrence.key]]);
        const classOn = (day: string, time: string): string => `CS101@${berlinDate(day, time).getTime()}`;
        // Editing the moved class itself is a change of it, though it stays where it is.
        const moved = toOccurrences(TIMETABLE_LECTURES, lectureAdapter, { start: berlinDate('2026-03-16', '00:00').getTime(), end: berlinDate('2026-03-17', '00:00').getTime() }, TIMETABLE_ZONE).occurrences.find(each => each.isOverride) ?? occurrence;
        expect(await seen(updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: moved, scope: 'this', changes: renamed }, TIMETABLE_ZONE), '2026-06-01', '2026-06-08')).toEqual([classOn('2026-03-16', '09:00')]);
        // Two of its validations walk a series to the iteration cap, seconds each under coverage.
    }, 30_000);

    it('change rules judge only the change: never reported on load, and only the touched items in a preview', async () => {
        const rules = [freezeBefore<Shift>({ hours: 48 }), lockPast<Shift>(), onlyWhen<Shift>(shift => shift.wardId !== 'ward-c')];
        const now = Date.parse(berlin(18, 12));
        expect(validateSchedule(ROSTER_SHIFTS, options(rules, now)).violations).toEqual([]);
        const rulesOptions: RulesOptions<Shift> = { adapter: shiftAdapter, zone: ROSTER_ZONE, range: week, weekStartsOn: 1, now };
        const { occurrences } = toOccurrences(ROSTER_SHIFTS, shiftAdapter, evaluationRange(rules, rulesOptions), ROSTER_ZONE);
        // Dragging w12's Friday shift on ward C: frozen (32 h ahead) and on a ward that takes no changes; it is not past.
        const friday = occurrences.find(occurrence => occurrence.key === 'w12-20-day') ?? occurrences[0];
        const preview = previewChange({ occurrences, rules, options: rulesOptions }, { remove: [friday.key], add: [{ ...friday, start: friday.start + 3_600_000, end: friday.end + 3_600_000 }] });
        expect([preview.added.map(v => [v.ruleId, v.occurrenceKeys]), preview.removed]).toEqual([[['freezeBefore', ['w12-20-day']], ['onlyWhen', ['w12-20-day']]], []]);
        // `onlyWhen` reads the item as stored: moving it off ward C does not unlock it.
        const offWardC = previewChange({ occurrences, rules: [rules[2]], options: rulesOptions }, { remove: [friday.key], add: [{ ...friday, item: { ...friday.item, wardId: 'ward-a' } }] });
        expect(offWardC.added.map(v => v.ruleId)).toEqual(['onlyWhen']);
        // Making a frozen shift end later is a change of it, as a move is.
        const longer = previewChange({ occurrences, rules: [rules[0]], options: rulesOptions }, { remove: [friday.key], add: [{ ...friday, end: friday.end + 3_600_000 }] });
        expect(longer.added.map(v => v.ruleId)).toEqual(['freezeBefore']);
        // A rule reads who makes the change and what it is: only the rota owner moves shifts, anyone may delete one.
        const ownerOnly = defineChangeRule<Shift>({ id: 'ownerOnly', check: ({ user, change }) => user !== 'owner' && change?.kind !== 'delete' });
        const moved = { remove: [friday.key], add: [{ ...friday, start: friday.start + 3_600_000, end: friday.end + 3_600_000 }] };
        const asWho = (user: string, change: SchedulerItemChange<Shift>) => previewChange({ occurrences, rules: [ownerOnly], options: rulesOptions }, { ...moved, change, user }).added.length;
        const fridayShift = byId('w12-20-day');
        expect([asWho('owner', moveLater(fridayShift)), asWho('guest', moveLater(fridayShift)), asWho('guest', { kind: 'delete', before: [fridayShift], after: [] })]).toEqual([0, 1, 0]);
        expect((await validateChange(ROSTER_SHIFTS, moveLater(fridayShift), { ...options([ownerOnly], now), user: 'guest' })).allowed).toBe(false);
        // A change rule that throws is one error naming it, as any rule; it gates nothing.
        const broken = defineChangeRule<Shift>({ id: 'broken', check: () => { throw new TypeError('no status field'); } });
        const failed = previewChange({ occurrences, rules: [broken], options: rulesOptions }, { remove: [friday.key], add: [{ ...friday, start: friday.start + 3_600_000 }] });
        expect(failed.added.map(v => [v.ruleId, v.severity, v.actions])).toEqual([['broken', 'error', ['mark']]]);
        // So is one whose `when` throws, and a `judgesAhead` past the times a Date can hold widens nothing: neither stops the server's check.
        const unreadable = defineChangeRule<Shift>({ id: 'unreadable', when: () => { throw new TypeError('no status field'); }, judgesAhead: { days: 1e12 }, check: () => true });
        const verdict = await validateChange(ROSTER_SHIFTS, moveLater(fridayShift), options([unreadable], now));
        expect([verdict.allowed, verdict.violationsAdded.map(v => [v.ruleId, v.severity])]).toEqual([true, [['unreadable', 'error']]]);
    });

    it('an override with a reason lets the change through and records it; the server refuses it unless its own canOverride agrees', async () => {
        const freeze = freezeBefore<Shift>({ hours: 48, actions: ['override'] });
        const now = Date.parse(berlin(16, 9));
        const ask = (reason: string | undefined) => applyWithRules(ROSTER_SHIFTS, moveLater(wednesday), { ...options([freeze], now), user: 'manager-7', prompt: () => reason });
        expect([(await ask(undefined)).allowed, (await ask('   ')).allowed]).toEqual([false, false]);
        // A manager may override outright: no reason asked, the override still recorded for the server.
        const manager = await applyWithRules(ROSTER_SHIFTS, moveLater(wednesday), { ...options([freeze], now), user: 'manager-7', canOverride: () => true, prompt: () => { throw new Error('not asked'); } });
        expect(manager.change?.meta?.overrides).toEqual([{ instanceId: 'freezeBefore|0|w11-18-day', rule: 'freezeBefore', reason: undefined, user: 'manager-7' }]);
        const given = await ask('Covering a sick colleague');
        const change = given.change ?? { kind: 'batch', changes: [] };
        expect([given.allowed, change.meta?.overrides]).toEqual([true, [{ instanceId: 'freezeBefore|0|w11-18-day', rule: 'freezeBefore', reason: 'Covering a sick colleague', user: 'manager-7' }]]);
        // Done is done: the frozen shift carries no marking afterwards.
        expect(validateSchedule(given.items, options([freeze], now)).violations).toEqual([]);

        const server = (canOverride: (override: unknown) => boolean) => validateChange(ROSTER_SHIFTS, change, { ...options([freeze], now), canOverride: ctx => canOverride(ctx.override) });
        const refused = await server(() => false);
        expect([refused.allowed, refused.gates.map(gate => [gate.action, gate.decision]), refused.overrides]).toEqual([false, [['override', 'block']], []]);
        // An override given before another rule refuses the change is not kept: the change did not happen.
        const blockedLater = await validateChange(ROSTER_SHIFTS, change, { ...options([freeze, onlyWhen<Shift>(() => false)], now), canOverride: () => true });
        expect([blockedLater.allowed, blockedLater.gates.map(gate => [gate.action, gate.decision]), blockedLater.overrides]).toEqual([false, [['override', 'allow'], ['block', 'block']], []]);
        const accepted = await server(override => typeof override === 'object' && override !== null && 'user' in override && override.user === 'manager-7');
        expect([accepted.allowed, accepted.overrides]).toEqual([true, change.meta?.overrides]);
        // A server that stored the overrides apart from the change passes them in.
        const apart = (overrides: SchedulerChange<Shift>['meta']) => validateChange(ROSTER_SHIFTS, moveLater(wednesday), { ...options([freeze], now), overrides: overrides?.overrides, canOverride: ctx => ctx.override !== undefined });
        const renamedRule = change.meta?.overrides?.map(override => ({ ...override, rule: 'lockPast' }));
        expect([(await apart(change.meta)).allowed, (await apart({ overrides: renamedRule })).allowed]).toEqual([true, false]);
        // The server records who it checked the change as, not who the change claims overrode it.
        const asServer = await validateChange(ROSTER_SHIFTS, change, { ...options([freeze], now), user: 'manager-3', canOverride: () => true });
        expect(asServer.overrides.map(override => override.user)).toEqual(['manager-3']);
        // Redoing the change on the client asks again rather than refusing the override it carries.
        const redone = await applyWithRules(ROSTER_SHIFTS, change, { ...options([freeze], now), user: 'manager-7', prompt: () => 'Still covering' });
        expect([redone.allowed, redone.change?.meta?.overrides?.map(override => override.reason)]).toEqual([true, ['Still covering']]);
    });
});
