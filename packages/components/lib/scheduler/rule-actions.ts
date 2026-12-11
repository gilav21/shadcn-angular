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
import type { SchedulerBatchChange, SchedulerChange } from './changes';
import { devWarn, schedulerDevMode } from './dev';
import { validateSchedule } from './rules';
import type { SchedulerViolation, ValidateScheduleOptions } from './rules';

/** When a hook runs: `gate` before the change commits, `enter`/`leave` after. */
export type RuleActionPhase = 'gate' | 'enter' | 'leave';

/** What a gate decides. */
export type RuleGateResult = 'allow' | 'block';

/** What a hook gets. */
export interface RuleActionContext<T> {
    /** The level instance: its rule, level, key, span and items (`instanceId` is the idempotency key for a backend). */
    readonly violation: SchedulerViolation;
    /** The change that made the level start or stop applying (or, for a gate, that would). */
    readonly change: SchedulerChange<T>;
    readonly phase: RuleActionPhase;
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
}

/** An action's hooks; each is optional. */
export interface RuleActionHandler<T> {
    enter?(ctx: RuleActionContext<T>): void | Promise<void>;
    leave?(ctx: RuleActionContext<T>): void | Promise<void>;
    gate?(ctx: RuleActionContext<T>): RuleGateResult | Promise<RuleGateResult>;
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
 *   createHappyHour: { enter: ctx => ctx.apply(createChange(happyHourFor(ctx.violation))), leave: ctx => api.cancelHappyHour(ctx.violation.instanceId) },
 *   approval: { gate: ctx => api.approve(ctx.violation).then(ok => (ok ? 'allow' : 'block')) },
 * });
 */
export function defineRuleActions<T>(actions: Readonly<Record<string, RuleActionHandler<T> | RuleActionHook<T>>>): RuleActionRegistry<T> {
    return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, typeof action === 'function' ? { enter: action } : action]));
}

function builtinActions<T>(): RuleActionRegistry<T> {
    return {
        mark: {},
        notify: { enter: ctx => ctx.toast(ctx.violation.message) },
        confirm: { gate: async ctx => ((await ctx.confirm(ctx.violation.message)) ? 'allow' : 'block') },
        block: {
            gate: ctx => {
                ctx.announce(ctx.violation.message);
                return 'block';
            },
        },
    };
}

/** The level instances a change starts and ends. */
export interface RuleTransitions {
    enter: SchedulerViolation[];
    leave: SchedulerViolation[];
}

const NO_TRANSITIONS: RuleTransitions = { enter: [], leave: [] };

/** One violation per instance: the first. */
function eachInstanceOnce(violations: readonly SchedulerViolation[]): SchedulerViolation[] {
    const seen = new Set<string>();
    return violations.filter(violation => !seen.has(violation.instanceId) && seen.add(violation.instanceId));
}

/**
 * The level instances that start (`enter`) and stop (`leave`) applying between
 * two evaluations, by `instanceId`: the same level of the same rule, key and
 * span start is the same instance, so an overlap that grows within its level
 * enters once.
 *
 * @example const { enter, leave } = ruleTransitions(validateSchedule(before, options).violations, validateSchedule(after, options).violations);
 */
export function ruleTransitions(before: readonly SchedulerViolation[], after: readonly SchedulerViolation[]): RuleTransitions {
    const was = new Set(before.map(violation => violation.instanceId));
    const is = new Set(after.map(violation => violation.instanceId));
    return {
        enter: eachInstanceOnce(after.filter(violation => !was.has(violation.instanceId))),
        leave: eachInstanceOnce(before.filter(violation => !is.has(violation.instanceId))),
    };
}

/** What runs the hooks: the handlers and the host's ways to talk to the user. */
export interface RuleActionHost<T> {
    /** Handlers from `defineRuleActions`, over the built-ins. */
    actions?: RuleActionRegistry<T>;
    toast?(message: string): void;
    announce?(message: string): void;
    /** Asks the user. Without it (a server) `confirm` lets the change through: the client asked already. */
    confirm?(message: string): boolean | Promise<boolean>;
}

