/**
 * A display-grade text diff: line rows for a viewer, word segments inside the
 * lines that changed, and the hunks a viewer collapses around.
 *
 * The algorithm is Myers' O((N+M)·D) diff with the linear-space "middle snake"
 * split (Myers 1986, §4b), after trimming the common prefix and suffix. Memory
 * stays O(N+M) whatever the inputs: the CLI's LCS table (`diff-core.ts`) needs
 * N·M cells, about 400 MB for two 10,000-line files.
 *
 * Time is bounded by a cost cap. Each step of the search — one diagonal
 * visited, or one matching line followed — costs one unit, and once
 * `maxCost` units are spent the search stops and the changed middle is reported
 * as one block replacement, flagged `degraded`. Two unrelated large files then
 * cost a fixed amount of work instead of hanging the page. The word diffs of the
 * modified line pairs draw on what the line search left of the same budget, so
 * `maxCost` bounds the whole call: once it is spent, the remaining pairs are
 * emphasised whole, and so is any side longer than 500 tokens.
 *
 * Everything here is pure, so a diff can be computed on a server or in a worker
 * and handed to `ui-diff-viewer` through its `diff` input.
 */

/** What a row shows: a line on both sides, one side only, a changed pair, or (in a viewer) a hidden run. */
export type DiffRowKind = 'equal' | 'add' | 'remove' | 'modify' | 'collapsed';

/** One run of a changed line, emphasised when `changed`. A line's words joined give the line back. */
export interface DiffWord {
    readonly text: string;
    readonly changed: boolean;
}

/** The word segments of a modify row's two sides. */
export interface DiffRowWords {
    readonly old: readonly DiffWord[];
    readonly new: readonly DiffWord[];
}

/**
 * One aligned row. Line numbers are 1-based. An `add` row has only the new side,
 * a `remove` row only the old side; `equal` and `modify` rows have both. Under
 * the ignore options an `equal` row may hold two different spellings — each
 * side keeps its own original text.
 *
 * `collapsed` never comes out of {@link computeTextDiff}: a viewer uses it for a
 * run of `count` hidden rows starting at `oldNo`/`newNo`.
 */
export interface DiffRow {
    readonly kind: DiffRowKind;
    readonly oldLine?: string;
    readonly newLine?: string;
    readonly oldNo?: number;
    readonly newNo?: number;
    /** Modify rows only, when word diff is on. */
    readonly words?: DiffRowWords;
    /** Collapsed rows only: how many rows the bar hides. */
    readonly count?: number;
}

/**
 * A run of rows a viewer keeps visible: the changes plus `context` unchanged rows
 * around them. `rowEnd` is exclusive. The line fields follow unified-diff
 * headers: a side with no lines in the hunk starts at the line before it.
 */
export interface DiffHunk {
    readonly rowStart: number;
    readonly rowEnd: number;
    readonly oldStart: number;
    readonly oldLines: number;
    readonly newStart: number;
    readonly newLines: number;
}

/** Line totals: a modify row counts once on each side. `changes` is the number of change blocks. */
export interface DiffSummary {
    readonly added: number;
    readonly removed: number;
    readonly changes: number;
}

/** The whole result of {@link computeTextDiff}. */
export interface TextDiff {
    readonly rows: readonly DiffRow[];
    readonly hunks: readonly DiffHunk[];
    readonly summary: DiffSummary;
    /** `true` when the cost cap stopped the search and the middle is a block replacement. */
    readonly degraded: boolean;
}

/** Options for {@link computeTextDiff}. Every field is optional. */
export interface TextDiffOptions {
    /** Unchanged rows kept around each change in {@link TextDiff.hunks}. Default 3; a negative value counts as 0. */
    readonly context?: number;
    /** Lines (and words) that differ only in whitespace compare equal. The rows keep the original text. */
    readonly ignoreWhitespace?: boolean;
    /** Lines (and words) that differ only in case compare equal. The rows keep the original text. */
    readonly ignoreCase?: boolean;
    /** Compute word segments for modify rows. Default `true`. */
    readonly wordDiff?: boolean;
    /**
     * Search steps before degrading to a block replacement. Default {@link DEFAULT_MAX_COST}.
     * A non-finite value is the default (an infinite cap would void the time bound); a negative one is 0.
     */
    readonly maxCost?: number;
}

