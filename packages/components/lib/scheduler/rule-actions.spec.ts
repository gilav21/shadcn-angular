import { afterEach, describe, expect, it, vi } from 'vitest';
import { applySchedulerChange, createChange, invertSchedulerChange } from './changes';
import type { SchedulerChange } from './changes';
import { applyWithRules, defineRuleActions, ruleTransitions, runRuleActions, validateChange } from './rule-actions';
import type { RuleActionContext, RuleActionError, RuleActionOptions, RuleGateContext } from './rule-actions';
import { validateSchedule } from './rules';
import type { SchedulerRule, SchedulerViolation } from './rules';
import { lockPast } from './rule-changes';
import { concurrency, coverage, duration, maxMinutesPerPeriod, minGap } from './rules-builtin';
import { SCHEDULER_EVENT_ADAPTER } from './adapter';
import type { SchedulerEvent } from './types';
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
        expect([happyHours(fourth.items), log.length, fourth.transitions.enter, fourth.transitions.leave, fourth.transitions.move]).toEqual([['happy-1'], 1, [], [], []]);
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
        // A day lengthened past its blocking cap is worse though it holds the same visits, and so is a blocked day lengthened further;
        // a day still under the cap, or a blocked one shortened, is not.
        const longDay = maxMinutesPerPeriod<Appt>({ dimension: 'doctor', period: 'day', levels: [{ atLeast: 60, severity: 'warning', actions: ['mark'] }, { atLeast: 90, severity: 'error', actions: ['mark', 'block'] }] });
        const morning = visit('d1', 'dr-d', 9, 0);
        const resized = (minutes: number): Appt => visit('d2', 'dr-d', 11, 0, minutes);
        const resize = (from: number, to: number): Promise<boolean> => applyWithRules([morning, resized(from)], { kind: 'update', before: [resized(from)], after: [resized(to)] }, { ...options, rules: [longDay] }).then(result => result.allowed);
        expect(await Promise.all([resize(40, 50), resize(40, 70), resize(70, 80), resize(70, 50)])).toEqual([true, false, false, true]);
        // A minimum goes further downwards, even onto its inclusive edge and in a band: a 30-minute rest lengthened to the 60 it is still
        // blocked at is better, shortened to 20 is worse.
        const shortRest = minGap<Appt>({ dimension: 'doctor', levels: [{ atLeast: 10, atMost: 60, severity: 'error', actions: ['block'] }] });
        const first = visit('g1', 'dr-g', 9, 0);
        const second = visit('g2', 'dr-g', 10, 0);
        const restTo = (minutes: number): Promise<boolean> => applyWithRules([first, second], { kind: 'update', before: [second], after: [{ ...second, start: first.end + minutes * MINUTE, end: first.end + (minutes + 30) * MINUTE }] }, { ...options, rules: [shortRest] }).then(result => result.allowed);
        // A bound read at the item's time is compared by how far past it the length is: 50 minutes against the morning's 30 is
        // further than 70 against the afternoon's 60, not as far as 100.
        const longVisit = duration<Appt>({ levels: [{ above: (...[, at]: [string, number]) => (at < jerusalem(7, 12, 0) ? 30 : 60), severity: 'error', actions: ['block'] }] });
        const morningVisit = visit('v1', 'dr-v', 9, 0, 50);
        const moveTo = (minutes: number): Promise<boolean> => applyWithRules([morningVisit], { kind: 'update', before: [morningVisit], after: [visit('v1', 'dr-v', 13, 0, minutes)] }, { ...options, rules: [longVisit] }).then(result => result.allowed);
        // A length band worded as too short goes further downwards: a 30-minute visit lengthened to 50 is better, cut to 20 worse.
        const shortVisit = duration<Appt>({ levels: [{ atLeast: 15, atMost: 60, severity: 'error', actions: ['block'] }] });
        const brief = visit('w1', 'dr-w', 9, 0);
        const lengthen = (minutes: number): Promise<boolean> => applyWithRules([brief], { kind: 'update', before: [brief], after: [visit('w1', 'dr-w', 9, 0, minutes)] }, { ...options, rules: [shortVisit] }).then(result => result.allowed);
        // A level with no edge holds every length past 0: lengthening is further, shortening is not.
        const anyVisit = duration<Appt>({ levels: [{ severity: 'error', actions: ['block'] }] });
        const resizeAny = (minutes: number): Promise<boolean> => applyWithRules([brief], { kind: 'update', before: [brief], after: [visit('w1', 'dr-w', 9, 0, minutes)] }, { ...options, rules: [anyVisit] }).then(result => result.allowed);
        expect(await Promise.all([restTo(60), restTo(20), moveTo(70), moveTo(100), lengthen(50), lengthen(20), resizeAny(60), resizeAny(20)])).toEqual([true, false, true, false, true, false, false, true]);
        // Without a measure, the same visits are worse only at a graver severity: renaming a patient asks nothing, marking one urgent blocks.
        const busyDay: SchedulerRule<Appt> = {
            id: 'busy-day', check: ctx => {
                const visits = ctx.occurrences.filter(o => o.item.doctor === 'dr-e');
                const urgent = visits.some(o => o.item.patientName.startsWith('Urgent'));
                return visits.length > 1 ? [ctx.violation({ occurrences: visits, instanceId: 'busy-day', severity: urgent ? 'error' : 'warning', actions: [urgent ? 'block' : 'confirm'], message: 'dr-e is busy' })] : [];
            },
        };
        const eDay = [visit('e1', 'dr-e', 9, 0), visit('e2', 'dr-e', 10, 0)];
        const renamePatient = (patientName: string): Promise<boolean> => applyWithRules(eDay, { kind: 'update', before: [eDay[0]], after: [{ ...eDay[0], patientName }] }, { ...askOnce, rules: [busyDay] }).then(result => result.allowed);
        questions.length = 0;
        expect([await renamePatient('Patient E'), await renamePatient('Urgent E'), questions]).toEqual([true, false, []]);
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
        await expect(runRuleActions({ enter: [], leave: [], move: moved.move, update: [] }, createChange(x3), {})).rejects.toThrow(/unknown rule action "track"/);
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

