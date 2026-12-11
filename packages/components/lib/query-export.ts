/**
 * Converters from a {@link QueryGroup} to what a server runs: parameterized
 * SQL, a MongoDB filter document, and JSON Logic.
 *
 * Framework-free like `query.ts`: it runs in the browser and in Node, so a
 * server can rebuild the SQL from the JSON a client posted instead of trusting
 * SQL text.
 */
import {
    toQueryDay,
    toQueryNumber,
    utcDate,
    validateQuery,
    type QueryCondition,
    type QueryField,
    type QueryFieldType,
    type QueryGroup,
    type QueryIssue,
    type QueryOperator,
} from './query';

/** A query a converter refuses: incomplete, or using an operator it cannot translate. */
export class QueryExportError extends Error {
    constructor(message: string, readonly issues: readonly QueryIssue[] = []) {
        super(message);
        this.name = 'QueryExportError';
    }
}

/** A condition on a field missing from `fields`: the allow-list every identifier is checked against. */
export class QueryFieldError extends QueryExportError {
    constructor(message: string, issues: readonly QueryIssue[] = []) {
        super(message, issues);
        this.name = 'QueryFieldError';
    }
}

const FIELD_CODES: ReadonlySet<QueryIssue['code']> = new Set(['missingField', 'unknownField']);

/**
 * Refuses an invalid query — a converter never guesses what a half-built rule
 * meant — and indexes the fields.
 */
function exportableFields(query: QueryGroup, fields: readonly QueryField[]): ReadonlyMap<string, QueryField> {
    requireQueryShape(query);
    return indexOrRefuse(fields, validateQuery(query, fields));
}

/** As {@link exportableFields}, but conditions on undeclared fields pass, for the converter that treats them as untyped. */
function exportableUntypedFields(query: QueryGroup, fields: readonly QueryField[]): ReadonlyMap<string, QueryField> {
    requireQueryShape(query);
    return indexOrRefuse(fields, validateQuery(query, fields).filter((issue) => issue.code !== 'unknownField'));
}

/**
 * A posted body is only typed as a query. A group must combine with `and` or
 * `or`, be negated by a boolean or not at all, and hold a list of rule objects:
 * anything else is refused here, so no exporter guesses (`toJsonLogic` would
 * write an unknown combinator as a JSON Logic operator, the others read it as
 * AND; a `not: 'false'` would negate by truthiness) and none throws a bare
 * TypeError.
 */
function requireQueryShape(group: QueryGroup): void {
    const { combinator, not, rules }: { combinator: unknown; not?: unknown; rules: unknown } = group;
    if (combinator !== 'and' && combinator !== 'or') throw new QueryExportError(`Not a query: unknown combinator ${JSON.stringify(combinator)}`);
    if (not !== undefined && typeof not !== 'boolean') throw new QueryExportError(`Not a query: "not" is ${JSON.stringify(not)}, not true or false`);
    if (!Array.isArray(rules)) throw new QueryExportError('Not a query: a group needs a list of rules');
    for (const rule of rules) {
        if (typeof rule !== 'object' || rule === null) throw new QueryExportError(`Not a query: ${JSON.stringify(rule)} is no rule`);
        if (rule.type === 'group') requireQueryShape(rule);
    }
}

function indexOrRefuse(fields: readonly QueryField[], issues: readonly QueryIssue[]): ReadonlyMap<string, QueryField> {
    const [first] = issues;
    if (!first) return new Map(fields.map((f) => [f.name, f]));
    // A bad field is reported as one wherever it sits among the issues, so a caller catching QueryFieldError sees it.
    const fieldIssue = issues.find((issue) => FIELD_CODES.has(issue.code));
    throw fieldIssue ? new QueryFieldError(fieldIssue.message, issues) : new QueryExportError(first.message, issues);
}

function untranslatable(field: QueryField, operator: QueryOperator, target: string): QueryExportError {
    return new QueryExportError(`"${field.label}": ${target} has no translation for "${operator}" on a ${field.type} field`);
}

/** The built-in type a field's values compare as: a custom type compares as a select does. */
type ExportKind = 'text' | 'number' | 'date' | 'boolean' | 'select' | 'multiselect';

const OWN_KINDS: ReadonlySet<string> = new Set(['text', 'number', 'date', 'boolean', 'multiselect']);

function kindOf(type: QueryFieldType): ExportKind {
    return OWN_KINDS.has(type) ? (type as ExportKind) : 'select';
}

const ORDERED: ReadonlySet<QueryOperator> = new Set(['gt', 'gte', 'lt', 'lte', 'between']);

/**
 * The kind `operator` on `field` converts as. A select or custom field given an
 * ordered operator through `operators` (a rating's `gte`) compares as numbers,
 * as the evaluator reads it and as validation already requires of its value.
 */
