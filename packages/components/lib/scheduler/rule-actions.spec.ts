import { afterEach, describe, expect, it, vi } from 'vitest';
import { applySchedulerChange, createChange, invertSchedulerChange } from './changes';
import type { SchedulerChange } from './changes';
import { applyWithRules, defineRuleActions, ruleTransitions, runRuleActions } from './rule-actions';
import type { RuleActionContext, RuleActionOptions } from './rule-actions';
import { validateSchedule } from './rules';
import type { SchedulerRule, SchedulerViolation } from './rules';
import { concurrency, coverage } from './rules-builtin';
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
            // An item joining at the front moves the instance's start, and so its id: the happy hour follows it.
            move: ctx => {
                const from = ctx.previous?.instanceId ?? '';
                log.push(`move ${from} ${ctx.violation.instanceId}`);
                const happyHour = lounge.get(from);
                lounge.delete(from);
                if (happyHour) lounge.set(ctx.violation.instanceId, happyHour);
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
        // One joining earlier keeps the level (no leave, no enter) but moves its start; a fifth then ends it, and its happy hour goes.
        const x0 = visit('x0', 'dr-a', 9, 12);
        const moving = happyHourHost();
        const started = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), moving.options);
        const earlier = await applyWithRules(started.items, createChange(x0), moving.options);
        expect([happyHours(earlier.items), earlier.transitions.enter, earlier.transitions.leave, moving.log.at(-1)]).toEqual([['happy-1'], [], [], `move ${instance(x3.start)} ${instance(x0.start)}`]);
        const crowded = await applyWithRules(earlier.items, createChange(x4), moving.options);
        expect([happyHours(crowded.items), moving.log.at(-1)]).toEqual([[], `leave ${instance(x0.start)}`]);
        // A move a hook's change makes is reported with the rest.
        const joinEarly = defineRuleActions<Appt>({ createHappyHour: async ctx => { await ctx.apply(createChange(x0)); } });
        const joined = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...options, actions: joinEarly });
        expect(joined.transitions.move.map(({ from, to }) => [from.instanceId, to.instanceId])).toEqual([[instance(x3.start), instance(x0.start)]]);
        // A fourth stays in the range: nothing new runs.
        const fourth = await applyWithRules(third.items, createChange(x4), options);
        expect([happyHours(fourth.items), log.length, fourth.transitions]).toEqual([['happy-1'], 1, { enter: [], leave: [], move: [] }]);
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
        // Three already stored at once (data from before the rule): a fourth joining them is refused too, though the level already applies.
        const fourthJoins = await applyWithRules([...CLINIC_APPOINTMENTS, x3], createChange(x4), { ...options, rules: [blocking] });
        expect([fourthJoins.allowed, fourthJoins.refusedBy.map(v => v.occurrenceKeys.length)]).toEqual([false, [4]]);
        // Joining at the front moves the instance, and is refused as well; a change elsewhere is not judged by it.
        const atFront = await applyWithRules([...CLINIC_APPOINTMENTS, x3], createChange(visit('x0', 'dr-a', 9, 12)), { ...options, rules: [blocking] });
        const elsewhere = await applyWithRules([...CLINIC_APPOINTMENTS, x3], createChange(visit('y1', 'dr-b', 14, 0)), { ...options, rules: [blocking] });
        expect([atFront.allowed, elsewhere.allowed]).toEqual([false, true]);
        // An instance reported twice (from each of its items) asks once.
        const questions: string[] = [];
        const doctorDay: SchedulerRule<Appt> = {
            id: 'dr-c-day', check: ctx => {
                const visits = ctx.occurrences.filter(o => o.item.doctor === 'dr-c');
                return visits.map(() => ctx.violation({ occurrences: visits, instanceId: 'dr-c-day', actions: ['confirm'], message: 'dr-c is busy' }));
            },
        };
        const askOnce = { ...options, rules: [doctorDay], confirm: (message: string) => Promise.resolve(questions.push(message) > 0) };
        await applyWithRules([visit('c1', 'dr-c', 9, 0)], createChange(visit('c2', 'dr-c', 11, 0)), askOnce);
        expect(questions).toEqual(['dr-c is busy']);
        // Taking items out of a conflict makes nothing worse: deleting from the front or the middle of four is allowed.
        const four = [...CLINIC_APPOINTMENTS, x3, x4];
        const [front] = four;
        const fewer = await Promise.all([front, x3].map(item => applyWithRules(four, { kind: 'delete', before: [item], after: [] }, { ...options, rules: [blocking] })));
        expect(fewer.map(result => result.allowed)).toEqual([true, true]);
        // An item moved from one doctor's conflict into another's (three stored there already) is new there: refused.
        const drB = visit('y1', 'dr-b', 9, 15);
        const reassigned = await applyWithRules([...four, drB, visit('y2', 'dr-b', 9, 20), visit('y3', 'dr-b', 9, 25)], { kind: 'update', before: [x3], after: [{ ...x3, doctor: 'dr-b' }] }, { ...options, rules: [blocking] });
        expect(reassigned.refusedBy.map(v => [v.key, v.occurrenceKeys])).toEqual([['dr-b', ['x3', 'y1', 'y2', 'y3']]]);
        // Falling from three at once to a double booking asks nothing, though the double level starts.
        questions.length = 0;
        const doubleOrMore = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 2, severity: 'warning', actions: ['confirm'] }, { atLeast: 3, severity: 'error', actions: ['mark'] }] });
        const fell = await applyWithRules([...CLINIC_APPOINTMENTS, x3], { kind: 'delete', before: [x3], after: [] }, { ...askOnce, rules: [doubleOrMore] });
        expect([fell.allowed, fell.transitions.enter.map(v => v.level?.index), questions]).toEqual([true, [0], []]);
        // A gap (no items) is worse when it reaches new time: shortening the only visit is refused, lengthening it is not.
        const staffed = coverage<Appt>({ dimension: 'doctor', min: 1, actions: ['block'] });
        const shift = visit('s1', 'dr-b', 9, 0, 60);
        const edit = (minutes: number): SchedulerChange<Appt> => ({ kind: 'update', before: [shift], after: [{ ...shift, end: shift.start + minutes * MINUTE }] });
        const gaps = await Promise.all([30, 120].map(minutes => applyWithRules([shift], edit(minutes), { ...options, rules: [staffed] })));
        expect(gaps.map(result => result.allowed)).toEqual([false, true]);
        // An instance with neither items nor a span is worse only when it starts.
        const budget: SchedulerRule<Appt> = { id: 'budget', check: ctx => (ctx.occurrences.length > 4 ? [ctx.violation({ actions: ['block'], instanceId: 'budget' })] : []) };
        const visits = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'].map((id, index) => visit(id, 'dr-c', 8 + index, 0));
        const fifth = await applyWithRules(visits.slice(0, 4), createChange(visits[4]), { ...options, rules: [budget] });
        const sixth = await applyWithRules(visits.slice(0, 5), createChange(visits[5]), { ...options, rules: [budget] });
        expect([fifth.allowed, sixth.allowed]).toEqual([false, true]);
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
        const unknownOptions = { adapter: apptAdapter, rules: [unknown], range: WEEK, timeZone: CLINIC_ZONE };
        await expect(applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), unknownOptions)).rejects.toThrow(/unknown rule action "createHapyHour" in rule "concurrency:doctor"/);
        const entered = ruleTransitions([], validateSchedule([...CLINIC_APPOINTMENTS, x3], unknownOptions).violations);
        await expect(runRuleActions(entered, createChange(x3), {})).rejects.toThrow(/unknown rule action "createHapyHour"/);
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
        // Every level the chain started is reported, the last one's too (its hooks did not run).
        expect(chain.transitions.enter.map(v => v.occurrenceKeys[0].split('@')[0])).toEqual(['first', 'first+', 'first++', 'first+++']);
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/"followUp" .* deeper than 3/));
        // A chain that ends by itself at depth 3 (the last follow-up needs none) is not cut short.
        error.mockClear();
        const shortChain = { ...everyVisit, when: (appt: Appt) => appt.apptId !== 'first+++' };
        const ended = await applyWithRules([], createChange(visit('first', 'dr-b', 8, 0)), { adapter: apptAdapter, rules: [shortChain], actions: followUp, range: WEEK, timeZone: CLINIC_ZONE });
        expect([ended.items.length, error.mock.calls]).toEqual([4, []]);
        // Two applies at once both land, each on what the other left, and undo together.
        const twin: SchedulerRule<Appt> = { id: 'twin', perItem: true, when: appt => appt.apptId === 'solo', check: ctx => ctx.occurrences.map(o => ctx.violation({ occurrences: [o], actions: ['twins'] })) };
        const twins = defineRuleActions<Appt>({ twins: async ctx => { await Promise.all([ctx.apply(createChange(visit('t1', 'dr-b', 10, 0))), ctx.apply(createChange(visit('t2', 'dr-b', 11, 0)))]); } });
        const both = await applyWithRules([], createChange(visit('solo', 'dr-b', 9, 0)), { adapter: apptAdapter, rules: [twin], actions: twins, range: WEEK, timeZone: CLINIC_ZONE });
        expect([both.items.map(item => item.apptId), both.change && applySchedulerChange(both.items, invertSchedulerChange(both.change), apptAdapter)]).toEqual([['solo', 't1', 't2'], []]);
        // An apply the hook does not await still lands before the call returns; one made after it returned is not applied.
        error.mockClear();
        const applies: Promise<boolean>[] = [];
        const careless = defineRuleActions<Appt>({
            twins: ctx => {
                applies.push(ctx.apply(createChange(visit('t1', 'dr-b', 10, 0))));
                setTimeout(() => applies.push(ctx.apply(createChange(visit('t9', 'dr-b', 12, 0)))), 0);
            },
        });
        const loose = await applyWithRules([], createChange(visit('solo', 'dr-b', 9, 0)), { adapter: apptAdapter, rules: [twin], actions: careless, range: WEEK, timeZone: CLINIC_ZONE });
        await new Promise(resolve => setTimeout(resolve, 10));
        expect([loose.items.map(item => item.apptId), loose.change?.changes.length, await Promise.all(applies)]).toEqual([['solo', 't1'], 2, [true, false]]);
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/"twins" applied a change after applyWithRules returned/));
        // A chain of applies the hook did not await lands whole before the call returns, and the batch it returned does not change.
        const chained = defineRuleActions<Appt>({
            twins: ctx => {
                applies.push(ctx.apply(createChange(visit('t1', 'dr-b', 10, 0))).then(() => ctx.apply(createChange(visit('t2', 'dr-b', 11, 0)))));
            },
        });
        const whole = await applyWithRules([], createChange(visit('solo', 'dr-b', 9, 0)), { adapter: apptAdapter, rules: [twin], actions: chained, range: WEEK, timeZone: CLINIC_ZONE });
        const returned = [whole.items.map(item => item.apptId), whole.change?.changes.length];
        await new Promise(resolve => setTimeout(resolve, 10));
        expect([returned, whole.change?.changes.length]).toEqual([[['solo', 't1', 't2'], 3], 3]);
        // In production an unknown action does nothing.
        vi.stubGlobal('ngDevMode', false);
        expect((await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { adapter: apptAdapter, rules: [unknown], range: WEEK, timeZone: CLINIC_ZONE })).allowed).toBe(true);
    });
});

