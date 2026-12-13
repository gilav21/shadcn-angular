/**
 * Rule actions (UC-32, UC-33, UC-45): what a level does when a change makes
 * it start or stop applying. An action name is any string; its handler may
 * `enter` (once, when a committed change makes a level start applying to a
 * key and span), `update` (when a later change grows or shrinks that same
 * instance), `leave` (when a change ends it) and `gate` (before a change
 * commits: allow or block it). The built-ins are handlers like any other:
 * `mark` is state only, `notify` toasts on enter, `confirm` asks, `block`
 * refuses and `override` takes a reason, as gates; `suggest` marks a level
 * whose refusal offers fixes (`suggestFixes`). Framework-free, so a server
 * runs the same hooks.
 */
import { applySchedulerChange } from './changes';
import type { RuleOverride, SchedulerBatchChange, SchedulerChange, SchedulerItemChange } from './changes';
import { devWarn, schedulerDevMode } from './dev';
import { intersects } from './markings';
import type { Interval } from './markings';
import { originalStartOf, toOccurrences } from './occurrences';
import { keysIn } from './rule-measures';
import { diffViolations, judgeChange, validateSchedule } from './rules';
import type { SchedulerViolation, ValidateScheduleOptions } from './rules';
import { ruleMessages } from './rules.locales';
import type { RuleMessages } from './rules.locales';

/** When a hook runs: `gate` before the change commits, `enter`/`update`/`leave`/`move` after. */
export type RuleActionPhase = 'gate' | HookPhase;

/** The phases that run after a change commits. */
export type HookPhase = 'enter' | 'update' | 'leave' | 'move';

/** What a gate decides. */
export type RuleGateResult = 'allow' | 'block';

/** What a hook gets. */
export interface RuleActionContext<T> {
    /** The level instance: its rule, level, key, span and items (`instanceId` is the idempotency key for a backend). */
    readonly violation: SchedulerViolation;
    /** The change that made the level start or stop applying (or, for a gate, that would). */
    readonly change: SchedulerChange<T>;
    readonly phase: RuleActionPhase;
    /** For `move` and `update`: the instance as it was (under its old `instanceId`, for `move`). */
    readonly previous?: SchedulerViolation;
    /**
     * Applies a further change. It goes through the rules like any other (gates
     * included) and is undone together with `change`; the hooks it triggers run
     * after the current one. Resolves to whether it was applied (never, in a gate).
     */
    apply(change: SchedulerChange<T>): Promise<boolean>;
    toast(message: string): void;
    /** Says something to screen readers (why a change was refused). */
    announce(message: string): void;
    /** Asks the user; resolves to their answer. */
    confirm(message: string): Promise<boolean>;
    /** Asks the user for a reason (an override's); resolves to what they wrote, or undefined when they gave none. */
    prompt(message: string): Promise<string | undefined>;
    /** Who makes the change: the host's `user`. */
    readonly user?: unknown;
}

/**
 * What a gate gets: a hook's context, and the change's override. One gate
 * decides every instance of one rule's level that the change reaches (UC-49:
 * a batch asks once); `violation` is the first of them. A gate that judges
 * per key or per instance (an approval, a permission) reads `violations`.
 */
export interface RuleGateContext<T> extends RuleActionContext<T> {
    /** Every instance this gate decides at once. */
    readonly violations: readonly SchedulerViolation[];
    /** The override the change carries (`change.meta.overrides`, or the options' `overrides`), when it carries one for every instance. */
    readonly override?: RuleOverride;
    /** Records that the instances were overridden (with the user's reason, or the carried override), for `change.meta.overrides`; the host's `user` wins over the override's. */
    recordOverride(override?: Pick<RuleOverride, 'reason' | 'user'>): void;
}

/** An action's hooks; each is optional. */
export interface RuleActionHandler<T> {
    enter?(ctx: RuleActionContext<T>): void | Promise<void>;
    leave?(ctx: RuleActionContext<T>): void | Promise<void>;
    /**
     * The level still applies to the same items, but its span start moved (an
     * item joined or left at the front), so its `instanceId` changed: state kept
     * per instance moves from `ctx.previous.instanceId` to `ctx.violation.instanceId`.
     * Without it, a move runs `leave` for the old instance and `enter` for the
     * new one, so `enter` and `leave` stay paired by id.
     */
    move?(ctx: RuleActionContext<T>): void | Promise<void>;
    /** The same instance still applies, but its span or value changed (a fourth joins a happy hour): `ctx.previous` is it as it was. */
    update?(ctx: RuleActionContext<T>): void | Promise<void>;
    /** Decides before the change commits. One that throws, rejects or does not answer within `gateTimeout` refuses it (UC-48). */
    gate?(ctx: RuleGateContext<T>): RuleGateResult | Promise<RuleGateResult>;
}

/** A plain function is shorthand for `{ enter }`. */
export type RuleActionHook<T> = (ctx: RuleActionContext<T>) => void | Promise<void>;

/** Handlers by action name. */
export type RuleActionRegistry<T> = Readonly<Record<string, RuleActionHandler<T>>>;

/**
 * Registers action handlers by name, for `applyWithRules` (the scheduler's
 * `[ruleActions]`) and `runRuleActions` on a server. A name of a built-in
 * (`mark`, `notify`, `confirm`, `block`, `override`, `suggest`) replaces it.
 * A gate decides every instance of a level at once: judge `ctx.violations`.
 *
 * @example
 * const actions = defineRuleActions<Booking>({
 *   createHappyHour: {
 *     enter: ctx => api.startHappyHour(ctx.violation.instanceId),
 *     move: ctx => api.renameHappyHour(ctx.previous!.instanceId, ctx.violation.instanceId),
 *     leave: ctx => api.cancelHappyHour(ctx.violation.instanceId),
 *   },
 *   approval: { gate: ctx => api.approve(ctx.violations).then(ok => (ok ? 'allow' : 'block')) },
 * });
 */
export function defineRuleActions<T>(actions: Readonly<Record<string, RuleActionHandler<T> | RuleActionHook<T>>>): RuleActionRegistry<T> {
    return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, typeof action === 'function' ? { enter: action } : action]));
}

