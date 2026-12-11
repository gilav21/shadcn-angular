import { isMissing, isQueryOperator, queryShapeProblem, validateQuery, type QueryField, type QueryFieldOption, type QueryFieldType, type QueryGroup, type QueryIssue, type QueryRule } from '../../lib/query';
import { stringifyValue } from '../../lib/utils';
import type {
    AggregateFn,
    ColumnDef,
    DataTableDisplayRow,
} from './data-table.types';

export interface RowRange {
    readonly start: number;
    readonly end: number;
}

/** A filter spec compiled from a natural-language query by an AI provider. */
export interface NlFilterSpec {
    globalFilter?: string;
    columnFilters?: Record<string, unknown>;
}

/**
 * Parse an AI provider's natural-language-filter JSON into a safe {@link NlFilterSpec}:
 * keeps a string `globalFilter` and only `columnFilters` whose keys are known
 * columns. Returns an empty spec for malformed input — the provider's output is
 * never trusted to address unknown columns.
 */
export function parseNlFilterSpec(raw: string, validColumnKeys: string[]): NlFilterSpec {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {};
    }
    if (!parsed || typeof parsed !== 'object') return {};
    const obj = parsed as Record<string, unknown>;
    const spec: NlFilterSpec = {};
    if (typeof obj['globalFilter'] === 'string') {
        spec.globalFilter = obj['globalFilter'];
    }
    const columnFilters = obj['columnFilters'];
    if (columnFilters && typeof columnFilters === 'object') {
        const valid = new Set(validColumnKeys);
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(columnFilters as Record<string, unknown>)) {
            if (valid.has(key)) out[key] = value;
        }
        if (Object.keys(out).length > 0) spec.columnFilters = out;
    }
    return spec;
}

export interface ColumnRange {
    readonly start: number;
    readonly end: number;
    readonly paddingLeft: number;
    readonly paddingRight: number;
}

export interface VariableRowRange {
    readonly start: number;
    readonly end: number;
    readonly paddingTop: number;
    readonly paddingBottom: number;
}

/**
 * The window of fixed-height rows to render: every row that intersects
 * `[scroll, scroll + viewport)` — `end` is the first row whose leading edge is at
 * or past `scroll + viewport` — widened by `buffer` rows on each side and clamped
 * to `[0, total]`.
 */
export function computeRowRange(
    scrollTop: number,
    viewportHeight: number,
    rowHeight: number,
    totalRows: number,
    buffer: number
): RowRange {
    if (totalRows === 0 || rowHeight <= 0) {
        return { start: 0, end: 0 };
    }
    const startRow = Math.floor(scrollTop / rowHeight);
    // Measured from scrollTop, not from startRow's top edge: a partly hidden first
    // row would otherwise use up viewport height and drop the last visible row.
    const endRow = Math.ceil((scrollTop + viewportHeight) / rowHeight);

    return {
        start: Math.min(totalRows, Math.max(0, startRow - buffer)),
        end: Math.min(totalRows, endRow + buffer),
    };
}

/**
 * The window of columns to render, with the same contract as
 * {@link computeRowRange}; the paddings are the widths of the columns left out on
 * each side.
 */
export function computeColumnRange(
    scrollLeft: number,
    viewportWidth: number,
    columnWidths: readonly number[],
    buffer: number
): ColumnRange {
    if (columnWidths.length === 0) {
        return { start: 0, end: 0, paddingLeft: 0, paddingRight: 0 };
    }

    let offset = 0;
    let startCol = 0;
    for (let i = 0; i < columnWidths.length; i++) {
        if (offset + columnWidths[i] > scrollLeft) {
            startCol = i;
            break;
        }
        offset += columnWidths[i];
        if (i === columnWidths.length - 1) {
            startCol = columnWidths.length;
        }
    }

    // `offset` is startCol's left edge; walking edges up to scrollLeft + viewportWidth
    // (rather than summing whole widths against viewportWidth) keeps the part of
    // startCol scrolled out of view from displacing the last visible column.
    const viewportEnd = scrollLeft + viewportWidth;
    let endCol = startCol;
    let edge = offset;
    while (endCol < columnWidths.length && edge < viewportEnd) {
        edge += columnWidths[endCol];
        endCol++;
    }

    const bufferedStart = Math.max(0, startCol - buffer);
    const bufferedEnd = Math.min(columnWidths.length, endCol + buffer);

    let paddingLeft = 0;
    for (let i = 0; i < bufferedStart; i++) {
        paddingLeft += columnWidths[i];
    }

    let paddingRight = 0;
    for (let i = bufferedEnd; i < columnWidths.length; i++) {
        paddingRight += columnWidths[i];
    }

    return {
        start: bufferedStart,
        end: bufferedEnd,
        paddingLeft,
        paddingRight,
    };
}