describe('ruleTransitions', () => {
    /** A level instance as the rules report it: rule, level, key, span and items. */
    const reported = (instanceId: string, level: number, start: number, end: number, items: string[]): SchedulerViolation => ({
        ruleId: 'concurrency:doctor', severity: 'warning', message: 'm', occurrenceKeys: items, dimension: 'doctor', key: 'dr-a',
        range: { start, end }, actions: ['track'], level: { index: level }, instanceId,
    });
    const gap = (instanceId: string, start: number, end: number): SchedulerViolation => ({ ...reported(instanceId, 0, start, end, []), ruleId: 'coverage:doctor' });

    it('an instance whose start moved over the same items (or a gap that shrank) moves; anything else leaves and enters', async () => {
        const moved = ruleTransitions(
            [reported('a@10', 0, 10, 20, ['a', 'b']), gap('g@0', 0, 30), reported('c@40', 0, 40, 50, ['c', 'd']), reported('e@60', 0, 60, 70, ['e', 'f']), reported('h@80', 0, 80, 90, ['h', 'i']), reported('h@80', 0, 80, 90, ['h', 'i'])],
            [reported('a@5', 0, 5, 20, ['a', 'b', 'x']), gap('g@10', 10, 30), reported('c@40|1', 1, 40, 50, ['c', 'd']), reported('e@65', 0, 65, 70, ['y', 'z']), reported('h@95', 0, 95, 99, ['h', 'i']), reported('h@95', 0, 95, 99, ['h', 'i'])],
        );
        expect([moved.move.map(({ from, to }) => [from.instanceId, to.instanceId]), moved.leave.map(v => v.instanceId), moved.enter.map(v => v.instanceId)])
            .toEqual([[['a@10', 'a@5'], ['g@0', 'g@10']], ['c@40', 'e@60', 'h@80'], ['c@40|1', 'e@65', 'h@95']]);
        // A server runs move hooks too, with the instance as it was.
        const seen: string[] = [];
        await runRuleActions(moved, createChange(x3), { actions: defineRuleActions<Appt>({ track: { move: ctx => { seen.push(`${ctx.previous?.instanceId} ${ctx.violation.instanceId}`); } } }) });
        expect(seen).toEqual(['a@10 a@5', 'g@0 g@10']);
        // A handler without a move hook leaves the old instance and enters the new one, so its enter and leave stay paired by id.
        const paired: string[] = [];
        const enterLeave = defineRuleActions<Appt>({ track: { enter: ctx => { paired.push(`enter ${ctx.violation.instanceId}`); }, leave: ctx => { paired.push(`leave ${ctx.violation.instanceId}`); } } });
        await runRuleActions(moved, createChange(x3), { actions: enterLeave });
        expect(paired).toEqual([
            'leave c@40', 'leave e@60', 'leave h@80', 'leave a@10', 'leave g@0',
            'enter a@5', 'enter g@10', 'enter c@40|1', 'enter e@65', 'enter h@95',
        ]);
        // In dev mode a move's action is checked as well.
        vi.stubGlobal('ngDevMode', true);
        await expect(runRuleActions({ enter: [], leave: [], move: moved.move }, createChange(x3), {})).rejects.toThrow(/unknown rule action "track"/);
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
