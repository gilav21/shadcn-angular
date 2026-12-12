/**
 * A typed, framework-free boolean query: groups of conditions joined by
 * AND / OR, optionally negated, over fields the developer declares.
 *
 * Shared by `<ui-query-builder>`, the data-table's advanced filter, and any
 * consumer that filters records or ships a query to a server. Deliberately no
 * imports: it runs unchanged in the browser and in Node (20+, which has
 * `globalThis.crypto` for rule ids).
 */

/** The built-in field types; any other string names a custom type with its own value editor. */
export type QueryFieldType = 'text' | 'number' | 'date' | 'boolean' | 'select' | 'multiselect' | (string & {});

export type QueryOperator =
    | 'equals'
    | 'notEquals'
    | 'contains'
    | 'notContains'
    | 'startsWith'
    | 'endsWith'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'between'
    | 'in'
    | 'notIn'
    | 'isEmpty'
    | 'isNotEmpty'
    | 'isTrue'
    | 'isFalse'
    | 'containsAny'
    | 'containsAll';

export type QueryCombinator = 'and' | 'or';

/** One choice of a `select` / `multiselect` field. */
export interface QueryFieldOption {
    readonly value: string | number;
    readonly label: string;
}

/** A field the user may build conditions on. */
export interface QueryField {
    /** The record key, and the column name `toSql` / `toMongo` emit. */
    readonly name: string;
    /** What the user sees in the field picker. */
    readonly label: string;
    readonly type: QueryFieldType;
    /** Choices of a `select` / `multiselect` field. */
    readonly options?: readonly QueryFieldOption[];
    /**
     * Overrides {@link operatorsFor} for this field — the way to give a custom type richer operators.
     * The evaluator applies an operator outside the type's own set through its text reading, but the
     * exporters translate only what the database can run as written: `gt` on a `text` field, say, makes
     * `toSql` / `toMongo` throw `QueryExportError` rather than cast free text. Offer such an operator only
     * where the query is evaluated, or type the field to match its column.
     */
    readonly operators?: readonly QueryOperator[];
}

/** A leaf: `field operator value`. */
export interface QueryCondition {
    readonly type: 'condition';
    /** Stable identity for the builder's `@for` tracking; ignored by evaluation and every export. */
    readonly id?: string;
    readonly field: string;
    readonly operator: QueryOperator;
    /**
     * Typed by {@link valueKind}: nothing for `isEmpty`, `isTrue`…; a `[from, to]`
     * pair for `between`; an array for `in`, `notIn`, `containsAny`,
     * `containsAll`; otherwise a single value — a number for `number` fields,
     * a `YYYY-MM-DD` string for `date` fields.
     */
    readonly value?: unknown;
}

/** AND / OR over its rules; `not` negates the whole group. */
export interface QueryGroup {
    readonly type: 'group';
    readonly id?: string;
    readonly combinator: QueryCombinator;
    readonly not?: boolean;
    readonly rules: readonly QueryRule[];
}

export type QueryRule = QueryCondition | QueryGroup;

/** What shape of value an operator takes. */
export type QueryValueKind = 'none' | 'single' | 'range' | 'list';

export type QueryIssueCode =
    | 'missingField'
    | 'unknownField'
    | 'unknownOperator'
    | 'operatorNotAllowed'
    | 'missingValue'
    | 'incompleteRange'
    | 'invalidValue'
    | 'reversedRange';

/** One incomplete or invalid rule, located by its index path from the root group. */
export interface QueryIssue {
    readonly path: readonly number[];
    readonly id?: string;
    readonly code: QueryIssueCode;
    /** An English explanation for logs and developers; the builder shows its own localized text. */
    readonly message: string;
}

function unknownFieldMessage(field: string, fields: readonly QueryField[]): string {
    return `Unknown field "${field}" — declared fields: ${fields.map((f) => f.name).join(', ')}`;
}

const OPERATORS_BY_TYPE: Readonly<Record<string, readonly QueryOperator[]>> = {
    text: ['contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith', 'in', 'notIn', 'isEmpty', 'isNotEmpty'],
    number: ['equals', 'notEquals', 'lt', 'lte', 'gt', 'gte', 'between', 'isEmpty', 'isNotEmpty'],
    date: ['equals', 'notEquals', 'lt', 'lte', 'gt', 'gte', 'between', 'isEmpty', 'isNotEmpty'],
    boolean: ['isTrue', 'isFalse'],
    select: ['equals', 'notEquals', 'in', 'notIn', 'isEmpty', 'isNotEmpty'],
    multiselect: ['containsAny', 'containsAll', 'isEmpty', 'isNotEmpty'],
};

const CUSTOM_TYPE_OPERATORS: readonly QueryOperator[] = ['equals', 'notEquals', 'isEmpty', 'isNotEmpty'];

