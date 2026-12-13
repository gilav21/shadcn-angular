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
 * note after a last line that has none. Rows must come from an exact diff (no ignore options):
 * an `equal` row is written once, from the original side. A difference in the final line break
 * alone is not a line change, so it shows only inside a hunk that also changes lines.
 * Returns `''` when there are no hunks.
 */
export function formatPatch(rows: readonly DiffRow[], hunks: readonly DiffHunk[], options: DiffPatchOptions): string {
    if (hunks.length === 0) return '';
    const writer = new PatchWriter(rows, options);
    for (const hunk of hunks) writer.hunk(hunk);
    return writer.text();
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
            this.last.old = Math.max(this.last.old, row.oldNo ?? 0);
            this.last.new = Math.max(this.last.new, row.newNo ?? 0);
        }
    }

    hunk(hunk: DiffHunk): void {
        this.out.push(`@@ -${hunkRange(hunk.oldStart, hunk.oldLines)} +${hunkRange(hunk.newStart, hunk.newLines)} @@`);
        let i = hunk.rowStart;
        while (i < hunk.rowEnd) {
            let end = i;
            while (end < hunk.rowEnd && isChange(this.rows[end])) end++;
            if (end === i) {
                this.context(this.rows[i]);
                i++;
            } else {
                this.change(this.rows.slice(i, end));
                i = end;
            }
        }
    }

    text(): string {
        return `${this.out.join('\n')}\n`;
    }

    /** An unchanged row. A viewer's own `collapsed` placeholder holds no lines to write. */
    private context(row: DiffRow): void {
        if (row.kind !== 'equal') return;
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

/**
 * The unified patch of two texts, compared exactly (no ignore options), as `git diff` writes it.
 * A text that differs only in its final line break still gets a hunk: the last line written as
 * removed and added, with the "No newline at end of file" note on the side that lacks one.
 */
export function textPatch(oldText: string, newText: string, options: DiffTextPatchOptions): string {
    const exact = computeTextDiff(oldText, newText, { wordDiff: false, maxCost: options.maxCost });
    const oldEndsWithNewline = endsWithNewline(oldText);
    const newEndsWithNewline = endsWithNewline(newText);
    const last = exact.rows.at(-1);
    // An equal last row whose final line breaks differ is a change to a patch, though not to the view.
    const rows =
        last?.kind === 'equal' && oldEndsWithNewline !== newEndsWithNewline
            ? [...exact.rows.slice(0, -1), { ...last, kind: 'modify' as const }]
            : exact.rows;
    return formatPatch(rows, computeHunks(rows, options.context), {
        oldName: options.oldName,
        newName: options.newName,
        oldEndsWithNewline,
        newEndsWithNewline,
    });
}

/** A text ends with a line break (an empty text has no line to end). */
function endsWithNewline(text: string): boolean {
    return text.length === 0 || text.endsWith('\n') || text.endsWith('\r');
}

/** A hunk header's `start,count`, with the count left out when it is 1, as `git diff` writes it. */
function hunkRange(start: number, count: number): string {
    return count === 1 ? String(start) : `${start},${count}`;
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
 * The code a selection inside a diff body covers: the text of each line element it touches,
 * clipped to the selection at either end, joined by `\n`. Line numbers, +/− signs and the
 * screen-reader prefixes sit outside the line elements, so none of them is copied. A split
 * view passes the `column` to read (see {@link selectionColumn}); unified passes `null` for all.
 * `null` when the selection touches no line.
 */
export function selectedCode(selection: Selection, body: HTMLElement, column: 'old' | 'new' | null): string | null {
    if (selection.rangeCount === 0 || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const selector = column
        ? `[data-slot="diff-viewer-cell"][data-side="${column}"] [data-slot="diff-viewer-line"]`
        : '[data-slot="diff-viewer-line"]';
    const parts: string[] = [];
    for (const line of Array.from(body.querySelectorAll<HTMLElement>(selector))) {
        if (selection.containsNode(line, false)) {
            parts.push(line.textContent ?? '');
        } else if (selection.containsNode(line, true)) {
            const text = clipped(line, range);
            if (text) parts.push(text);
        }
    }
    return parts.length === 0 ? null : parts.join('\n');
}

/**
 * The column a split selection copies: the one it started in (a cell or its line number), else
 * the one the last press pinned (`pinned`, the body's `data-select-side`), else the new one.
 */
export function selectionColumn(selection: Selection, pinned: string | undefined): 'old' | 'new' {
    return cellSide(selection.anchorNode) ?? asSide(pinned) ?? 'new';
}

function asSide(value: string | undefined): 'old' | 'new' | undefined {
    return value === 'old' || value === 'new' ? value : undefined;
}

/** The split column (`old` or `new`) a node sits in: in a cell, or on a cell's line number. */
export function cellSide(node: Node | null): 'old' | 'new' | undefined {
    const element = node instanceof Element ? node : node?.parentElement;
    return asSide(element?.closest<HTMLElement>('[data-slot="diff-viewer-cell"], [data-slot="diff-viewer-line-number"]')?.dataset['side']);
}

/** The part of `line` inside `range`. */
function clipped(line: HTMLElement, range: Range): string {
    const clip = document.createRange();
    clip.selectNodeContents(line);
    if (range.compareBoundaryPoints(Range.START_TO_START, clip) > 0) clip.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, clip) < 0) clip.setEnd(range.endContainer, range.endOffset);
    return clip.toString();
}