/** What a gate asks or says: the message of each instance it decides, one per line. */
const told = <T>(ctx: RuleGateContext<T>): string => ctx.violations.map(violation => violation.message).join('\n');

function refuse<T>(ctx: RuleGateContext<T>): RuleGateResult {
    ctx.announce(told(ctx));
    return 'block';
}

/** Whether `canOverride` allows every instance the gate decides, each asked alone: a manager of one ward cannot override another's. */
async function mayOverride<T>(ctx: RuleGateContext<T>, host: RuleActionHost<T>): Promise<boolean> {
    const { canOverride } = host;
    if (canOverride === undefined) return false;
    for (const member of ctx.violations) {
        if (!(await canOverride({ ...ctx, violation: member, violations: [member] }))) return false;
    }
    return true;
}

/**
 * The built-in `override` gate (UC-46). When `canOverride` agrees, the change
 * passes, recording the override it carries (a server reading
 * `change.meta.overrides`) or a new one. Otherwise the user's reason lets it
 * through: a client redoing a change that carries an override is asked again,
 * a server (no `prompt`) refuses.
 */
async function overrideGate<T>(ctx: RuleGateContext<T>, host: RuleActionHost<T>): Promise<RuleGateResult> {
    if (await mayOverride(ctx, host)) {
        ctx.recordOverride(ctx.override);
        return 'allow';
    }
    const reason = (await ctx.prompt(told(ctx)))?.trim();
    if (!reason) return refuse(ctx);
    ctx.recordOverride({ reason });
    return 'allow';
}

function builtinActions<T>(host: RuleActionHost<T>): RuleActionRegistry<T> {
    return {
        mark: {},
        notify: { enter: ctx => ctx.toast(ctx.violation.message) },
        confirm: { gate: async ctx => ((await ctx.confirm(told(ctx))) ? 'allow' : 'block') },
        block: { gate: refuse },
        override: { gate: ctx => overrideGate(ctx, host) },
        suggest: {},
    };
}

/** The level instances a change starts, ends, moves and changes. */
export interface RuleTransitions {
    enter: SchedulerViolation[];
    leave: SchedulerViolation[];
    /** Instances that still apply under a new `instanceId` (their start moved). */
    move: RuleMove[];
    /** Instances that still apply under the same `instanceId` whose span or value changed. */
    update: RuleMove[];
}

/** One level instance before and after a change that moved or changed it. */
export interface RuleMove {
    from: SchedulerViolation;
    to: SchedulerViolation;
}

/**
 * Whether `to` is `from` carried on: the same rule, level and key, over time
 * that still meets, with an item in common (or, for a gap, no items at all).
 */
function continues(from: SchedulerViolation, to: SchedulerViolation): boolean {
    if (from.ruleId !== to.ruleId || from.level?.index !== to.level?.index || from.key !== to.key) return false;
    if (!from.range || !to.range || !intersects(from.range, to.range)) return false;
    const shared = from.occurrenceKeys.some(key => to.occurrenceKeys.includes(key));
    return shared || (from.occurrenceKeys.length === 0 && to.occurrenceKeys.length === 0);
}

/** One violation per instance: the first. */
function eachInstanceOnce(violations: readonly SchedulerViolation[]): SchedulerViolation[] {
    const seen = new Set<string>();
    return violations.filter(violation => !seen.has(violation.instanceId) && seen.add(violation.instanceId));
}

/**
 * The level instances that start (`enter`) and stop (`leave`) applying between
 * two evaluations, by `instanceId`: the same level of the same rule, key and
 * span start is the same instance, so an overlap that grows within its level
 * enters once. One whose start moved (an item joined or left at the front) is
 * matched by `continues` and `move`s instead of leaving and entering again.
 * One that keeps its id but whose span or value changed `update`s.
 *
 * @example const { enter, leave } = ruleTransitions(validateSchedule(before, options).violations, validateSchedule(after, options).violations);
 */
export function ruleTransitions(before: readonly SchedulerViolation[], after: readonly SchedulerViolation[]): RuleTransitions {
    const earlier = new Map(eachInstanceOnce(before).map(violation => [violation.instanceId, violation]));
    const update = eachInstanceOnce(after).flatMap(to => {
        const from = earlier.get(to.instanceId);
        return from !== undefined && changedWithin(from, to) ? [{ from, to }] : [];
    });
    const was = new Set(before.map(violation => violation.instanceId));
    const is = new Set(after.map(violation => violation.instanceId));
    const leave = eachInstanceOnce(before.filter(violation => !is.has(violation.instanceId)));
    const enter: SchedulerViolation[] = [];
    const move: RuleMove[] = [];
    for (const to of eachInstanceOnce(after.filter(violation => !was.has(violation.instanceId)))) {
        const index = leave.findIndex(from => continues(from, to));
        if (index < 0) {
            enter.push(to);
        } else {
            move.push({ from: leave[index], to });
            leave.splice(index, 1);
        }
    }
    return { enter, leave, move, update };
}

const changedWithin = (from: SchedulerViolation, to: SchedulerViolation): boolean =>
    from.range?.start !== to.range?.start || from.range?.end !== to.range?.end || from.value !== to.value;

/** What runs the hooks: the handlers and the host's ways to talk to the user. */
export interface RuleActionHost<T> {
    /** Handlers from `defineRuleActions`, over the built-ins. */
    actions?: RuleActionRegistry<T>;
    toast?(message: string): void;
    announce?(message: string): void;
    /** Asks the user. Without it (a server) `confirm` lets the change through: the client asked already. */
    confirm?(message: string): boolean | Promise<boolean>;
    /** Asks the user for a reason. Without it (a server) no reason is given, so `override` refuses unless `canOverride` allows. */
    prompt?(message: string): string | undefined | Promise<string | undefined>;
    /** Whether this user may override this level instance outright; on a server, whether it accepts the override the change carries. Called once per instance a gate decides (`ctx.violation`, alone in `ctx.violations`): the gate passes only when it allows every one. */
    canOverride?(ctx: RuleGateContext<T>): boolean | Promise<boolean>;
    /** Who makes the change, for change rules and overrides. */
    user?: unknown;
    /** How long a gate's own work may take, in ms, before it refuses the change (UC-48); time the user spends answering `confirm` or `prompt` does not count. `Infinity` (anything past about 24.8 days) sets none in effect. Default 10 000. */
    gateTimeout?: number;
    /** A hook that failed (UC-48): the change it ran for is kept, the changes it applied are not. Without it, a dev-mode warning. */
    onActionError?(event: RuleActionError): void;
}

