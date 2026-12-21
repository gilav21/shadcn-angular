import type { DiffAnchorSide, DiffMessage } from '../../lib/diff-review';
import { tokenizeLine, type LanguagePattern } from '../../lib/code-highlight';
import { changeBlocks, isChange, type DiffRow, type DiffWord } from '../../lib/text-diff';
import type { DiffGap, DiffReplyLayout, DiffThreadLine, DiffViewLine, DiffViewerMode } from './diff-viewer.types';

/** Thread lines to render after each row, keyed by row index. */
export type DiffRowThreads = ReadonlyMap<number, readonly DiffThreadLine[]>;

const NO_THREADS: DiffRowThreads = new Map();

/**
 * The body as posted: what the reader wrote without blank lines or trailing space at either end.
 * The first line keeps its indent: an indented fence or code block means something else at 0.
 */
export function postedBody(body: string): string {
    return body.replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd();
}

/**
 * Whether a keydown belongs to an IME: one sent while composing, or the key that ended a
 * composition, which Safari sends after `compositionend`, when `isComposing` is already false.
 */
export class ImeKeys {
    private ended = false;

    /** `compositionend`: the next key ended it. One ended by a click sends none, so this lapses a task later. */
    end(): void {
        this.ended = true;
        setTimeout(() => (this.ended = false));
    }

    /** `keyup`: the key that ended the composition is handled. */
    up(): void {
        this.ended = false;
    }

    owns(event: KeyboardEvent): boolean {
        return event.isComposing || this.ended;
    }
}

/** Rows one "expand up" or "expand down" press reveals. */
export const EXPAND_STEP = 20;

/** How much of an unchanged run the reader has opened, counted from each end. */
export interface GapExpansion {
    readonly top: number;
    readonly bottom: number;
}

/** Rows `[start, end)` of an unchanged run a viewer may hide. */
export interface UnchangedRun {
    readonly start: number;
    readonly end: number;
}

/** One run of a painted line: its text, its syntax token (`null` for plain text) and whether the word changed. */
export interface LinePiece {
    readonly text: string;
    readonly token: string | null;
    readonly changed: boolean;
}

/**
 * The rows a viewer may hide, as `[start, end)` runs (UC-4): every maximal run
 * of unchanged rows LONGER than `2 · context`, less the `context` rows it keeps
 * beside a change on either side. A run of at most `2 · context` stays visible
 * whole, as UC-4 specifies. A run at a file edge keeps context on its inner side
 * only, and an unchanged file is one run with no change beside it. A `pinned`
 * row (one a review thread points at) is never hidden: it splits runs as a change does.
 */
export function unchangedRuns(rows: readonly DiffRow[], context: number, pinned: ReadonlySet<number> = new Set()): UnchangedRun[] {
    const runs: UnchangedRun[] = [];
    let start = 0;
    while (start < rows.length) {
        let end = start;
        while (end < rows.length && !isChange(rows[end]) && !pinned.has(end)) end++;
        if (end - start > 2 * context) {
            runs.push({ start: start > 0 ? start + context : start, end: end < rows.length ? end - context : end });
        }
        start = end + 1;
    }
    return runs;
}

/**
 * The collapse bars: each unchanged run minus what the reader has opened from
 * either end. A run opened completely has no bar.
 */
export function collapsedGaps(
    runs: readonly UnchangedRun[],
    rowCount: number,
    expansions: ReadonlyMap<number, GapExpansion>,
): DiffGap[] {
    const gaps: DiffGap[] = [];
    for (const run of runs) {
        const opened = expansions.get(run.start) ?? { top: 0, bottom: 0 };
        const start = run.start + opened.top;
        const end = run.end - opened.bottom;
        if (end > start) {
            gaps.push({ key: run.start, start, end, afterChange: run.start > 0, beforeChange: run.end < rowCount });
        }
    }
    return gaps;
}