function exportKind(field: QueryField, operator: QueryOperator): ExportKind {
    const kind = kindOf(field.type);
    return kind === 'select' && ORDERED.has(operator) ? 'number' : kind;
}

/** The negative operators are the negation of a positive one; an empty cell satisfies them, as in the evaluator. */
const NEGATION: Partial<Record<QueryOperator, QueryOperator>> = { notEquals: 'equals', notContains: 'contains', notIn: 'in' };

/** A validated date value as its `YYYY-MM-DD` day (validation guarantees it reads). */
function day(value: unknown): string {
    return String(toQueryDay(value));
}

function ymdParts(ymd: string): [number, number, number] {
    const [y, m, d] = ymd.split('-').map(Number);
    return [y, m, d];
}

function utcDay(ymd: string): Date {
    const [y, m, d] = ymdParts(ymd);
    return utcDate(y, m - 1, d);
}

const LAST_DAY = '9999-12-31';

/**
 * The day after `ymd`, so "on or before the 14th" can be "before the 15th"
 * against a timestamp column; none after 9999-12-31, the last day a value can
 * name, so a range ending there has no upper bound.
 */
function nextDay(ymd: string): string | null {
    if (ymd === LAST_DAY) return null;
    const [y, m, d] = ymdParts(ymd);
    const next = utcDate(y, m - 1, d + 1);
    return `${String(next.getUTCFullYear()).padStart(4, '0')}-${next.toISOString().slice(5, 10)}`;
}

/** A list value without duplicates; nothing when it is no list (an unvalidated, undeclared field's rule). */
function list(value: unknown): unknown[] {
    return Array.isArray(value) ? [...new Set(value)] : [];
}

/** A `between` value's bounds; none when it is no pair (an unvalidated, undeclared field's rule). */
function pair(value: unknown): [unknown, unknown] {
    return Array.isArray(value) ? [value[0], value[1]] : [null, null];
}

// ── SQL ──

export type SqlDialect = 'postgres' | 'mysql' | 'sqlite' | 'mssql';

export interface SqlOptions {
    readonly dialect: SqlDialect;
}

/** A `WHERE` clause body and its positional parameters, in placeholder order. */
export interface SqlQuery {
    readonly sql: string;
    readonly params: unknown[];
}

class SqlContext {
    readonly params: unknown[] = [];
    constructor(readonly rules: SqlDialectRules) {}

    bind(value: unknown): string {
        this.params.push(typeof value === 'boolean' ? this.rules.booleanParam(value) : value);
        return this.rules.placeholder(this.params.length);
    }

    bindDay(ymd: string): string {
        return this.bind(this.rules.dayParam(ymd));
    }

    bindAll(values: readonly unknown[], wrap: (placeholder: string) => string = (p) => p): string {
        return values.map((v) => wrap(this.bind(v))).join(', ');
    }
}

interface SqlDialectRules {
    quote(name: string): string;
    placeholder(position: number): string;
    /** LIKE metacharacters to escape beyond `%`, `_` and the escape character itself. */
    readonly likeExtra: string;
    /** The text type a `CAST` reads any column as. */
    readonly textType: string;
    /** Boolean constants: SQLite and SQL Server have no boolean type, and SQLite drivers refuse to bind a JS boolean. */
    readonly trueLiteral: string;
    readonly falseLiteral: string;
    /** A boolean value as a parameter the dialect's drivers bind. */
    booleanParam(value: boolean): boolean | number;
    /** A `YYYY-MM-DD` day as a parameter every date column type of the dialect reads the same way. */
    dayParam(ymd: string): string;
    containsAny(col: string, ctx: SqlContext, values: readonly unknown[]): string;
    containsAll(col: string, ctx: SqlContext, values: readonly unknown[]): string;
    emptyList(col: string): string;
}

/** SQLite and SQL Server read a JSON array column through a table-valued function. */
function jsonTableRules(table: (col: string) => string, value: string): Pick<SqlDialectRules, 'containsAny' | 'containsAll'> {
    return {
        containsAny: (col, ctx, values) => `EXISTS (SELECT 1 FROM ${table(col)} WHERE ${value} IN (${ctx.bindAll(values)}))`,
        // The count is of distinct wanted values the cell holds: a code-side constant, never a user value.
        containsAll: (col, ctx, values) =>
            `(SELECT COUNT(DISTINCT ${value}) FROM ${table(col)} WHERE ${value} IN (${ctx.bindAll(values)})) = ${values.length}`,
    };
}

const doubleQuoted = (name: string): string => `"${name.replaceAll('"', '""')}"`;