/** A hook that threw or rejected: its action and phase, the instance and the error. */
export interface RuleActionError {
    action: string;
    phase: HookPhase;
    instanceId: string;
    error: unknown;
}

function reportFailure<T>(host: RuleActionHost<T>, job: HookJob<T>, error: unknown): void {
    const event: RuleActionError = { action: job.action, phase: job.phase, instanceId: job.violation.instanceId, error };
    if (host.onActionError) host.onActionError(event);
    else devWarn(`Rule action "${job.action}" failed in ${job.phase} for ${job.violation.instanceId}: ${String(error)}`);
}

/** One hook to run: an action of a level instance in a phase. */
interface HookJob<T> {
    phase: HookPhase;
    action: string;
    violation: SchedulerViolation;
    previous?: SchedulerViolation;
    change: SchedulerChange<T>;
    /** How many changes deep in a chain of actions it runs: 1 for the user's change. */
    depth: number;
}

/** In dev mode an action nobody registered is a mistake (a typo); in production it does nothing. */
function checkActions<T>(violations: readonly SchedulerViolation[], registry: RuleActionRegistry<T>): void {
    if (!schedulerDevMode()) return;
    const unknown = violations.flatMap(violation => violation.actions.filter(action => !Object.hasOwn(registry, action)).map(action => [action, violation.ruleId]));
    if (unknown.length === 0) return;
    const [action, ruleId] = unknown[0];
    throw new Error(`[scheduler] unknown rule action "${action}" in rule "${ruleId}": register it with defineRuleActions`);
}

type JobKind = Pick<HookJob<unknown>, 'phase' | 'action' | 'violation' | 'previous'>;

/**
 * Leaves first, so what a level undoes is gone before the next level starts;
 * then moves, updates, then enters; one job per action with a hook. An action
 * with no `move` hook leaves the old instance and enters the new one.
 */
function hookJobs<T>(transitions: RuleTransitions, change: SchedulerChange<T>, depth: number, registry: RuleActionRegistry<T>): HookJob<T>[] {
    const each = (violation: SchedulerViolation, phase: JobKind['phase']): JobKind[] => violation.actions.map(action => ({ phase, action, violation }));
    const leaves = transitions.leave.flatMap(violation => each(violation, 'leave'));
    const moves: JobKind[] = [];
    const enters: JobKind[] = [];
    for (const { from, to } of transitions.move) {
        for (const action of to.actions) {
            if (registry[action]?.move) {
                moves.push({ phase: 'move', action, violation: to, previous: from });
            } else {
                leaves.push({ phase: 'leave', action, violation: from });
                enters.push({ phase: 'enter', action, violation: to });
            }
        }
    }
    const updates = transitions.update.flatMap(({ from, to }) => to.actions.map((action): JobKind => ({ phase: 'update', action, violation: to, previous: from })));
    enters.push(...transitions.enter.flatMap(violation => each(violation, 'enter')));
    return [...leaves, ...moves, ...updates, ...enters].filter(job => registry[job.action]?.[job.phase] !== undefined).map(job => ({ ...job, change, depth }));
}

/**
 * The instances a change makes worse, whose gates decide it (UC-28: the
 * fourth booking is refused): one holding an item that no instance of its
 * rule and key held before; one over the same items that went further than
 * every instance it grew from (past a further level edge, or further past the
 * same one: a day lengthened over its blocking cap); or one without items (a
 * gap) reaching time that no gap of its rule and key covered. Taking an item
 * out of a conflict, or a conflict falling to a lower level, makes nothing
 * worse, so it is never refused.
 */
function gated(before: readonly SchedulerViolation[], after: readonly SchedulerViolation[]): SchedulerViolation[] {
    const earlier = new Map<string, SchedulerViolation[]>();
    for (const violation of before) {
        const list = earlier.get(groupOf(violation)) ?? [];
        list.push(violation);
        earlier.set(groupOf(violation), list);
    }
    return eachInstanceOnce(after.filter(violation => worse(violation, earlier.get(groupOf(violation)) ?? [])));
}

const groupOf = (violation: SchedulerViolation): string => JSON.stringify([violation.ruleId, violation.key]);

function worse(violation: SchedulerViolation, earlier: readonly SchedulerViolation[]): boolean {
    if (violation.occurrenceKeys.length > 0) {
        const grewFrom = earlier.filter(held => held.occurrenceKeys.some(key => violation.occurrenceKeys.includes(key)));
        const added = violation.occurrenceKeys.some(key => !grewFrom.some(held => held.occurrenceKeys.includes(key)));
        return added || grewFrom.every(held => further(violation, held));
    }
    // Without items or a span, only a new instance is worse.
    return !earlier.some(held => held.occurrenceKeys.length === 0 && (within(held.range, violation.range) || held.instanceId === violation.instanceId));
}

const SEVERITY_RANK: Readonly<Record<SchedulerViolation['severity'], number>> = { info: 0, warning: 1, error: 2 };

/**
 * Whether `violation` went further than `held`, an instance of its rule and
 * key over some of the same items, in its level's direction (a cap upwards, a
 * minimum rest downwards): another level is further when its edge is (a
 * higher cap); the same level, or one with the same edge, when the value is
 * further past the edge. That edge can differ where the bound depends on the
 * instant (more hours allowed at weekends), so the distance past it is
 * compared, never the raw value. A rule that gives no direction has it read
 * from the value: at or over its edge is upwards. A violation without a
 * measure is further only at a graver severity.
 */
