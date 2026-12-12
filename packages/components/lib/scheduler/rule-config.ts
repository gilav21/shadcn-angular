/**
 * Rules as data (UC-50): a rule set an admin edits in the browser and the
 * host stores in a database, as JSON. A `RuleConfig` names a preset and its
 * options; `when` and the other item tests are `QueryGroup`s (`lib/query.ts`),
 * bounds are numbers or `{ fromKey }`, actions are names. `compileRules`
 * builds the rules and reports every row it cannot read, never throwing, so
 * a bad row costs one rule, not the calendar. `ruleToConfig` turns a rule a
 * preset built back into its config.
 */
import { compileQuery, isMissing, isQueryOperator, operatorsFor, validateQuery, valueKind } from '../query';
import type { QueryField, QueryGroup, QueryOperator } from '../query';
import { expandWindows } from './markings';
import type { SchedulerWindow } from './markings';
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
    /** The row's index in the configs; -1 when the configs are not a list at all. */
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
    readonly excluded: readonly string[];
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
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const kind = (test: (value: unknown) => boolean, what: string): Field => (value, path) => (test(value) ? ok(value) : fail('invalid', path, `"${path}" must be ${what}.`));
const text = kind(value => typeof value === 'string', 'text');
const count = kind(isNumber, 'a number');
const flag = kind(value => typeof value === 'boolean', 'true or false');
const oneOf = (...values: string[]): Field => kind(value => values.includes(value as string), `one of ${values.join(', ')}`);
/** Checked with the shape it belongs to (a `defineRule` measure's `groupBy` and `window`). */
const later: Field = value => ok(value);
const optional = (field: Field): Field => (value, path, env) => (value === undefined ? ok(value) : field(value, path, env));
const required = (field: Field): Field => (value, path, env) => (value === undefined ? fail('invalid', path, `"${path}" is required for this measure.`) : field(value, path, env));
const absent: Field = (value, path) => (value === undefined ? ok(value) : fail('invalid', path, `"${path}" is not read by this measure.`));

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
function record(fields: Readonly<Record<string, Field>>, needed: readonly string[] = []): Field {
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
        const missing = needed.find(key => value[key] === undefined);
        return missing === undefined ? ok(out) : fail('invalid', join(path, missing), `"${join(path, missing)}" is required.`);
    };
}

const action: Field = (value, path, env) => {
    if (typeof value !== 'string') return fail('invalid', path, `"${path}" must be an action name.`);
    return env.actions.has(value) ? ok(value) : fail('unknown-action', path, `Unknown action "${value}" at "${path}".`);
};

const isScalar = (value: unknown): boolean => value === null || typeof value === 'string' || typeof value === 'boolean' || isNumber(value);

/** The operators an untyped field has a matcher for (text ones, and comparisons read as numbers): any other would match every item. */
const UNTYPED_OPERATORS: ReadonlySet<string> = new Set([...operatorsFor('text'), 'gt', 'gte', 'lt', 'lte', 'between']);

/** How deep groups may nest: deeper is no admin's query, and would overflow the stack before it was read. */
const MAX_QUERY_DEPTH = 32;

/** A plain value a condition can compare with: an unfinished one (`null`, `''`) completes nothing, as `validateQuery` holds it. */
const given = (value: unknown): boolean => isScalar(value) && !isMissing(value);

/** Whether a condition's value has the shape its operator reads, every part given: none, one value, a list, or a `[from, to]` pair. */
function fitsOperator(operator: QueryOperator, value: unknown): boolean {
    const shape = valueKind(operator);
    if (shape === 'none') return value === undefined || value === null;
    if (shape === 'single') return given(value);
    return Array.isArray(value) && value.length > 0 && value.every(given) && (shape === 'list' || value.length === 2);
}