const DIALECTS: Readonly<Record<SqlDialect, SqlDialectRules>> = {
    postgres: {
        quote: doubleQuoted,
        placeholder: (n) => `$${n}`,
        likeExtra: '',
        textType: 'TEXT',
        trueLiteral: 'TRUE',
        falseLiteral: 'FALSE',
        booleanParam: (value) => value,
        dayParam: (ymd) => ymd,
        containsAny: (col, ctx, values) => `${col} && ${ctx.bind(values)}`,
        containsAll: (col, ctx, values) => `${col} @> ${ctx.bind(values)}`,
        emptyList: (col) => `cardinality(${col}) = 0`,
    },
    mysql: {
        quote: (name) => `\`${name.replaceAll('`', '``')}\``,
        placeholder: () => '?',
        likeExtra: '',
        textType: 'CHAR',
        trueLiteral: 'TRUE',
        falseLiteral: 'FALSE',
        booleanParam: (value) => value,
        dayParam: (ymd) => ymd,
        containsAny: (col, ctx, values) => `JSON_OVERLAPS(${col}, ${ctx.bind(JSON.stringify(values))})`,
        containsAll: (col, ctx, values) => `JSON_CONTAINS(${col}, ${ctx.bind(JSON.stringify(values))})`,
        emptyList: (col) => `JSON_LENGTH(${col}) = 0`,
    },
    sqlite: {
        quote: doubleQuoted,
        placeholder: () => '?',
        likeExtra: '',
        textType: 'TEXT',
        trueLiteral: '1',
        falseLiteral: '0',
        booleanParam: Number,
        dayParam: (ymd) => ymd,
        ...jsonTableRules((col) => `json_each(${col})`, 'value'),
        emptyList: (col) => `json_array_length(${col}) = 0`,
    },
    mssql: {
        quote: (name) => `[${name.replaceAll(']', ']]')}]`,
        placeholder: (n) => `@p${n}`,
        likeExtra: '[',
        textType: 'NVARCHAR(MAX)',
        trueLiteral: '1',
        falseLiteral: '0',
        booleanParam: Number,
        // `YYYY-MM-DD` against a `datetime` column follows the session's DATEFORMAT (British reads it Y-D-M); `YYYYMMDD` never does.
        dayParam: (ymd) => ymd.replaceAll('-', ''),
        ...jsonTableRules((col) => `OPENJSON(${col})`, '[value]'),
        emptyList: (col) => `NOT EXISTS (SELECT 1 FROM OPENJSON(${col}))`,
    },
};

/** `!`, not `\`: a backslash is itself an escape inside MySQL string literals, so it is no portable LIKE escape. */
const LIKE_ESCAPE = '!';

function likePattern(value: unknown, rules: SqlDialectRules, prefix: string, suffix: string): string {
    const special = new Set([LIKE_ESCAPE, '%', '_', ...rules.likeExtra]);
    const escaped = [...String(value)].map((ch) => (special.has(ch) ? LIKE_ESCAPE + ch : ch)).join('');
    return prefix + escaped + suffix;
}

type SqlComparison = (col: string, value: unknown, ctx: SqlContext) => string;

const lowered = (placeholder: string): string => `LOWER(${placeholder})`;

function sqlLike(prefix: string, suffix: string): SqlComparison {
    return (col, value, ctx) => `LOWER(${col}) LIKE LOWER(${ctx.bind(likePattern(value, ctx.rules, prefix, suffix))}) ESCAPE '${LIKE_ESCAPE}'`;
}

const SQL_NUMBER: Partial<Record<QueryOperator, SqlComparison>> = {
    equals: (col, value, ctx) => `${col} = ${ctx.bind(toQueryNumber(value))}`,
    gt: (col, value, ctx) => `${col} > ${ctx.bind(toQueryNumber(value))}`,
    gte: (col, value, ctx) => `${col} >= ${ctx.bind(toQueryNumber(value))}`,
    lt: (col, value, ctx) => `${col} < ${ctx.bind(toQueryNumber(value))}`,
    lte: (col, value, ctx) => `${col} <= ${ctx.bind(toQueryNumber(value))}`,
    between: (col, value, ctx) => {
        const [from, to] = pair(value);
        return `${col} BETWEEN ${ctx.bind(toQueryNumber(from))} AND ${ctx.bind(toQueryNumber(to))}`;
    },
};

/** On or before the value's day: before the next day, or no bound at all after the last day. */
function sqlBeforeNext(col: string, value: unknown, ctx: SqlContext): string {
    const next = nextDay(day(value));
    return next === null ? '1=1' : `${col} < ${ctx.bindDay(next)}`;
}

