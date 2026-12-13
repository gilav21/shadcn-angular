import { computeHunks, computeTextDiff, isChange, type DiffHunk, type DiffRow } from '../../lib/text-diff';

/** File names and final-newline facts {@link formatPatch} cannot read from rows. */
export interface DiffPatchOptions {
    /** Written verbatim after `--- `. Pass `a/path` for `git apply`. */
    readonly oldName: string;
    /** Written verbatim after `+++ `. Pass `b/path` for `git apply`. */
    readonly newName: string;
    /** The original text ends with a line break. Default `true`. */
    readonly oldEndsWithNewline?: boolean;
    /** The changed text ends with a line break. Default `true`. */
    readonly newEndsWithNewline?: boolean;
}

const NO_NEWLINE = String.raw`\ No newline at end of file`;

/**
 * `rows` and their `hunks` as unified patch text, the format `git diff` prints and `patch`
 * applies: removed lines of a change before its added ones, and a "No newline at end of file"
 * note after a last line that has none. Each hunk header is counted from the rows written. Rows
 * should come from an exact diff (no ignore options): an `equal` row is written once, from the
 * original side. A `collapsed` placeholder row holds no lines, so a hunk is cut in two around
 * it. Returns `''` when there are no hunks.
 */
export function formatPatch(rows: readonly DiffRow[], hunks: readonly DiffHunk[], options: DiffPatchOptions): string {
    if (hunks.length === 0) return '';
    const writer = new PatchWriter(rows, options);
    for (const hunk of hunks) {
        let start = hunk.rowStart;
        for (let i = hunk.rowStart; i <= hunk.rowEnd; i++) {
            if (i === hunk.rowEnd || rows[i].kind === 'collapsed') {
                writer.segment(start, i);
                start = i + 1;
            }
        }
    }
    return writer.text();
}

/** The last line number a row covers on one side: a placeholder covers `count` lines from its own. */
function lastLine(row: DiffRow, side: 'old' | 'new'): number | undefined {
    const number = side === 'old' ? row.oldNo : row.newNo;
    if (number === undefined || row.kind !== 'collapsed') return number;
    return number + Math.max(1, row.count ?? 1) - 1;
}

/** Writes patch lines, adding the "No newline" note after a side's last line where the text has none. */
class PatchWriter {
    private readonly out: string[];
    private readonly last = { old: 0, new: 0 };
    private readonly ends: { readonly old: boolean; readonly new: boolean };

    constructor(
        private readonly rows: readonly DiffRow[],
        options: DiffPatchOptions,
    ) {
        this.out = [`--- ${options.oldName}`, `+++ ${options.newName}`];
        this.ends = { old: options.oldEndsWithNewline ?? true, new: options.newEndsWithNewline ?? true };
        for (const row of rows) {
            this.last.old = Math.max(this.last.old, lastLine(row, 'old') ?? 0);
            this.last.new = Math.max(this.last.new, lastLine(row, 'new') ?? 0);
        }
    }

    /** One hunk of rows `[start, end)` (no placeholder among them); nothing when no row changes. */
    segment(start: number, end: number): void {
        const rows = this.rows.slice(start, end);
        if (!rows.some(isChange)) return;
        this.out.push(`@@ -${this.range(start, rows, 'old')} +${this.range(start, rows, 'new')} @@`);
        let i = 0;
        while (i < rows.length) {
            let blockEnd = i;
            while (blockEnd < rows.length && isChange(rows[blockEnd])) blockEnd++;
            if (blockEnd === i) {
                this.context(rows[i]);
                i++;
            } else {
                this.change(rows.slice(i, blockEnd));
                i = blockEnd;
            }
        }
    }

    text(): string {
        return `${this.out.join('\n')}\n`;
    }

