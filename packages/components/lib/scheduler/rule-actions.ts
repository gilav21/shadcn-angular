/**
 * Rule actions (UC-32, UC-33): what a level does when a change makes it start
 * or stop applying. An action name is any string; its handler may `enter`
 * (once, when a committed change makes a level start applying to a key and
 * span), `leave` (when a later change ends it) and `gate` (before a change
 * commits: allow or block it). The built-ins are handlers like any other:
 * `mark` is state only, `notify` toasts on enter, `confirm` asks and `block`
 * refuses, both as gates. Framework-free, so a server runs the same hooks.
 */
import { applySchedulerChange } from './changes';
import type { RuleOverride, SchedulerBatchChange, SchedulerChange } from './changes';
import { devWarn, schedulerDevMode } from './dev';
import { intersects } from './markings';
import type { Interval } from './markings';
import { diffViolations, judgeChange, validateSchedule } from './rules';
import type { SchedulerViolation, ValidateScheduleOptions } from './rules';

/** When a hook runs: `gate` before the change commits, `enter`/`leave`/`move` after. */
export type RuleActionPhase = 'gate' | 'enter' | 'leave' | 'move';

/** What a gate decides. */
export type RuleGateResult = 'allow' | 'block';

/** What a hook gets. */
export interface RuleActionContext<T> {
    /** The level instance: its rule, level, key, span and items (`instanceId` is the idempotency key for a backend). */
    readonly violation: SchedulerViolation;
    /** The change that made the level start or stop applying (or, for a gate, that would). */
    readonly change: SchedulerChange<T>;
    readonly phase: RuleActionPhase;
    /** For `move`: the instance as it was, under its old `instanceId`. */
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

/** What a gate gets: a hook's context, and the change's override of this instance. */
export interface RuleGateContext<T> extends RuleActionContext<T> {
    /** The override the change carries for this instance (`change.meta.overrides`, or the options' `overrides`). */
    readonly override?: RuleOverride;
    /** Records that this instance was overridden (with the user's reason, or the carried override), for `change.meta.overrides`. */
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
    gate?(ctx: RuleGateContext<T>): RuleGateResult | Promise<RuleGateResult>;
}

/** A plain function is shorthand for `{ enter }`. */
export type RuleActionHook<T> = (ctx: RuleActionContext<T>) => void | Promise<void>;

/** Handlers by action name. */
export type RuleActionRegistry<T> = Readonly<Record<string, RuleActionHandler<T>>>;

/**
 * Registers action handlers by name, for `applyWithRules` (the scheduler's
 * `[ruleActions]`) and `runRuleActions` on a server. A name of a built-in
 * (`mark`, `notify`, `confirm`, `block`) replaces it.
 *
 * @example
 * const actions = defineRuleActions<Booking>({
 *   createHappyHour: {
 *     enter: ctx => api.startHappyHour(ctx.violation.instanceId),
 *     move: ctx => api.renameHappyHour(ctx.previous!.instanceId, ctx.violation.instanceId),
 *     leave: ctx => api.cancelHappyHour(ctx.violation.instanceId),
 *   },
 *   approval: { gate: ctx => api.approve(ctx.violation).then(ok => (ok ? 'allow' : 'block')) },
 * });
 */
export function defineRuleActions<T>(actions: Readonly<Record<string, RuleActionHandler<T> | RuleActionHook<T>>>): RuleActionRegistry<T> {
    return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, typeof action === 'function' ? { enter: action } : action]));
}

function refuse<T>(ctx: RuleActionContext<T>): RuleGateResult {
    ctx.announce(ctx.violation.message);
    return 'block';
}

/**
 * The built-in `override` gate (UC-46). An override the change carries (a
 * server reading `change.meta.overrides`) passes only when `canOverride`
 * agrees. Otherwise `canOverride` lets the change through outright, or the
 * user's reason does; either is recorded for the server and for audit.
 */