/** Options {@link diffWords} reads. */
export type WordDiffOptions = Pick<TextDiffOptions, 'ignoreWhitespace' | 'ignoreCase'>;

/** The default cost cap, shared by the line search and every word diff of one call. */
export const DEFAULT_MAX_COST = 2_000_000;

/** Past this many tokens on either side, a modify row is emphasised whole instead of word by word. */
const MAX_WORD_TOKENS = 500;

const DEFAULT_CONTEXT = 3;

const enum Op {
    Equal,
    Remove,
    Add,
}

/** One step of an edit script: `a`/`b` index the old and new sequences. */
interface Edit {
    readonly op: Op;
    readonly a: number;
    readonly b: number;
}

/**
 * The lines of a text. Every line break spelling — `\r\n`, a lone `\r`, `\n` —
 * is one break, a leading byte-order mark is not content, and a final line
 * break ends the last line rather than starting an empty one. Without this, a
 * file saved on Windows differs from its Unix copy on every line.
 */
export function splitLines(text: string): string[] {
    if (text.length === 0) return [];
    const body = text.startsWith('\uFEFF') ? text.slice(1) : text;
    const lines = body.split(/\r\n|\r|\n/);
    if (lines.at(-1) === '') lines.pop();
    return lines;
}

/** The comparison key of a line under the ignore options: whitespace dropped, case folded. */
function lineKey(line: string, options: WordDiffOptions): string {
    const key = options.ignoreWhitespace ? line.replaceAll(/\s+/g, '') : line;
    return options.ignoreCase ? key.toLowerCase() : key;
}

/** The comparison key of a word token: case folded under `ignoreCase`. */
function wordKey(token: string, options: WordDiffOptions): string {
    return options.ignoreCase ? token.toLowerCase() : token;
}

/**
 * The indices of the tokens a word diff compares. Under `ignoreWhitespace` that
 * is every token but whitespace — the rule the line key follows, which drops
 * whitespace outright — so `fetchAll( )` and `fetchAll()` agree word by word as
 * they do line by line, and no space is ever emphasised.
 */
function comparedTokens(tokens: readonly string[], options: WordDiffOptions): number[] {
    const indices: number[] = [];
    tokens.forEach((token, i) => {
        if (!options.ignoreWhitespace || !/^\s+$/.test(token)) indices.push(i);
    });
    return indices;
}

/** Both sequences as small integers, equal exactly when their keys are equal: the search compares numbers. */
function intern(a: readonly string[], b: readonly string[], key: (text: string) => string): [Int32Array, Int32Array] {
    const ids = new Map<string, number>();
    const encode = (items: readonly string[]): Int32Array => {
        const out = new Int32Array(items.length);
        items.forEach((item, i) => {
            const k = key(item);
            let id = ids.get(k);
            if (id === undefined) {
                id = ids.size;
                ids.set(k, id);
            }
            out[i] = id;
        });
        return out;
    };
    return [encode(a), encode(b)];
}

/**
 * The edit script turning `a` into `b`, shortest possible, unless the search
 * spends more than its budget: then {@link exhausted} is set and {@link edits}
 * is incomplete.
 */
class MyersSearch {
    readonly edits: Edit[] = [];

    constructor(
        private readonly a: Int32Array,
        private readonly b: Int32Array,
        /** Steps left. Shared by every recursion level, so the cap bounds the whole line search. */
        private remaining: number,
    ) {}

    get exhausted(): boolean {
        return this.remaining < 0;
    }

    /** Steps not yet spent, never below zero. */
    get left(): number {
        return Math.max(0, this.remaining);
    }