/**
 * The expansions of `runs` that keep open what the reader had opened of `before`. A thread
 * coming or going pins or frees a row, which splits or joins runs: what was read must not fold
 * back. A run is opened from each end as far as rows were showing, and one with no row hidden
 * before is opened whole. An expansion opens a run only from its ends, so when a freed row joins
 * two runs that both still hid rows, what was opened between those hidden parts folds again.
 */
export function carryExpansions(
    before: readonly UnchangedRun[],
    opened: ReadonlyMap<number, GapExpansion>,
    rowCount: number,
    runs: readonly UnchangedRun[],
): Map<number, GapExpansion> {
    const hiddenBefore = collapsedGaps(before, rowCount, opened);
    const carried = new Map<number, GapExpansion>();
    // Both lists are in row order, so they are walked together: a large diff has thousands of each.
    const firstFrom = (from: number, found: (gap: DiffGap) => boolean): number => {
        let i = from;
        while (i < hiddenBefore.length && !found(hiddenBefore[i])) i++;
        return i;
    };
    let from = 0;
    for (const run of runs) {
        from = firstFrom(from, (gap) => gap.end > run.start);
        const to = firstFrom(from, (gap) => gap.start >= run.end);
        const [first, last] = to > from ? [hiddenBefore[from], hiddenBefore[to - 1]] : [];
        // The last one may reach into the next run too.
        from = Math.max(from, to - 1);
        const top = first ? Math.max(first.start - run.start, 0) : run.end - run.start;
        const bottom = last ? Math.max(run.end - last.end, 0) : 0;
        if (top > 0 || bottom > 0) carried.set(run.start, { top, bottom });
    }
    return carried;
}

/**
 * `next`, with each line that reads the same as the line of that id in `previous` replaced by
 * the previous object, so a component given it sees no change.
 */
export function keepLines(next: DiffViewLine[], previous: readonly DiffViewLine[]): DiffViewLine[] {
    const before = new Map(previous.map((line) => [line.id, line]));
    return next.map((line) => {
        const old = before.get(line.id);
        return old && sameFields(old, line) ? old : line;
    });
}

function sameFields(a: object, b: object): boolean {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.is(Reflect.get(a, key), Reflect.get(b, key)));
}

/** The index of the change block each block's first row starts, keyed by row index. */
export function changeStarts(rows: readonly DiffRow[]): ReadonlyMap<number, number> {
    return new Map(changeBlocks(rows).map((block, index) => [block.start, index]));
}

/**
 * The rendered lines: one per row in split mode; in unified mode an unchanged
 * row is one line and a change block lists every old line before every new
 * one, as `git diff` does. Hidden runs become one gap line each. `starts` is
 * {@link changeStarts} of `rows`, which marks the first line of each change.
 * Each of `threads` follows the line showing its row on its side (in split mode,
 * the row); a thread whose row is hidden follows the gap hiding it.
 */
export function viewLines(
    rows: readonly DiffRow[],
    gaps: readonly DiffGap[],
    mode: DiffViewerMode,
    starts: ReadonlyMap<number, number>,
    threads: DiffRowThreads = NO_THREADS,
): DiffViewLine[] {
    const lines: DiffViewLine[] = [];
    let gapIndex = 0;
    let i = 0;
    while (i < rows.length) {
        const gap = gaps.at(gapIndex);
        if (gap?.start === i) {
            lines.push({ type: 'gap', id: `g${gap.key}`, gap });
            for (let hidden = gap.start; hidden < gap.end; hidden++) pushThreads(threads, hidden, null, lines);
            gapIndex++;
            i = gap.end;
        } else if (mode === 'split') {
            lines.push({ type: 'split', id: `r${i}`, row: rows[i], change: starts.get(i) });
            pushThreads(threads, i, null, lines);
            i++;
        } else if (isChange(rows[i])) {
            i = pushUnifiedBlock(rows, i, starts.get(i), lines, threads);
        } else {
            lines.push({ type: 'unified', id: `b${i}`, row: rows[i], side: 'both' });
            pushThreads(threads, i, null, lines);
            i++;
        }
    }
    return lines;
}

