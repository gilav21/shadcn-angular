/**
 * Rules as data (UC-50): a rule set an admin edits in the browser and the
 * host stores in a database, as JSON. A `RuleConfig` names a preset and its
 * options; `when` and the other item tests are `QueryGroup`s (`lib/query.ts`),
 * bounds are numbers or `{ fromKey }`, actions are names. `compileRules`
 * builds the rules and reports every row it cannot read, never throwing, so
 * a bad row costs one rule, not the calendar. `ruleToConfig` turns a rule a
 * preset built back into its config.
 */
import { compileQuery, isQueryOperator, validateQuery } from '../query';
import type { QueryField, QueryGroup } from '../query';
import type { RuleActionRegistry } from './rule-actions';
import { freezeBefore, lockPast, onlyWhen } from './rule-changes';
import { coveredBy } from './rule-pairs';
import type { SchedulerRule } from './rules';
import { concurrency, coverage, defineRule, duration, maxMinutesPerPeriod, maxPerPeriod, minGap, noDoubleBooking, requireDimension, respectBlocks } from './rules-builtin';

/** The version of the config format this library writes and reads. */
export const RULE_CONFIG_VERSION = 1;

/** One stored rule: a preset and its options, as JSON. */
export interface RuleConfig {
    /** The factory's name: `concurrency`, `minGap`, `onlyWhen`… */
    readonly preset: string;
    /** The factory's options, with item tests as `QueryGroup`s. Default `{}`. */
    readonly options?: Readonly<Record<string, unknown>>;
    /** The config format it was written in. Default the `schemaVersion` option. */
    readonly version?: number;
}

/** Why a row was not compiled. */
export type RuleConfigIssueCode = 'unknown-preset' | 'unknown-field' | 'unknown-action' | 'needs-function' | 'unsupported-version' | 'invalid';

/** A row `compileRules` left out, and why. */
export interface RuleConfigIssue {
    /** The row's index in the configs. */
    readonly index: number;
    readonly code: RuleConfigIssueCode;
    /** Where in the options, e.g. `levels[0].atLeast`; none for the row as a whole. */
    readonly path?: string;
    /** An English explanation for logs and the admin screen. */
    readonly message: string;
}

/** Options of `compileRules`. */
export interface CompileRulesOptions<T> {
    /** The host's action handlers: their names are known besides the built-ins. */
    readonly actions?: RuleActionRegistry<T>;
    /** The query builder's fields, so a query is checked and compared by their types (a date by its day). Without them only a query's shape is checked and fields are untyped. */
    readonly fields?: readonly QueryField[];
    /** How a query reads a field of an item. Default `item[field]`. */
    readonly getValue?: (item: T, field: string) => unknown;
    /** The version of a config that names none. Default `RULE_CONFIG_VERSION`. */
    readonly schemaVersion?: number;
}

/** What `compileRules` built, and the rows it left out. */
export interface CompiledRules<T> {
    readonly rules: SchedulerRule<T>[];
    readonly issues: RuleConfigIssue[];
}

/** What `ruleToConfig` returns: the config (none for a rule no preset built), and the options it had to leave out. */
export interface RuleToConfigResult {
    readonly config?: RuleConfig;
    /** The paths of options that are functions, which a config cannot hold. */
    readonly excluded: string[];
}

type Options = Record<string, unknown>;
type Problem = Omit<RuleConfigIssue, 'index'>;
type Read = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly problem: Problem };

interface Env {
    readonly actions: ReadonlySet<string>;
    readonly fields?: readonly QueryField[];
    readonly getValue?: (item: never, field: string) => unknown;
}

type Field = (value: unknown, path: string, env: Env) => Read;

const BUILT_IN_ACTIONS = ['mark', 'notify', 'confirm', 'block', 'override', 'suggest'];

const ok = (value: unknown): Read => ({ ok: true, value });
const fail = (code: RuleConfigIssueCode, path: string, message: string): Read => ({ ok: false, problem: { code, path, message } });
const join = (path: string, key: string): string => (path === '' ? key : `${path}.${key}`);
const isRecord = (value: unknown): value is Options => typeof value === 'object' && value !== null && !Array.isArray(value);