    /**
     * Append the script for the box `[lo, aHi) × [bStart, bHi)`. The box never
     * starts with a common line: the first box is trimmed by {@link editScript},
     * and every split point is the END of a forward snake, so the second half
     * starts on a mismatch and the first half starts where its parent did. Only
     * the common suffix — the snake that ends the first half — is trimmed here.
     */
    run(lo: number, aHi: number, bStart: number, bHi: number): void {
        // A spent budget discards the script, so a pending sibling box need not start its search.
        if (this.exhausted) return;
        let hi = aHi;
        let bEnd = bHi;
        while (hi > lo && bEnd > bStart && this.a[hi - 1] === this.b[bEnd - 1]) {
            hi--;
            bEnd--;
        }
        this.remaining -= aHi - hi;

        if (lo === hi || bStart === bEnd) {
            for (let i = lo; i < hi; i++) this.edits.push({ op: Op.Remove, a: i, b: bStart });
            for (let j = bStart; j < bEnd; j++) this.edits.push({ op: Op.Add, a: hi, b: j });
        } else {
            const split = this.middle(lo, hi, bStart, bEnd);
            if (split === null) return;
            const [x, y] = split;
            this.run(lo, x, bStart, y);
            this.run(x, hi, y, bEnd);
        }
        for (let i = hi; i < aHi; i++) this.edits.push({ op: Op.Equal, a: i, b: bEnd + i - hi });
    }

    /**
     * A point on a shortest edit path through the box, found by running the
     * forward and backward searches until they overlap (the middle snake). Both
     * halves of the box then hold strictly fewer edits, so the recursion ends.
     * The overlap always exists within ⌈(N+M)/2⌉ rounds. The box having no common
     * suffix and starting on a mismatch is what puts the split strictly inside it,
     * so neither half is the whole box again. `null` when the budget ran out
     * first; every round spends at least one step, so that always ends the loop.
     */
    private middle(aLo: number, aHi: number, bLo: number, bHi: number): [number, number] | null {
        const n = aHi - aLo;
        const m = bHi - bLo;
        const maxD = Math.ceil((n + m) / 2);
        const offset = maxD + 1;
        const forward = new Int32Array(2 * offset + 1).fill(-1);
        const backward = new Int32Array(2 * offset + 1).fill(-1);
        forward[offset + 1] = 0;
        backward[offset + 1] = 0;
        const delta = n - m;
        const front = delta % 2 !== 0;
        const trim = { forwardStart: 0, forwardEnd: 0, backwardStart: 0, backwardEnd: 0 };

        const state: SnakeState = { aLo, bLo, n, m, offset, delta, front, forward, backward, trim };

        for (let d = 0; ; d++) {
            this.remaining--;
            const hit = this.forwardStep(d, state) ?? this.backwardStep(d, state);
            if (hit) return [aLo + hit[0], bLo + hit[1]];
            if (this.exhausted) return null;
        }
    }

    private forwardStep(d: number, s: SnakeState): [number, number] | null {
        const { forward, offset, trim } = s;
        for (let k = -d + trim.forwardStart; k <= d - trim.forwardEnd; k += 2) {
            const x = this.snakeForward(furthestStart(forward, offset + k, k, d), k, s);
            const y = x - k;
            forward[offset + k] = x;
            if (x > s.n) trim.forwardEnd += 2;
            else if (y > s.m) trim.forwardStart += 2;
            else if (s.front && forwardMeetsBackward(x, k, s)) return [x, y];
        }
        return null;
    }

    private backwardStep(d: number, s: SnakeState): [number, number] | null {
        const { backward, offset, trim } = s;
        for (let k = -d + trim.backwardStart; k <= d - trim.backwardEnd; k += 2) {
            const x = this.snakeBackward(furthestStart(backward, offset + k, k, d), k, s);
            backward[offset + k] = x;
            if (x > s.n) trim.backwardEnd += 2;
            else if (x - k > s.m) trim.backwardStart += 2;
            else if (!s.front) {
                const split = backwardMeetsForward(x, k, s);
                if (split) return split;
            }
        }
        return null;
    }