function further(violation: SchedulerViolation, held: SchedulerViolation): boolean {
    const { value, bound } = violation;
    if (value === undefined || bound === undefined || held.value === undefined || held.bound === undefined) {
        return SEVERITY_RANK[violation.severity] > SEVERITY_RANK[held.severity];
    }
    const up = (violation.level?.direction ?? (value >= bound ? 'up' : 'down')) === 'up';
    if (violation.level?.index !== held.level?.index && bound !== held.bound) return up ? bound > held.bound : bound < held.bound;
    const past = up ? value - bound : bound - value;
    return past > (up ? held.value - held.bound : held.bound - held.value);
}

const within = (outer: Interval | undefined, inner: Interval | undefined): boolean =>
    outer !== undefined && inner !== undefined && outer.start <= inner.start && inner.end <= outer.end;

/** Every instance a set of transitions reaches, for `checkActions`. */
const touched = (transitions: RuleTransitions): SchedulerViolation[] => [...transitions.leave, ...transitions.enter, ...[...transitions.move, ...transitions.update].map(({ to }) => to)];

/** Pieces of a hook's context that do not depend on the job. */
interface HostCalls {
    toast(message: string): void;
    announce(message: string): void;
    confirm(message: string): Promise<boolean>;
    prompt(message: string): Promise<string | undefined>;
    readonly user?: unknown;
}

function hostCalls<T>(host: RuleActionHost<T>): HostCalls {
    return {
        toast: message => host.toast?.(message),
        announce: message => host.announce?.(message),
        confirm: async message => (host.confirm ? host.confirm(message) : true),
        prompt: async message => host.prompt?.(message),
        user: host.user,
    };
}

async function runHook<T>(registry: RuleActionRegistry<T>, job: HookJob<T>, calls: HostCalls, apply: (change: SchedulerChange<T>) => Promise<boolean>): Promise<void> {
    const { phase, violation, previous, change } = job;
    await registry[job.action][phase]?.({ ...calls, violation, previous, change, phase, apply });
}

/** One gate that ran on a change: the instances it decided, the action, what it decided, and what it threw when it failed. */
export interface RuleGateRecord {
    readonly violation: SchedulerViolation;
    readonly violations: readonly SchedulerViolation[];
    readonly action: string;
    readonly decision: RuleGateResult;
    /** What the gate threw or rejected with, or its timeout: it refused the change. */
    readonly error?: unknown;
}

/** What the gates of a change decided: the gates that ran, the instances that refused it, and the overrides that let it through. */
interface Verdict {
    gates: RuleGateRecord[];
    refusedBy?: readonly SchedulerViolation[];
    overrides: RuleOverride[];
}

/** What gates a change: the handlers, the host's calls, the overrides the change carries, the gate timeout and the messages. */
interface Gatekeeper<T> {
    registry: RuleActionRegistry<T>;
    calls: HostCalls;
    given: readonly RuleOverride[];
    timeout: number;
    messages: RuleMessages;
}

const overrideFor = (given: readonly RuleOverride[], violation: SchedulerViolation): RuleOverride | undefined =>
    given.find(override => override.instanceId === violation.instanceId && override.rule === violation.ruleId);

/** The instances one gate decides together: one rule's level, with its actions (UC-49). */
function gateGroups(entering: readonly SchedulerViolation[]): SchedulerViolation[][] {
    const groups = new Map<string, SchedulerViolation[]>();
    for (const violation of entering) {
        const id = JSON.stringify([violation.ruleId, violation.level?.index, violation.actions]);
        groups.set(id, [...(groups.get(id) ?? []), violation]);
    }
    return [...groups.values()];
}

const DEFAULT_GATE_TIMEOUT = 10_000;

/** The longest delay `setTimeout` keeps (about 24.8 days); a longer one fires at once. */
const MAX_DELAY = 2_147_483_647;

/**
 * A gate's time limit. It stops while the user is being asked, so a user who
 * reads a dialog for a minute is not refused: only the gate's own work (a
 * custom check, `canOverride`, a server call) counts (UC-48).
 */
interface GateClock {
    /** Rejects when the gate's own time has run out. */
    readonly expired: Promise<never>;
    /** Runs a question to the user with the clock stopped; once the gate has decided (it timed out), the user is not asked and `unanswered` is the answer. */
    asking<R>(question: () => Promise<R>, unanswered: R): Promise<R>;
    stop(): void;
}

function gateClock(ms: number): GateClock {
    let left = ms;
    let since = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let open = 0;
    let stopped = false;
    // Set by the executor below, which runs at once.
    let expire!: (reason: unknown) => void;
    const expired = new Promise<never>((...[, reject]: [(value: never) => void, (reason: unknown) => void]) => {
        expire = reject;
    });
    const run = (): void => {
        if (stopped) return;
        since = Date.now();
        timer = setTimeout(() => expire(new Error(`no answer within ${ms} ms`)), Math.min(left, MAX_DELAY));
    };
    const pause = (): void => {
        clearTimeout(timer);
        left -= Date.now() - since;
    };
    run();
    return {
        expired,
        async asking(question, unanswered) {
            if (stopped) return unanswered;
            if (open === 0) pause();
            open += 1;
            try {
                return await question();
            } finally {
                open -= 1;
                if (open === 0) run();
            }
        },
        stop: () => {
            stopped = true;
            clearTimeout(timer);
        },
    };
}

/** A gate's decision; one that throws, rejects or runs out of time blocks (UC-48). */
async function decide(gate: (clock: GateClock) => RuleGateResult | Promise<RuleGateResult>, timeout: number): Promise<{ decision: RuleGateResult; failure?: { error: unknown } }> {
    const clock = gateClock(timeout);
    try {
        return { decision: await Promise.race([Promise.resolve(clock).then(gate), clock.expired]) };
    } catch (error) {
        return { decision: 'block', failure: { error } };
    } finally {
        clock.stop();
    }
}

/** Instances already let through earlier in deciding one change, with the overrides that did it: a retry does not ask again. */
type Passed = Map<string, RuleOverride[]>;