/** A day against a date or timestamp column: half-open ranges of whole days, so any time within the day matches. */
const SQL_DATE: Partial<Record<QueryOperator, SqlComparison>> = {
    equals: (col, value, ctx) => `${col} >= ${ctx.bindDay(day(value))} AND ${sqlBeforeNext(col, value, ctx)}`,
    lt: (col, value, ctx) => `${col} < ${ctx.bindDay(day(value))}`,
    lte: sqlBeforeNext,
    gt: (col, value, ctx) => {
        const next = nextDay(day(value));
        return next === null ? '1=0' : `${col} >= ${ctx.bindDay(next)}`;
    },
    gte: (col, value, ctx) => `${col} >= ${ctx.bindDay(day(value))}`,
    between: (col, value, ctx) => {
        const [from, to] = pair(value);
        return `${col} >= ${ctx.bindDay(day(from))} AND ${sqlBeforeNext(col, to, ctx)}`;
    },
};

const SQL_COMPARISONS: Readonly<Record<ExportKind, Partial<Record<QueryOperator, SqlComparison>>>> = {
    text: {
        equals: (col, value, ctx) => `LOWER(${col}) = LOWER(${ctx.bind(value)})`,
        contains: sqlLike('%', '%'),
        startsWith: sqlLike('', '%'),
        endsWith: sqlLike('%', ''),
        in: (col, value, ctx) => `LOWER(${col}) IN (${ctx.bindAll(list(value), lowered)})`,
    },
    number: SQL_NUMBER,
    date: SQL_DATE,
    boolean: {
        isTrue: (col, ...[, ctx]) => `${col} = ${ctx.rules.trueLiteral}`,
        isFalse: (col, ...[, ctx]) => `${col} = ${ctx.rules.falseLiteral}`,
    },
    select: {
        equals: (col, value, ctx) => `${col} = ${ctx.bind(value)}`,
        in: (col, value, ctx) => `${col} IN (${ctx.bindAll(list(value))})`,
    },
    multiselect: {
        containsAny: (col, value, ctx) => ctx.rules.containsAny(col, ctx, list(value)),
        containsAll: (col, value, ctx) => ctx.rules.containsAll(col, ctx, list(value)),
    },
};

/**
 * A column read as text. Any column type can sit behind a text, select or
 * custom field — the data-table types an untyped column `text` — and
 * Postgres refuses `LOWER(int)`, `TRIM(int)`, `int LIKE …` and `int = ''`.
 */
function asText(col: string, rules: SqlDialectRules): string {
    return `CAST(${col} AS ${rules.textType})`;
}

/** The disjuncts of "this cell is empty" for a field kind. */
function sqlEmptyParts(kind: ExportKind, col: string, rules: SqlDialectRules): string[] {
    if (kind === 'multiselect') return [`${col} IS NULL`, rules.emptyList(col)];
    if (kind === 'text' || kind === 'select') return [`${col} IS NULL`, `TRIM(${asText(col, rules)}) = ''`];
    return [`${col} IS NULL`];
}

/**
 * Every comparison is guarded so it is never NULL: `col IS NOT NULL AND …`
 * for a positive operator, `col IS NULL OR NOT (…)` for a negative one. SQL's
 * three-valued logic would otherwise drop empty cells from `NOT (group)` that
 * the evaluator keeps.
 */
function conditionSql(condition: QueryCondition, field: QueryField, ctx: SqlContext): string {
    const col = ctx.rules.quote(field.name);
    const { operator } = condition;
    const kind = exportKind(field, operator);
    if (operator === 'isEmpty' || operator === 'isNotEmpty') {
        const parts = sqlEmptyParts(kind, col, ctx.rules);
        if (operator === 'isNotEmpty') return `NOT (${parts.join(' OR ')})`;
        return parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0];
    }
    const positive = NEGATION[operator] ?? operator;
    const compare = SQL_COMPARISONS[kind][positive];
    if (!compare) throw untranslatable(field, operator, 'SQL');
    const comparison = compare(kind === 'text' ? asText(col, ctx.rules) : col, condition.value, ctx);
    return positive === operator ? `(${col} IS NOT NULL AND ${comparison})` : `(${col} IS NULL OR NOT (${comparison}))`;
}

function groupSql(group: QueryGroup, index: ReadonlyMap<string, QueryField>, ctx: SqlContext): string {
    if (group.rules.length === 0) return '1=1';
    const parts = group.rules.map((rule) =>
        rule.type === 'group' ? groupSql(rule, index, ctx) : conditionSql(rule, index.get(rule.field) as QueryField, ctx));
    const body = `(${parts.join(group.combinator === 'or' ? ' OR ' : ' AND ')})`;
    return group.not ? `NOT ${body}` : body;
}