    /** Follow matching lines down diagonal `k` from `x`, paying for each; returns where the snake ends. */
    private snakeForward(from: number, k: number, s: SnakeState): number {
        let x = from;
        while (x < s.n && x - k < s.m && this.a[s.aLo + x] === this.b[s.bLo + x - k]) x++;
        this.remaining -= 1 + x - from;
        return x;
    }

    /** {@link snakeForward} for the backward search, which reads both sequences from their ends. */
    private snakeBackward(from: number, k: number, s: SnakeState): number {
        let x = from;
        while (x < s.n && x - k < s.m && this.a[s.aLo + s.n - x - 1] === this.b[s.bLo + s.m - (x - k) - 1]) x++;
        this.remaining -= 1 + x - from;
        return x;
    }
}

/**
 * Where the furthest path on diagonal `k` (at index `i` of `v`) starts this
 * round. Prefer the path that reached further: down (an insertion) from k+1
 * when it is ahead of right (a deletion) from k-1.
 */
function furthestStart(v: Int32Array, i: number, k: number, d: number): number {
    return k === -d || (k !== d && v[i - 1] < v[i + 1]) ? v[i + 1] : v[i - 1] + 1;
}

/** Whether the forward path that reached `x` on diagonal `k` overlaps the backward path on the same diagonal. */
function forwardMeetsBackward(x: number, k: number, s: SnakeState): boolean {
    const j = s.offset + s.delta - k;
    return j >= 0 && j < s.backward.length && s.backward[j] !== -1 && x >= s.n - s.backward[j];
}

/**
 * The split point when the backward path that reached `x` on diagonal `k`
 * overlaps the forward path: the end of that forward snake. `null` otherwise.
 */
function backwardMeetsForward(x: number, k: number, s: SnakeState): [number, number] | null {
    const j = s.offset + s.delta - k;
    if (j < 0 || j >= s.forward.length || s.forward[j] === -1) return null;
    const forwardX = s.forward[j];
    return forwardX >= s.n - x ? [forwardX, s.offset + forwardX - j] : null;
}

/** The search state one middle-snake round shares between its forward and backward halves. */
interface SnakeState {
    readonly aLo: number;
    readonly bLo: number;
    readonly n: number;
    readonly m: number;
    readonly offset: number;
    readonly delta: number;
    readonly front: boolean;
    readonly forward: Int32Array;
    readonly backward: Int32Array;
    readonly trim: { forwardStart: number; forwardEnd: number; backwardStart: number; backwardEnd: number };
}

/**
 * The shortest edit script from `a` to `b`, or — when `budget` runs out — the
 * common prefix and suffix around one block replacement, with `degraded` set.
 */
function editScript(a: Int32Array, b: Int32Array, maxCost: number): { edits: Edit[]; degraded: boolean; left: number } {
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;

    const search = new MyersSearch(a, b, maxCost);
    search.run(prefix, a.length - suffix, prefix, b.length - suffix);
    if (!search.exhausted) {
        return { edits: slideDown(withEnds(search.edits, prefix, suffix, a.length, b.length), a, b), degraded: false, left: search.left };
    }
    const block: Edit[] = [];
    for (let i = prefix; i < a.length - suffix; i++) block.push({ op: Op.Remove, a: i, b: prefix });
    for (let j = prefix; j < b.length - suffix; j++) block.push({ op: Op.Add, a: a.length - suffix, b: j });
    return { edits: withEnds(block, prefix, suffix, a.length, b.length), degraded: true, left: 0 };
}

/**
 * `edits` with every block that only adds (or only removes) slid as far down as
 * it goes without changing what it means — git's compaction. A minimal script
 * may start an inserted method with the blank line above it or end it with the
 * blank line below; both are equally short, and a reader expects the second.
 * A block slides one line when its first line equals the line after it.
 */
function slideDown(edits: readonly Edit[], a: Int32Array, b: Int32Array): Edit[] {
    const out: Edit[] = [];
    let i = 0;
    while (i < edits.length) {
        const first = edits[i];
        if (first.op === Op.Equal) {
            out.push(first);
            i++;
        } else {
            i = compactBlock(edits, i, first.op === Op.Add ? b : a, out);
        }
    }
    return out;
}