const kind = (test: (value: unknown) => boolean, what: string): Field => (value, path) => (test(value) ? ok(value) : fail('invalid', path, `"${path}" must be ${what}.`));
const text = kind(value => typeof value === 'string', 'text');
const count = kind(value => typeof value === 'number' && Number.isFinite(value), 'a number');
const flag = kind(value => typeof value === 'boolean', 'true or false');
const oneOf = (...values: string[]): Field => kind(value => values.includes(value as string), `one of ${values.join(', ')}`);

/** An option only code can give: a config holding it is reported, never guessed at. */
const fn: Field = (...[, path]) => fail('needs-function', path, `"${path}" is a function, which a config cannot hold: build this rule in code.`);

function list(item: Field): Field {
    return (value, path, env) => {
        if (!Array.isArray(value)) return fail('invalid', path, `"${path}" must be a list.`);
        const values: unknown[] = [];
        for (const [index, entry] of value.entries()) {
            const read = item(entry, `${path}[${index}]`, env);
            if (!read.ok) return read;
            values.push(read.value);
        }
        return ok(values);
    };
}

/** An object of known fields: an unknown one is reported, as a misspelt option would otherwise be ignored. */
function record(fields: Readonly<Record<string, Field>>, required: readonly string[] = []): Field {
    return (value, path, env) => {
        if (!isRecord(value)) return fail('invalid', path || 'options', `"${path || 'options'}" must be an object.`);
        const out: Options = {};
        for (const [key, entry] of Object.entries(value)) {
            const at = join(path, key);
            if (!Object.hasOwn(fields, key)) return fail('unknown-field', at, `"${at}" is not an option of this rule.`);
            const read = fields[key](entry, at, env);
            if (!read.ok) return read;
            out[key] = read.value;
        }
        const missing = required.find(key => value[key] === undefined);
        return missing === undefined ? ok(out) : fail('invalid', join(path, missing), `"${join(path, missing)}" is required.`);
    };
}

const action: Field = (value, path, env) => {
    if (typeof value !== 'string') return fail('invalid', path, `"${path}" must be an action name.`);
    return env.actions.has(value) ? ok(value) : fail('unknown-action', path, `Unknown action "${value}" at "${path}".`);
};

/** Whether `rule` is a query group or condition by shape: groups of conditions with known operators. */
function queryShape(rule: unknown): boolean {
    if (!isRecord(rule)) return false;
    if (rule['type'] === 'group') {
        return (rule['combinator'] === 'and' || rule['combinator'] === 'or') && Array.isArray(rule['rules']) && rule['rules'].every(queryShape);
    }
    const { field, operator } = rule;
    return rule['type'] === 'condition' && typeof field === 'string' && typeof operator === 'string' && isQueryOperator(operator);
}

/**
 * A `QueryGroup` compiled to an item test. Its shape is always checked; with
 * the builder's fields, its fields, operators and values too. Without them a
 * field is untyped, as `compileQuery` reads it (loose equality, numeric
 * comparisons), so no operator can be refused for its type.
 */
const query: Field = (value, path, env) => {
    if (!queryShape(value) || !isRecord(value) || value['type'] !== 'group') return fail('invalid', path, `"${path}" must be a query group.`);
    const group = value as unknown as QueryGroup;
    const issue = env.fields === undefined ? undefined : validateQuery(group, env.fields).at(0);
    if (issue !== undefined) return fail('invalid', path, `"${path}": ${issue.message}.`);
    return ok(compileQuery(group, env.fields ?? [], { getValue: env.getValue }));
};

const bound: Field = (value, path, env) => (typeof value === 'number' ? count(value, path, env) : record({ fromKey: text, plus: count }, ['fromKey'])(value, path, env));
const severity = oneOf('error', 'warning', 'info');
const actions = list(action);
const level = record({ atLeast: bound, atMost: bound, above: bound, below: bound, severity, label: text, actions, message: text, penalty: count }, ['severity']);
const levels = list(level);
const span = record({ weeks: count, days: count, hours: count, minutes: count });
const time = kind(value => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)), 'an ISO time or epoch milliseconds');
const windows = list(record({ start: time, end: time, allDay: flag, rrule: text, exdates: list(time), timeZone: text }, ['start', 'end']));
const period = oneOf('day', 'week', 'month', 'year');
const minutesOrCount = oneOf('minutes', 'count');
/** A named measure, or `{ weight }`, which only code can give. */
const orWeight = (named: Field): Field => (value, path, env) => (isRecord(value) ? record({ weight: fn })(value, path, env) : named(value, path, env));