    /** A hunk side's `start,count`, counted from its rows; an empty side starts at the line before it. */
    private range(start: number, rows: readonly DiffRow[], side: 'old' | 'new'): string {
        const numbers = rows.map((row) => (side === 'old' ? row.oldNo : row.newNo)).filter((n) => n !== undefined);
        const first = numbers.length > 0 ? numbers[0] : this.lineBefore(start, side);
        return numbers.length === 1 ? String(first) : `${first},${numbers.length}`;
    }

    /** The last line number on `side` above row `index`, or 0 at the top. */
    private lineBefore(index: number, side: 'old' | 'new'): number {
        for (let i = index - 1; i >= 0; i--) {
            const number = lastLine(this.rows[i], side);
            if (number !== undefined) return number;
        }
        return 0;
    }

    /** An unchanged row. */
    private context(row: DiffRow): void {
        const oldMissing = this.missingNewline('old', row.oldNo);
        const newMissing = this.missingNewline('new', row.newNo);
        if (oldMissing === newMissing) {
            this.line(' ', row.oldLine, oldMissing);
            return;
        }
        // Same text, different final line break: a patch can say so only as a change.
        this.line('-', row.oldLine, oldMissing);
        this.line('+', row.newLine, newMissing);
    }

    /** A change block: every removed line, then every added one. */
    private change(block: readonly DiffRow[]): void {
        for (const row of block) if (row.oldNo !== undefined) this.line('-', row.oldLine, this.missingNewline('old', row.oldNo));
        for (const row of block) if (row.newNo !== undefined) this.line('+', row.newLine, this.missingNewline('new', row.newNo));
    }

    private missingNewline(side: 'old' | 'new', number: number | undefined): boolean {
        return number === this.last[side] && !this.ends[side];
    }

    private line(sign: string, text: string | undefined, missingNewline: boolean): void {
        this.out.push(`${sign}${text ?? ''}`);
        if (missingNewline) this.out.push(NO_NEWLINE);
    }
}

/** What {@link textPatch} needs besides the texts. */
export interface DiffTextPatchOptions {
    readonly oldName: string;
    readonly newName: string;
    /** Unchanged lines around each change. */
    readonly context: number;
    /** Search budget, as `computeTextDiff` takes it. */
    readonly maxCost?: number;
}

/** Stands in for a line's carriage return while diffing, so a CRLF line differs from its LF twin. */
const CR_MARK = '\uFFFF';
/** Stands in for a leading byte-order mark, which line splitting would otherwise drop. */
const BOM_MARK = '\uFFFE';

/**
 * The unified patch of two texts, compared exactly, as `git diff` writes it: no ignore options,
 * and each line's own break (CRLF or LF) and a leading byte-order mark are part of it, so a patch
 * of a Windows file applies to that file and a line-ending-only change is a change. (A lone CR
 * break is written as CRLF.) A text that differs only in its final line break gets a hunk too:
 * the last line removed and added, with the "No newline at end of file" note on the side that
 * lacks one.
 */
export function textPatch(oldText: string, newText: string, options: DiffTextPatchOptions): string {
    const exact = computeTextDiff(keyed(oldText), keyed(newText), { wordDiff: false, maxCost: options.maxCost });
    const oldEndsWithNewline = endsWithNewline(oldText);
    const newEndsWithNewline = endsWithNewline(newText);
    const rows = exact.rows.map((row) => ({ ...row, oldLine: restored(row.oldLine), newLine: restored(row.newLine) }));
    const last = rows.at(-1);
    // An equal last row whose final line breaks differ is a change to a patch, though not to the view.
    if (last?.kind === 'equal' && oldEndsWithNewline !== newEndsWithNewline) rows[rows.length - 1] = { ...last, kind: 'modify' };
    return formatPatch(rows, computeHunks(rows, options.context), {
        oldName: options.oldName,
        newName: options.newName,
        oldEndsWithNewline,
        newEndsWithNewline,
    });
}

/** `text` with every carriage return and a leading BOM turned into marks that survive line splitting. */
function keyed(text: string): string {
    const body = text.startsWith('\uFEFF') ? `${BOM_MARK}${text.slice(1)}` : text;
    return body.replaceAll('\r\n', `${CR_MARK}\n`).replaceAll('\r', `${CR_MARK}\n`);
}