describe('hook timing (T-39)', () => {
    /** Three or more at once: each hook phase is logged with the instance and its count. */
    const crowd = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'info', actions: ['track'] }] });
    const tracking = (log: string[]) => defineRuleActions<Appt>({
        track: {
            enter: ctx => { log.push(`enter ${ctx.violation.instanceId} ${ctx.violation.value}`); },
            update: ctx => { log.push(`update ${ctx.previous?.value}→${ctx.violation.value} ${ctx.previous?.instanceId === ctx.violation.instanceId}`); },
            leave: ctx => { log.push(`leave ${ctx.violation.instanceId}`); },
        },
    });
    const base = { adapter: apptAdapter, rules: [crowd], range: WEEK, timeZone: CLINIC_ZONE };

    it('hooks run for local changes only: not on load, not for a remote delta, not on the client under server authority; a growing instance updates', async () => {
        const log: string[] = [];
        const options: RuleActionOptions<Appt> = { ...base, actions: tracking(log) };
        // Three at once already stored: a change elsewhere runs nothing for them.
        await applyWithRules([...CLINIC_APPOINTMENTS, x3], createChange(visit('y1', 'dr-b', 15, 0)), options);
        // Another user's change makes the third: it is marked (the transitions say so) but no hook runs.
        const remote = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...options, origin: 'remote' });
        const authority = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...options, ruleAuthority: 'server' });
        expect([log, remote.items.length, remote.transitions.enter.length, remote.change, authority.allowed, authority.transitions.enter.length]).toEqual([[], CLINIC_APPOINTMENTS.length + 1, 1, undefined, true, 1]);
        // Locally the third enters once, and a fourth joining it updates the same instance.
        await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), options);
        await applyWithRules([...CLINIC_APPOINTMENTS, x3], createChange(x4), options);
        expect(log).toEqual([`enter ${instance(x3.start)} 3`, 'update 3→4 true']);
        // One change that both grows dr-a's instance and starts dr-c's runs the update first.
        log.length = 0;
        const both = { kind: 'batch' as const, changes: [x5, ...['c1', 'c2', 'c3'].map(id => visit(id, 'dr-c', 11, 0))].map(item => createChange(item)) };
        await applyWithRules([...CLINIC_APPOINTMENTS, x3, x4], both, options);
        expect(log).toEqual(['update 4→5 true', expect.stringMatching(/^enter concurrency:doctor\|0\|dr-c\|\d+ 3$/)]);
        // The server runs the same update for the same change.
        const server: string[] = [];
        const before = validateSchedule([...CLINIC_APPOINTMENTS, x3], base).violations;
        const after = validateSchedule([...CLINIC_APPOINTMENTS, x3, x4], base).violations;
        await runRuleActions(ruleTransitions(before, after), createChange(x4), { actions: tracking(server) });
        expect(server).toEqual(['update 3→4 true']);
        // A span that grows at the same count, or a count that grows over the same span, updates as well; an unchanged one does not.
        const three = before.find(violation => violation.instanceId === instance(x3.start)) ?? before[0];
        const span = three.range ?? WEEK;
        const updates = (to: SchedulerViolation) => ruleTransitions([three], [to]).update.length;
        expect([updates({ ...three, range: { ...span, end: span.end + MINUTE } }), updates({ ...three, value: 4 }), updates(three)]).toEqual([1, 1, 0]);
    });

    it('a gate that throws, rejects or does not answer blocks and names the action; a hook that fails keeps the change and drops what it applied', async () => {
        const announced: string[] = [];
        const gated = (gate: () => Promise<'allow' | 'block'>, gateTimeout?: number) => applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), {
            ...base, gateTimeout, announce: message => announced.push(message),
            rules: [concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['approval'] }] })],
            actions: defineRuleActions<Appt>({ approval: { gate } }),
        });
        const throwing = await gated(() => { throw new Error('approvals down'); });
        const rejecting = await gated(() => Promise.reject(new Error('approvals down')));
        const silent = await gated(() => new Promise(() => undefined), 20);
        expect([throwing.allowed, rejecting.allowed, silent.allowed, throwing.items]).toEqual([false, false, false, CLINIC_APPOINTMENTS]);
        expect(announced).toEqual(['Rule action approval failed: Error: approvals down', 'Rule action approval failed: Error: approvals down', 'Rule action approval failed: Error: no answer within 20 ms']);
        // The time limit is the gate's own: a user who reads the question for longer is not refused, and a gate that hangs after asking still times out.
        const later = <R>(value: R) => new Promise<R>(resolve => setTimeout(() => resolve(value), 60));
        const asking = (gate: (ctx: RuleGateContext<Appt>) => Promise<'allow' | 'block'>) => applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), {
            ...base, gateTimeout: 20, confirm: () => later(true), prompt: () => later('flu season'),
            rules: [concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['confirm', 'override', 'approval'] }] })],
            actions: defineRuleActions<Appt>({ approval: { gate } }),
        });
        const patient = await asking(async () => 'allow');
        const hanging = await asking(async ctx => { await ctx.confirm('sure?'); return new Promise(() => undefined); });
        // Two questions open at once, the second asked 30 ms in: the clock stays stopped until the last is answered, and the gate still has its own time after.
        const overlapping = await asking(async ctx => {
            await Promise.all([ctx.confirm('first?'), new Promise(resolve => setTimeout(resolve, 30)).then(() => ctx.confirm('second?'))]);
            await new Promise(resolve => setTimeout(resolve, 10));
            return 'allow';
        });
        expect(overlapping.allowed).toBe(true);
        // The gate's own time adds up across its questions.
        const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
        const working = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), {
            ...base, gateTimeout: 100, confirm: () => later(true),
            rules: [concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['approval'] }] })],
            actions: defineRuleActions<Appt>({ approval: { gate: async ctx => { await pause(70); await ctx.confirm('sure?'); await pause(70); return 'allow' as const; } } }),
        });
        expect(working.allowed).toBe(false);
        // The default limit is not instant; `Infinity` and a limit past setTimeout's range set none.
        const slowGate = (gateTimeout?: number) => applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), {
            ...base, gateTimeout,
            rules: [concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['approval'] }] })],
            actions: defineRuleActions<Appt>({ approval: { gate: () => pause(30).then(() => 'allow' as const) } }),
        });
        expect((await Promise.all([undefined, Number.POSITIVE_INFINITY, 2 ** 40].map(slowGate))).map(result => result.allowed)).toEqual([true, true, true]);
        // A gate that ran out of time does not then ask the user.
        const askedLate: string[] = [];
        await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), {
            ...base, gateTimeout: 20, confirm: message => askedLate.push(message) > 0,
            rules: [concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['approval'] }] })],
            actions: defineRuleActions<Appt>({ approval: { gate: async ctx => { await pause(40); const yes = await ctx.confirm('late?'); return yes ? 'allow' as const : 'block' as const; } } }),
        });
        // Long after the gate wakes up and would ask.
        await pause(100);
        expect(askedLate).toEqual([]);
        // A gate that fails while its question is still open blocks at once.
        const failingWhileAsking = await asking(async ctx => { void ctx.confirm('sure?'); throw new Error('approvals down'); });
        // Its question still ends, and the stopped clock does not start again.
        await later(undefined);
        expect([patient.allowed, patient.change?.meta?.overrides?.[0].reason, hanging.allowed, failingWhileAsking.allowed]).toEqual([true, 'flu season', false, false]);
        const refused = await validateChange(CLINIC_APPOINTMENTS, createChange(x3), { ...base, rules: [concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['approval'] }] })], actions: defineRuleActions<Appt>({ approval: { gate: () => { throw new TypeError('no'); } } }) });
        expect(refused.gates.map(gate => [gate.action, gate.decision, String(gate.error)])).toEqual([['approval', 'block', 'TypeError: no']]);
        // An enter hook that creates the happy hour and then throws: the visit stays, the happy hour does not, and the error is reported.
        const errors: RuleActionError[] = [];
        const late: string[] = [];
        const failing = defineRuleActions<Appt>({ track: { enter: async ctx => { await ctx.apply(createChange(x4)); throw new Error('lounge closed'); }, update: ctx => { late.push(ctx.violation.instanceId); } } });
        // The fourth it applied would update the instance and pass an override gate: neither is kept.
        const overridden = concurrency<Appt>({ id: 'four', dimension: 'doctor', levels: [{ atLeast: 4, severity: 'warning', actions: ['override'] }] });
        const kept = await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...base, rules: [crowd, overridden], canOverride: () => true, actions: failing, onActionError: event => errors.push(event) });
        expect([kept.allowed, kept.items.map(item => item.apptId).slice(-1), kept.change?.changes.length, kept.change?.meta, kept.transitions.update, kept.transitions.enter.length, late]).toEqual([true, ['x3'], 1, undefined, [], 1, []]);
        expect(errors.map(event => [event.action, event.phase, event.instanceId, String(event.error)])).toEqual([['track', 'enter', instance(x3.start), 'Error: lounge closed']]);
        // Without a handler it is a dev-mode warning; on a server the other hooks still run.
        vi.stubGlobal('ngDevMode', true);
        const warned = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect((await applyWithRules(CLINIC_APPOINTMENTS, createChange(x3), { ...base, actions: failing })).allowed).toBe(true);
        expect(warned).toHaveBeenCalledWith(expect.stringMatching(/"track" failed in enter .*lounge closed/));
        const ran: string[] = [];
        const both = defineRuleActions<Appt>({ track: { leave: () => { throw new Error('gone'); }, enter: ctx => { ran.push(ctx.violation.instanceId); } } });
        const swapped = ruleTransitions(validateSchedule([...CLINIC_APPOINTMENTS, x3], base).violations, validateSchedule([...CLINIC_APPOINTMENTS, visit('x6', 'dr-a', 11, 0), visit('x7', 'dr-a', 11, 0), visit('x8', 'dr-a', 11, 0)], base).violations);
        await runRuleActions(swapped, createChange(x3), { actions: both, onActionError: event => errors.push(event) });
        expect([ran.length, errors.at(-1)?.phase]).toEqual([1, 'leave']);
    });

    it('a batch is gated once per rule and level; partial drops only the refused items and asks nothing twice', async () => {
        const doctors = Array.from({ length: 50 }, (...[, index]) => `dr-${index}`);
        const pairs = doctors.flatMap(doctor => [visit(`${doctor}-1`, doctor, 9, 0), visit(`${doctor}-2`, doctor, 9, 10)]);
        const copies = doctors.map(doctor => visit(`copy-${doctor}`, doctor, 9, 20));
        const batch: SchedulerChange<Appt> = { kind: 'batch', changes: copies.map(copy => createChange(copy)) };
        const asked: string[] = [];
        const confirming = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['confirm'] }] });
        const confirmed = await applyWithRules(pairs, batch, { ...base, rules: [confirming], confirm: message => asked.push(message) > 0 });
        expect([confirmed.allowed, asked.length, asked[0].split('\n').length, confirmed.items.length]).toEqual([true, 1, 50, 150]);
        // Each level is its own gate: one change making three at once for dr-a and four for dr-c asks twice.
        asked.length = 0;
        const twoLevels = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['confirm'] }, { atLeast: 4, severity: 'warning', actions: ['confirm'] }] });
        const both = await applyWithRules(CLINIC_APPOINTMENTS, { kind: 'batch', changes: [x3, ...['c1', 'c2', 'c3', 'c4'].map(id => visit(id, 'dr-c', 11, 0))].map(item => createChange(item)) }, { ...base, rules: [twoLevels], confirm: message => asked.push(message) > 0 });
        expect([both.allowed, asked.length]).toEqual([true, 2]);
        // An override carried for some of a group's instances does not pass the group.
        const overriding = { ...base, rules: [concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['override'] }] })], canOverride: (ctx: RuleGateContext<Appt>) => ctx.override !== undefined };
        const unexplained = await validateChange(pairs, batch, overriding);
        const carried = unexplained.refusedBy.map(violation => ({ instanceId: violation.instanceId, rule: violation.ruleId, reason: 'flu season' }));
        const [some, every] = await Promise.all([carried.slice(0, 1), carried].map(overrides => validateChange(pairs, batch, { ...overriding, overrides })));
        expect([unexplained.allowed, carried.length, some.allowed, every.allowed]).toEqual([false, 50, false, true]);
        // Only the first 25 doctors have two visits stored: their copies make three and are refused.
        const half = pairs.slice(0, 50);
        const blocking = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'error', actions: ['block'] }] });
        const mondays: SchedulerRule<Appt> = { id: 'monday-copies', perItem: true, when: appt => appt.apptId.startsWith('copy'), check: ctx => ctx.occurrences.map(o => ctx.violation({ occurrences: [o], actions: ['confirm', 'override'] })) };
        asked.length = 0;
        const partial = { ...base, rules: [mondays, blocking], confirm: (message: string) => asked.push(message) > 0, canOverride: () => true, batchPolicy: 'partial' as const };
        const kept = await applyWithRules(half, batch, partial);
        expect([kept.allowed, kept.dropped.map(appt => appt.apptId), kept.items.length, asked.length, kept.refusedBy.length, kept.change?.meta?.overrides?.map(override => override.rule)]).toEqual([true, copies.slice(0, 25).map(copy => copy.apptId).reverse(), 75, 1, 25, ['monday-copies']]);
        // The copies at one time are one monday-copies instance, so the retry keeps its one override. Every copy refused leaves nothing to write: the change is refused.
        expect((await applyWithRules(pairs, batch, partial)).allowed).toBe(false);
        const whole = await applyWithRules(half, batch, { ...partial, batchPolicy: 'whole' });
        expect([whole.allowed, whole.items, whole.dropped]).toEqual([false, half, []]);
        // An id that looks like another's occurrence key (an e-mail address, a room number) names only itself: refusing it keeps team.
        const noMailbox: SchedulerRule<Appt> = { id: 'no-mailbox', perItem: true, when: appt => appt.apptId.includes('@'), check: ctx => ctx.occurrences.map(o => ctx.violation({ occurrences: [o], actions: ['block'] })) };
        for (const mailbox of ['team@corp.com', 'team@12']) {
            const mailboxes = [visit(mailbox, 'dr-y', 9, 0), visit('team', 'dr-x', 9, 0)];
            const mailed = await applyWithRules([], { kind: 'batch', changes: mailboxes.map(item => createChange(item)) }, { ...base, rules: [noMailbox], batchPolicy: 'partial' });
            expect([mailed.allowed, mailed.dropped.map(appt => appt.apptId), mailed.items.map(appt => appt.apptId)]).toEqual([true, [mailbox], ['team']]);
        }
        // A series named by its own field (an ICS UID), and an override of it: each refused occurrence drops the item it is from, and only that one.
        const rounds = (id: string, day: number, hour: number, extra: Partial<SchedulerEvent> = {}): SchedulerEvent =>
            ({ id, title: 'Rounds', start: new Date(jerusalem(day, hour)).toISOString(), end: new Date(jerusalem(day, hour + 1)).toISOString(), ...extra });
        const lunch = rounds('row-2', 7, 12, { title: 'Lunch' });
        const noRounds: SchedulerRule<SchedulerEvent> = { id: 'no-rounds', perItem: true, when: event => event.title === 'Rounds', check: ctx => ctx.occurrences.map(o => ctx.violation({ occurrences: [o], actions: ['block'] })) };
        const events = { adapter: SCHEDULER_EVENT_ADAPTER, rules: [noRounds], range: WEEK, timeZone: CLINIC_ZONE, batchPolicy: 'partial' as const };
        const master = rounds('row-1', 7, 9, { seriesId: 'uid-abc', rrule: 'FREQ=DAILY;COUNT=2' });
        const ward = { ...master, title: 'Ward round' };
        const override = rounds('row-3', 8, 11, { seriesId: 'uid-abc', recurrenceId: master.start.replace('07T', '08T') });
        const moved = { ...override, id: 'row-4', title: 'Moved round' };
        const written = await Promise.all([[[], [master, moved, lunch]], [[ward], [override, lunch]]].map(([stored, created]) => applyWithRules(stored, { kind: 'batch', changes: created.map(item => createChange(item)) }, events)));
        expect(written.map(result => [result.allowed, result.dropped.map(event => event.id), result.items.map(event => event.id)])).toEqual([[true, ['row-1'], ['row-4', 'row-2']], [true, ['row-3'], ['row-1', 'row-2']]]);
        // The refused override's occurrence is not its series': a cancellation in the same batch is kept.
        const ninthOff = { ...ward, exdates: [master.start.replace('07T', '09T')] };
        const cancelling = await applyWithRules([ward], { kind: 'batch', changes: [createChange(override), { kind: 'update', before: [ward], after: [ninthOff] }] }, events);
        expect([cancelling.allowed, cancelling.dropped.map(event => event.id), cancelling.items]).toEqual([true, ['row-3'], [ninthOff]]);
        // Nor is a single item's whose id reads like one of the series' keys: a rename of the series in the same batch is kept.
        const lookalike = rounds('uid-abc@12', 7, 15);
        const renamed = { ...ward, title: 'Ward round (B)' };
        const alike = await applyWithRules([ward], { kind: 'batch', changes: [createChange(lookalike), { kind: 'update', before: [ward], after: [renamed] }] }, events);
        expect([alike.allowed, alike.dropped.map(event => event.id), alike.items]).toEqual([true, ['uid-abc@12'], [renamed]]);
        // The server decides the same, and writes the change without the dropped items.
        const server = await validateChange(half, batch, { ...partial, confirm: undefined });
        expect([server.allowed, server.dropped, server.refusedBy.length, applySchedulerChange(half, server.change, apptAdapter).length]).toEqual([true, kept.dropped, 25, 75]);
        // Its record keeps the gates of every round: the refusal as well as what passed.
        // One copy is left out per round, the last refused first: 25 refusals, of 25 doctors down to 1.
        const shrinking = Array.from({ length: 25 }, (...[, index]) => ['block', 'block', 25 - index]);
        expect(server.gates.map(gate => [gate.action, gate.decision, gate.violations.length])).toEqual([['confirm', 'allow', 1], ['override', 'allow', 1], ...shrinking]);
        // A level whose instance changed with the drop is asked again, and both rounds are on the record.
        const counted: SchedulerRule<Appt> = {
            id: 'copy-count',
            check: ctx => {
                const count = ctx.occurrences.filter(o => o.item.apptId.startsWith('copy')).length;
                return count > 0 ? [ctx.violation({ actions: ['override'], instanceId: `copies-${count}` })] : [];
            },
        };
        const recount = await validateChange(half, batch, { ...partial, confirm: undefined, rules: [counted, ...partial.rules] });
        expect(recount.gates.filter(gate => gate.violation.ruleId === 'copy-count').map(gate => gate.violation.instanceId)).toEqual(Array.from({ length: 26 }, (...[, index]) => `copies-${50 - index}`));
        // Of two visits imported together where one fits, only the last goes.
        const fourAtOnce = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 4, severity: 'error', actions: ['block'] }] });
        const fits = await applyWithRules(CLINIC_APPOINTMENTS, { kind: 'create', before: [], after: [x3, x4] }, { ...base, rules: [fourAtOnce], batchPolicy: 'partial' });
        expect([fits.allowed, fits.dropped.map(appt => appt.apptId), fits.items.length]).toEqual([true, ['x4'], CLINIC_APPOINTMENTS.length + 1]);
        // A gap names no visit: the edit that opened it is dropped, and the rename beside it kept.
        const staffed = coverage<Appt>({ dimension: 'doctor', min: 1, actions: ['block'] });
        const s1 = visit('s1', 'dr-b', 9, 0, 60);
        // dr-c's visit in the same half hour is renamed in the same batch: same time, another doctor.
        const c1 = visit('c1', 'dr-c', 9, 30);
        const shortenAndRename: SchedulerChange<Appt> = { kind: 'batch', changes: [{ kind: 'update', before: [s1], after: [{ ...s1, end: s1.start + 30 * MINUTE }] }, { kind: 'update', before: [c1], after: [{ ...c1, patientName: 'Dana Levi' }] }] };
        const gapped = await applyWithRules([s1, c1], shortenAndRename, { ...base, rules: [staffed], batchPolicy: 'partial' });
        expect([gapped.allowed, gapped.dropped, gapped.items.map(appt => appt.patientName)]).toEqual([true, [{ ...s1, end: s1.start + 30 * MINUTE }], ['Patient s1', 'Dana Levi']]);
        // One rule's level with two actions for different instances is two gates: the blocking one, last, still refuses.
        const mixedActions: SchedulerRule<Appt> = { id: 'mixed', perItem: true, check: ctx => ctx.occurrences.filter(o => o.item.apptId.startsWith('copy-dr-1')).map(o => ctx.violation({ occurrences: [o], instanceId: o.key, actions: o.item.apptId === 'copy-dr-19' ? ['block'] : ['mark'] })) };
        expect((await applyWithRules(half, batch, { ...base, rules: [mixedActions] })).allowed).toBe(false);
        // canOverride judges each instance: a manager of dr-a alone cannot pass dr-c's three at once.
        const twoDoctors: SchedulerChange<Appt> = { kind: 'batch', changes: [x3, ...['c1', 'c2', 'c3'].map(id => visit(id, 'dr-c', 11, 0))].map(item => createChange(item)) };
        const overrideAtThree = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'warning', actions: ['override'] }] });
        const [scoped, manager] = await Promise.all([(ctx: RuleGateContext<Appt>) => ctx.violation.key === 'dr-a', () => true]
            .map(canOverride => validateChange(CLINIC_APPOINTMENTS, twoDoctors, { ...base, rules: [overrideAtThree], canOverride })));
        expect([scoped.allowed, manager.allowed, manager.overrides.length]).toEqual([false, true, 2]);
        // A refusal naming none of the change's items drops nothing: the change is refused.
        const budget: SchedulerRule<Appt> = { id: 'budget', check: ctx => (ctx.occurrences.length > 100 ? [ctx.violation({ actions: ['block'], instanceId: 'budget' })] : []) };
        expect((await applyWithRules(pairs, batch, { ...partial, rules: [budget] })).allowed).toBe(false);
        // A delete and an edit are dropped as the items they were: a past visit cannot go, a future one still moves.
        const past = CLINIC_APPOINTMENTS[0];
        const future = CLINIC_APPOINTMENTS[6];
        const mixed: SchedulerChange<Appt> = { kind: 'batch', changes: [{ kind: 'delete', before: [past], after: [] }, { kind: 'update', before: [future], after: [{ ...future, start: future.start + 60 * MINUTE, end: future.end + 60 * MINUTE }] }] };
        const locked = await applyWithRules(CLINIC_APPOINTMENTS, mixed, { ...base, rules: [lockPast<Appt>()], now: jerusalem(8, 0), batchPolicy: 'partial' });
        expect([locked.dropped, locked.items.length, locked.items.find(item => item.apptId === future.apptId)?.start]).toEqual([[past], CLINIC_APPOINTMENTS.length, future.start + 60 * MINUTE]);
        // A visit entered late is dropped and the cancellation beside it, all that is left, is still written.
        const tidy: SchedulerChange<Appt> = { kind: 'batch', changes: [{ kind: 'delete', before: [future], after: [] }, createChange(visit('late-entry', 'dr-b', 9, 0))] };
        const cancelled = await applyWithRules(CLINIC_APPOINTMENTS, tidy, { ...base, rules: [lockPast<Appt>()], now: jerusalem(8, 0), batchPolicy: 'partial' });
        expect([cancelled.allowed, cancelled.dropped.map(appt => appt.apptId), cancelled.items.length]).toEqual([true, ['late-entry'], CLINIC_APPOINTMENTS.length - 1]);
    });
});