/** Runs one group's gates; true when one of them refused. */
async function gateGroup<T>(group: readonly SchedulerViolation[], change: SchedulerChange<T>, keeper: Gatekeeper<T>, verdict: Verdict, passed: Passed): Promise<boolean> {
    const known = group.map(member => passed.get(member.instanceId));
    if (known.every((each): each is RuleOverride[] => each !== undefined)) {
        verdict.overrides.push(...known.flat());
        return false;
    }
    const [violation] = group;
    const recorded: RuleOverride[] = [];
    const recordOverride = (override?: Pick<RuleOverride, 'reason' | 'user'>): void => {
        recorded.push(...group.map(member => ({ instanceId: member.instanceId, rule: member.ruleId, reason: override?.reason, user: keeper.calls.user ?? override?.user })));
    };
    const carried = group.map(member => overrideFor(keeper.given, member));
    const override = carried.every(each => each !== undefined) ? carried[0] : undefined;
    const ctx: RuleGateContext<T> = { ...keeper.calls, violation, violations: group, change, phase: 'gate', apply: () => Promise.resolve(false), override, recordOverride };
    for (const action of violation.actions) {
        const gate = keeper.registry[action]?.gate;
        if (gate === undefined) continue;
        const { decision, failure } = await decide(clock => gate({
            ...ctx,
            confirm: message => clock.asking(() => ctx.confirm(message), false),
            prompt: message => clock.asking(() => ctx.prompt(message), undefined),
        }), keeper.timeout);
        if (failure) ctx.announce(keeper.messages.actionFailed({ key: '', value: String(failure.error), bound: '', when: '', label: action }));
        verdict.gates.push({ violation, violations: group, action, decision, ...(failure ? { error: failure.error } : {}) });
        if (decision === 'block') return true;
    }
    for (const member of group) passed.set(member.instanceId, recorded.filter(each => each.instanceId === member.instanceId));
    verdict.overrides.push(...recorded);
    return false;
}

/** Runs the gates of the levels a change reaches, one per rule and level, stopping at the first `block`. */
async function runGates<T>(entering: readonly SchedulerViolation[], change: SchedulerChange<T>, keeper: Gatekeeper<T>, passed: Passed): Promise<Verdict> {
    const verdict: Verdict = { gates: [], overrides: [] };
    for (const group of gateGroups(entering)) {
        if (await gateGroup(group, change, keeper, verdict, passed)) return { ...verdict, refusedBy: group, overrides: [] };
    }
    return verdict;
}

/** The overrides a change carries: `applyWithRules` puts them on the change it returns. */
const overridesOf = <T>(change: SchedulerChange<T>): readonly RuleOverride[] => change.meta?.overrides ?? [];

function gatekeeper<T>(options: RuleActionOptions<T>, given: readonly RuleOverride[]): Gatekeeper<T> {
    return {
        registry: { ...builtinActions<T>(options), ...options.actions },
        calls: hostCalls(options),
        given,
        timeout: options.gateTimeout ?? DEFAULT_GATE_TIMEOUT,
        messages: ruleMessages(options.messages ?? options.locale ?? 'en'),
    };
}

/**
 * Runs the `leave`, `move`, `update`, then `enter` hooks of `transitions`
 * for `change`: what a server runs after it wrote a change, so it acts exactly
 * where the scheduler does. A hook that fails is reported to `onActionError`
 * and the others still run. A hook's `ctx.apply` goes to `apply` (the server's
 * own write); without it nothing is applied. A change `apply` writes is the
 * server's to follow up: diff it and call `runRuleActions` for it too, as
 * `applyWithRules` does in the scheduler (and stop the chain as deep as it does).
 *
 * @example
 * const before = validateSchedule(stored, options).violations;
 * const after = validateSchedule(applySchedulerChange(stored, change, adapter), options).violations;
 * await runRuleActions(ruleTransitions(before, after), change, { actions, apply: next => db.write(next) });
 */
export async function runRuleActions<T>(
    transitions: RuleTransitions,
    change: SchedulerChange<T>,
    options: RuleActionHost<T> & { apply?(change: SchedulerChange<T>): boolean | Promise<boolean> },
): Promise<void> {
    const registry: RuleActionRegistry<T> = { ...builtinActions<T>(options), ...options.actions };
    checkActions(touched(transitions), registry);
    const calls = hostCalls(options);
    const apply = async (next: SchedulerChange<T>): Promise<boolean> => (options.apply ? options.apply(next) : false);
    for (const job of hookJobs(transitions, change, 1, registry)) {
        try {
            await runHook(registry, job, calls, apply);
        } catch (error) {
            reportFailure(options, job, error);
        }
    }
}

/** Options of `applyWithRules`: the rules' options, the host, and where the change comes from. */
export interface RuleActionOptions<T> extends ValidateScheduleOptions<T>, RuleActionHost<T> {
    /**
     * `remote`: a change another user made, arriving from the server; it is
     * applied and its levels marked, but no gate or hook runs (UC-45). Loading
     * data is not a change at all: `validateSchedule` marks it. Default `local`.
     */
    origin?: 'local' | 'remote';
    /**
     * `server`: the server runs `enter`/`update`/`leave` (`runRuleActions`),
     * so the client only gates and marks, and two open browsers never both act
     * (UC-52). No hook runs on the client, the built-in `notify` toast
     * included: the host toasts from the returned `transitions`. Default
     * `client`.
     */
    ruleAuthority?: 'client' | 'server';
    /**
     * `partial`: a change refused by a gate is retried without the items of the
     * instances that refused it, and those items are reported in `dropped`
     * (UC-49: a copied week keeps the copies that fit). Default `whole`: refuse it all.
     */
    batchPolicy?: 'whole' | 'partial';
}

/** What `applyWithRules` did. */
export interface RuleActionResult<T> {
    /** False when a gate refused the user's change; nothing was applied then. */
    allowed: boolean;
    /** The items after everything was applied (unchanged when refused). */
    items: readonly T[];
    /** The user's change and every change the actions applied, as one step to undo. Absent when refused, and for a `remote` change: another user's change is not this user's to undo. */
    change?: SchedulerBatchChange<T>;
    /**
     * Every level that started, stopped or moved along the way, change by
     * change: an instance one change started and a later one (a hook's) ended
     * is in both `enter` and `leave`.
     */
    transitions: RuleTransitions;
    /** The instances whose gate refused the change (empty when allowed), or, under `batchPolicy: 'partial'`, the instances whose refusal left items out. */
    refusedBy: SchedulerViolation[];
    /** The items `batchPolicy: 'partial'` left out of the change, as the change had them, in the order left out (the last first). */
    dropped: T[];
}