const VALUE_KIND: Readonly<Record<QueryOperator, QueryValueKind>> = {
    equals: 'single', notEquals: 'single', contains: 'single', notContains: 'single',
    startsWith: 'single', endsWith: 'single', gt: 'single', gte: 'single', lt: 'single', lte: 'single',
    between: 'range', in: 'list', notIn: 'list', containsAny: 'list', containsAll: 'list',
    isEmpty: 'none', isNotEmpty: 'none', isTrue: 'none', isFalse: 'none',
};

/** True for every operator this module knows. */
export function isQueryOperator(operator: string): operator is QueryOperator {
    return Object.hasOwn(VALUE_KIND, operator);
}

/** The operators offered for a field type, in menu order. A custom type gets equality and emptiness. */
export function operatorsFor(type: QueryFieldType): readonly QueryOperator[] {
    // `hasOwn`: a custom type may be named like an Object.prototype key ('constructor').
    return Object.hasOwn(OPERATORS_BY_TYPE, type) ? OPERATORS_BY_TYPE[type] : CUSTOM_TYPE_OPERATORS;
}

/** The operators offered for one field: its own `operators`, else (absent or empty, which no condition could use) its type's. */
export function fieldOperators(field: QueryField): readonly QueryOperator[] {
    return field.operators?.length ? field.operators : operatorsFor(field.type);
}

/** The value shape `operator` takes. */
export function valueKind(operator: QueryOperator): QueryValueKind {
    return VALUE_KIND[operator];
}

/** The empty value for an operator: what a fresh condition or a shape change starts from. */
export function emptyValueFor(operator: QueryOperator): unknown {
    switch (valueKind(operator)) {
        case 'range':
            return [null, null];
        case 'list':
            return [];
        case 'single':
            return null;
        default:
            return undefined;
    }
}

/** A new root: an AND group with no rules, which matches everything. */
export function emptyQuery(combinator: QueryCombinator = 'and'): QueryGroup {
    return { type: 'group', combinator, rules: [] };
}

/**
 * A short random id for a new rule. `crypto.getRandomValues` rather than
 * `randomUUID`, which only exists in secure contexts; a counter would repeat
 * ids across page loads, and persisted queries carry their ids.
 */
export function createRuleId(): string {
    const [a, b] = globalThis.crypto.getRandomValues(new Uint32Array(2));
    return `q${a.toString(36)}${b.toString(36)}`;
}

/** A fresh condition on `field`, with its first operator and that operator's empty value. */
export function createCondition(field?: QueryField): QueryCondition {
    const operator = field ? fieldOperators(field)[0] : 'equals';
    return { type: 'condition', id: createRuleId(), field: field?.name ?? '', operator, value: emptyValueFor(operator) };
}

/** A fresh empty AND group. */
export function createGroup(combinator: QueryCombinator = 'and'): QueryGroup {
    return { type: 'group', id: createRuleId(), combinator, rules: [] };
}

/**
 * Moves a condition to another field. The operator survives when the new
 * field offers it; otherwise the field's first operator is taken. The value
 * survives only when both fields share a type and the operator is unchanged —
 * a value typed for another type (text "ada" under a number field) is never
 * carried over. `fields` locates the condition's current field; an undeclared
 * one counts as a different type.
 */
export function changeConditionField(condition: QueryCondition, field: QueryField, fields: readonly QueryField[]): QueryCondition {
    const operators = fieldOperators(field);
    const operator = operators.includes(condition.operator) ? condition.operator : operators[0];
    const previous = fields.find((f) => f.name === condition.field);
    const keepValue = previous?.type === field.type && operator === condition.operator && (!picksOption(field) || offersValue(field, condition.value));
    return { ...condition, field: field.name, operator, value: keepValue ? condition.value : emptyValueFor(operator) };
}

/** A field with options can only hold values among them: `country = 'US'` does not survive a move to a field without `'US'`. */
function offersValue(field: QueryField, value: unknown): boolean {
    const { options } = field;
    // No options yet (still loading) checks nothing, as validation's notAnOption does.
    if (!options?.length || value == null) return true;
    const values = Array.isArray(value) ? value : [value];
    // Numeric-first, as the evaluator and the editor identify options: `'2'` is option 2.
    return values.every((v) => options.some((o) => sameOption(o.value, v)));
}

/** Changes the operator, keeping the value when its shape still fits and resetting it otherwise. */
export function changeConditionOperator(condition: QueryCondition, operator: QueryOperator): QueryCondition {
    const kept = valueKind(operator) !== 'none' && valueKind(operator) === valueKind(condition.operator);
    return { ...condition, operator, value: kept ? condition.value : emptyValueFor(operator) };
}

// ── Coercion ──

/** A number, or `null` when the value holds none: `Number()` alone turns `''`, `null` and `false` into 0. */
export function toQueryNumber(value: unknown): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string' || value.trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

/** Text for matching; a Date as its ISO text — `JSON.stringify` would quote it and `startsWith` could never match. */
function asText(value: unknown): string {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
    if (value == null) return '';
    if (typeof value === 'object') return JSON.stringify(value);
    return isPrimitiveText(value) ? String(value) : '';
}