/** Append the change block starting at row `start` as unified lines, and return the row after it. */
function pushUnifiedBlock(
    rows: readonly DiffRow[],
    start: number,
    change: number | undefined,
    lines: DiffViewLine[],
    threads: DiffRowThreads,
): number {
    let end = start;
    while (end < rows.length && isChange(rows[end])) end++;
    const sides: [DiffAnchorSide, number][] = [];
    for (let i = start; i < end; i++) if (rows[i].oldNo !== undefined) sides.push(['old', i]);
    for (let i = start; i < end; i++) if (rows[i].newNo !== undefined) sides.push(['new', i]);
    sides.forEach(([side, i], n) => {
        lines.push({ type: 'unified', id: `${side[0]}${i}`, row: rows[i], side, change: n === 0 ? change : undefined });
        pushThreads(threads, i, side, lines);
    });
    return end;
}

/** Append the threads of row `row`: all of them, or (a unified change line) those on `side`. */
function pushThreads(threads: DiffRowThreads, row: number, side: DiffAnchorSide | null, lines: DiffViewLine[]): void {
    for (const line of threads.get(row) ?? []) {
        if (side === null || line.side === side) lines.push(line);
    }
}

/**
 * A line cut into pieces at every syntax-token boundary AND every word-diff
 * boundary, so a changed word keeps its token colour and a token can be half
 * changed. Without `patterns` the line is one plain token; without `words`
 * nothing is emphasised.
 */
export function paintLine(text: string, patterns: LanguagePattern | null, words: readonly DiffWord[] | null): LinePiece[] {
    if (text.length === 0) return [];
    const tokens = patterns ? tokenizeLine(text, patterns) : [{ type: 'text', text }];
    const runs = words ?? [{ text, changed: false }];
    const pieces: LinePiece[] = [];
    let tokenIndex = 0;
    let runIndex = 0;
    let tokenOffset = 0;
    let runOffset = 0;
    while (tokenIndex < tokens.length && runIndex < runs.length) {
        const token = tokens[tokenIndex];
        const run = runs[runIndex];
        const take = Math.min(token.text.length - tokenOffset, run.text.length - runOffset);
        // Tokens and word runs are never empty and adjacent ones always differ, so every piece is new.
        pieces.push({ text: token.text.slice(tokenOffset, tokenOffset + take), token: token.type === 'text' ? null : token.type, changed: run.changed });
        tokenOffset += take;
        runOffset += take;
        if (tokenOffset === token.text.length) {
            tokenIndex++;
            tokenOffset = 0;
        }
        if (runOffset === run.text.length) {
            runIndex++;
            runOffset = 0;
        }
    }
    return pieces;
}

/** A message where the reply layout places it. */
export interface DiffMessageRow {
    readonly message: DiffMessage;
    /** The earlier message it answers, if the thread has it. */
    readonly answers: DiffMessage | null;
    /** Indented under the first message of its conversation. */
    readonly nested: boolean;
    /** It sits under the very message it answers, so its place alone shows which. */
    readonly placed: boolean;
}

/** A thread's messages as `layout` orders them; replies to replies stay one level deep. */
export function messageRows(messages: readonly DiffMessage[], layout: DiffReplyLayout): DiffMessageRow[] {
    const earlier = new Map<string, DiffMessage>();
    /** The first message of the conversation each message belongs to, by id. */
    const heads = new Map<string, string>();
    const groups = new Map<string, DiffMessageRow[]>();
    const rows = messages.map((message): DiffMessageRow => {
        const answers = (message.replyTo === undefined ? undefined : earlier.get(message.replyTo)) ?? null;
        const head = answers ? heads.get(answers.id) ?? answers.id : message.id;
        earlier.set(message.id, message);
        heads.set(message.id, head);
        const nested = layout === 'nested' && answers !== null;
        const row = { message, answers, nested, placed: nested && answers.id === head };
        groups.set(head, [...(groups.get(head) ?? []), row]);
        return row;
    });
    return layout === 'nested' ? [...groups.values()].flat() : rows;
}