/**
 * A parameterized SQL condition for a `WHERE` clause. Values only ever become
 * parameters; identifiers come only from `fields` (an undeclared field throws
 * {@link QueryFieldError}) and are quoted for the dialect. Text compares
 * case-insensitively (`LOWER`), dates by whole days against day parameters
 * (`YYYY-MM-DD`; `YYYYMMDD` on SQL Server, which reads that form the same
 * under every DATEFORMAT), so a date field needs a date or timestamp column,
 * not text: an ISO text column compares as text, and `'2027-03-14T08:00'` sorts
 * before `'20270314'`. A range ending on 9999-12-31 has no upper bound.
 * Multiselect columns are arrays in Postgres and JSON arrays
 * elsewhere. An empty group is `1=1`. An invalid query throws
 * {@link QueryExportError}.
 *
 * Where SQL cannot follow the evaluator exactly: `LOWER` folds case by the
 * database's collation (SQLite folds ASCII only); text equality compares text,
 * where the evaluator treats `'1.0'` and `'1'` as one number; `TRIM` strips
 * spaces, not every whitespace character; MySQL's and SQL Server's default
 * collations make select `=` / `IN` case-insensitive and blind to trailing
 * spaces; select and multiselect options compare by the column's storage type,
 * not numeric-first, so `'04'` is not `'4'` and a JSON `["4"]` holds no `4`;
 * a boolean value binds as 1 / 0 on SQLite and SQL Server, so a text cell
 * `'true'` does not equal it; and a `YYYY-MM-DD` parameter against a `timestamptz` column means
 * midnight in the session's time zone, where the evaluator reads an ISO
 * string's day as written.
 */
export function toSql(query: QueryGroup, fields: readonly QueryField[], options: SqlOptions): SqlQuery {
    // `hasOwn`: a JavaScript caller can pass any string, and a typo must not read as a crash.
    if (!Object.hasOwn(DIALECTS, options.dialect)) throw new QueryExportError(`Unknown SQL dialect "${options.dialect}" — use postgres, mysql, sqlite or mssql`);
    const index = exportableFields(query, fields);
    const ctx = new SqlContext(DIALECTS[options.dialect]);
    const sql = groupSql(query, index, ctx);
    return { sql, params: ctx.params };
}

// ── MongoDB ──

export type MongoFilter = Record<string, unknown>;

type MongoComparison = (value: unknown) => unknown;

const escapeRegex = (text: unknown): string => String(text).replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

function textRegex(prefix: string, suffix: string): (value: unknown) => { $regex: string; $options: string } {
    return (value) => ({ $regex: prefix + escapeRegex(value) + suffix, $options: 'i' });
}

/** The end of the text: PCRE's `$` also matches before a final newline, so `'x\n'` would equal `'x'`. */
const END = String.raw`(?![\s\S])`;

const textEquals = textRegex('^', END);

/** One case-insensitive exact match per value, as the other text operators match: `$regex` strings, one shape throughout. */
function textAnyOf(name: string, value: unknown): MongoFilter[] {
    return list(value).map((v) => ({ [name]: textEquals(v) }));
}
const textContains = textRegex('', '');

const MONGO_TEXT: Partial<Record<QueryOperator, MongoComparison>> = {
    equals: textEquals,
    notEquals: (value) => ({ $not: textEquals(value) }),
    contains: textContains,
    notContains: (value) => ({ $not: textContains(value) }),
    startsWith: textRegex('^', ''),
    endsWith: textRegex('', END),
};

const MONGO_NUMBER: Partial<Record<QueryOperator, MongoComparison>> = {
    equals: (value) => ({ $eq: toQueryNumber(value) }),
    notEquals: (value) => ({ $ne: toQueryNumber(value) }),
    gt: (value) => ({ $gt: toQueryNumber(value) }),
    gte: (value) => ({ $gte: toQueryNumber(value) }),
    lt: (value) => ({ $lt: toQueryNumber(value) }),
    lte: (value) => ({ $lte: toQueryNumber(value) }),
    between: (value) => {
        const [from, to] = pair(value);
        return { $gte: toQueryNumber(from), $lte: toQueryNumber(to) };
    },
};

/** On or before the value's day; after the last day, any date (`$lt` and `$type` both match BSON dates only). */
function mongoBeforeNext(value: unknown): MongoFilter {
    const next = nextDay(day(value));
    return next === null ? { $type: 'date' } : { $lt: utcDay(next) };
}

const dayRange = (value: unknown): MongoFilter => ({ $gte: utcDay(day(value)), ...mongoBeforeNext(value) });

