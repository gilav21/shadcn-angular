import { afterEach, describe, expect, it, vi } from 'vitest';
import { applySchedulerChange, createChange, invertSchedulerChange } from './changes';
import type { SchedulerChange } from './changes';
import { applyWithRules, defineRuleActions, ruleTransitions, runRuleActions } from './rule-actions';
import type { RuleActionContext, RuleActionOptions } from './rule-actions';
import { validateSchedule } from './rules';
import type { SchedulerRule } from './rules';
import { concurrency } from './rules-builtin';
import { apptAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS, CLINIC_ZONE, jerusalem } from './__fixtures__/clinic-appointments';
import type { Appt } from './__fixtures__/clinic-appointments';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const WEEK = { start: jerusalem(6, 0), end: jerusalem(13, 0) };
const MINUTE = 60_000;

/** A visit on Monday 7 December, from `hour:minute` for `minutes`. */
const visit = (apptId: string, doctor: string, hour: number, minute: number, minutes = 30): Appt =>
    ({ apptId, doctor, start: jerusalem(7, hour, minute), end: jerusalem(7, hour, minute) + minutes * MINUTE, patientName: `Patient ${apptId}`, kind: 'first' });

// dr-a's visits at 09:00 and 09:10 overlap; these come in one by one.
const x3 = visit('x3', 'dr-a', 9, 15);
const x4 = visit('x4', 'dr-a', 9, 20);
const x5 = visit('x5', 'dr-a', 9, 25);

/** Three or four at once is a happy hour in the lounge; five is marked as the busy level. */
const busy = concurrency<Appt>({
    dimension: 'doctor',
    levels: [
        { atLeast: 3, atMost: 4, severity: 'info', label: 'happy', actions: ['createHappyHour'] },
        { atLeast: 5, severity: 'error', label: 'busy', actions: ['mark'] },
    ],
});

/** A host whose happy-hour handler creates one lounge item per level instance and deletes it when the level leaves. */
function happyHourHost() {
    const log: string[] = [];
    const lounge = new Map<string, Appt>();
    let made = 0;
    const actions = defineRuleActions<Appt>({
        createHappyHour: {
            enter: async ctx => {
                const happyHour: Appt = { apptId: `happy-${++made}`, doctor: 'lounge', start: ctx.violation.range?.start ?? 0, end: ctx.violation.range?.end ?? 0, patientName: 'Happy hour', kind: 'first' };
                log.push(`enter ${ctx.violation.instanceId}`);
                if (await ctx.apply(createChange(happyHour))) lounge.set(ctx.violation.instanceId, happyHour);
            },
            leave: async ctx => {
                log.push(`leave ${ctx.violation.instanceId}`);
                const happyHour = lounge.get(ctx.violation.instanceId);
                if (happyHour && (await ctx.apply({ kind: 'delete', before: [happyHour], after: [] }))) lounge.delete(ctx.violation.instanceId);
            },
        },
    });
    const options: RuleActionOptions<Appt> = { adapter: apptAdapter, rules: [busy], actions, range: WEEK, timeZone: CLINIC_ZONE };
    return { log, options };
}

const happyHours = (items: readonly Appt[]): string[] => items.filter(item => item.doctor === 'lounge').map(item => item.apptId);
const instance = (start: number): string => `concurrency:doctor|0|dr-a|${start}`;