export function buildPrefixSums(
    getRowHeight: (index: number) => number,
    totalRows: number
): Float64Array {
    const sums = new Float64Array(totalRows + 1);
    for (let i = 0; i < totalRows; i++) {
        sums[i + 1] = sums[i] + getRowHeight(i);
    }
    return sums;
}

function binarySearchPrefix(prefixSums: Float64Array, target: number, totalRows: number): number {
    let lo = 0;
    let hi = totalRows;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (prefixSums[mid + 1] <= target) {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    return Math.min(lo, totalRows);
}

/**
 * The window of variable-height rows to render, with the same contract as
 * {@link computeRowRange}. Uses `prefixSums` (see {@link buildPrefixSums}) when it
 * matches `totalRows`, otherwise walks `getRowHeight`.
 */
export function computeVariableRowRange(
    scrollTop: number,
    viewportHeight: number,
    getRowHeight: (index: number) => number,
    totalRows: number,
    buffer: number,
    prefixSums?: Float64Array
): VariableRowRange {
    if (totalRows === 0) {
        return { start: 0, end: 0, paddingTop: 0, paddingBottom: 0 };
    }

    if (prefixSums?.length === totalRows + 1) {
        return computeVariableRowRangeFromPrefixSums(scrollTop, viewportHeight, prefixSums, totalRows, buffer);
    }

    return computeVariableRowRangeLinear(scrollTop, viewportHeight, getRowHeight, totalRows, buffer);
}

function computeVariableRowRangeFromPrefixSums(
    scrollTop: number,
    viewportHeight: number,
    prefixSums: Float64Array,
    totalRows: number,
    buffer: number
): VariableRowRange {
    const startRow = binarySearchPrefix(prefixSums, scrollTop, totalRows);

    let endRow = startRow;
    const scrollBottom = scrollTop + viewportHeight;
    if (startRow < totalRows) {
        endRow = binarySearchPrefix(prefixSums, scrollBottom, totalRows);
        if (prefixSums[endRow] < scrollBottom && endRow < totalRows) {
            endRow++;
        }
    }

    const bufferedStart = Math.max(0, startRow - buffer);
    const bufferedEnd = Math.min(totalRows, endRow + buffer);

    return {
        start: bufferedStart,
        end: bufferedEnd,
        paddingTop: prefixSums[bufferedStart],
        paddingBottom: prefixSums[totalRows] - prefixSums[bufferedEnd],
    };
}

function computeVariableRowRangeLinear(
    scrollTop: number,
    viewportHeight: number,
    getRowHeight: (index: number) => number,
    totalRows: number,
    buffer: number
): VariableRowRange {
    let offset = 0;
    let startRow = 0;
    for (let i = 0; i < totalRows; i++) {
        const h = getRowHeight(i);
        if (offset + h > scrollTop) {
            startRow = i;
            break;
        }
        offset += h;
        if (i === totalRows - 1) {
            startRow = totalRows;
        }
    }

    // `offset` is startRow's top edge — see computeColumnRange for why the walk
    // runs to scrollTop + viewportHeight instead of summing whole heights.
    const viewportEnd = scrollTop + viewportHeight;
    let endRow = startRow;
    let edge = offset;
    while (endRow < totalRows && edge < viewportEnd) {
        edge += getRowHeight(endRow);
        endRow++;
    }

    const bufferedStart = Math.max(0, startRow - buffer);
    const bufferedEnd = Math.min(totalRows, endRow + buffer);

    let paddingTop = 0;
    for (let i = 0; i < bufferedStart; i++) {
        paddingTop += getRowHeight(i);
    }

    let paddingBottom = 0;
    for (let i = bufferedEnd; i < totalRows; i++) {
        paddingBottom += getRowHeight(i);
    }

    return {
        start: bufferedStart,
        end: bufferedEnd,
        paddingTop,
        paddingBottom,
    };
}

/**
 * Nests a flat list by parent id. Every row appears exactly once: a row whose
 * parent id names no row surfaces at the root (list order), and a parent cycle
 * (including a row that is its own parent) is broken at its first row in list
 * order. The input rows are not mutated.
 */
export function buildTreeFromFlat<T>(
    rows: T[],
    getId: (row: T) => string,
    getParentId: (row: T) => string | null,
    setChildren: (row: T, children: T[]) => T
): T[] {
    const ids = new Set(rows.map(getId));
    const roots: T[] = [];
    const childrenMap = new Map<string, T[]>();

    for (const row of rows) {
        const parentId = getParentId(row);
        if (parentId === null || !ids.has(parentId)) {
            roots.push(row);
            continue;
        }
        const siblings = childrenMap.get(parentId);
        if (siblings) {
            siblings.push(row);
        } else {
            childrenMap.set(parentId, [row]);
        }
    }

    const placed = new Set<string>();
    function attachChildren(row: T): T {
        const id = getId(row);
        placed.add(id);
        const children = (childrenMap.get(id) ?? []).filter((child) => !placed.has(getId(child)));
        return children.length > 0 ? setChildren(row, children.map(attachChildren)) : row;
    }

    const tree = roots.map(attachChildren);
    // Whatever is still unplaced hangs off a cycle and has no root of its own.
    for (const row of rows) {
        if (!placed.has(getId(row))) tree.push(attachChildren(row));
    }
    return tree;
}

interface TrailingNumbers {
    prefix: string;
    numbers: { value: number; width: number }[];
}

function toNumberSeries(source: unknown[]): number[] | null {
    const nums: number[] = [];
    for (const v of source) {
        if (typeof v !== 'number' || !Number.isFinite(v)) return null;
        nums.push(v);
    }
    return nums;
}

function fillNumericSeries(nums: number[], count: number): number[] {
    const last = nums.at(-1) ?? 0;
    const prev = nums.at(-2) ?? last;
    const step = nums.length >= 2 ? last - prev : 0;
    return Array.from({ length: count }, (...[, i]) => last + step * (i + 1));
}

function splitTrailingDigits(v: string): { prefix: string; digits: string } | null {
    let end = v.length;
    while (end > 0) {
        const ch = v[end - 1];
        if (ch < '0' || ch > '9') break;
        end--;
    }
    return end === v.length ? null : { prefix: v.slice(0, end), digits: v.slice(end) };
}

function detectTrailingNumbers(source: unknown[]): TrailingNumbers | null {
    let prefix: string | null = null;
    const numbers: { value: number; width: number }[] = [];
    for (const v of source) {
        if (typeof v !== 'string') return null;
        const split = splitTrailingDigits(v);
        if (!split) return null;
        if (prefix === null) prefix = split.prefix;
        else if (prefix !== split.prefix) return null;
        numbers.push({ value: Number.parseInt(split.digits, 10), width: split.digits.length });
    }
    return prefix === null ? null : { prefix, numbers };
}

function padNumber(n: number, width: number): string {
    const body = Math.abs(n).toString().padStart(width, '0');
    return n < 0 ? `-${body}` : body;
}

function fillTrailingNumbers(info: TrailingNumbers, count: number): string[] {
    const { prefix, numbers } = info;
    const last = numbers.at(-1);
    if (!last) return [];
    const prev = numbers.at(-2) ?? last;
    const step = numbers.length >= 2 ? last.value - prev.value : 1;
    return Array.from({ length: count }, (...[, i]) =>
        prefix + padNumber(last.value + step * (i + 1), last.width),
    );
}

function cycleValues(source: unknown[], count: number): unknown[] {
    return Array.from({ length: count }, (...[, i]) => source[i % source.length]);
}

const MS_PER_DAY = 86_400_000;

interface Ymd {
    y: number;
    m: number;
    d: number;
}

interface DateSeries {
    last: Ymd;
    kind: 'date' | 'iso';
    mode: 'day' | 'month';
    step: number;
}

function mod(n: number, m: number): number {
    return ((n % m) + m) % m;
}

/** The year, month and day of a date-only ISO string (`YYYY-MM-DD`), or `null` for any other string. */
function dateOnlyParts(v: string): Ymd | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return match ? { y: +match[1], m: +match[2], d: +match[3] } : null;
}