/** How deep a chain of changes made by actions may run hooks (UC-33). */
const MAX_DEPTH = 3;

/** A change checked against the rules: what it starts and ends, what its change rules say, and what its gates decided. */
interface Step<T> extends Verdict {
    items: readonly T[];
    violations: readonly SchedulerViolation[];
    /** What the change rules report about this change: they gate it but are never stored. */
    judged: readonly SchedulerViolation[];
    transitions: RuleTransitions;
}

/**
 * Applies `next` to `from` and checks it: the stored levels it starts or
 * makes worse, and every change-rule level it reaches, run their gates.
 */
async function checkStep<T>(from: readonly T[], before: readonly SchedulerViolation[], next: SchedulerChange<T>, options: RuleActionOptions<T>, keeper: Gatekeeper<T>, passed: Passed = new Map()): Promise<Step<T>> {
    const after = applySchedulerChange(from, next, options.adapter);
    const violations = validateSchedule(after, options).violations;
    const judged = judgeChange(from, after, next, options);
    checkActions([...violations, ...judged], keeper.registry);
    const verdict = await runGates([...gated(before, violations), ...judged], next, keeper, passed);
    return { items: after, violations, judged, transitions: ruleTransitions(before, violations), ...verdict };
}

/** A change decided under the batch policy: the step that decided it, the change as decided, and what was dropped and why. */
interface Decided<T> {
    step: Step<T>;
    /** Every gate that ran, over every retry. */
    gates: RuleGateRecord[];
    change: SchedulerChange<T>;
    dropped: T[];
    droppedBy: SchedulerViolation[];
}

/** Whether `key` is one of `item`'s occurrences, in a schedule where the `taken` keys are other items'. */
const ownsKey = <T>(item: T, key: string, options: RuleActionOptions<T>, taken: ReadonlySet<string>): boolean =>
    key === options.adapter.id(item) || originalStartOf(item, key, options.adapter, options.timeZone, taken) !== undefined;

/** The keys `items` show that no series owns: their overrides' occurrences, and their ids (a single item's key, which may read like a series'). */
function takenIn<T>(items: readonly T[], options: RuleActionOptions<T>): Set<string> {
    const keys = new Set<string>();
    for (const item of items) {
        keys.add(options.adapter.id(item));
        const recurrence = options.adapter.recurrence(item, options.timeZone);
        if (recurrence?.recurrenceId !== undefined && recurrence.seriesId) keys.add(`${recurrence.seriesId}@${recurrence.recurrenceId}`);
    }
    return keys;
}

/** A change's single changes, in order. */
const leavesOf = <T>(change: SchedulerChange<T>): SchedulerItemChange<T>[] => (change.kind === 'batch' ? change.changes.flatMap(leavesOf) : [change]);

/**
 * What `partial` can leave out of a change: one item a create adds (a copy),
 * or any other change whole. An update or delete is one edit: keeping part
 * of it (the cut-off half of a split series) would lose data.
 */
interface Piece<T> {
    leaf: SchedulerItemChange<T>;
    /** The created item, for a piece of a create. */
    item?: T;
}

const piecesOf = <T>(leaves: readonly SchedulerItemChange<T>[]): Piece<T>[] =>
    leaves.flatMap(leaf => (leaf.kind === 'create' ? leaf.after.map(item => ({ leaf, item })) : [{ leaf }]));

/** The items a piece involves, as stored and as written. */
const itemsOf = <T>(piece: Piece<T>): readonly T[] => (piece.item === undefined ? [...piece.leaf.before, ...piece.leaf.after] : [piece.item]);

/** The items a dropped piece is reported as: as written, or as they were for a delete. */
function writtenBy<T>(piece: Piece<T>): T[] {
    if (piece.item !== undefined) return [piece.item];
    return [...(piece.leaf.after.length > 0 ? piece.leaf.after : piece.leaf.before)];
}

function withoutPiece<T>(leaves: readonly SchedulerItemChange<T>[], piece: Piece<T>): SchedulerItemChange<T>[] {
    return leaves.flatMap(leaf => {
        if (leaf !== piece.leaf) return [leaf];
        const after = leaf.after.filter(item => item !== piece.item);
        return piece.item !== undefined && after.length > 0 ? [{ ...leaf, after }] : [];
    });
}

/** Whether a refusing instance names the piece: one of its occurrences is of the piece's items, or is the occurrence the piece edits. */
function names<T>(violation: SchedulerViolation, piece: Piece<T>, options: RuleActionOptions<T>, taken: ReadonlySet<string>): boolean {
    const keys = violation.occurrenceKeys;
    const edited = piece.item === undefined ? piece.leaf.occurrenceKey : undefined;
    return itemsOf(piece).some(item => keys.some(key => ownsKey(item, key, options, taken))) || (edited !== undefined && keys.includes(edited));
}

/** For a refusal that names no occurrence (a gap): whether the piece's items, as stored or as written, take time in its key and span. */
function touches<T>(violation: SchedulerViolation, piece: Piece<T>, options: RuleActionOptions<T>): boolean {
    const { dimension, range, key } = violation;
    if (dimension === undefined || range === undefined || key === undefined) return false;
    // Only occurrences that take time inside the span come back.
    return toOccurrences(itemsOf(piece), options.adapter, range, options.timeZone).occurrences
        .some(occurrence => keysIn(occurrence, dimension).includes(key));
}

/** A piece to leave out, and the refusing instances that name (or touch) it. */
interface Drop<T> {
    piece: Piece<T>;
    by: SchedulerViolation[];
}

function lastOf<E>(list: readonly E[], test: (each: E) => boolean): E | undefined {
    for (let index = list.length - 1; index >= 0; index -= 1) {
        if (test(list[index])) return list[index];
    }
    return undefined;
}