/**
 * Append the change block starting at `edits[start]` to `out`, slid down when
 * it is pure, and return the index of the first edit not consumed.
 */
function compactBlock(edits: readonly Edit[], start: number, side: Int32Array, out: Edit[]): number {
    const op = edits[start].op;
    let end = start;
    while (end < edits.length && edits[end].op === op) end++;
    if (end === edits.length || edits[end].op === Op.Equal) return slideBlock(edits, start, end, side, out);
    // A mixed block (removals and additions) has nothing to slide past.
    while (end < edits.length && edits[end].op !== Op.Equal) end++;
    out.push(...edits.slice(start, end));
    return end;
}

/**
 * Slide the pure block `edits[start, end)` down over the equal edits after it,
 * append the result to `out`, and return the index of the first edit not consumed.
 */
function slideBlock(edits: readonly Edit[], start: number, end: number, side: Int32Array, out: Edit[]): number {
    const first = edits[start];
    const isAdd = first.op === Op.Add;
    const at = (edit: Edit): number => (isAdd ? edit.b : edit.a);
    const from = at(first);
    const length = end - start;
    let shift = 0;
    // Never slide onto the next change: touching blocks would merge, and rowsOf would pair unrelated lines.
    const keepsGap = (next: number): boolean => next === edits.length || edits[next].op === Op.Equal;
    while (
        end + shift < edits.length &&
        edits[end + shift].op === Op.Equal &&
        keepsGap(end + shift + 1) &&
        side[from + shift] === side[from + length + shift]
    ) {
        shift++;
    }
    for (let j = 0; j < shift; j++) {
        const equal = edits[end + j];
        out.push(isAdd ? { op: Op.Equal, a: equal.a, b: from + j } : { op: Op.Equal, a: from + j, b: equal.b });
    }
    for (let j = 0; j < length; j++) {
        out.push(isAdd ? { op: Op.Add, a: first.a + shift, b: from + shift + j } : { op: Op.Remove, a: from + shift + j, b: first.b + shift });
    }
    return end + shift;
}

/** `middle` with the common prefix before it and the common suffix after it. */
function withEnds(middle: Edit[], prefix: number, suffix: number, aLength: number, bLength: number): Edit[] {
    const head = Array.from({ length: prefix }, (...[, i]): Edit => ({ op: Op.Equal, a: i, b: i }));
    const tail = Array.from({ length: suffix }, (...[, i]): Edit => ({
        op: Op.Equal,
        a: aLength - suffix + i,
        b: bLength - suffix + i,
    }));
    return [...head, ...middle, ...tail];
}

/**
 * Rows from an edit script. Each run of edits between two equal lines is one
 * change block: its removed and added lines pair up in order as modify rows,
 * and the surplus of either side follows as remove or add rows.
 */
function rowsOf(
    edits: readonly Edit[],
    oldLines: readonly string[],
    newLines: readonly string[],
    words: ((oldLine: string, newLine: string) => DiffRowWords) | null,
): DiffRow[] {
    const rows: DiffRow[] = [];
    let removed: number[] = [];
    let added: number[] = [];
    const flush = (): void => {
        const paired = Math.min(removed.length, added.length);
        for (let i = 0; i < paired; i++) {
            const oldLine = oldLines[removed[i]];
            const newLine = newLines[added[i]];
            const row: DiffRow = { kind: 'modify', oldLine, newLine, oldNo: removed[i] + 1, newNo: added[i] + 1 };
            rows.push(words ? { ...row, words: words(oldLine, newLine) } : row);
        }
        for (const a of removed.slice(paired)) rows.push({ kind: 'remove', oldLine: oldLines[a], oldNo: a + 1 });
        for (const b of added.slice(paired)) rows.push({ kind: 'add', newLine: newLines[b], newNo: b + 1 });
        removed = [];
        added = [];
    };
    for (const edit of edits) {
        if (edit.op === Op.Remove) removed.push(edit.a);
        else if (edit.op === Op.Add) added.push(edit.b);
        else {
            flush();
            rows.push({ kind: 'equal', oldLine: oldLines[edit.a], newLine: newLines[edit.b], oldNo: edit.a + 1, newNo: edit.b + 1 });
        }
    }
    flush();
    return rows;
}