function parseDateCell(v: unknown): { ymd: Ymd; kind: 'date' | 'iso' } | null {
    if (v instanceof Date) {
        return Number.isNaN(v.getTime())
            ? null
            : { ymd: { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() }, kind: 'date' };
    }
    if (typeof v === 'string') {
        const ymd = dateOnlyParts(v);
        if (ymd) return { ymd, kind: 'iso' };
    }
    return null;
}

function dayIndex(ymd: Ymd): number {
    return Math.round(Date.UTC(ymd.y, ymd.m - 1, ymd.d) / MS_PER_DAY);
}

function fromDayIndex(index: number): Ymd {
    const dt = new Date(index * MS_PER_DAY);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function daysInMonth(y: number, m: number): number {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function addMonths(ymd: Ymd, k: number): Ymd {
    const total = ymd.y * 12 + (ymd.m - 1) + k;
    const y = Math.floor(total / 12);
    const m = mod(total, 12) + 1;
    return { y, m, d: Math.min(ymd.d, daysInMonth(y, m)) };
}

function ymdToIso(ymd: Ymd): string {
    return `${ymd.y}-${String(ymd.m).padStart(2, '0')}-${String(ymd.d).padStart(2, '0')}`;
}

function ymdToDate(ymd: Ymd): Date {
    return new Date(ymd.y, ymd.m - 1, ymd.d);
}

function constantStep(values: number[]): number | null {
    const step = values[1] - values[0];
    for (let i = 1; i < values.length; i++) {
        if (values[i] - values[i - 1] !== step) return null;
    }
    return step;
}

function detectDateSeries(source: unknown[]): DateSeries | null {
    const items: Ymd[] = [];
    let kind: 'date' | 'iso' | null = null;
    for (const v of source) {
        const parsed = parseDateCell(v);
        if (!parsed) return null;
        kind ??= parsed.kind;
        items.push(parsed.ymd);
    }
    if (kind === null) return null;
    const last = items.at(-1);
    if (!last) return null;
    if (items.length === 1) return { last, kind, mode: 'day', step: 1 };

    const sameDom = items.every((it) => it.d === items[0].d);
    const monthStep = sameDom ? constantStep(items.map((it) => it.y * 12 + (it.m - 1))) : null;
    if (monthStep) return { last, kind, mode: 'month', step: monthStep };

    const dayStep = constantStep(items.map(dayIndex));
    return dayStep === null ? null : { last, kind, mode: 'day', step: dayStep };
}

function nextYmd(series: DateSeries, i: number): Ymd {
    const k = series.step * (i + 1);
    return series.mode === 'month'
        ? addMonths(series.last, k)
        : fromDayIndex(dayIndex(series.last) + k);
}

function fillDateSeries(series: DateSeries, count: number): (Date | string)[] {
    if (series.kind === 'date') {
        return Array.from({ length: count }, (...[, i]) => ymdToDate(nextYmd(series, i)));
    }
    return Array.from({ length: count }, (...[, i]) => ymdToIso(nextYmd(series, i)));
}

const WEEKDAY_NAMES = {
    full: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
    abbr: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
};

const MONTH_NAMES = {
    full: [
        'january', 'february', 'march', 'april', 'may', 'june',
        'july', 'august', 'september', 'october', 'november', 'december',
    ],
    abbr: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'],
};

type NameCasing = 'upper' | 'lower' | 'title';
interface NameTable { full: string[]; abbr: string[] }
interface NameMatch { index: number; form: 'full' | 'abbr'; casing: NameCasing }
interface NameSeries { lastIndex: number; form: 'full' | 'abbr'; casing: NameCasing; step: number; table: NameTable }

function detectCasing(s: string): NameCasing {
    if (s === s.toUpperCase()) return 'upper';
    if (s === s.toLowerCase()) return 'lower';
    return 'title';
}

function matchName(s: string, table: NameTable): NameMatch | null {
    const lower = s.toLowerCase();
    const fullIndex = table.full.indexOf(lower);
    if (fullIndex !== -1) return { index: fullIndex, form: 'full', casing: detectCasing(s) };
    const abbrIndex = table.abbr.indexOf(lower);
    if (abbrIndex !== -1) return { index: abbrIndex, form: 'abbr', casing: detectCasing(s) };
    return null;
}

function detectNameSeries(source: unknown[], table: NameTable): NameSeries | null {
    const matches: NameMatch[] = [];
    for (const v of source) {
        if (typeof v !== 'string') return null;
        const match = matchName(v, table);
        if (!match) return null;
        matches.push(match);
    }
    const len = table.full.length;
    const last = matches.at(-1);
    if (!last) return null;
    const base = { lastIndex: last.index, form: last.form, casing: last.casing, table };
    if (matches.length === 1) return { ...base, step: 1 };

    const step = mod(matches[1].index - matches[0].index, len);
    if (step === 0) return null;
    for (let i = 1; i < matches.length; i++) {
        if (mod(matches[i].index - matches[i - 1].index, len) !== step) return null;
    }
    return { ...base, step };
}

function applyCasing(base: string, casing: NameCasing): string {
    if (casing === 'upper') return base.toUpperCase();
    if (casing === 'lower') return base;
    return base.charAt(0).toUpperCase() + base.slice(1);
}

function fillNameSeries(series: NameSeries, count: number): string[] {
    const len = series.table.full.length;
    return Array.from({ length: count }, (...[, i]) => {
        const index = mod(series.lastIndex + series.step * (i + 1), len);
        const base = series.form === 'abbr' ? series.table.abbr[index] : series.table.full[index];
        return applyCasing(base, series.casing);
    });
}

/**
 * Extrapolate `count` more values from a fill source (Excel-style drag-to-fill).
 * Detection order (per column): arithmetic numbers → dates (day or month step,
 * ISO strings or `Date` objects) → weekday names → month names →
 * trailing-number text (padding preserved) → cycle the source pattern.
 * Names and date formats preserve the source's style/casing.
 */
export function buildFillValues(source: unknown[], count: number): unknown[] {
    if (count <= 0) return [];
    if (source.length === 0) return new Array(count).fill('');

    const numeric = toNumberSeries(source);
    if (numeric) return fillNumericSeries(numeric, count);

    const dates = detectDateSeries(source);
    if (dates) return fillDateSeries(dates, count);

    const weekdays = detectNameSeries(source, WEEKDAY_NAMES);
    if (weekdays) return fillNameSeries(weekdays, count);

    const months = detectNameSeries(source, MONTH_NAMES);
    if (months) return fillNameSeries(months, count);

    const trailing = detectTrailingNumbers(source);
    if (trailing) return fillTrailingNumbers(trailing, count);

    return cycleValues(source, count);
}

/** A closing quote must be the last character of its cell; anything after it means the field was never quoted. */
function endsCell(text: string, index: number, delimiter: string): boolean {
    return index >= text.length || text[index] === delimiter || text[index] === '\n';
}

/**
 * Splits clipboard text into rows of cells with one quote-aware pass. A cell
 * that STARTS with a quote may hold the delimiter, doubled quotes and line
 * breaks (how Excel and Sheets write them); a quote anywhere else is literal.
 * Line endings are already normalised to LF. Returns `null` when a quote opens
 * and never closes properly (a lone `"5 inch`, or `"quoted" text`): that text
 * did not come from a quoting writer, and honouring the quote would swallow
 * the rest.
 */
function parseDelimited(text: string, delimiter: string): string[][] | null {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        if (quoted) {
            if (ch !== '"') {
                cell += ch;
            } else if (text[i + 1] === '"') {
                cell += '"';
                i++;
            } else if (endsCell(text, i + 1, delimiter)) {
                quoted = false;
            } else {
                return null;
            }
        } else if (ch === '"' && cell === '') {
            quoted = true;
        } else if (ch === delimiter) {
            row.push(cell);
            cell = '';
        } else if (ch === '\n') {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else {
            cell += ch;
        }
        i++;
    }
    if (quoted) return null;
    row.push(cell);
    rows.push(row);
    return rows;
}

function splitPlain(text: string, delimiter: string): string[][] {
    return text.split('\n').map((line) => line.split(delimiter));
}

/**
 * Parse clipboard text into a grid of cell strings. Tab-separated when that
 * yields more than one column (Excel / the table's own copy-out), otherwise
 * comma-separated. Quoted cells may contain the delimiter, `""` and line
 * breaks. A single trailing newline is dropped.
 */
export function parseClipboardGrid(text: string): string[][] {
    if (text === '') return [];
    const normalized = text.replaceAll(/\r\n?/g, '\n');
    const body = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
    const tabs = parseDelimited(body, '\t') ?? splitPlain(body, '\t');
    if (tabs.some((cells) => cells.length > 1)) return tabs;
    return parseDelimited(body, ',') ?? splitPlain(body, ',');
}

/**
 * The cell value as a number, or `null` when it holds none. `Number()` alone
 * turns `null`, `''`, whitespace and `false` into `0`, which would let an empty
 * cell pass for a zero.
 */
export function toAggregatableNumber(value: unknown): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string' || value.trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

/**
 * Reduce a list of cell values to a single aggregate string. Shared by column
 * footers and the range-selection readout so both compute identically.
 * `count` counts all values; the numeric aggregates ignore values holding no
 * number (`null`, `undefined`, blank strings, text).
 */
export function computeAggregateValue(values: unknown[], fn: AggregateFn): string {
    if (typeof fn === 'function') return fn(values);

    const nums = values.map(toAggregatableNumber).filter((n): n is number => n !== null);
    if (nums.length === 0 && fn !== 'count') return '';

    switch (fn) {
        case 'sum':
            return String(nums.reduce((a, b) => a + b, 0));
        case 'avg':
            return String(Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100);
        case 'count':
            return String(values.length);
        case 'min':
            return String(Math.min(...nums));
        case 'max':
            return String(Math.max(...nums));
        default:
            return '';
    }
}

export interface RowGroup<T> {
    readonly groupKey: string;
    readonly groupValue: unknown;
    readonly rows: T[];
}

/**
 * Partitions a flat row list into insertion-ordered groups keyed by the
 * stringified value returned by `getGroupValue`. The first time a group key is
 * seen determines that group's position in the result.
 */
export function partitionIntoGroups<T>(
    rows: readonly T[],
    getGroupValue: (row: T) => unknown
): RowGroup<T>[] {
    const groups = new Map<string, { groupValue: unknown; rows: T[] }>();
    for (const row of rows) {
        const groupValue = getGroupValue(row);
        const groupKey = String(groupValue);
        const existing = groups.get(groupKey);
        if (existing) {
            existing.rows.push(row);
        } else {
            groups.set(groupKey, { groupValue, rows: [row] });
        }
    }
    return Array.from(groups, ([groupKey, value]) => ({
        groupKey,
        groupValue: value.groupValue,
        rows: value.rows,
    }));
}

/**
 * Numbers the data rows of a grouped display list from 0, leaving group headers
 * unnumbered. A page slice keeps the global index its rows were given before
 * paging, so this restarts the count to match the rows the page actually draws.
 */
export function renumberDataRows<T>(rows: readonly DataTableDisplayRow<T>[]): DataTableDisplayRow<T>[] {
    let index = 0;
    return rows.map((row) => {
        if (row.kind === 'group') return row;
        const numbered = { ...row, index };
        index += 1;
        return numbered;
    });
}

// ── Cell text and the advanced filter ──
/**
 * A cell as text for matching. `stringifyValue` would JSON-quote a Date
 * (`"2024-03-05T..."`), so `startsWith` and `equals` could never match one.
 */
export function cellText(value: unknown): string {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
    return stringifyValue(value);
}

const EDIT_TYPE_TO_FILTER_TYPE: Readonly<Record<NonNullable<ColumnDef<unknown>['editType']>, QueryFieldType>> = {
    text: 'text',
    number: 'number',
    date: 'date',
    checkbox: 'boolean',
    select: 'select',
};

/** An edit option as a query option: a value that is not text or a number is compared by its text. */
function toQueryOption(option: { label: string; value: unknown }): QueryFieldOption {
    const { label, value } = option;
    return { label, value: typeof value === 'number' || typeof value === 'string' ? value : stringifyValue(value) };
}

/** An editor's options as filter options. A blank option is left out: it could never complete a condition, and isEmpty covers it. */
function editFilterOptions<T>(column: ColumnDef<T>): QueryFieldOption[] | undefined {
    if (column.editType !== 'select' || !column.editOptions) return undefined;
    return column.editOptions.map(toQueryOption).filter((option) => !isMissing(option.value));
}

/** Types whose values are typed in, not chosen: a column's options do not apply to them. */
const SCALAR_FILTER_TYPES: ReadonlySet<QueryFieldType> = new Set(['text', 'number', 'date', 'boolean']);

/**
 * The query-builder field a column offers: its accessor key and header, the
 * column's `filterType`, else the type its `editType` implies, else `text`.
 * An untyped column offers only what every exporter can translate, so it has no
 * `gt` / `between`: give a numeric column `filterType: 'number'`.
 * Options, for a type chosen from a list (`select`, `multiselect`, custom),
 * come from `filterOptions`, else — for a `select` editor — from `editOptions`.
 * A list type keeps its type with no options yet: options that load later must
 * not turn it into text meanwhile and drop a restored `containsAny` condition.
 */
export function queryFieldFromColumn<T>(column: ColumnDef<T>): QueryField {
    const field: QueryField = { name: String(column.accessorKey), label: column.header, type: 'text' };
    const type = column.filterType ?? (column.editType ? EDIT_TYPE_TO_FILTER_TYPE[column.editType] : undefined);
    if (type === undefined) return field;
    if (SCALAR_FILTER_TYPES.has(type)) return { ...field, type };
    const options = column.filterOptions ?? editFilterOptions(column);
    return options ? { ...field, type, options } : { ...field, type };
}

/**
 * The group without the conditions in `dropped` and without nested groups that
 * hold nothing, whether emptied here or empty from the start: an empty group
 * matches everything, so it would widen an OR around it. The same object when
 * nothing goes, so an unchanged filter keeps its identity.
 */
function pruneGroup(group: QueryGroup, path: readonly number[], dropped: ReadonlySet<string>): QueryGroup {
    const rules: QueryRule[] = [];
    group.rules.forEach((rule, i) => {
        const here = [...path, i];
        if (rule.type === 'condition') {
            if (!dropped.has(here.join('.'))) rules.push(rule);
            return;
        }
        const kept = pruneGroup(rule, here, dropped);
        if (kept.rules.length > 0) rules.push(kept);
    });
    const unchanged = rules.length === group.rules.length && rules.every((rule, i) => rule === group.rules[i]);
    return unchanged ? group : { ...group, rules };
}

/**
 * The query the table filters by and sends: `query` with only the conditions
 * `validateQuery` accepts, or `null` when nothing is left to filter by. A
 * condition the builder marks — still being built (no field, no value, one
 * bound), or wrong (a reversed range, a value of the wrong type, an operator or
 * field the table no longer offers) — filters nothing, so the table never
 * hides every row while the user types, and a server can pass what it receives
 * straight to `toSql` / `toMongo`, which refuse any invalid query. The view
 * state keeps the whole tree, so the builder still shows those conditions.
 */
export function finishedQuery(query: QueryGroup | null, fields: readonly QueryField[]): QueryGroup | null {
    // A bound tree that is no query filters nothing rather than throwing from the evaluator.
    if (!query || queryShapeProblem(query) !== null) return null;
    const dropped = new Set(validateQuery(query, fields).map((issue) => issue.path.join('.')));
    const kept = pruneGroup(query, [], dropped);
    return kept.rules.length > 0 ? kept : null;
}

/**
 * A checkbox column's cell as its checkbox shows it: any truthy value is checked
 * (`1`, `'true'`, `'yes'`), any other given value unchecked, and a missing one
 * stays missing for `isEmpty`. So a `1`/`0` column from a SQL store filters as
 * it renders. Only for a column with a checkbox editor: a plain boolean column
 * filters its raw cell, the way a server's query would.
 */
export function checkboxCellValue(value: unknown): unknown {
    return value === null || value === undefined ? value : Boolean(value);
}

/**
 * Issues only code can cause (a bound filter, a restored view), which the builder
 * marks without saying why in the console. An unknown field is left out: the
 * builder logs that one itself.
 */
export const CODE_ONLY_ISSUES: ReadonlySet<QueryIssue['code']> = new Set(['unknownOperator', 'operatorNotAllowed']);

/**
 * The dev-mode warnings for conditions {@link finishedQuery} drops, one per
 * issue, or only for the issue codes in `only`. With the builder shown it marks
 * every issue itself, so the table passes {@link CODE_ONLY_ISSUES} (a person in
 * the middle of typing a value is not an error); without it nothing on screen
 * would tell anyone, so it passes nothing.
 */
export function droppedFilterWarnings(query: QueryGroup | null, fields: readonly QueryField[], only?: ReadonlySet<QueryIssue['code']>): string[] {
    if (!query) return [];
    const problem = queryShapeProblem(query);
    const messages = problem === null
        ? validateQuery(query, fields).filter((issue) => !only || only.has(issue.code)).map((issue) => `${issue.message}. That condition filters nothing`)
        : [`${problem}. The filter filters nothing`];
    return messages.map((message) => `[ui-data-table] advancedFilter: ${message}.`);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** A version-1 rule as a query rule, or `undefined` when it is not one a version-1 build could have written. */
function migrateLegacyRule(rule: unknown): QueryRule | undefined {
    if (!isRecord(rule)) return undefined;
    if (rule['type'] === 'group') return migrateLegacyGroup(rule);
    const { column, operator } = rule;
    if (rule['type'] !== 'condition' || typeof column !== 'string' || typeof operator !== 'string' || !isQueryOperator(operator)) return undefined;
    return 'value' in rule
        ? { type: 'condition', field: column, operator, value: rule['value'] }
        : { type: 'condition', field: column, operator };
}

function migrateLegacyGroup(group: Record<string, unknown>): QueryGroup | undefined {
    const { combinator, rules } = group;
    if ((combinator !== 'and' && combinator !== 'or') || !Array.isArray(rules)) return undefined;
    const migrated: QueryRule[] = [];
    for (const rule of rules) {
        const next = migrateLegacyRule(rule);
        if (!next) return undefined;
        migrated.push(next);
    }
    return { type: 'group', combinator, rules: migrated };
}

/**
 * A version-1 token's advanced filter (a `DataTableLegacyFilterGroup`, or
 * `null`) as a `QueryGroup`: every condition's
 * `column` becomes `field`, at every depth; the operators keep their names.
 * `null`, or a missing key, is `null` (no filter was saved). Anything a version-1 build could
 * not have written — a missing `rules`, an unknown operator — gives
 * `undefined`, so the caller refuses the token instead of half-applying it.
 */
export function migrateLegacyAdvancedFilter(filter: unknown): QueryGroup | null | undefined {
    if (filter == null) return null;
    return isRecord(filter) && filter['type'] === 'group' ? migrateLegacyGroup(filter) : undefined;
}

const optionalOf = (value: unknown, type: 'string' | 'boolean'): boolean => value === undefined || typeof value === type;

/** A rule in the shape `validateQuery` and the builder walk: a condition with a field and operator, or a group. */
function isQueryRuleShape(rule: unknown): rule is QueryRule {
    if (!isRecord(rule) || !optionalOf(rule['id'], 'string')) return false;
    if (rule['type'] === 'group') return isQueryGroupShape(rule);
    return rule['type'] === 'condition' && typeof rule['field'] === 'string' && typeof rule['operator'] === 'string';
}

function isQueryGroupShape(group: unknown): group is QueryGroup {
    if (!isRecord(group) || group['type'] !== 'group' || !optionalOf(group['not'], 'boolean')) return false;
    const { combinator, rules } = group;
    return (combinator === 'and' || combinator === 'or') && Array.isArray(rules) && rules.every(isQueryRuleShape);
}

/**
 * A version-2 token's advanced filter, checked as a version-1 one is: `null`
 * (or a missing key) is no filter, a query tree is itself, and anything else
 * is `undefined`, which refuses the token. Validating it against the columns is
 * not this check's job: a tree on fields the table no longer has is still a
 * tree, and the builder marks those conditions.
 */
export function readAdvancedFilter(filter: unknown): QueryGroup | null | undefined {
    if (filter == null) return null;
    return isQueryGroupShape(filter) ? filter : undefined;
}

/**
 * Read a cell value as a date, whatever shape the column keeps it in.
 *
 * Columns hold dates as `Date`, as an ISO string, or as an epoch number, and
 * an editor that insisted on one of those would be unusable on the other two.
 * Anything that is not a real date reads as `null` rather than as
 * `Invalid Date`, which renders as the string "Invalid Date" if it escapes.
 *
 * A date-only string (`YYYY-MM-DD`) names a calendar day, so it reads as
 * local midnight of that day — the counterpart of {@link toLocalDateString}.
 * The `Date` parser would read it as UTC midnight: the previous day anywhere
 * west of Greenwich. Date-time strings and epoch numbers name an instant and
 * go to the parser.
 */
export function asEditableDate(value: unknown): Date | null {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value === 'string') {
        const ymd = dateOnlyParts(value);
        if (ymd) return localDay(ymd);
    }
    if (typeof value === 'string' || typeof value === 'number') {
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    return null;
}

/** Local midnight of `ymd`, or `null` when no such day exists (`2026-02-30` would roll into March). */
function localDay(ymd: Ymd): Date | null {
    const date = ymdToDate(ymd);
    return date.getMonth() === ymd.m - 1 && date.getDate() === ymd.d ? date : null;
}

/**
 * A date as `YYYY-MM-DD`, in the **local** calendar.
 *
 * Deliberately not `toISOString().slice(0, 10)`: that converts to UTC first, so
 * a date picked in the evening anywhere east of Greenwich comes back as the
 * previous day. The cell shows one date and the value holds another, and the
 * bug is invisible until someone in the wrong timezone looks.
 */
export function toLocalDateString(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${String(date.getFullYear()).padStart(4, '0')}-${month}-${day}`;
}

/**
 * Write a picked date back in the shape the cell already held.
 *
 * A column storing ISO strings must keep storing ISO strings — the editor's
 * job is to change the value, not its type. With nothing to go on (the cell was
 * empty), a `Date` is returned, which is what `date` columns usually hold.
 */
export function toEditedDateValue(picked: Date | null, previous: unknown): unknown {
    if (picked === null) return null;
    return typeof previous === 'string' ? toLocalDateString(picked) : picked;
}