/** One hook to run: an action of a level instance in a phase. */
interface HookJob<T> {
    phase: 'enter' | 'leave';
    action: string;
    violation: SchedulerViolation;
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

/** Leaves first, so what a level undoes is gone before the next level starts; one job per action with a hook. */
function hookJobs<T>(transitions: RuleTransitions, change: SchedulerChange<T>, depth: number, registry: RuleActionRegistry<T>): HookJob<T>[] {
    const phases: ['leave' | 'enter', SchedulerViolation[]][] = [['leave', transitions.leave], ['enter', transitions.enter]];
    return phases.flatMap(([phase, violations]) => violations.flatMap(violation =>
        violation.actions.filter(action => registry[action]?.[phase] !== undefined).map(action => ({ phase, action, violation, change, depth }))));
}

/** Pieces of a hook's context that do not depend on the job. */
interface HostCalls {
    toast(message: string): void;
    announce(message: string): void;
    confirm(message: string): Promise<boolean>;
}

function hostCalls<T>(host: RuleActionHost<T>): HostCalls {
    return {
        toast: message => host.toast?.(message),
        announce: message => host.announce?.(message),
        confirm: async message => (host.confirm ? host.confirm(message) : true),
    };
}

async function runHook<T>(registry: RuleActionRegistry<T>, job: HookJob<T>, calls: HostCalls, apply: (change: SchedulerChange<T>) => Promise<boolean>): Promise<void> {
    const { phase, violation, change } = job;
    await registry[job.action][phase]?.({ ...calls, violation, change, phase, apply });
}

/** The first entering level a gate refuses, if any: gates run in order and stop at the first `block`. */
async function refusal<T>(entering: readonly SchedulerViolation[], change: SchedulerChange<T>, registry: RuleActionRegistry<T>, calls: HostCalls): Promise<SchedulerViolation | undefined> {
    const refuse = (): Promise<boolean> => Promise.resolve(false);
    for (const violation of entering) {
        for (const action of violation.actions) {
            const decision = await registry[action]?.gate?.({ ...calls, violation, change, phase: 'gate', apply: refuse });
            if (decision === 'block') return violation;
        }
    }
    return undefined;
}

/**
 * Runs the `leave` hooks, then the `enter` hooks, of `transitions` for
 * `change`: what a server runs after it wrote a change, so it acts exactly
 * where the scheduler does. A hook's `ctx.apply` goes to `apply` (the server's
 * own write); without it nothing is applied.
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
    const registry: RuleActionRegistry<T> = { ...builtinActions<T>(), ...options.actions };
    checkActions([...transitions.leave, ...transitions.enter], registry);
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
    /** Every level that started and stopped applying along the way. */
    transitions: RuleTransitions;
    /** The level instance whose gate refused the change. */
    refusedBy: SchedulerViolation[];
}

/** How deep a chain of changes made by actions may run hooks (UC-33). */
const MAX_DEPTH = 3;

/** A change checked against the rules: what it starts and ends, and whether a gate refused it. */
interface Step<T> {
    items: readonly T[];
    violations: readonly SchedulerViolation[];
    transitions: RuleTransitions;
    refusedBy?: SchedulerViolation;
}

/** The running state of one `applyWithRules` call. */
interface Session<T> {
    items: readonly T[];
    violations: readonly SchedulerViolation[];
    applied: SchedulerChange<T>[];
    transitions: RuleTransitions;
    queue: HookJob<T>[];
}

/**
 * Applies a change the way the scheduler does (UC-32, UC-33): the gates of the
 * levels it would start run first and may refuse it; then the `leave` and
 * `enter` hooks of the levels it ends and starts run. A change a hook applies
 * goes through the same steps, its hooks run after the current one, and
 * everything applied is one undo step. Hooks run at most three changes deep:
 * a deeper chain is not run, with a dev-mode error naming the action. A hook
 * that throws rejects the call.
 *
 * @example
 * const result = await applyWithRules(bookings(), change, { adapter, rules, range, timeZone, actions, toast: m => toaster.show(m) });
 * if (result.allowed && result.change) { bookings.set([...result.items]); undoStack.push(result.change); }
 */
export async function applyWithRules<T>(items: readonly T[], change: SchedulerChange<T>, options: RuleActionOptions<T>): Promise<RuleActionResult<T>> {
    const registry: RuleActionRegistry<T> = { ...builtinActions<T>(), ...options.actions };
    const calls = hostCalls(options);
    const step = async (from: readonly T[], before: readonly SchedulerViolation[], next: SchedulerChange<T>): Promise<Step<T>> => {
        const after = applySchedulerChange(from, next, options.adapter);
        const violations = validateSchedule(after, options).violations;
        checkActions(violations, registry);
        const transitions = ruleTransitions(before, violations);
        return { items: after, violations, transitions, refusedBy: await refusal(transitions.enter, next, registry, calls) };
    };
    const start = validateSchedule(items, options).violations;
    checkActions(start, registry);
    const first = await step(items, start, change);
    if (first.refusedBy) return { allowed: false, items, transitions: NO_TRANSITIONS, refusedBy: [first.refusedBy] };
    const session: Session<T> = { ...first, applied: [change], queue: hookJobs(first.transitions, change, 1, registry) };
    for (let job = session.queue.shift(); job; job = session.queue.shift()) {
        const parent = job;
        const apply = async (next: SchedulerChange<T>): Promise<boolean> => {
            const result = await step(session.items, session.violations, next);
            if (result.refusedBy) return false;
            commit(session, result, next, parent, registry);
            return true;
        };
        await runHook(registry, job, calls, apply);
    }
    return { allowed: true, items: session.items, change: { kind: 'batch', changes: session.applied }, transitions: session.transitions, refusedBy: [] };
}

/** Records a change a hook applied, and queues its hooks unless the chain is already too deep. */
function commit<T>(session: Session<T>, result: Step<T>, change: SchedulerChange<T>, parent: HookJob<T>, registry: RuleActionRegistry<T>): void {
    session.items = result.items;
    session.violations = result.violations;
    session.applied.push(change);
    session.transitions = {
        enter: [...session.transitions.enter, ...result.transitions.enter],
        leave: [...session.transitions.leave, ...result.transitions.leave],
    };
    const jobs = hookJobs(result.transitions, change, parent.depth + 1, registry);
    if (parent.depth < MAX_DEPTH) {
        session.queue.push(...jobs);
    } else if (jobs.length > 0) {
        devWarn(`Rule action "${parent.action}" applied a change whose actions did not run: the chain of changes is deeper than ${MAX_DEPTH} (does it re-trigger itself?).`);
    }
}
