import { knownSeverity, type DiffAnchor, type DiffAnchorSide, type DiffSeverity, type DiffThread } from '../../lib/diff-review';
import type { DiffRow } from '../../lib/text-diff';

/**
 * The diff's rows by line number, per side: `old[n]` is the index of the row showing old line
 * `n` (1-based; index 0 is unused). Built once per diff, so mapping any number of anchors costs
 * a lookup each, not a scan. This is the one mapping from an anchor to view rows that threads,
 * and later line selection, annotations and walkthrough steps, share.
 */
export interface DiffRowIndex {
    readonly old: readonly number[];
    readonly new: readonly number[];
}

/** Rows `start..end` (inclusive) of the diff an anchor's lines are shown on. */
export interface DiffAnchorRows {
    readonly start: number;
    readonly end: number;
}

/**
 * Index the rows of a diff by their line numbers on each side. A `collapsed` row (a consumer's
 * placeholder in a precomputed diff) stands for `count` lines from its first, so every line it
 * hides maps to it.
 */
export function rowIndex(rows: readonly DiffRow[]): DiffRowIndex {
    const old: number[] = [];
    const next: number[] = [];
    rows.forEach((row, i) => {
        const span = row.kind === 'collapsed' ? Math.max(row.count ?? 1, 1) : 1;
        for (let n = 0; n < span; n++) {
            if (row.oldNo !== undefined) old[row.oldNo + n] = i;
            if (row.newNo !== undefined) next[row.newNo + n] = i;
        }
    });
    return { old, new: next };
}

/** A whole 1-based line number: `at()` would count a negative one from the end, and truncate a fraction. */
const isLine = (line: number): boolean => Number.isInteger(line) && line >= 1;

/**
 * The rows showing `anchor`'s lines, or `undefined` when its first line is not in the text
 * (past the end of its side). An end past the last line is cut to the last line.
 */
export function anchorRows(index: DiffRowIndex, anchor: Pick<DiffAnchor, 'side' | 'startLine' | 'endLine'>): DiffAnchorRows | undefined {
    const lines = index[anchor.side];
    if (!isLine(anchor.startLine)) return undefined;
    const start = lines.at(anchor.startLine);
    if (start === undefined) return undefined;
    const end = isLine(anchor.endLine) ? Math.min(Math.max(anchor.endLine, anchor.startLine), lines.length - 1) : anchor.startLine;
    return { start, end: lines.at(end) ?? start };
}

/**
 * The row a thread is shown after: its anchor's last row. A thread whose lines are gone (an
 * outdated thread pointing past the end of the file) is shown after the side's last line, and
 * on a side with no lines after the last row, so no thread is ever lost from view. `undefined`
 * only for a diff without rows.
 */
export function threadRow(index: DiffRowIndex, rowCount: number, anchor: DiffAnchor): number | undefined {
    if (rowCount === 0) return undefined;
    const rows = anchorRows(index, anchor);
    if (rows) return rows.end;
    const lines = index[anchor.side];
    const last = lines.length > 1 ? lines.at(-1) : undefined;
    return last ?? rowCount - 1;
}

/** How an anchored line is marked: the most urgent open thread's severity, `none` for an open thread without one, `resolved` when every thread on it is resolved. */
export type DiffLineMark = DiffSeverity | 'none' | 'resolved';

/** Most urgent first: an open error outranks everything, a resolved thread nothing. */
const MARK_RANK: Record<DiffLineMark, number> = { error: 0, warning: 1, info: 2, none: 3, resolved: 4 };

/** The more urgent of two marks; `undefined` when neither is set. */
export function urgentMark(a: DiffLineMark | undefined, b: DiffLineMark | undefined): DiffLineMark | undefined {
    if (a === undefined) return b;
    if (b === undefined) return a;
    return MARK_RANK[b] < MARK_RANK[a] ? b : a;
}

/** A key for a row's side, as {@link lineMarks} keys them. */
export const markKey = (row: number, side: DiffAnchorSide): string => `${side}${row}`;

/**
 * The mark of every anchored line, keyed by {@link markKey}. An outdated thread marks nothing:
 * its lines no longer read as it was written, so it shows its own text instead of pointing.
 */
export function lineMarks(index: DiffRowIndex, threads: readonly DiffThread[]): ReadonlyMap<string, DiffLineMark> {
    const marks = new Map<string, DiffLineMark>();
    for (const thread of threads) {
        if (thread.outdated) continue;
        const rows = anchorRows(index, thread.anchor);
        if (!rows) continue;
        const { side, startLine } = thread.anchor;
        const lines = index[side];
        const mark: DiffLineMark = thread.state === 'resolved' ? 'resolved' : (knownSeverity(thread.severity) ?? 'none');
        // By line number, not by row range: a row between two anchored lines may hold only the other side.
        for (let n = startLine, row = lines.at(n); row !== undefined && row <= rows.end; n++, row = lines.at(n)) {
            const key = markKey(row, side);
            marks.set(key, urgentMark(marks.get(key), mark) ?? mark);
        }
    }
    return marks;
}