/** What every preset takes; pair and change rules take no `during`. */
const COMMON = { id: text, label: text, severity, actions, message: text, types: list(text), when: query, combine: oneOf('highest', 'all') };
const WITH_DURING = { ...COMMON, during: windows };
const PAIR = { ...COMMON, levels };
const CHANGE = { ...COMMON, levels, judgesAhead: span };
const PER_PERIOD = { ...WITH_DURING, dimension: text, period, max: count, levels };

const MEASURE = record({
    concurrent: orWeight(oneOf('count')), includeEmpty: flag, total: orWeight(minutesOrCount), distinct: text, days: oneOf('withItems'), span: oneOf('minutes'),
    idleGap: oneOf('minutes'), custom: fn, balance: record({ of: orWeight(minutesOrCount) }, ['of']), streak: record({ unit: oneOf('day', 'item'), when: query, reach: span }, ['unit']),
    gap: oneOf('minutes'), levelsFor: fn, duration: oneOf('minutes'), leadTime: oneOf('minutes'), ratio: record({ numerator: query, denominator: query }, ['numerator', 'denominator']),
});
const WINDOW: Field = (value, path, env) => (value === 'instant' ? ok(value) : record({ period, zone: oneOf('display'), attribute: oneOf('split', 'start', 'end'), average: span, rolling: span })(value, path, env));

interface Preset {
    readonly options: Field;
    build<T>(options: Options): SchedulerRule<T>;
}

/** Read options (or one of them) as a factory's: they passed that factory's schema. */
const typed = <O>(value: unknown): O => value as O;

const preset = (fields: Readonly<Record<string, Field>>, required: readonly string[], build: Preset['build']): Preset => ({ options: record(fields, required), build });

/** Every preset a config can build, by name. */
const PRESETS: Readonly<Record<string, Preset>> = {
    concurrency: preset({ ...WITH_DURING, dimension: text, levels, weight: fn }, ['dimension', 'levels'], options => concurrency(typed(options))),
    noDoubleBooking: preset({ ...WITH_DURING, dimension: text }, ['dimension'], options => noDoubleBooking(typed(options))),
    minGap: preset({ ...WITH_DURING, dimension: text, minutes: count, levels }, ['dimension'], options => minGap(typed(options))),
    maxPerPeriod: preset({ ...PER_PERIOD, measure: minutesOrCount }, ['dimension', 'period'], options => maxPerPeriod(typed(options))),
    maxMinutesPerPeriod: preset(PER_PERIOD, ['dimension', 'period'], options => maxMinutesPerPeriod(typed(options))),
    duration: preset({ ...WITH_DURING, min: count, max: count, levels }, [], options => duration(typed(options))),
    requireDimension: preset({ ...WITH_DURING, dimension: text }, ['dimension'], options => requireDimension(typed(options))),
    respectBlocks: preset(WITH_DURING, [], options => respectBlocks(typed(options))),
    coverage: preset({ ...WITH_DURING, dimension: text, min: bound }, ['dimension', 'min'], options => coverage(typed(options))),
    defineRule: preset(
        { id: text, label: text, select: record({ types: list(text), when: query, during: windows }), combine: COMMON.combine, actions, message: text, groupBy: text, measure: MEASURE, window: WINDOW, levels },
        ['id', 'measure'], options => defineRule(typed(options)),
    ),
    coveredBy: preset({ ...PAIR, groupBy: text, items: query, by: query, min: count }, ['items', 'by'], options => coveredBy(typed(options))),
    freezeBefore: preset({ ...CHANGE, hours: count }, ['hours'], options => freezeBefore(typed(options))),
    lockPast: preset(CHANGE, [], options => lockPast(typed(options))),
    onlyWhen: preset({ ...CHANGE, allowed: query }, ['allowed'], ({ allowed, ...options }) => onlyWhen(typed(allowed), typed(options))),
};