async function overrideGate<T>(ctx: RuleGateContext<T>, host: RuleActionHost<T>): Promise<RuleGateResult> {
    const allowed = (await host.canOverride?.(ctx)) ?? false;
    if (ctx.override !== undefined) {
        if (!allowed) return refuse(ctx);
        ctx.recordOverride(ctx.override);
        return 'allow';
    }
    if (allowed) {
        ctx.recordOverride();
        return 'allow';
    }
    const reason = (await ctx.prompt(ctx.violation.message))?.trim();
    if (!reason) return refuse(ctx);
    ctx.recordOverride({ reason });
    return 'allow';
}

function builtinActions<T>(host: RuleActionHost<T>): RuleActionRegistry<T> {
    return {
        mark: {},
        notify: { enter: ctx => ctx.toast(ctx.violation.message) },
        confirm: { gate: async ctx => ((await ctx.confirm(ctx.violation.message)) ? 'allow' : 'block') },
        block: { gate: refuse },
        override: { gate: ctx => overrideGate(ctx, host) },
    };
}

/** The level instances a change starts and ends. */
export interface RuleTransitions {
    enter: SchedulerViolation[];
    leave: SchedulerViolation[];
    /** Instances that still apply under a new `instanceId` (their start moved). */
    move: RuleMove[];
}

/** One level instance before and after a change that moved its start. */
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
 *
 * @example const { enter, leave } = ruleTransitions(validateSchedule(before, options).violations, validateSchedule(after, options).violations);
 */
export function ruleTransitions(before: readonly SchedulerViolation[], after: readonly SchedulerViolation[]): RuleTransitions {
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
    return { enter, leave, move };
}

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
    /** Whether this user may override this level instance outright; on a server, whether it accepts the override the change carries. */
    canOverride?(ctx: RuleGateContext<T>): boolean | Promise<boolean>;
    /** Who makes the change, for change rules and overrides. */
    user?: unknown;
}

/** One hook to run: an action of a level instance in a phase. */
interface HookJob<T> {
    phase: 'enter' | 'leave' | 'move';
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
 * then moves, then enters; one job per action with a hook. An action with no
 * `move` hook leaves the old instance and enters the new one.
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
    enters.push(...transitions.enter.flatMap(violation => each(violation, 'enter')));
    return [...leaves, ...moves, ...enters].filter(job => registry[job.action]?.[job.phase] !== undefined).map(job => ({ ...job, change, depth }));
}

/**
 * The instances a change makes worse, whose gates decide it (UC-28: the
 * fourth booking is refused): one holding an item that no instance of its
 * rule and key held before, or one without items (a gap) reaching time that
 * no gap of its rule and key covered. Taking an item out of a conflict, or a
 * conflict falling to a lower level, makes nothing worse, so it is never refused.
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
    if (violation.occurrenceKeys.length > 0) return violation.occurrenceKeys.some(key => !earlier.some(held => held.occurrenceKeys.includes(key)));
    // Without items or a span, only a new instance is worse.
    return !earlier.some(held => held.occurrenceKeys.length === 0 && (within(held.range, violation.range) || held.instanceId === violation.instanceId));
}

const within = (outer: Interval | undefined, inner: Interval | undefined): boolean =>
    outer !== undefined && inner !== undefined && outer.start <= inner.start && inner.end <= outer.end;

/** Every instance a set of transitions reaches, for `checkActions`. */
const touched = (transitions: RuleTransitions): SchedulerViolation[] => [...transitions.leave, ...transitions.enter, ...transitions.move.map(({ to }) => to)];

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

/** One gate that ran on a change: the level instance, the action and what it decided. */
export interface RuleGateRecord {
    violation: SchedulerViolation;
    action: string;
    decision: RuleGateResult;
}

/** What the gates of a change decided: the gates that ran, the instance that refused it, and the overrides that let it through. */
interface Verdict {
    gates: RuleGateRecord[];
    refusedBy?: SchedulerViolation;
    overrides: RuleOverride[];
}

/** What gates a change: the handlers, the host's calls and the overrides the change carries. */
interface Gatekeeper<T> {
    registry: RuleActionRegistry<T>;
    calls: HostCalls;
    given: readonly RuleOverride[];
}

const overrideFor = (given: readonly RuleOverride[], violation: SchedulerViolation): RuleOverride | undefined =>
    given.find(override => override.instanceId === violation.instanceId && override.rule === violation.ruleId);