/**
 * Diff two texts into rows, hunks and a summary.
 *
 * ```ts
 * const diff = computeTextDiff(before, after, { context: 3, ignoreWhitespace: true });
 * ```
 */
export function computeTextDiff(oldText: string, newText: string, options: TextDiffOptions = {}): TextDiff {
    const oldLines = splitLines(oldText);
    const newLines = splitLines(newText);
    const [a, b] = intern(oldLines, newLines, (line) => lineKey(line, options));
    const { edits, degraded, left } = editScript(a, b, wholeCount(options.maxCost, DEFAULT_MAX_COST));
    // A degraded diff pairs unrelated lines: emphasising their words would be noise, and costs what the cap saved.
    const budget = { left };
    const words = options.wordDiff !== false && !degraded ? (o: string, n: string) => wordsWithin(o, n, options, budget) : null;
    const rows = rowsOf(edits, oldLines, newLines, words);
    return {
        rows,
        hunks: computeHunks(rows, options.context ?? DEFAULT_CONTEXT),
        summary: summarize(rows),
        degraded,
    };
}

/** Totals for {@link DiffSummary}: lines on each side, and the number of change blocks. */
function summarize(rows: readonly DiffRow[]): DiffSummary {
    let added = 0;
    let removed = 0;
    for (const row of rows) {
        if (row.kind === 'add' || row.kind === 'modify') added++;
        if (row.kind === 'remove' || row.kind === 'modify') removed++;
    }
    return { added, removed, changes: changeBlocks(rows).length };
}

/** Whether a row is part of a change block (add, remove or modify). */
export const isChange = (row: DiffRow): boolean => row.kind === 'add' || row.kind === 'remove' || row.kind === 'modify';

/**
 * The change blocks of `rows`: each maximal run of add, remove and modify rows,
 * as `[start, end)` row indices. A viewer navigates between these.
 */
export function changeBlocks(rows: readonly DiffRow[]): { readonly start: number; readonly end: number }[] {
    const blocks: { start: number; end: number }[] = [];
    rows.forEach((row, i) => {
        if (!isChange(row)) return;
        const last = blocks.at(-1);
        if (last?.end === i) last.end = i + 1;
        else blocks.push({ start: i, end: i + 1 });
    });
    return blocks;
}

/**
 * `value` as a whole count: a non-finite or missing value is `fallback`, a fraction is
 * truncated, and a negative value is 0. Guards the caller-given `context` and `maxCost`.
 */
export function wholeCount(value: number | undefined, fallback: number): number {
    if (value === undefined || !Number.isFinite(value)) return fallback;
    return Math.max(0, Math.trunc(value));
}

/**
 * The hunks of `rows`: every change with `context` rows either side, merged when
 * the unchanged gap between two changes is at most `2 · context` rows — a
 * smaller gap would hide nothing between the two hunks.
 */
export function computeHunks(rows: readonly DiffRow[], context: number): DiffHunk[] {
    const span = wholeCount(context, DEFAULT_CONTEXT);
    const ranges: { start: number; end: number }[] = [];
    for (const block of changeBlocks(rows)) {
        const start = Math.max(0, block.start - span);
        const end = Math.min(rows.length, block.end + span);
        const last = ranges.at(-1);
        if (last && start <= last.end) last.end = end;
        else ranges.push({ start, end });
    }
    if (ranges.length === 0) return [];

    // Lines on each side before every row, so a hunk's numbers are a lookup.
    const oldBefore = new Int32Array(rows.length + 1);
    const newBefore = new Int32Array(rows.length + 1);
    rows.forEach((row, i) => {
        oldBefore[i + 1] = oldBefore[i] + Number(row.oldNo !== undefined);
        newBefore[i + 1] = newBefore[i] + Number(row.newNo !== undefined);
    });
    return ranges.map(({ start, end }) => {
        const oldLines = oldBefore[end] - oldBefore[start];
        const newLines = newBefore[end] - newBefore[start];
        return {
            rowStart: start,
            rowEnd: end,
            oldStart: oldBefore[start] + Number(oldLines > 0),
            oldLines,
            newStart: newBefore[start] + Number(newLines > 0),
            newLines,
        };
    });
}