function isPrimitiveText(value: unknown): value is string | number | boolean | bigint {
    return ['string', 'number', 'boolean', 'bigint'].includes(typeof value);
}

/** A day, alone or followed by a time: `2027-03-14`, `2027-03-14T22:41Z`, `2027-03-14 22:41`. */
const DAY_PREFIX = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ](\d{2}):(\d{2})(?::(\d{2}))?)/;

/** Whether a time read after a day exists: no hour 24 (ISO's end of day is the next day's 00:00), no minute or second 60. */
function isClockTime([hour, minute, second = '00']: readonly (string | undefined)[]): boolean {
    return hour === undefined || (Number(hour) <= 23 && Number(minute) <= 59 && Number(second) <= 59);
}

/**
 * UTC midnight of a proleptic-Gregorian day, overflow rolling into the next
 * month or year. Unlike `Date.UTC`, years 0–99 are those years, not 1900–1999.
 */
export function utcDate(year: number, monthIndex: number, day: number): Date {
    const date = new Date(0);
    date.setUTCFullYear(year, monthIndex, day);
    return date;
}

/** Whether year-month-day is a day the calendar has (no 2027-02-30). */
function isCalendarDay(year: number, month: number, day: number): boolean {
    const date = utcDate(year, month - 1, day);
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function pad(n: number): string {
    return String(n).padStart(2, '0');
}

/**
 * The calendar day a value names, as `YYYY-MM-DD`, or `null`.
 *
 * A string that starts with a date names the day as written — `2027-03-14`,
 * `2027-03-14T22:41`, `2027-03-14T22:41Z` are all the 14th — so a server's ISO
 * text and the exporters' `substr` comparisons agree. A `Date` or an epoch
 * number names an instant, read in the local calendar.
 */
export function toQueryDay(value: unknown): string | null {
    if (typeof value === 'string') {
        const m = DAY_PREFIX.exec(value.trim());
        return m && isCalendarDay(Number(m[1]), Number(m[2]), Number(m[3])) && isClockTime(m.slice(4)) ? `${m[1]}-${m[2]}-${m[3]}` : null;
    }
    let date: Date | null = null;
    if (value instanceof Date) date = value;
    else if (typeof value === 'number' && Number.isFinite(value)) date = new Date(value);
    if (!date || Number.isNaN(date.getTime())) return null;
    const year = date.getFullYear();
    // A four-digit year, as the string form: days compare as text ("999-12-31" sorts after "2027-03-14"),
    // and no database or ISO string reads a year past 9999 or before 0 the same way.
    if (year < 0 || year > 9999) return null;
    return `${String(year).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Blank as the legacy evaluator saw it: by its text, so an untyped `[]` cell is the text `"[]"`, not empty. */
function isBlank(value: unknown): boolean {
    return asText(value).trim() === '';
}

function asList(value: unknown): readonly unknown[] {
    return Array.isArray(value) ? value : [];
}

function asPair(value: unknown): readonly [unknown, unknown] {
    return Array.isArray(value) ? [value[0], value[1]] : [null, null];
}

// ── Matchers ──

type Matcher = (cell: unknown, value: unknown) => boolean;
type Comparable = string | number;

type Reader = (v: unknown) => Comparable | null;

/** A comparison over a cell reduced by `read` and a value by `readValue`; one it cannot read never matches. */
function ordered(read: Reader, test: (a: Comparable, b: Comparable) => boolean, readValue: Reader = read): Matcher {
    return (cell, value) => {
        const a = read(cell);
        const b = readValue(value);
        return a !== null && b !== null && test(a, b);
    };
}

function between(read: Reader, readValue: Reader = read): Matcher {
    return (cell, value) => {
        const [from, to] = asPair(value);
        const a = read(cell);
        const lo = readValue(from);
        const hi = readValue(to);
        return a !== null && lo !== null && hi !== null && a >= lo && a <= hi;
    };
}

/** The comparison operators over one reading of the value — shared by numbers and days. */
function comparisons(read: Reader, readValue: Reader = read): Partial<Record<QueryOperator, Matcher>> {
    const equals = ordered(read, (a, b) => a === b, readValue);
    return {
        equals,
        // A value it cannot read never matches, negated or not: `!equals` alone would keep every record.
        notEquals: (cell, value) => readValue(value) !== null && !equals(cell, value),
        gt: ordered(read, (a, b) => a > b, readValue),
        gte: ordered(read, (a, b) => a >= b, readValue),
        lt: ordered(read, (a, b) => a < b, readValue),
        lte: ordered(read, (a, b) => a <= b, readValue),
        between: between(read, readValue),
    };
}

const lower = (v: unknown): string => asText(v).toLowerCase();

/** Numeric-first equality, then case-insensitive text: the data-table's long-standing semantics. */
function looseEquals(cell: unknown, value: unknown): boolean {
    const a = toQueryNumber(cell);
    const b = toQueryNumber(value);
    if (a !== null && b !== null) return a === b;
    return lower(cell) === lower(value);
}

const EMPTINESS: Partial<Record<QueryOperator, Matcher>> = {
    isEmpty: (cell) => isBlank(cell),
    isNotEmpty: (cell) => !isBlank(cell),
};

/**
 * Text, and any condition whose field is undeclared: the data-table's
 * evaluator for its twelve operators — the parity oracle in `query.spec.ts` —
 * extended with `between`, `in` and `notIn`, which it never had.
 */
const TEXT_MATCHERS: Partial<Record<QueryOperator, Matcher>> = {
    ...EMPTINESS,
    equals: looseEquals,
    notEquals: (cell, value) => !looseEquals(cell, value),
    contains: (cell, value) => lower(cell).includes(lower(value)),
    notContains: (cell, value) => !lower(cell).includes(lower(value)),
    startsWith: (cell, value) => lower(cell).startsWith(lower(value)),
    endsWith: (cell, value) => lower(cell).endsWith(lower(value)),
    gt: ordered(toQueryNumber, (a, b) => a > b),
    gte: ordered(toQueryNumber, (a, b) => a >= b),
    lt: ordered(toQueryNumber, (a, b) => a < b),
    lte: ordered(toQueryNumber, (a, b) => a <= b),
    between: between(toQueryNumber),
    in: (cell, value) => asList(value).some((v) => looseEquals(cell, v)),
    notIn: (cell, value) => !asList(value).some((v) => looseEquals(cell, v)),
};

/**
 * Option values are canonical, so they compare exactly — no case folding, the
 * way a database `=` and a MongoDB `$eq` compare them — except that a number
 * and its numeric text are one value (`4` and `'4'`), since a select hands
 * back its option value as text.
 */
function sameOption(a: unknown, b: unknown): boolean {
    const x = toQueryNumber(a);
    const y = toQueryNumber(b);
    if (x !== null && y !== null) return x === y;
    return asText(a) === asText(b);
}

const inList = (cell: unknown, value: unknown): boolean => !isBlank(cell) && asList(value).some((v) => sameOption(cell, v));

/** A select or custom type: exact option equality; a blank cell equals nothing. */
const SELECT_MATCHERS: Partial<Record<QueryOperator, Matcher>> = {
    ...EMPTINESS,
    equals: (cell, value) => !isBlank(cell) && sameOption(cell, value),
    notEquals: (cell, value) => isBlank(cell) || !sameOption(cell, value),
    in: inList,
    notIn: (cell, value) => !inList(cell, value),
};

/** A multiselect cell is a list; a single non-blank value is a list of one. */
function cellOptions(cell: unknown): readonly unknown[] {
    if (Array.isArray(cell)) return cell;
    return isBlank(cell) ? [] : [cell];
}

const holds = (cell: unknown, wanted: unknown): boolean => cellOptions(cell).some((c) => sameOption(c, wanted));

/** A multiselect cell is empty when it holds no option: `null`, `''` or `[]`. */
const MULTISELECT_MATCHERS: Partial<Record<QueryOperator, Matcher>> = {
    isEmpty: (cell) => cellOptions(cell).length === 0,
    isNotEmpty: (cell) => cellOptions(cell).length > 0,
    containsAny: (cell, value) => asList(value).some((v) => holds(cell, v)),
    // An empty list is an unfinished rule, and `every` over nothing is vacuously true: it would match every record.
    containsAll: (cell, value) => {
        const wanted = asList(value);
        return wanted.length > 0 && wanted.every((v) => holds(cell, v));
    },
};

const BOOLEAN_MATCHERS: Partial<Record<QueryOperator, Matcher>> = {
    ...EMPTINESS,
    isTrue: (cell) => cell === true,
    isFalse: (cell) => cell === false,
};

const MATCHERS_BY_TYPE: Readonly<Record<string, Partial<Record<QueryOperator, Matcher>>>> = {
    text: TEXT_MATCHERS,
    number: { ...EMPTINESS, ...comparisons(toQueryNumber) },
    date: { ...EMPTINESS, ...comparisons(toQueryDay, conditionDay) },
    boolean: BOOLEAN_MATCHERS,
    select: SELECT_MATCHERS,
    multiselect: MULTISELECT_MATCHERS,
};

/**
 * A custom type compares as a select does. A field's `operators` may offer any
 * operator on any type, so an operator its type's table lacks falls back to the
 * table that owns it: no matcher would match every record of a valid query.
 * An undeclared field is untyped text, unvalidated, and an operator text
 * cannot apply matches everything, as `toJsonLogic` converts it.
 */
function matcherFor(type: QueryFieldType | undefined, operator: QueryOperator): Matcher | undefined {
    if (type === undefined) return ownEntry(TEXT_MATCHERS, operator);
    const own = Object.hasOwn(MATCHERS_BY_TYPE, type) ? MATCHERS_BY_TYPE[type] : SELECT_MATCHERS;
    return [own, TEXT_MATCHERS, BOOLEAN_MATCHERS, MULTISELECT_MATCHERS].map((table) => ownEntry(table, operator)).find(Boolean);
}

/**
 * An operator's entry in a table, read with `hasOwn`: an unvalidated operator
 * named `toString` or `constructor` must not run an `Object.prototype` method.
 */
function ownEntry<V>(table: Partial<Record<QueryOperator, V>>, operator: QueryOperator): V | undefined {
    return Object.hasOwn(table, operator) ? table[operator] : undefined;
}

// ── Evaluation ──

/** How to read a field's value from a record. Default: `record[field]`. */
export type QueryValueGetter<R> = (record: R, field: string) => unknown;

export interface QueryEvaluateOptions<R> {
    readonly getValue?: QueryValueGetter<R>;
}

function readProperty(record: unknown, field: string): unknown {
    return (record as Record<string, unknown>)[field];
}

function compileRule<R>(rule: QueryRule, types: ReadonlyMap<string, QueryFieldType>, get: QueryValueGetter<R>): (record: R) => boolean {
    if (rule.type === 'group') return compileGroup(rule, types, get);
    const matcher = matcherFor(types.get(rule.field), rule.operator);
    if (!matcher) return () => true;
    const { field, value } = rule;
    return (record) => matcher(get(record, field), value);
}

/**
 * An empty group matches everything, negated or not: "no conditions" is no
 * filter, never "filter out every record".
 */
function compileGroup<R>(group: QueryGroup, types: ReadonlyMap<string, QueryFieldType>, get: QueryValueGetter<R>): (record: R) => boolean {
    if (group.rules.length === 0) return () => true;
    const tests = group.rules.map((rule) => compileRule(rule, types, get));
    const combined = group.combinator === 'or'
        ? (record: R) => tests.some((test) => test(record))
        : (record: R) => tests.every((test) => test(record));
    return group.not ? (record) => !combined(record) : combined;
}

/**
 * Compiles a query into a predicate: fields are indexed and matchers resolved
 * once, so filtering many records costs one walk of the rules per record.
 * A condition on an undeclared field keeps the untyped (text) semantics.
 */
export function compileQuery<R = Record<string, unknown>>(
    query: QueryGroup,
    fields: readonly QueryField[],
    options: QueryEvaluateOptions<R> = {},
): (record: R) => boolean {
    const problem = queryShapeProblem(query);
    if (problem !== null) throw new QueryShapeError(problem);
    const types = new Map(fields.map((f) => [f.name, f.type] as const));
    return compileGroup(query, types, options.getValue ?? readProperty);
}

/** Whether `record` satisfies `query`. For many records, {@link compileQuery} once and reuse it. */
export function evaluateQuery<R = Record<string, unknown>>(
    query: QueryGroup,
    record: R,
    fields: readonly QueryField[],
    options: QueryEvaluateOptions<R> = {},
): boolean {
    return compileQuery(query, fields, options)(record);
}

/** Every leaf condition in the tree, depth-first. */
export function countConditions(group: QueryGroup | null | undefined): number {
    if (!group) return 0;
    return group.rules.reduce((sum, rule) => sum + (rule.type === 'group' ? countConditions(rule) : 1), 0);
}

/**
 * A key that does not change what a query matches: a rule id (it names the
 * rule for the builder), an `undefined` field, or `not: false`, which a
 * group toggled NOT and back carries and a fresh or parsed group lacks.
 */
function isInertKey(key: string, value: unknown): boolean {
    return key === 'id' || value === undefined || (key === 'not' && value === false);
}

function sameQueryValue(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (Array.isArray(a) || Array.isArray(b)) {
        return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameQueryValue(item, b[i]));
    }
    if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    return sameQueryRecord(a as Record<string, unknown>, b as Record<string, unknown>);
}

function sameQueryRecord(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
    const keys = (record: Record<string, unknown>): string[] => Object.keys(record).filter((key) => !isInertKey(key, record[key]));
    const [left, right] = [keys(a), keys(b)];
    return left.length === right.length && left.every((key) => sameQueryValue(a[key], b[key]));
}

/**
 * Whether two queries say the same thing: compared by content, ignoring rule
 * ids and `not: false`. A query back from {@link parseQuery} is the same query
 * as the one serialized; so is a tree an edit rebuilt without changing it.
 */
export function sameQuery(a: QueryGroup | null, b: QueryGroup | null): boolean {
    return sameQueryValue(a, b);
}

// ── Validation ──

/**
 * A value a condition counts as not given: null, undefined, NaN, blank text or an empty list.
 * Such a value never completes a condition, so it is no use as a choice in a value list.
 */
export function isMissing(value: unknown): boolean {
    if (value === null || value === undefined) return true;
    if (typeof value === 'number') return Number.isNaN(value);
    if (typeof value === 'string') return value.trim() === '';
    return Array.isArray(value) && value.length === 0;
}

/**
 * Which conditions the evaluator reads as a number or a day: every ordered
 * operator, and equality on a number or date field. Any other operator — a
 * text operator a field's `operators` override adds to a date, say — takes
 * its value as text, so validation must not read it either.
 */
const ORDERED_TYPES: ReadonlySet<QueryFieldType> = new Set(['number', 'date']);
const ORDERED_OPERATORS: ReadonlySet<QueryOperator> = new Set(['gt', 'gte', 'lt', 'lte', 'between']);
const EQUALITY_OPERATORS: ReadonlySet<QueryOperator> = new Set(['equals', 'notEquals']);

function readsValue(type: QueryFieldType, operator: QueryOperator): boolean {
    return ORDERED_OPERATORS.has(operator) || (ORDERED_TYPES.has(type) && EQUALITY_OPERATORS.has(operator));
}

/** A query value is data — a string, number or boolean — never an object that a converter could run as logic. */
function isScalar(value: unknown): boolean {
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/**
 * A date condition's value as its day. Only text is read, as the day it spells: an epoch number is an
 * instant, whose day depends on the reader's zone, so a browser and a server would filter different days.
 * A cell may still be an instant: it is read where the data lives.
 */
export function conditionDay(value: unknown): string | null {
    return typeof value === 'string' ? toQueryDay(value) : null;
}

function rangeKey(type: QueryFieldType, value: unknown): Comparable | null {
    return type === 'date' ? conditionDay(value) : toQueryNumber(value);
}

type IssueBody = Pick<QueryIssue, 'code' | 'message'>;

/**
 * A value the evaluator cannot read (`age > 'abc'`, `grade between ['b', 'a']`)
 * never matches: flag it rather than filter everything out silently. Validation
 * reads values exactly as evaluation does — a date as its day, anything else
 * compared by order as a number.
 */
function unreadable(field: QueryField, operator: QueryOperator, values: readonly unknown[]): IssueBody | null {
    if (!readsValue(field.type, operator)) return null;
    return values.some((v) => rangeKey(field.type, v) === null)
        ? { code: 'invalidValue', message: `"${field.label}" needs a valid ${field.type === 'date' ? 'date' : 'number'}` }
        : null;
}

/** A query is plain JSON: a `Date` or any other object is not a value, in a range bound or anywhere else. */
function notData(field: QueryField): IssueBody {
    return { code: 'invalidValue', message: `"${field.label}" needs a text, number or true/false value` };
}

function rangeIssue(value: unknown, field: QueryField): IssueBody | null {
    const [from, to] = asPair(value);
    if (isMissing(from) || isMissing(to)) {
        return { code: 'incompleteRange', message: `"${field.label}" needs both bounds` };
    }
    if (!isScalar(from) || !isScalar(to)) return notData(field);
    const invalid = unreadable(field, 'between', [from, to]);
    if (invalid) return invalid;
    const lo = rangeKey(field.type, from);
    const hi = rangeKey(field.type, to);
    return lo !== null && hi !== null && lo > hi ? { code: 'reversedRange', message: `"${field.label}": the first bound is after the second` } : null;
}

function valueIssue(condition: QueryCondition, field: QueryField): IssueBody | null {
    const kind = valueKind(condition.operator);
    if (kind === 'none') return null;
    if (kind === 'range') return rangeIssue(condition.value, field);
    const wrongShape = (kind === 'list') !== Array.isArray(condition.value);
    if (wrongShape || isMissing(condition.value)) return { code: 'missingValue', message: `"${field.label}" needs a value` };
    // A list is held to the single-value standard item by item: `in ['']` is as unfinished as `equals ''`.
    const values: readonly unknown[] = kind === 'list' ? asList(condition.value) : [condition.value];
    if (values.some(isMissing)) return { code: 'missingValue', message: `"${field.label}" needs a value` };
    if (!values.every(isScalar)) return notData(field);
    if (notAnOption(field, values)) return { code: 'invalidValue', message: `"${field.label}" needs one of its options` };
    return unreadable(field, condition.operator, values);
}

/** Whether a field's value must be one of its options. A text field's options are suggestions: any text is valid there. */
function picksOption(field: QueryField): boolean {
    return field.type === 'select' || field.type === 'multiselect';
}

/**
 * A select picks from its options, so a value none holds (an option removed
 * since the view was saved) would filter every record away while the picker
 * shows nothing. A text field's options are suggestions and are not checked.
 */
function notAnOption(field: QueryField, values: readonly unknown[]): boolean {
    return picksOption(field) && (field.options?.length ?? 0) > 0 && !offersValue(field, values);
}

function conditionIssue(condition: QueryCondition, fields: readonly QueryField[], index: ReadonlyMap<string, QueryField>): IssueBody | null {
    if (!condition.field) return { code: 'missingField', message: 'Choose a field' };
    const field = index.get(condition.field);
    if (!field) return { code: 'unknownField', message: unknownFieldMessage(condition.field, fields) };
    if (!isQueryOperator(condition.operator)) {
        return { code: 'unknownOperator', message: `Unknown operator "${condition.operator}"` };
    }
    if (!fieldOperators(field).includes(condition.operator)) {
        return { code: 'operatorNotAllowed', message: `"${field.label}" does not support "${condition.operator}"` };
    }
    return valueIssue(condition, field);
}

/** A posted rule may be anything at runtime, whatever its type says. */
const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null;

/**
 * The most levels of groups, the root included, that any reader accepts; deeper is not a query. Every walk
 * of a tree recurses once per level, so a body nested past the stack would throw a RangeError instead of the
 * typed refusal. Producers keep to it too: `parseQuery`, the data table's token migration, `maxDepth`.
 */
export const MAX_QUERY_DEPTH = 100;

function collectIssues(group: QueryGroup, path: readonly number[], fields: readonly QueryField[], index: ReadonlyMap<string, QueryField>, out: QueryIssue[]): void {
    // A tree that is no query ({@link queryShapeProblem}) is still walked as far as it goes, so its
    // other conditions keep their marks: a rule list that is no list, or a rule that is no object, has none.
    if (!isObject(group) || !Array.isArray(group.rules) || path.length >= MAX_QUERY_DEPTH) return;
    group.rules.forEach((rule, i) => {
        if (!isObject(rule)) return;
        const here = [...path, i];
        if (rule.type === 'group') {
            collectIssues(rule, here, fields, index, out);
            return;
        }
        const issue = conditionIssue(rule, fields, index);
        if (issue) out.push({ path: here, ...(rule.id === undefined ? {} : { id: rule.id }), ...issue });
    });
}

/**
 * Every incomplete or invalid condition, at most one per condition, in tree
 * order. Empty groups are valid: they match everything. A condition naming its
 * field or operator with something other than text is an unknown field or
 * operator here; the group-level faults of a tree that is no query are
 * {@link queryShapeProblem}'s to report.
 */
export function validateQuery(query: QueryGroup, fields: readonly QueryField[]): QueryIssue[] {
    const out: QueryIssue[] = [];
    collectIssues(query, [], fields, new Map(fields.map((f) => [f.name, f])), out);
    return out;
}

/** A tree that is no query, refused by {@link compileQuery} and {@link evaluateQuery}. */
export class QueryShapeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'QueryShapeError';
    }
}

/**
 * Why a tree is not a query, or `null`. A posted body or a stored view is only
 * typed as one: a group must combine with `and` or `or`, be negated by a boolean
 * or not at all, and hold a list of rules; a condition names its field and
 * operator as text. The evaluator and every exporter refuse anything else, so
 * none guesses (`not: 'false'` would negate by truthiness, an unknown combinator
 * would read as AND here and as a JSON Logic operator there).
 */
export function queryShapeProblem(group: QueryGroup): string | null {
    return groupShapeProblem(group, 1);
}

function groupShapeProblem(group: QueryGroup, depth: number): string | null {
    // A posted body is typed as a query and shaped as anything: a missing one is refused, not destructured.
    if (!isObject(group)) return `Not a query: the query is ${describeValue(group)}`;
    if (depth > MAX_QUERY_DEPTH) return `Not a query: groups nest more than ${MAX_QUERY_DEPTH} levels deep`;
    const { type, combinator, not, rules }: { type: unknown; combinator: unknown; not?: unknown; rules: unknown } = group;
    // A group is told from a condition by its type alone, the root included: one rule for every reader of a tree.
    if (type !== 'group') return `Not a query: a group's type is ${describeValue(type)}, not "group"`;
    if (combinator !== 'and' && combinator !== 'or') return `Not a query: unknown combinator ${describeValue(combinator)}`;
    if (not !== undefined && typeof not !== 'boolean') return `Not a query: "not" is ${describeValue(not)}, not true or false`;
    if (!Array.isArray(rules)) return 'Not a query: a group needs a list of rules';
    for (const rule of rules) {
        const problem = ruleShapeProblem(rule, depth);
        if (problem !== null) return problem;
    }
    return null;
}

/** A value for a message: text quoted, anything else by its type, so no value (a BigInt, a cycle) can make the message throw. */
function describeValue(value: unknown): string {
    if (typeof value === 'string') return `"${value}"`;
    return value === null ? 'null' : `a ${typeof value}`;
}

/** Whether a value read from storage or a request is a query tree: an object {@link queryShapeProblem} finds nothing wrong with. */
export function isQueryShape(value: unknown): value is QueryGroup {
    return isObject(value) && queryShapeProblem(value as QueryGroup) === null;
}

function ruleShapeProblem(rule: unknown, depth: number): string | null {
    if (typeof rule !== 'object' || rule === null) return `Not a query: a rule is ${describeValue(rule)}`;
    const { type, field, operator } = rule as Partial<Record<'type' | 'field' | 'operator', unknown>>;
    if (type === 'group') return groupShapeProblem(rule as QueryGroup, depth + 1);
    // A field read as JSON Logic's `{ var: field }` must be a name, not logic that runs.
    if (typeof field !== 'string') return `Not a query: a condition's field is ${describeValue(field)}, not text`;
    if (typeof operator !== 'string') return `Not a query: a condition's operator is ${describeValue(operator)}, not text`;
    return null;
}

// ── URL serialization ──
//
// The compact form is JSON of tuples, base64url-encoded: a group is
// `[code, ...rules]` with a numeric code, a condition `[field, operator]` or
// `[field, operator, value]` with a string field — so the first element alone
// tells them apart, whatever a field is named. Ids are not carried: they are
// view state, and the builder assigns fresh ones.

/** Group codes: the combinator, plus 2 when negated. */
const GROUP_CODES: readonly (readonly [QueryCombinator, boolean])[] = [['and', false], ['or', false], ['and', true], ['or', true]];

type CompactRule = readonly unknown[];

function compactRule(rule: QueryRule): CompactRule {
    if (rule.type === 'group') {
        const code = (rule.combinator === 'or' ? 1 : 0) + (rule.not ? 2 : 0);
        return [code, ...rule.rules.map(compactRule)];
    }
    return rule.value === undefined ? [rule.field, rule.operator] : [rule.field, rule.operator, rule.value];
}

function toBase64Url(text: string): string {
    const binary = Array.from(new TextEncoder().encode(text), (byte) => String.fromCodePoint(byte)).join('');
    return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** The query as a compact, URL-safe string (`[A-Za-z0-9_-]`), for a link or a `?q=` parameter. */
export function serializeQuery(query: QueryGroup): string {
    return toBase64Url(JSON.stringify(compactRule(query)));
}

/** Why {@link parseQuery} refused a string: not base64url UTF-8, not JSON, or JSON that is no query. */
export interface QueryParseError {
    readonly code: 'encoding' | 'json' | 'shape';
    readonly message: string;
}

export type QueryParseResult = { readonly ok: true; readonly query: QueryGroup } | { readonly ok: false; readonly error: QueryParseError };

class ShapeError extends Error {}

function expandGroup(compact: CompactRule, depth: number): QueryGroup {
    // Refused before recursing on: a link nested past every reader's limit gets this message, not the stack's.
    if (depth > MAX_QUERY_DEPTH) throw new ShapeError(`groups nest more than ${MAX_QUERY_DEPTH} levels deep`);
    const [code, ...rules] = compact;
    const flags = typeof code === 'number' ? GROUP_CODES[code] : undefined;
    if (!flags) throw new ShapeError(`unknown group code ${JSON.stringify(code)}`);
    const [combinator, not] = flags;
    return { type: 'group', combinator, ...(not ? { not } : {}), rules: rules.map((rule) => expandRule(rule, depth)) };
}

function expandCondition(compact: CompactRule): QueryCondition {
    const [field, operator, ...rest] = compact;
    if (typeof operator !== 'string' || !isQueryOperator(operator) || rest.length > 1) {
        throw new ShapeError(`malformed condition ${JSON.stringify(compact)}`);
    }
    return compact.length === 3 ? { type: 'condition', field: field as string, operator, value: rest[0] } : { type: 'condition', field: field as string, operator };
}

function expandRule(compact: unknown, depth: number): QueryRule {
    if (!Array.isArray(compact)) throw new ShapeError(`expected a rule, got ${JSON.stringify(compact)}`);
    return typeof compact[0] === 'string' ? expandCondition(compact) : expandGroup(compact, depth + 1);
}

function fromBase64Url(text: string): string {
    if (!/^[\w-]+$/.test(text)) throw new RangeError('not base64url');
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (ch) => Number(ch.codePointAt(0)));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function failure(code: QueryParseError['code'], message: string): QueryParseResult {
    return { ok: false, error: { code, message } };
}

/**
 * Reads a {@link serializeQuery} string back. Never throws: a string from a
 * URL is untrusted input, so a malformed one returns a typed error instead.
 * The result is well-formed but not validated against any fields — run
 * {@link validateQuery} before trusting it.
 */
export function parseQuery(text: string): QueryParseResult {
    let json: string;
    try {
        json = fromBase64Url(text);
    } catch {
        return failure('encoding', 'The query is not a base64url-encoded UTF-8 string.');
    }
    let compact: unknown;
    try {
        compact = JSON.parse(json);
    } catch {
        return failure('json', 'The query does not decode to JSON.');
    }
    try {
        if (!Array.isArray(compact) || typeof compact[0] === 'string') throw new ShapeError('the root must be a group');
        return { ok: true, query: expandGroup(compact, 1) };
    } catch (error) {
        return failure('shape', `The query is not a query tree: ${(error as Error).message}.`);
    }
}