/** Runs the gates of the levels a change reaches, in order, stopping at the first `block`. */
async function runGates<T>(entering: readonly SchedulerViolation[], change: SchedulerChange<T>, keeper: Gatekeeper<T>): Promise<Verdict> {
    const verdict: Verdict = { gates: [], overrides: [] };
    const noApply = (): Promise<boolean> => Promise.resolve(false);
    for (const violation of entering) {
        const record = (override?: Pick<RuleOverride, 'reason' | 'user'>): void => {
            verdict.overrides.push({ instanceId: violation.instanceId, rule: violation.ruleId, reason: override?.reason, user: override?.user ?? keeper.calls.user });
        };
        const ctx: RuleGateContext<T> = { ...keeper.calls, violation, change, phase: 'gate', apply: noApply, override: overrideFor(keeper.given, violation), recordOverride: record };
        for (const action of violation.actions) {
            const gate = keeper.registry[action]?.gate;
            if (gate === undefined) continue;
            const decision = await gate(ctx);
            verdict.gates.push({ violation, action, decision });
            if (decision === 'block') return { ...verdict, refusedBy: violation, overrides: [] };
        }
    }
    return verdict;
}

/** The overrides a change carries: `applyWithRules` puts them on the change it returns. */
const overridesOf = <T>(change: SchedulerChange<T>): readonly RuleOverride[] => change.meta?.overrides ?? [];

function gatekeeper<T>(host: RuleActionHost<T>, given: readonly RuleOverride[]): Gatekeeper<T> {
    return { registry: { ...builtinActions<T>(host), ...host.actions }, calls: hostCalls(host), given };
}

/**
 * Runs the `leave`, `move`, then `enter` hooks of `transitions` for
 * `change`: what a server runs after it wrote a change, so it acts exactly
 * where the scheduler does. A hook's `ctx.apply` goes to `apply` (the server's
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
    for (const job of hookJobs(transitions, change, 1, registry)) await runHook(registry, job, calls, apply);
}

/** Options of `applyWithRules`: the rules' options, and the host. */
export interface RuleActionOptions<T> extends ValidateScheduleOptions<T>, RuleActionHost<T> {}