/** Dates compare as UTC midnights: how a zone-less day is conventionally stored as a BSON date. */
const MONGO_DATE: Partial<Record<QueryOperator, MongoComparison>> = {
    equals: dayRange,
    lt: (value) => ({ $lt: utcDay(day(value)) }),
    lte: mongoBeforeNext,
    gt: (value) => {
        const next = nextDay(day(value));
        return next === null ? { $in: [] } : { $gte: utcDay(next) };
    },
    gte: (value) => ({ $gte: utcDay(day(value)) }),
    between: (value) => {
        const [from, to] = pair(value);
        return { $gte: utcDay(day(from)), ...mongoBeforeNext(to) };
    },
};

/** `$eq`, never a bare value: a value shaped like `{ $ne: null }` must compare as data, not run as an operator. */
const MONGO_SELECT: Partial<Record<QueryOperator, MongoComparison>> = {
    equals: (value) => ({ $eq: value }),
    notEquals: (value) => ({ $ne: value }),
    in: (value) => ({ $in: list(value) }),
    notIn: (value) => ({ $nin: list(value) }),
};

const MONGO_COMPARISONS: Readonly<Record<ExportKind, Partial<Record<QueryOperator, MongoComparison>>>> = {
    text: MONGO_TEXT,
    number: MONGO_NUMBER,
    date: MONGO_DATE,
    boolean: {
        isTrue: () => true,
        isFalse: () => false,
    },
    select: MONGO_SELECT,
    multiselect: {
        containsAny: (value) => ({ $in: list(value) }),
        containsAll: (value) => ({ $all: list(value) }),
    },
};

function mongoEmpty(kind: ExportKind, name: string): MongoFilter {
    switch (kind) {
        case 'text':
            return { $or: [{ [name]: null }, { [name]: { $regex: String.raw`^\s*$` } }] };
        case 'select':
            return { [name]: { $in: [null, ''] } };
        case 'multiselect':
            return { $or: [{ [name]: null }, { [name]: { $size: 0 } }] };
        default:
            return { [name]: null };
    }
}

function conditionMongo(condition: QueryCondition, field: QueryField): MongoFilter {
    const { operator, value } = condition;
    const kind = exportKind(field, operator);
    if (operator === 'isEmpty') return mongoEmpty(kind, field.name);
    if (operator === 'isNotEmpty') return { $nor: [mongoEmpty(kind, field.name)] };
    // A day is a range, and a range has no single-operator negation that keeps empty cells.
    if (kind === 'date' && operator === 'notEquals') return { $nor: [{ [field.name]: dayRange(value) }] };
    if (kind === 'text' && operator === 'in') return { $or: textAnyOf(field.name, value) };
    if (kind === 'text' && operator === 'notIn') return { $nor: textAnyOf(field.name, value) };
    const compare = MONGO_COMPARISONS[kind][operator];
    if (!compare) throw untranslatable(field, operator, 'MongoDB');
    return { [field.name]: compare(value) };
}

function groupMongo(group: QueryGroup, index: ReadonlyMap<string, QueryField>): MongoFilter {
    if (group.rules.length === 0) return {};
    const rules = group.rules.map((rule) =>
        rule.type === 'group' ? groupMongo(rule, index) : conditionMongo(rule, index.get(rule.field) as QueryField));
    const body = { [group.combinator === 'or' ? '$or' : '$and']: rules };
    return group.not ? { $nor: [body] } : body;
}

/**
 * A MongoDB filter document. Field names come only from `fields` (an
 * undeclared one throws {@link QueryFieldError}, so no `$where` key can be
 * smuggled in) and values compare as data. Text matches case-insensitively
 * through escaped regular expressions; dates as UTC-midnight day ranges. An
 * empty group is `{}`. An invalid query throws {@link QueryExportError}.
 * Unlike the evaluator, text equality compares text, so `'1.0'` does not
 * equal `'1'`; select `$eq` / `$in` and multiselect `$in` / `$all` compare
 * by BSON type, so `4` does not match `'4'`; a select cell that is only
 * spaces is not empty; a BSON date is read as a UTC day, where the
 * evaluator reads a `Date` in the local calendar; and `$regex` matches only
 * string cells, so a number stored under a text field never satisfies a
 * positive text operator and always satisfies a negative one; and `null`
 * matches an array holding a null element, so a multiselect `[null]` is
 * empty to MongoDB.
 */
export function toMongo(query: QueryGroup, fields: readonly QueryField[]): MongoFilter {
    return groupMongo(query, exportableFields(query, fields));
}

// ── JSON Logic ──

/** A JSON Logic rule (jsonlogic.com). */
export type JsonLogic = boolean | string | number | null | readonly JsonLogic[] | { readonly [op: string]: JsonLogic };

type LogicComparison = (cell: JsonLogic, value: unknown) => JsonLogic;