describe('rule actions (T-32)', () => {
    it('a level range enters once, leaves when the count passes it, and re-enters when it falls back', async () => {
        const { log, options } = happyHourHost();
        // The third overlap enters the happy level: its hook creates the happy hour, and one undo removes both.
        const third = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), options);
        expect([third.allowed, happyHours(third.items), log]).toEqual([true, ['happy-1'], [`enter ${instance(x3.start)}`]]);
        expect(third.transitions.enter.map(v => v.level?.label)).toEqual(['happy']);
        expect(third.change && applySchedulerChange(third.items, invertSchedulerChange(third.change), apptAdapter)).toEqual([...CLINIC_APPOINTMENTS]);
        // A fourth stays in the range: nothing new runs.
        const fourth = await applyWithRules(third.items, createChange(x4), options);
        expect([happyHours(fourth.items), log.length, fourth.transitions]).toEqual([['happy-1'], 1, { enter: [], leave: [] }]);
        // A fifth leaves the range (the happy hour goes) and enters the busy level.
        const fifth = await applyWithRules(fourth.items, createChange(x5), options);
        expect([happyHours(fifth.items), log.at(-1)]).toEqual([[], `leave ${instance(x3.start)}`]);
        expect([fifth.transitions.leave.map(v => v.level?.label), fifth.transitions.enter.map(v => v.level?.label)]).toEqual([['happy'], ['busy']]);
        // Back to four: the range enters again, with a new happy hour.
        const back = await applyWithRules(fifth.items, { kind: 'delete', before: [x5], after: [] }, options);
        expect([happyHours(back.items), log.at(-1), back.transitions.leave.map(v => v.level?.label)]).toEqual([['happy-2'], `enter ${instance(x3.start)}`, ['busy']]);
    });

    it('a gate decides before the change commits: a Promise of block refuses it, the built-in block refuses and says why', async () => {
        const announced: string[] = [];
        // A gate cannot apply changes of its own: the change it judges has not happened yet.
        const approval = defineRuleActions<Appt>({ approval: { gate: async ctx => ((await ctx.apply(createChange(x4))) ? 'allow' : 'block') } });
        const needsApproval = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['approval'] }] });
        const options: RuleActionOptions<Appt> = { adapter: apptAdapter, rules: [needsApproval], actions: approval, range: WEEK, timeZone: CLINIC_ZONE, announce: message => announced.push(message) };
        const refused = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), options);
        expect([refused.allowed, refused.items, refused.change, refused.refusedBy.map(v => v.ruleId)]).toEqual([false, CLINIC_APPOINTMENTS, undefined, ['concurrency:doctor']]);
        // The same level with the built-in actions: block refuses with the violation's message; confirm asks, and a yes lets it through.
        const blocking = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'error', actions: ['mark', 'block'] }] });
        const blocked = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...options, rules: [blocking] });
        expect([blocked.allowed, announced]).toEqual([false, [expect.stringMatching(/^dr-a: 3 of max 2 at once, /)]]);
        const asked: string[] = [];
        const confirming = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['confirm'] }] });
        const confirm = (message: string): Promise<boolean> => Promise.resolve(asked.push(message) > 1);
        const confirmOptions = { ...options, rules: [confirming], confirm };
        expect((await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), confirmOptions)).allowed).toBe(false);
        expect((await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), confirmOptions)).allowed).toBe(true);
        // On a server nobody can be asked: confirm lets the change through (the client asked), notify has nobody to tell.
        const notifying = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'info', actions: ['notify'] }] });
        const toasts: string[] = [];
        expect((await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...options, rules: [confirming], confirm: undefined })).allowed).toBe(true);
        await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...options, rules: [notifying], toast: message => toasts.push(message) });
        expect(toasts).toEqual([expect.stringMatching(/^dr-a: 3 of max 2 at once, /)]);
        // The rules judge a hook's change too: one they block is not applied, and the user's change still is.
        const host = happyHourHost();
        const noLounge: SchedulerRule<Appt> = {
            id: 'no-lounge', perItem: true,
            check: ctx => ctx.occurrences.filter(occurrence => occurrence.item.doctor === 'lounge').map(occurrence => ctx.violation({ occurrences: [occurrence], severity: 'error', actions: ['block'] })),
        };
        const guarded = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...host.options, rules: [busy, noLounge], announce: message => announced.push(message) });
        expect([guarded.allowed, happyHours(guarded.items), guarded.items.length, host.log]).toEqual([true, [], CLINIC_APPOINTMENTS.length + 1, [`enter ${instance(x3.start)}`]]);
    });

    it('an action name nobody registered throws in dev mode; a handler that re-triggers itself stops at depth 3', async () => {
        vi.stubGlobal('ngDevMode', true);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const unknown = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'info', actions: ['createHapyHour'] }] });
        await expect(applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { adapter: apptAdapter, rules: [unknown], range: WEEK, timeZone: CLINIC_ZONE }))
            .rejects.toThrow(/unknown rule action "createHapyHour" in rule "concurrency:doctor"/);
        // Every new visit gets a follow-up an hour later, which is a new visit too.
        const everyVisit: SchedulerRule<Appt> = { id: 'every-visit', perItem: true, check: ctx => ctx.occurrences.map(occurrence => ctx.violation({ occurrences: [occurrence], actions: ['followUp'] })) };
        const followUp = defineRuleActions<Appt>({
            followUp: async (ctx: RuleActionContext<Appt>) => {
                const [key] = ctx.violation.occurrenceKeys;
                const [apptId] = key.split('@');
                // Each follow-up an hour after the visit it follows: first at 08:00, first+ at 09:00, …
                await ctx.apply(createChange(visit(`${apptId}+`, 'dr-b', 9 + apptId.length - 'first'.length, 0)));
            },
        });
        const chain = await applyWithRules([], createChange(visit('first', 'dr-b', 8, 0)), { adapter: apptAdapter, rules: [everyVisit], actions: followUp, range: WEEK, timeZone: CLINIC_ZONE });
        expect(chain.items.map(item => item.apptId)).toEqual(['first', 'first+', 'first++', 'first+++']);
        expect(chain.change?.changes).toHaveLength(4);
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/"followUp" .* deeper than 3/));
        // A chain that ends by itself at depth 3 (the last follow-up needs none) is not cut short.
        error.mockClear();
        const shortChain = { ...everyVisit, when: (appt: Appt) => appt.apptId !== 'first+++' };
        const ended = await applyWithRules([], createChange(visit('first', 'dr-b', 8, 0)), { adapter: apptAdapter, rules: [shortChain], actions: followUp, range: WEEK, timeZone: CLINIC_ZONE });
        expect([ended.items.length, error.mock.calls]).toEqual([4, []]);
        // In production an unknown action does nothing.
        vi.stubGlobal('ngDevMode', false);
        expect((await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { adapter: apptAdapter, rules: [unknown], range: WEEK, timeZone: CLINIC_ZONE })).allowed).toBe(true);
    });
});

