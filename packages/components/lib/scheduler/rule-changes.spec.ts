import { describe, expect, it } from 'vitest';
import { shiftAdapter } from './__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_ZONE, berlin } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import type { SchedulerItemChange } from './changes';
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
    });

    it('change rules judge only the change: never reported on load, and only the touched items in a preview', () => {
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
        // A change rule that throws is one error naming it, as any rule; it gates nothing.
        const broken = defineChangeRule<Shift>({ id: 'broken', check: () => { throw new TypeError('no status field'); } });
        const failed = previewChange({ occurrences, rules: [broken], options: rulesOptions }, { remove: [friday.key], add: [{ ...friday, start: friday.start + 3_600_000 }] });
        expect(failed.added.map(v => [v.ruleId, v.severity, v.actions])).toEqual([['broken', 'error', ['mark']]]);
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
        expect([refused.allowed, refused.gates.map(gate => [gate.action, gate.decision])]).toEqual([false, [['override', 'block']]]);
        const accepted = await server(override => typeof override === 'object' && override !== null && 'user' in override && override.user === 'manager-7');
        expect([accepted.allowed, accepted.overrides]).toEqual([true, change.meta?.overrides]);
        // A server that stored the overrides apart from the change passes them in.
        const apart = await validateChange(ROSTER_SHIFTS, moveLater(wednesday), { ...options([freeze], now), overrides: change.meta?.overrides, canOverride: ctx => ctx.override !== undefined });
        expect(apart.allowed).toBe(true);
    });
});