/** Whether `rule` is a query group or condition by shape: nested groups of conditions whose operators are `known` and whose values fit them. */
function queryShape(rule: unknown, known: (operator: QueryOperator) => boolean, depth = 0): boolean {
    if (!isRecord(rule) || depth > MAX_QUERY_DEPTH) return false;
    if (rule['type'] === 'group') {
        const combines = rule['combinator'] === 'and' || rule['combinator'] === 'or';
        return combines && (rule['not'] === undefined || typeof rule['not'] === 'boolean') && Array.isArray(rule['rules']) && rule['rules'].every(child => queryShape(child, known, depth + 1));
    }
    const { field, operator, value } = rule;
    return rule['type'] === 'condition' && typeof field === 'string' && typeof operator === 'string' && isQueryOperator(operator) && known(operator) && fitsOperator(operator, value);
}

/**
 * A `QueryGroup` compiled to an item test. Its shape is always checked; with
 * the builder's fields, its fields, operators and values too. Without them a
 * field is untyped, as `compileQuery` reads it (loose equality, numeric
 * comparisons), so only the operators it has a matcher for are taken.
 */
const query: Field = (value, path, env) => {
    const known = env.fields === undefined ? (operator: QueryOperator) => UNTYPED_OPERATORS.has(operator) : () => true;
    if (!queryShape(value, known) || !isRecord(value) || value['type'] !== 'group') {
        return fail('invalid', path, `"${path}" must be a query group whose operators and values fit (without the builder's fields: text and number comparisons only).`);
    }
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
const spanFields = record({ weeks: count, days: count, hours: count, minutes: count });
const MAX_SPAN_MINUTES = 1000 * 366 * 24 * 60;
const MAX_SPAN_HOURS = MAX_SPAN_MINUTES / 60;
const MAX_SPAN_DAYS = MAX_SPAN_HOURS / 24;

/** A length the calendar can add to a date: at most a thousand years either way, so a rule's range stays a time a `Date` can hold. */
const span: Field = (value, path, env) => {
    const read = spanFields(value, path, env);
    if (!read.ok) return read;
    const { weeks = 0, days = 0, hours = 0, minutes = 0 } = read.value as Partial<Record<string, number>>;
    const total = ((weeks * 7 + days) * 24 + hours) * 60 + minutes;
    return Math.abs(total) <= MAX_SPAN_MINUTES ? read : fail('invalid', path, `"${path}" must be at most a thousand years.`);
};
const time = kind(value => typeof value === 'string' || isNumber(value), 'an ISO time or epoch milliseconds');
const windowFields = record({ start: time, end: time, allDay: flag, rrule: text, exdates: list(time), timeZone: text }, ['start', 'end']);

/** A window, read as the rules will read it: a time, RRULE or zone they cannot read is reported here, not thrown while the calendar validates. */
const schedulerWindow: Field = (value, path, env) => {
    const read = windowFields(value, path, env);
    if (!read.ok) return read;
    try {
        expandWindows([read.value as SchedulerWindow], { start: 0, end: 0 }, 'UTC');
        return read;
    } catch (error) {
        return fail('invalid', path, `"${path}" cannot be read: ${String(error)}`);
    }
};
const windows = list(schedulerWindow);
const period = oneOf('day', 'week', 'month', 'year');
const minutesOrCount = oneOf('minutes', 'count');
const attribute = oneOf('split', 'start', 'end');
/** A named measure, or `{ weight }`, which only code can give. */
const orWeight = (named: Field): Field => (value, path, env) => (isRecord(value) ? record({ weight: fn })(value, path, env) : named(value, path, env));

/** What every preset takes; pair and change rules take no `during`. */
const COMMON = { id: text, label: text, severity, actions, message: text, types: list(text), when: query, combine: oneOf('highest', 'all') };
const WITH_DURING = { ...COMMON, during: windows };
const PAIR = { ...COMMON, levels };
const CHANGE = { ...COMMON, levels, judgesAhead: span };
const PER_PERIOD = { ...WITH_DURING, dimension: text, period, max: count, levels };

// ── defineRule: one shape per measure, as `RuleDefinition`'s union has it ──

const PERIOD_WINDOW = record({ period, zone: oneOf('display'), attribute, average: span }, ['period']);
const ROLLING_WINDOW = record({ rolling: span, attribute }, ['rolling']);
/** Calendar periods or a rolling length: whichever the window names. */
const calendarWindow: Field = (value, path, env) => (isRecord(value) && value['rolling'] !== undefined ? ROLLING_WINDOW : PERIOD_WINDOW)(value, path, env);
/** A count of hours the rule adds to a date: at most a thousand years, as a span, or every evaluation would fail. */
const hoursAhead: Field = (value, path, env) => {
    const read = count(value, path, env);
    return !read.ok || Math.abs(value as number) <= MAX_SPAN_HOURS ? read : fail('invalid', path, `"${path}" must be at most a thousand years of hours.`);
};
const instant: Field = (value, path) => (value === undefined || value === 'instant' ? ok(value) : fail('invalid', path, `"${path}" must be "instant" or left out for this measure.`));

interface MeasureShape {
    readonly measure: Field;
    readonly groupBy: Field;
    readonly window: Field;
}

const shape = (measure: Readonly<Record<string, Field>>, groupBy: Field, window: Field): MeasureShape => ({ measure: record(measure), groupBy, window });
const keyed = optional(text);
const windowed = (measure: Readonly<Record<string, Field>>): MeasureShape => shape(measure, keyed, required(calendarWindow));

/** Each measure: its own fields, whether it groups, and the window it reads over. */
const MEASURES: Readonly<Record<string, MeasureShape>> = {
    concurrent: shape({ concurrent: orWeight(oneOf('count')), includeEmpty: flag }, keyed, instant),
    ratio: shape({ ratio: record({ numerator: query, denominator: query }, ['numerator', 'denominator']) }, keyed, instant),
    total: windowed({ total: orWeight(minutesOrCount) }),
    distinct: windowed({ distinct: text }),
    days: windowed({ days: oneOf('withItems') }),
    span: windowed({ span: oneOf('minutes') }),
    idleGap: windowed({ idleGap: oneOf('minutes') }),
    custom: windowed({ custom: fn }),
    balance: shape({ balance: record({ of: orWeight(minutesOrCount) }, ['of']) }, required(text), required(record({ period, attribute }, ['period']))),
    streak: shape({ streak: record({ unit: oneOf('day', 'item'), when: query, reach: span }, ['unit']) }, keyed, absent),
    gap: shape({ gap: oneOf('minutes'), levelsFor: fn }, required(text), absent),
    duration: shape({ duration: oneOf('minutes') }, absent, absent),
    leadTime: shape({ leadTime: oneOf('minutes') }, absent, absent),
};

const DEFINITION = record(
    { id: text, label: text, select: record({ types: list(text), when: query, during: windows }), combine: COMMON.combine, actions, message: text, groupBy: later, measure: later, window: later, levels },
    ['id', 'measure', 'levels'],
);

const LEVEL_BOUNDS = ['atLeast', 'atMost', 'above', 'below'] as const;

/**
 * A streak with no `reach` reads a day past its largest fixed bound either side
 * of the view: a bound past a thousand years would make every evaluation fail.
 */
function streakReachProblem(options: Options): Read | undefined {
    const { measure, levels: given } = options as { measure: { streak: { reach?: unknown } }; levels: Options[] };
    if (measure.streak.reach !== undefined) return undefined;
    const fixed = given.flatMap(entry => LEVEL_BOUNDS.map(key => entry[key]).filter(isNumber));
    return fixed.some(bound => Math.abs(bound) > MAX_SPAN_DAYS) ? fail('invalid', 'levels', `"levels": a streak bound past a thousand years needs "measure.streak.reach".`) : undefined;
}

/** A `defineRule` definition: exactly one measure, with the `groupBy` and window that measure reads. */
const definition: Field = (value, path, env) => {
    const read = DEFINITION(value, path, env);
    if (!read.ok) return read;
    const options = read.value as Options;
    const names = isRecord(options['measure']) ? Object.keys(options['measure']).filter(key => Object.hasOwn(MEASURES, key)) : [];
    if (names.length !== 1) return fail('invalid', 'measure', `"measure" must name one measure: ${Object.keys(MEASURES).join(', ')}.`);
    const measureShape = MEASURES[names[0]];
    const out: Options = { ...options };
    for (const key of ['measure', 'groupBy', 'window'] as const) {
        const part = measureShape[key](options[key], key, env);
        if (!part.ok) return part;
        out[key] = part.value;
    }
    return (names[0] === 'streak' && streakReachProblem(out)) || ok(out);
};

// ── Presets ──

interface Preset {
    readonly options: Field;
    build<T>(options: Options): SchedulerRule<T>;
}

/** Read options (or one of them) as a factory's: they passed that factory's schema. */
const typed = <O>(value: unknown): O => value as O;

/** A rule across options, beyond each one's own type. */
type Across = (options: Options) => Read | undefined;

/** Exactly one of `a` and `b`, as the factory's type has it: with neither its level would flag everything, with both one would be dropped unseen. */
const exactlyOne = (a: string, b: string): Across => options => {
    const given = [a, b].filter(key => options[key] !== undefined);
    if (given.length === 1) return undefined;
    return fail('invalid', given.at(1) ?? a, `Give "${a}" or "${b}", one of the two.`);
};

/** `levels`, or the limits it replaces, never both. */
const levelsOrLimits = (...limits: string[]): Across => options => {
    const limit = limits.find(key => options[key] !== undefined);
    return options['levels'] === undefined || limit === undefined ? undefined : fail('invalid', limit, `Give "levels" or "${limits.join('"/"')}", not both.`);
};

const preset = (fields: Readonly<Record<string, Field>>, needed: readonly string[], build: Preset['build'], across?: Across): Preset => {
    const read = record(fields, needed);
    return { options: (value, path, env) => {
        const options = read(value, path, env);
        return (options.ok && across?.(options.value as Options)) || options;
    }, build };
};

/** Every preset a config can build, by name. */
const PRESETS: Readonly<Record<string, Preset>> = {
    concurrency: preset({ ...WITH_DURING, dimension: text, levels, weight: fn }, ['dimension', 'levels'], options => concurrency(typed(options))),
    noDoubleBooking: preset({ ...WITH_DURING, dimension: text }, ['dimension'], options => noDoubleBooking(typed(options))),
    minGap: preset({ ...WITH_DURING, dimension: text, minutes: count, levels }, ['dimension'], options => minGap(typed(options)), exactlyOne('minutes', 'levels')),
    maxPerPeriod: preset({ ...PER_PERIOD, measure: minutesOrCount }, ['dimension', 'period'], options => maxPerPeriod(typed(options)), exactlyOne('max', 'levels')),
    maxMinutesPerPeriod: preset(PER_PERIOD, ['dimension', 'period'], options => maxMinutesPerPeriod(typed(options)), exactlyOne('max', 'levels')),
    duration: preset({ ...WITH_DURING, min: count, max: count, levels }, [], options => duration(typed(options)), levelsOrLimits('min', 'max')),
    requireDimension: preset({ ...WITH_DURING, dimension: text }, ['dimension'], options => requireDimension(typed(options))),
    respectBlocks: preset(WITH_DURING, [], options => respectBlocks(typed(options))),
    coverage: preset({ ...WITH_DURING, dimension: text, min: bound }, ['dimension', 'min'], options => coverage(typed(options))),
    defineRule: { options: definition, build: options => defineRule(typed(options)) },
    coveredBy: preset({ ...PAIR, groupBy: text, items: query, by: query, min: count }, ['items', 'by'], options => coveredBy(typed(options))),
    freezeBefore: preset({ ...CHANGE, hours: hoursAhead }, ['hours'], options => freezeBefore(typed(options))),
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

const readable = (version: number): boolean => Number.isInteger(version) && version >= 1 && version <= RULE_CONFIG_VERSION;

/** The fields of a stored row: any other is a misspelling (`option`) or a flag (`enabled`) this library would silently ignore. */
const ROW_FIELDS: ReadonlySet<string> = new Set(['preset', 'options', 'version']);

function compileOne<T>(config: unknown, env: Env, schemaVersion: number): { rule: SchedulerRule<T> } | { problem: Problem } {
    if (!isRecord(config) || typeof config['preset'] !== 'string') return { problem: problem('invalid', 'A rule config must be an object naming its preset.') };
    const unknown = Object.keys(config).find(key => !ROW_FIELDS.has(key));
    if (unknown !== undefined) return { problem: problem('unknown-field', `"${unknown}" is not a field of a rule config (preset, options, version).`, unknown) };
    const { preset: name, options = {}, version = schemaVersion } = config;
    if (typeof version !== 'number') return { problem: problem('invalid', `The config version must be a number, not ${JSON.stringify(version)}.`, 'version') };
    if (!readable(version)) {
        return { problem: problem('unsupported-version', `Config version ${String(version)} is not one this library reads (1 to ${RULE_CONFIG_VERSION}).`) };
    }
    if (Object.hasOwn(NEEDS_FUNCTION, name)) {
        return { problem: problem('needs-function', `"${name}" needs a function for "${NEEDS_FUNCTION[name]}", which a config cannot hold: build this rule in code.`, NEEDS_FUNCTION[name]) };
    }
    if (!Object.hasOwn(PRESETS, name)) return { problem: problem('unknown-preset', `Unknown rule preset "${name}".`) };
    const read = PRESETS[name].options(options, '', env);
    if (!read.ok) return { problem: read.problem };
    const rule = PRESETS[name].build<T>(read.value as Options);
    return { rule: { ...rule, source: { preset: name, options: asData(options, '', []) as Options } } };
}

/**
 * Builds rules from stored configs (UC-50). A row that names an unknown
 * preset, option or action, holds a bad value, window or query, needs a
 * function, or was written in a newer format is left out and reported; the
 * other rows still compile. Configs that are not a list are one issue. A
 * compiled rule keeps its config as its `source`.
 *
 * @example
 * const { rules, issues } = compileRules<Shift>(JSON.parse(row.rules), { fields: shiftFields });
 * issues.forEach(issue => console.warn(`rule ${issue.index}: ${issue.message}`));
 */
export function compileRules<T>(configs: readonly RuleConfig[], options: CompileRulesOptions<T> = {}): CompiledRules<T> {
    // A corrupt column parses to anything: say so rather than throw.
    if (!Array.isArray(configs)) return { rules: [], issues: [{ index: -1, code: 'invalid', message: 'Rule configs must be a list.' }] };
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

/** `value` as JSON data: a function is left out and its path recorded, a `Date` becomes its ISO time (an invalid one `NaN`, which `compileRules` then reports). */
function asData(value: unknown, path: string, excluded: string[]): unknown {
    if (typeof value === 'function') {
        excluded.push(path);
        return OMIT;
    }
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? Number.NaN : value.toISOString();
    if (Array.isArray(value)) return value.map((entry, index) => asData(entry, `${path}[${index}]`, excluded)).filter(entry => entry !== OMIT);
    if (!isRecord(value)) return value;
    const entries = Object.entries(value).map(([key, entry]) => [key, asData(entry, join(path, key), excluded)] as const);
    return Object.fromEntries(entries.filter(([, entry]) => entry !== OMIT && entry !== undefined));
}

/**
 * The config a preset built `rule` from, to store it (UC-50). Options only
 * code can give (`when` as a function, a `weight`, `onlyWhen`'s test) are
 * left out and their paths listed in `excluded`: a config missing one the
 * preset needs is reported when compiled. A rule no preset built has no
 * config.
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