/** What `applyWithRules` did. */
export interface RuleActionResult<T> {
    /** False when a gate refused the user's change; nothing was applied then. */
    allowed: boolean;
    /** The items after everything was applied (unchanged when refused). */
    items: readonly T[];
    /** The user's change and every change the actions applied, as one step to undo. */
    change?: SchedulerBatchChange<T>;
    /**
     * Every level that started, stopped or moved along the way, change by
     * change: an instance one change started and a later one (a hook's) ended
     * is in both `enter` and `leave`.
     */
    transitions: RuleTransitions;
    /** The level instance whose gate refused the change: empty when allowed, else that one instance. */
    refusedBy: SchedulerViolation[];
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
async function checkStep<T>(from: readonly T[], before: readonly SchedulerViolation[], next: SchedulerChange<T>, options: RuleActionOptions<T>, keeper: Gatekeeper<T>): Promise<Step<T>> {
    const after = applySchedulerChange(from, next, options.adapter);
    const violations = validateSchedule(after, options).violations;
    const judged = judgeChange(from, after, next, options);
    checkActions([...violations, ...judged], keeper.registry);
    const verdict = await runGates([...gated(before, violations), ...judged], next, keeper);
    return { items: after, violations, judged, transitions: ruleTransitions(before, violations), ...verdict };
}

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

/**
 * Applies a change the way the scheduler does (UC-32, UC-33): the gates of the
 * levels it would start, move or add an item to run first and may refuse it;
 * then the `leave`, `move` and `enter` hooks of the levels it ends, moves
 * and starts run. A hook's `apply` it did not await still lands before the
 * call returns; one made after it returned is not applied (a dev warning). A change a hook applies
 * goes through the same steps, its hooks run after the current one, and
 * everything applied is one undo step. Hooks run at most three changes deep:
 * a deeper chain is applied but its hooks do not run, with a dev-mode warning naming the action. A hook
 * that throws rejects the call.
 *
 * @example
 * const result = await applyWithRules(bookings(), change, { adapter, rules, range, timeZone, actions, toast: m => toaster.show(m) });
 * if (result.allowed && result.change) { bookings.set([...result.items]); undoStack.push(result.change); }
 */
export async function applyWithRules<T>(items: readonly T[], change: SchedulerChange<T>, options: RuleActionOptions<T>): Promise<RuleActionResult<T>> {
    const keeper = gatekeeper(options, overridesOf(change));
    const { registry, calls } = keeper;
    const step = (from: readonly T[], before: readonly SchedulerViolation[], next: SchedulerChange<T>): Promise<Step<T>> => checkStep(from, before, next, options, keeper);
    const start = validateSchedule(items, options).violations;
    checkActions(start, registry);
    const first = await step(items, start, change);
    if (first.refusedBy) return { allowed: false, items, transitions: { enter: [], leave: [], move: [] }, refusedBy: [first.refusedBy] };
    const session: Session<T> = { ...first, applied: [change], queue: hookJobs(first.transitions, change, 1, registry), pending: Promise.resolve(), closed: false };
    for (let job = session.queue.shift(); job; job = session.queue.shift()) {
        const parent = job;
        // Each apply starts from the items the last one left, so two at once (Promise.all) both land.
        const apply = (next: SchedulerChange<T>): Promise<boolean> => {
            if (session.closed) {
                devWarn(`Rule action "${parent.action}" applied a change after applyWithRules returned, so it was not applied: await ctx.apply in the hook.`);
                return Promise.resolve(false);
            }
            const run = session.pending.then(async () => {
                const result = await step(session.items, session.violations, next);
                if (result.refusedBy) return false;
                commit(session, result, next, parent, registry);
                return true;
            });
            session.pending = Promise.allSettled([run]);
            return run;
        };
        await runHook(registry, job, calls, apply);
        // An apply the hook did not await lands here, and its hooks are queued, before the next job;
        // one started after another settled (a chain the hook did not await) too.
        let settled: Promise<unknown>;
        do {
            settled = session.pending;
            await settled;
        } while (settled !== session.pending);
    }
    session.closed = true;
    const meta = session.overrides.length > 0 ? { meta: { overrides: session.overrides } } : {};
    return { allowed: true, items: session.items, change: { kind: 'batch', changes: session.applied, ...meta }, transitions: session.transitions, refusedBy: [] };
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
export interface ChangeValidation {
    /** False when a gate refused the change. */
    allowed: boolean;
    /** The violations the change adds, its change rules' included. */
    violationsAdded: SchedulerViolation[];
    violationsRemoved: SchedulerViolation[];
    /** Every gate that ran, in order, up to the one that refused. */
    gates: RuleGateRecord[];
    /** The level instances the change starts, ends and moves: what `runRuleActions` runs after the write. */
    transitions: RuleTransitions;
    /** The instance whose gate refused the change: empty when allowed. */
    refusedBy: SchedulerViolation[];
    /** The overrides that let the change through, to store with it. */
    overrides: RuleOverride[];
}

/**
 * Checks a change the way the scheduler does, on a server, before writing it
 * (UC-51): the same violations, the same gates (a carried override passes
 * only when the server's own `canOverride` agrees) and the same transitions.
 * It runs no `enter`, `leave` or `move` hook: write the change, then pass
 * `transitions` to `runRuleActions`.
 *
 * @example
 * const verdict = await validateChange(stored, change, { adapter, rules, range, timeZone, user, canOverride: ctx => isManager(user) });
 * if (!verdict.allowed) throw new SchedulerRuleRejection(verdict.refusedBy);
 */
export async function validateChange<T>(items: readonly T[], change: SchedulerChange<T>, options: ValidateChangeOptions<T>): Promise<ChangeValidation> {
    const keeper = gatekeeper(options, options.overrides ?? overridesOf(change));
    const before = validateSchedule(items, options).violations;
    checkActions(before, keeper.registry);
    const step = await checkStep(items, before, change, options, keeper);
    const { added, removed } = diffViolations(before, step.violations);
    const refusedBy = step.refusedBy === undefined ? [] : [step.refusedBy];
    return { allowed: refusedBy.length === 0, violationsAdded: [...added, ...step.judged], violationsRemoved: removed, gates: step.gates, transitions: step.transitions, refusedBy, overrides: step.overrides };
}