/** A diffed line with its marks turned back into the bytes they stand for. */
function restored(line: string | undefined): string | undefined {
    if (line === undefined) return undefined;
    const bom = line.startsWith(BOM_MARK) ? `\uFEFF${line.slice(1)}` : line;
    return bom.endsWith(CR_MARK) ? `${bom.slice(0, -1)}\r` : bom;
}

/** A text ends with a line break (an empty text has no line to end). */
function endsWithNewline(text: string): boolean {
    return text.length === 0 || text.endsWith('\n') || text.endsWith('\r');
}

/** The lines of one side of rows `[start, end)`, joined by `\n`: a change's text as the reader sees it. */
export function sideLines(rows: readonly DiffRow[], start: number, end: number, side: 'old' | 'new'): string {
    const lines: string[] = [];
    for (const row of rows.slice(start, end)) {
        const text = side === 'old' ? row.oldLine : row.newLine;
        if (text !== undefined) lines.push(text);
    }
    return lines.join('\n');
}

/**
 * The code a selection inside a diff body covers: the text of each line element its ranges touch,
 * clipped at either end, joined by `\n`. Every range counts: Firefox cuts a selection into one
 * range per row where it crosses unselectable content (the other split column). Line numbers,
 * +/− signs and the screen-reader prefixes sit outside the line elements, so none is copied. A
 * split view passes the `column` to read (see {@link selectionColumn}); unified passes `null`.
 * `null` when no range touches a line.
 */
export function selectedCode(ranges: readonly Range[], body: HTMLElement, column: 'old' | 'new' | null): string | null {
    const live = ranges.filter((range) => !range.collapsed);
    if (live.length === 0) return null;
    const selector = column
        ? `[data-slot="diff-viewer-cell"][data-side="${column}"] [data-slot="diff-viewer-line"]`
        : '[data-slot="diff-viewer-line"]';
    const parts: string[] = [];
    for (const line of Array.from(body.querySelectorAll<HTMLElement>(selector))) {
        const text = covered(line, live);
        if (text !== null) parts.push(text);
    }
    return parts.length === 0 ? null : parts.join('\n');
}

/** The part of `line` the ranges cover: all of it, a clipped end, or `null` when none reaches into it. */
function covered(line: HTMLElement, ranges: readonly Range[]): string | null {
    for (const range of ranges) {
        if (!range.intersectsNode(line)) continue;
        const clip = document.createRange();
        clip.selectNodeContents(line);
        const cutStart = range.compareBoundaryPoints(Range.START_TO_START, clip) > 0;
        const cutEnd = range.compareBoundaryPoints(Range.END_TO_END, clip) < 0;
        if (cutStart) clip.setStart(range.startContainer, range.startOffset);
        if (cutEnd) clip.setEnd(range.endContainer, range.endOffset);
        const text = clip.toString();
        // A range merely touching the line's edge covers none of it; a wholly covered empty line counts.
        if (text || !(cutStart || cutEnd)) return text;
    }
    return null;
}

/**
 * The column a split selection copies: the one it started in (a cell or its line number), else
 * the one the last press pinned (`pinned`, the body's `data-select-side`), else the new one.
 */
export function selectionColumn(anchor: Node | null, pinned: string | undefined): 'old' | 'new' {
    return cellSide(anchor) ?? asSide(pinned) ?? 'new';
}

function asSide(value: string | undefined): 'old' | 'new' | undefined {
    return value === 'old' || value === 'new' ? value : undefined;
}

/** The split column (`old` or `new`) a node sits in: in a cell, or on a cell's line number. */
export function cellSide(node: Node | null): 'old' | 'new' | undefined {
    const element = node instanceof Element ? node : node?.parentElement;
    return asSide(element?.closest<HTMLElement>('[data-slot="diff-viewer-cell"], [data-slot="diff-viewer-line-number"]')?.dataset['side']);
}