/**
 * The piece `partial` leaves out next, and the refusing instances that name
 * it: the last piece one of them names, or failing that the last that takes
 * time in one's key and span. None when nothing would be left.
 */
function nextDrop<T>(step: Step<T>, refusing: readonly SchedulerViolation[], leaves: readonly SchedulerItemChange<T>[], options: RuleActionOptions<T>): Drop<T> | undefined {
    const pieces = piecesOf(leaves);
    if (pieces.length < 2) return undefined;
    // A series does not own the keys other items show: a refused override, or a single item `desk@12`, names that item, not a series too.
    const taken = takenIn(step.items, options);
    const tests = [(violation: SchedulerViolation, piece: Piece<T>) => names(violation, piece, options, taken), (violation: SchedulerViolation, piece: Piece<T>) => touches(violation, piece, options)];
    for (const test of tests) {
        const piece = lastOf(pieces, each => refusing.some(violation => test(violation, each)));
        if (piece) return { piece, by: refusing.filter(violation => test(violation, piece)) };
    }
    return undefined;
}

/**
 * Checks a change, and under `batchPolicy: 'partial'` leaves out one piece at
 * a time, the last a refusing instance names (so of three copies where two
 * fit, only the third goes), until the rest passes. A change that would be
 * left with nothing, or whose refusal names and touches nothing, is refused.
 * A gate that let instances through is not asked again on a retry for those
 * instances; one whose instances changed with the drop is.
 */
async function decideChange<T>(items: readonly T[], before: readonly SchedulerViolation[], change: SchedulerChange<T>, options: RuleActionOptions<T>, keeper: Gatekeeper<T>): Promise<Decided<T>> {
    const passed: Passed = new Map();
    const first = await checkStep(items, before, change, options, keeper, passed);
    const decided: Decided<T> = { step: first, gates: [...first.gates], change, dropped: [], droppedBy: [] };
    if (options.batchPolicy !== 'partial') return decided;
    let leaves = leavesOf(change);
    for (let drop = nextDropOf(decided.step, leaves, options); drop; drop = nextDropOf(decided.step, leaves, options)) {
        leaves = withoutPiece(leaves, drop.piece);
        decided.dropped.push(...writtenBy(drop.piece));
        decided.droppedBy.push(...drop.by);
        decided.change = { kind: 'batch', changes: leaves };
        decided.step = await checkStep(items, before, decided.change, options, keeper, passed);
        decided.gates.push(...decided.step.gates);
    }
    return decided;
}

const nextDropOf = <T>(step: Step<T>, leaves: readonly SchedulerItemChange<T>[], options: RuleActionOptions<T>): Drop<T> | undefined =>
    (step.refusedBy === undefined ? undefined : nextDrop(step, step.refusedBy, leaves, options));

/** The running state of one `applyWithRules` call. */
interface Session<T> {
    items: readonly T[];
    violations: readonly SchedulerViolation[];
    applied: SchedulerChange<T>[];
    transitions: RuleTransitions;
    queue: HookJob<T>[];
    /** Settles when the last `apply` has: applies run one at a time. */
    pending: Promise<unknown>;
    /** Set when `applyWithRules` has returned: a later `apply` is not applied. */
    closed: boolean;
    /** The overrides that let the changes through. */
    overrides: RuleOverride[];
}

type Saved<T> = Pick<Session<T>, 'items' | 'violations' | 'transitions' | 'queue'> & { applied: number; overrides: number };

const save = <T>(session: Session<T>): Saved<T> => ({ ...session, queue: [...session.queue], applied: session.applied.length, overrides: session.overrides.length });

/** Puts a session back as it was before a hook that failed: the changes it applied are not kept (UC-48). */
function restore<T>(session: Session<T>, saved: Saved<T>): void {
    session.items = saved.items;
    session.violations = saved.violations;
    session.transitions = saved.transitions;
    session.queue = saved.queue;
    session.applied.length = saved.applied;
    session.overrides.length = saved.overrides;
}

const noTransitions = (): RuleTransitions => ({ enter: [], leave: [], move: [], update: [] });

/** A change from elsewhere (UC-45): applied and marked, with no gate and no hook. */
function applyRemote<T>(items: readonly T[], change: SchedulerChange<T>, options: RuleActionOptions<T>): RuleActionResult<T> {
    const after = applySchedulerChange(items, change, options.adapter);
    const transitions = ruleTransitions(validateSchedule(items, options).violations, validateSchedule(after, options).violations);
    return { allowed: true, items: after, transitions, refusedBy: [], dropped: [] };
}

/**
 * Applies a change the way the scheduler does (UC-32, UC-33, UC-45, UC-48,
 * UC-49): the gates of the levels it would start, move or add an item to run
 * first, once per rule and level, and may refuse it; then the `leave`,
 * `move`, `update` and `enter` hooks of the levels it ends, moves, changes
 * and starts run. A hook's `apply` it did not await still lands before the
 * call returns; one made after it returned is not applied (a dev warning). A
 * change a hook applies goes through the same steps, its hooks run after the
 * current one, and everything applied is one undo step. Hooks run at most
 * three changes deep: a deeper chain is applied but its hooks do not run,
 * with a dev-mode warning naming the action. A hook that throws keeps the
 * change, drops what the hook applied, and is reported to `onActionError`.
 * A `remote` change only marks; under `ruleAuthority: 'server'` no hook runs.
 *
 * @example
 * const result = await applyWithRules(bookings(), change, { adapter, rules, range, timeZone, actions, toast: m => toaster.show(m) });
 * if (result.allowed && result.change) { bookings.set([...result.items]); undoStack.push(result.change); }
 */