/** The word segmenter, made on first use. */
let wordSegmenter: Intl.Segmenter | undefined;

/** `Intl.Segmenter` at word granularity, or `null` where the engine lacks it (older Safari). */
function segmenter(): Intl.Segmenter | null {
    if (typeof Intl.Segmenter !== 'function') return null;
    wordSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
    return wordSegmenter;
}

/** Letter runs (with their combining marks), number runs, whitespace runs, then single characters. */
const FALLBACK_TOKEN = /[\p{L}\p{M}]+|\p{N}+|\s+|./gsu;

/**
 * A line as word tokens: Unicode word boundaries from `Intl.Segmenter`, so
 * Hebrew splits on its own words, Chinese and Japanese by dictionary, and an
 * emoji sequence stays whole. Joined, the tokens give the line back.
 */
export function wordTokens(line: string): string[] {
    const words = segmenter();
    if (words === null) return Array.from(line.matchAll(FALLBACK_TOKEN), (match) => match[0]);
    return Array.from(words.segment(line), (segment) => segment.segment);
}

/** `tokens` as runs, each marked changed when its index is in `changed`, adjacent equal runs merged. */
function runsOf(tokens: readonly string[], changed: ReadonlySet<number>): DiffWord[] {
    const runs: { text: string; changed: boolean }[] = [];
    tokens.forEach((text, i) => {
        const isChanged = changed.has(i);
        const last = runs.at(-1);
        if (last?.changed === isChanged) last.text += text;
        else runs.push({ text, changed: isChanged });
    });
    return runs;
}

/**
 * The word segments of a changed line pair: the tokens only one side has are
 * `changed`. A side longer than 500 tokens — a minified bundle, say — is
 * emphasised whole instead, which keeps one long line from costing more than
 * the rest of the diff. The search may spend {@link DEFAULT_MAX_COST} steps.
 */
export function diffWords(oldLine: string, newLine: string, options: WordDiffOptions = {}): DiffRowWords {
    return wordsWithin(oldLine, newLine, options, { left: DEFAULT_MAX_COST });
}

/**
 * {@link diffWords} paid from `budget`, which every pair of one diff shares. An
 * empty budget emphasises the pair whole; a pair that runs it out mid-search
 * keeps its common prefix and suffix and emphasises the middle whole.
 */
function wordsWithin(oldLine: string, newLine: string, options: WordDiffOptions, budget: { left: number }): DiffRowWords {
    const whole = { old: [{ text: oldLine, changed: true }], new: [{ text: newLine, changed: true }] };
    if (budget.left === 0) return whole;
    const oldTokens = wordTokens(oldLine);
    const newTokens = wordTokens(newLine);
    if (oldTokens.length > MAX_WORD_TOKENS || newTokens.length > MAX_WORD_TOKENS) return whole;
    const oldCompared = comparedTokens(oldTokens, options);
    const newCompared = comparedTokens(newTokens, options);
    const [a, b] = intern(
        oldCompared.map((i) => oldTokens[i]),
        newCompared.map((i) => newTokens[i]),
        (token) => wordKey(token, options),
    );
    const { edits, left } = editScript(a, b, budget.left);
    budget.left = left;
    const removed = new Set<number>();
    const added = new Set<number>();
    for (const edit of edits) {
        if (edit.op === Op.Remove) removed.add(oldCompared[edit.a]);
        else if (edit.op === Op.Add) added.add(newCompared[edit.b]);
    }
    return { old: runsOf(oldTokens, removed), new: runsOf(newTokens, added) };
}