const negate = (rule: JsonLogic): JsonLogic => ({ '!': rule });
/** The rule that matches everything — typed as a rule, so every converter returns one type. */
const matchAll = (): JsonLogic => true;
/** JSON Logic reads `null` as 0 in `<` and as "null" in `substr`: a comparison needs a value to compare. */
const present = (cell: JsonLogic, rule: JsonLogic): JsonLogic => ({ and: [{ '!=': [cell, null] }, rule] });
/**
 * A value as JSON Logic data. An object would run as logic — `{ var: 'secret' }`
 * reads another field — so it is refused. Validation already refuses one on a
 * declared field; this guards the unvalidated, undeclared ones.
 */
function literal(value: unknown): JsonLogic {
    return Array.isArray(value) ? value.map(literal) : scalar(value);
}

/** No null arrives here: validation refuses it on a declared field, and an undeclared one reads it as ''. */
function scalar(value: unknown): string | number | boolean {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    throw new QueryExportError('JSON Logic values must be text, numbers or true/false: an object would run as logic');
}

/** A value the evaluator cannot read never matches; JSON Logic would read `null` as 0. */
const matchNone = (): JsonLogic => false;

type LogicGuard = (cell: JsonLogic, rule: JsonLogic) => JsonLogic;

function logicOrdered(
    read: (v: unknown) => string | number | null,
    view: (cell: JsonLogic) => JsonLogic,
    guard: LogicGuard,
): Partial<Record<QueryOperator, LogicComparison>> {
    const compare = (op: string): LogicComparison => (cell, value) => {
        const wanted = read(value);
        return wanted === null ? matchNone() : guard(cell, { [op]: [view(cell), literal(wanted)] });
    };
    return {
        equals: compare('=='),
        gt: compare('>'),
        gte: compare('>='),
        lt: compare('<'),
        lte: compare('<='),
        between: (cell, value) => {
            const [lo, hi] = pair(value).map(read);
            return lo === null || hi === null ? matchNone() : guard(cell, { '<=': [literal(lo), view(cell), literal(hi)] });
        },
    };
}

/**
 * A date cell is compared by its first ten characters, so it must look like a
 * day first: `'n/a' > '2027-03-05'` as text. The shape is checked, not the
 * calendar — JSON Logic has no pattern match.
 */
const dayShaped: LogicGuard = (cell, rule) => {
    const shape: JsonLogic[] = [
        { '!=': [cell, null] },
        { '==': [{ substr: [cell, 4, 1] }, '-'] },
        { '==': [{ substr: [cell, 7, 1] }, '-'] },
        { '<=': ['0000', { substr: [cell, 0, 4] }, '9999'] },
    ];
    return { and: [...shape, rule] };
};

/** `===` for the blank text: `0 == ''` in JavaScript, and a 0 cell is not empty. */
const blankText = (cell: JsonLogic): JsonLogic => ({ or: [{ '==': [cell, null] }, { '===': [cell, ''] }] });
/** Numeric text equals its number, as in the evaluator; a blank cell equals nothing, though `'' == 0` in JavaScript. */
const filled = (cell: JsonLogic, rule: JsonLogic): JsonLogic => ({ and: [{ '!==': [cell, ''] }, rule] });
/** A number comparison needs a cell that is neither null nor '': JavaScript reads '' as 0, so '' < 10. */
const numeric: LogicGuard = (cell, rule) => present(cell, filled(cell, rule));
const looseEquals: LogicComparison = (cell, value) => filled(cell, { '==': [cell, literal(value)] });
const inList: LogicComparison = (cell, value) => ({ in: [cell, literal(list(value))] });

/**
 * The evaluator reads a null value as the text '' and a blank value equals
 * every blank cell, null or '', where JSON Logic tells the two apart. Only an
 * undeclared (unvalidated) field can carry a blank value.
 */
const blankAsText = (value: unknown): unknown => (Array.isArray(value) ? value.map(blankAsText) : (value ?? ''));
const logicTextEquals: LogicComparison = (cell, value) => (value === '' ? blankText(cell) : looseEquals(cell, value));
/** Every text, the blank one of a null cell too, contains, starts and ends with ''. */
const anyNeedle = (compare: LogicComparison): LogicComparison => (cell, value) => (value === '' ? matchAll() : compare(cell, value));
const textIn: LogicComparison = (cell, value) => {
    const values = list(value);
    const rule = inList(cell, values.filter((v) => v !== ''));
    return values.includes('') ? { or: [blankText(cell), rule] } : rule;
};