describe('rule actions on a server (T-33)', () => {
    it('runRuleActions runs the same enter and leave hooks for the same change as the scheduler', async () => {
        const hooks = (calls: string[]) => ({
            enter: (ctx: RuleActionContext<Appt>) => { calls.push(`enter ${ctx.violation.level?.label}`); },
            leave: (ctx: RuleActionContext<Appt>) => { calls.push(`leave ${ctx.violation.level?.label}`); },
        });
        // The busy level's mark is hooked too, so one change both leaves a level and enters another.
        const record = (calls: string[]) => defineRuleActions<Appt>({ createHappyHour: hooks(calls), mark: hooks(calls) });
        const base = { adapter: apptAdapter, rules: [busy], range: WEEK, timeZone: CLINIC_ZONE };
        const four = [...CLINIC_APPOINTMENTS, x3, x4];
        const changes: SchedulerChange<Appt>[] = [createChange(x3), createChange(x5), { kind: 'delete', before: [x5], after: [] }];
        const starts = [CLINIC_APPOINTMENTS, four, [...four, x5]];
        const ui: string[] = [];
        const server: string[] = [];
        for (const [index, change] of changes.entries()) {
            await applyWithRules(starts[index], change, { ...base, actions: record(ui) });
            const before = validateSchedule(starts[index], base).violations;
            const after = validateSchedule(applySchedulerChange(starts[index], change, apptAdapter), base).violations;
            await runRuleActions(ruleTransitions(before, after), change, { actions: record(server) });
        }
        expect(server).toEqual(ui);
        expect(ui).toEqual(['enter happy', 'leave happy', 'enter busy', 'leave busy', 'enter happy']);
        // A hook's change goes through the server's own apply; with none, it is not applied.
        const applied: boolean[] = [];
        const applying = defineRuleActions<Appt>({ createHappyHour: async ctx => { applied.push(await ctx.apply(createChange(x4))); } });
        const entered = ruleTransitions([], validateSchedule(four, base).violations);
        await runRuleActions(entered, createChange(x3), { actions: applying });
        await runRuleActions(entered, createChange(x3), { actions: applying, apply: () => Promise.resolve(true) });
        expect(applied).toEqual([false, true]);
    });
});