export async function applyWithRules<T>(items: readonly T[], change: SchedulerChange<T>, options: RuleActionOptions<T>): Promise<RuleActionResult<T>> {
    if (options.origin === 'remote') return applyRemote(items, change, options);
    const keeper = gatekeeper(options, overridesOf(change));
    const { registry } = keeper;
    const start = validateSchedule(items, options).violations;
    checkActions(start, registry);
    const decided = await decideChange(items, start, change, options, keeper);
    const first = decided.step;
    if (first.refusedBy) return { allowed: false, items, transitions: noTransitions(), refusedBy: [...first.refusedBy], dropped: [] };
    const queue = options.ruleAuthority === 'server' ? [] : hookJobs(first.transitions, decided.change, 1, registry);
    const session: Session<T> = { ...first, applied: [decided.change], queue, pending: Promise.resolve(), closed: false };
    await runSessionHooks(session, options, keeper);
    session.closed = true;
    const meta = session.overrides.length > 0 ? { meta: { overrides: session.overrides } } : {};
    return { allowed: true, items: session.items, change: { kind: 'batch', changes: session.applied, ...meta }, transitions: session.transitions, refusedBy: decided.droppedBy, dropped: decided.dropped };
}

/** Runs the queued hooks one by one, each with an `apply` that goes through the rules. */
async function runSessionHooks<T>(session: Session<T>, options: RuleActionOptions<T>, keeper: Gatekeeper<T>): Promise<void> {
    const { registry, calls } = keeper;
    for (let job = session.queue.shift(); job; job = session.queue.shift()) {
        const parent = job;
        // Each apply starts from the items the last one left, so two at once (Promise.all) both land.
        const apply = (next: SchedulerChange<T>): Promise<boolean> => {
            if (session.closed) {
                devWarn(`Rule action "${parent.action}" applied a change after applyWithRules returned, so it was not applied: await ctx.apply in the hook.`);
                return Promise.resolve(false);
            }
            const run = session.pending.then(async () => {
                const result = await checkStep(session.items, session.violations, next, options, keeper);
                if (result.refusedBy) return false;
                commit(session, result, next, parent, registry);
                return true;
            });
            session.pending = Promise.allSettled([run]);
            return run;
        };
        const saved = save(session);
        let failure: { error: unknown } | undefined;
        try {
            await runHook(registry, job, calls, apply);
        } catch (error) {
            failure = { error };
        }
        // An apply the hook did not await lands here, and its hooks are queued, before the next job;
        // one started after another settled (a chain the hook did not await) too.
        let settled: Promise<unknown>;
        do {
            settled = session.pending;
            await settled;
        } while (settled !== session.pending);
        if (failure) {
            restore(session, saved);
            reportFailure(options, job, failure.error);
        }
    }
}

/** Records a change a hook applied, and queues its hooks unless the chain is already too deep. */
function commit<T>(session: Session<T>, result: Step<T>, change: SchedulerChange<T>, parent: HookJob<T>, registry: RuleActionRegistry<T>): void {
    session.items = result.items;
    session.violations = result.violations;
    session.applied.push(change);
    session.overrides.push(...result.overrides);
    session.transitions = {
        enter: [...session.transitions.enter, ...result.transitions.enter],
        leave: [...session.transitions.leave, ...result.transitions.leave],
        move: [...session.transitions.move, ...result.transitions.move],
        update: [...session.transitions.update, ...result.transitions.update],
    };
    const jobs = hookJobs(result.transitions, change, parent.depth + 1, registry);
    if (parent.depth < MAX_DEPTH) {
        session.queue.push(...jobs);
    } else if (jobs.length > 0) {
        devWarn(`Rule action "${parent.action}" applied a change whose actions did not run: the chain of changes is deeper than ${MAX_DEPTH} (does it re-trigger itself?).`);
    }
}

/** Options of `validateChange`: the rules' options, the host (no `confirm` or `prompt` on a server) and the overrides to judge. */
export interface ValidateChangeOptions<T> extends RuleActionOptions<T> {
    /** Overrides to judge; default the ones the change carries in `meta.overrides`. */
    overrides?: readonly RuleOverride[];
}

/** What `validateChange` decided. */
export interface ChangeValidation<T> {
    /** False when a gate refused the change. */
    readonly allowed: boolean;
    /** The violations the change adds, its change rules' included. */
    readonly violationsAdded: SchedulerViolation[];
    readonly violationsRemoved: SchedulerViolation[];
    /** Every gate that ran, in order, up to the one that refused. */
    readonly gates: RuleGateRecord[];
    /** The level instances the change starts, ends, moves and changes: what `runRuleActions` runs after the write. */
    readonly transitions: RuleTransitions;
    /** The instances whose gate refused the change (empty when allowed), or, under `batchPolicy: 'partial'`, the instances whose refusal left items out. */
    readonly refusedBy: SchedulerViolation[];
    /** The overrides that let the change through, to store with it. */
    readonly overrides: RuleOverride[];
    /** The change to write: under `batchPolicy: 'partial'`, without the dropped items. */
    readonly change: SchedulerChange<T>;
    /** The items `batchPolicy: 'partial'` left out. */
    readonly dropped: T[];
}

/**
 * Checks a change the way the scheduler does, on a server, before writing it
 * (UC-51): the same violations, the same gates (a carried override passes
 * only when the server's own `canOverride` agrees), the same batch policy and
 * the same transitions. It runs no `enter`, `update`, `leave` or `move`
 * hook: write `change`, then pass `transitions` to `runRuleActions`.
 *
 * @example
 * const verdict = await validateChange(stored, change, { adapter, rules, range, timeZone, user, canOverride: ctx => isManager(user) });
 * if (!verdict.allowed) throw new SchedulerRuleRejection(verdict.refusedBy);
 */
export async function validateChange<T>(items: readonly T[], change: SchedulerChange<T>, options: ValidateChangeOptions<T>): Promise<ChangeValidation<T>> {
    const keeper = gatekeeper(options, options.overrides ?? overridesOf(change));
    const before = validateSchedule(items, options).violations;
    checkActions(before, keeper.registry);
    const { step, gates, change: decided, dropped, droppedBy } = await decideChange(items, before, change, options, keeper);
    const { added, removed } = diffViolations(before, step.violations);
    const refusedBy = step.refusedBy === undefined ? droppedBy : [...step.refusedBy];
    return {
        allowed: step.refusedBy === undefined, violationsAdded: [...added, ...step.judged], violationsRemoved: removed, gates,
        transitions: step.transitions, refusedBy, overrides: step.overrides, change: decided, dropped,
    };
}