const LOGIC_COMPARISONS: Readonly<Record<ExportKind, Partial<Record<QueryOperator, LogicComparison>>>> = {
    text: {
        ...logicOrdered(toQueryNumber, (cell) => cell, numeric),
        equals: logicTextEquals,
        // `cat` reads a number cell as text, as the evaluator does; `in` over a number would find nothing.
        contains: anyNeedle((cell, value) => present(cell, { in: [literal(value), { cat: [cell] }] })),
        // The value as text: a number value would equal a blank prefix loosely ('' == 0).
        startsWith: anyNeedle((cell, value) => present(cell, { '==': [{ substr: [cell, 0, String(value).length] }, String(value)] })),
        endsWith: anyNeedle((cell, value) => present(cell, { '==': [{ substr: [cell, -String(value).length] }, String(value)] })),
        in: textIn,
        isEmpty: blankText,
    },
    number: { ...logicOrdered(toQueryNumber, (cell) => cell, numeric), isEmpty: blankText },
    date: { ...logicOrdered(day, (cell) => ({ substr: [cell, 0, 10] }), dayShaped), isEmpty: blankText },
    boolean: {
        isTrue: (cell) => ({ '===': [cell, true] }),
        isFalse: (cell) => ({ '===': [cell, false] }),
        // Offered through a field's `operators` on a nullable flag; toSql and toMongo handle emptiness for every type.
        isEmpty: blankText,
    },
    select: { equals: looseEquals, in: inList, isEmpty: blankText },
    multiselect: {
        containsAny: (cell, value) => ({ some: [cell, { in: [{ var: '' }, literal(list(value))] }] }),
        // `some` over the cell, as containsAny: `in` would test a string cell for a substring.
        containsAll: (cell, value) => ({ and: list(value).map((v) => ({ some: [cell, { '===': [{ var: '' }, literal(v)] }] })) }),
        isEmpty: negate,
    },
};

const LOGIC_NEGATION: Partial<Record<QueryOperator, QueryOperator>> = { ...NEGATION, isNotEmpty: 'isEmpty' };

/** A table entry read with `hasOwn`, so an unvalidated `toString` operator is not an `Object.prototype` method. */
function ownEntry<V>(table: Partial<Record<QueryOperator, V>>, operator: QueryOperator): V | undefined {
    return Object.hasOwn(table, operator) ? table[operator] : undefined;
}

function conditionLogic(condition: QueryCondition, field: QueryField | undefined): JsonLogic {
    const { operator } = condition;
    const positive = ownEntry(LOGIC_NEGATION, operator) ?? operator;
    const kind = field ? exportKind(field, positive) : 'text';
    const compare = ownEntry(LOGIC_COMPARISONS[kind], positive);
    if (!compare) {
        // An undeclared field keeps the evaluator's rule: an operator it cannot apply matches everything.
        if (!field) return matchAll();
        throw untranslatable(field, operator, 'JSON Logic');
    }
    const rule = compare({ var: condition.field }, kind === 'text' ? blankAsText(condition.value) : condition.value);
    return positive === operator ? rule : negate(rule);
}

function groupLogic(group: QueryGroup, index: ReadonlyMap<string, QueryField>): JsonLogic {
    if (group.rules.length === 0) return matchAll();
    const rules = group.rules.map((rule) => (rule.type === 'group' ? groupLogic(rule, index) : conditionLogic(rule, index.get(rule.field))));
    const body = { [group.combinator]: rules };
    return group.not ? negate(body) : body;
}

/**
 * A JSON Logic rule with the evaluator's typed semantics where JSON Logic can
 * express them: numbers, whole-day dates (compared as the `YYYY-MM-DD` prefix
 * of ISO strings), booleans, lists. JSON Logic has no case folding, so text
 * compares case-sensitively. It coerces as JavaScript does: an untyped ordered
 * comparison (`v > 30`) and equality read a whitespace-only or `false` cell
 * as 0 and a `true` cell as 1, where the evaluator reads no number; whitespace-only text is not
 * empty; text equality compares two strings as text (`'1.0'` is not `'1'`);
 * `in`, `containsAny` and `containsAll` compare strictly, so `4` is not in
 * `['4']`; a multiselect cell must be an array (the evaluator also takes a
 * single value as a list of one, and a string cell holds no option); and a date cell is checked for a
 * `YYYY-MM-DD` shape, not for a real day. A value must be text, a number or a boolean (an object
 * would run as logic: {@link QueryExportError}). Given `fields`, they are the allow-list, as for
 * {@link toSql} and {@link toMongo}: a condition on any other field throws {@link QueryFieldError},
 * so a posted rule cannot read a column the server did not declare; an empty list allows no field.
 * With `fields` left out, every field is untyped (text). An empty group is `true`.
 */
export function toJsonLogic(query: QueryGroup, fields?: readonly QueryField[]): JsonLogic {
    // Untyped only when the caller passed no list: any list, an empty one too, is a server's allow-list.
    const index = fields ? exportableFields(query, fields) : exportableUntypedFields(query, []);
    return groupLogic(query, index);
}