/** Presets whose core is a function: a config can name them, but only code can build them. */
const NEEDS_FUNCTION: Readonly<Record<string, string>> = {
    withinWindows: 'windows', overlapPairs: 'conflict', consecutive: 'forbid', linked: 'link', eligible: 'allowed', defineChangeRule: 'check',
};

function problem(code: RuleConfigIssueCode, message: string, path?: string): Problem {
    return path === undefined ? { code, message } : { code, path, message };
}

function compileOne<T>(config: unknown, env: Env, schemaVersion: number): { rule: SchedulerRule<T> } | { problem: Problem } {
    if (!isRecord(config) || typeof config['preset'] !== 'string') return { problem: problem('invalid', 'A rule config must be an object naming its preset.') };
    const { preset: name, options = {}, version = schemaVersion } = config;
    if (!Number.isInteger(version) || (version as number) < 1 || (version as number) > RULE_CONFIG_VERSION) {
        return { problem: problem('unsupported-version', `Config version ${String(version)} is not one this library reads (1 to ${RULE_CONFIG_VERSION}).`) };
    }
    if (Object.hasOwn(NEEDS_FUNCTION, name)) {
        return { problem: problem('needs-function', `"${name}" needs a function for "${NEEDS_FUNCTION[name]}", which a config cannot hold: build this rule in code.`, NEEDS_FUNCTION[name]) };
    }
    if (!Object.hasOwn(PRESETS, name)) return { problem: problem('unknown-preset', `Unknown rule preset "${name}".`) };
    const read = PRESETS[name].options(options, '', env);
    if (!read.ok) return { problem: read.problem };
    const rule = PRESETS[name].build<T>(read.value as Options);
    return { rule: { ...rule, source: { preset: name, options: structuredClone(options) as object } } };
}

/**
 * Builds rules from stored configs (UC-50). A row that names an unknown
 * preset, option or action, holds a bad value or query, needs a function, or
 * was written in a newer format is left out and reported; the other rows
 * still compile. A compiled rule keeps its config as its `source`.
 *
 * @example
 * const { rules, issues } = compileRules<Shift>(JSON.parse(row.rules), { fields: shiftFields });
 * issues.forEach(issue => console.warn(`rule ${issue.index}: ${issue.message}`));
 */
export function compileRules<T>(configs: readonly RuleConfig[], options: CompileRulesOptions<T> = {}): CompiledRules<T> {
    const env: Env = { actions: new Set([...BUILT_IN_ACTIONS, ...Object.keys(options.actions ?? {})]), fields: options.fields, getValue: options.getValue };
    const rules: SchedulerRule<T>[] = [];
    const issues: RuleConfigIssue[] = [];
    configs.forEach((config, index) => {
        const compiled = compileOne<T>(config, env, options.schemaVersion ?? RULE_CONFIG_VERSION);
        if ('rule' in compiled) rules.push(compiled.rule);
        else issues.push({ index, ...compiled.problem });
    });
    return { rules, issues };
}

const OMIT = Symbol('omit');

/** `value` as JSON data: a function is left out and its path recorded, a `Date` becomes its ISO time. */
function asData(value: unknown, path: string, excluded: string[]): unknown {
    if (typeof value === 'function') {
        excluded.push(path);
        return OMIT;
    }
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map((entry, index) => asData(entry, `${path}[${index}]`, excluded)).filter(entry => entry !== OMIT);
    if (!isRecord(value)) return value;
    const entries = Object.entries(value).map(([key, entry]) => [key, asData(entry, join(path, key), excluded)] as const);
    return Object.fromEntries(entries.filter(([, entry]) => entry !== OMIT && entry !== undefined));
}

/**
 * The config a preset built `rule` from, to store it (UC-50). Options only
 * code can give (`when` as a function, a `weight`, `onlyWhen`'s test) are
 * left out and their paths listed in `excluded`; a rule no preset built has
 * no config.
 *
 * @example
 * const { config, excluded } = ruleToConfig(minGap<Shift>({ dimension: 'worker', minutes: 660 }));
 */
export function ruleToConfig<T>(rule: SchedulerRule<T>): RuleToConfigResult {
    if (rule.source === undefined) return { excluded: [] };
    const excluded: string[] = [];
    const options = asData(rule.source.options, '', excluded) as Options;
    return { config: { preset: rule.source.preset, options, version: RULE_CONFIG_VERSION }, excluded };
}
