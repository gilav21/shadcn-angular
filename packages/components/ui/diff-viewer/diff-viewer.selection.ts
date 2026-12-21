import type { DiffAnchor, DiffAnchorSide } from '../../lib/diff-review';
import type { DiffRow } from '../../lib/text-diff';
import type { DiffAnchorRange } from './diff-viewer.types';

/** One line element a selection covers: the line numbers its cell shows and the covered offsets. */
interface CoveredLine {
    readonly old: number | undefined;
    readonly new: number | undefined;
    /** UTF-16 offset in the line's text where the covered part starts. */
    readonly from: number;
    /** UTF-16 offset in the line's text where the covered part ends, exclusive. */
    readonly to: number;
    /** The text the line shows: under ignore options an unchanged line shows the new side's. */
    readonly shown: string;
}

const VIEWER = '[data-slot="diff-viewer"]';

/**
 * The elements under `root` (the viewer's host, or an element inside its root) matching
 * `selector` that are this viewer's own: an app's thread template may hold a viewer of its own,
 * whose rows, lines and threads are not this one's.
 */
export function ownElements<T extends HTMLElement>(root: HTMLElement, selector: string): T[] {
    const viewer = root.querySelector(`:scope > ${VIEWER}`) ?? root.closest(VIEWER);
    // Array.from: a consumer's tsconfig without the DOM.Iterable lib cannot iterate a NodeList.
    return Array.from(root.querySelectorAll<T>(selector)).filter((element) => element.closest(VIEWER) === viewer);
}

/** The first of {@link ownElements}, or `null`. */
export function ownElement<T extends HTMLElement>(root: HTMLElement, selector: string): T | null {
    return ownElements<T>(root, selector)[0] ?? null;
}

/**
 * The nearest element around `node` matching `selector` inside `body`; `null` past it. A viewer
 * an app shows in a thread sits inside another viewer's thread, rail and lines, which are not its own.
 */
export function closestIn(body: Element, node: EventTarget | null, selector: string): HTMLElement | null {
    const element = node instanceof CharacterData ? node.parentElement : node;
    const found = element instanceof Element ? element.closest<HTMLElement>(selector) : null;
    return found && body.contains(found) ? found : null;
}

/** The element matching `selector` around `target` that belongs to the viewer at `host` itself, past those of a viewer inside it. */
export function closestOwn(host: HTMLElement, target: EventTarget | null, selector: string): HTMLElement | null {
    let found = target instanceof Element ? target.closest<HTMLElement>(selector) : null;
    while (found && !isOwn(host, found)) found = found.parentElement?.closest<HTMLElement>(selector) ?? null;
    return found;
}

/** Whether `target` is in the viewer at `host` itself, not in one an app shows inside it. */
export function isOwn(host: HTMLElement, target: EventTarget | null): boolean {
    return target instanceof Element && target.closest<HTMLElement>(VIEWER)?.parentElement === host;
}

/** The text of line `line` on `side`, as the diff holds it; `undefined` when it holds none. */
export type DiffLineText = (side: DiffAnchorSide, line: number) => string | undefined;

/**
 * The anchor a text selection inside a diff body points at: one side, the first and last line
 * it covers on that side, and the columns where it starts and ends. Columns are offsets in the
 * line's text (what the pieces of its line element spell), never DOM positions, so syntax spans,
 * find marks and `dir="auto"` prose do not move them. A column is set only where the selection
 * cuts into its line, and only when that line shows the anchored side's text (`textOf`): under
 * ignore options an unchanged line shows the new text, and an offset into it would point into the
 * old text elsewhere, so such an end anchors the whole line. A split view passes the `column` it
 * reads; unified passes `null` and the side is the first covered line's (an unchanged line shows
 * both: then the last line's, else new). `null` when no range covers a line.
 */
export function selectionAnchor(ranges: readonly Range[], body: HTMLElement, column: DiffAnchorSide | null, textOf: DiffLineText): DiffAnchorRange | null {
    const live = ranges.filter((range) => !range.collapsed);
    if (live.length === 0) return null;
    const covered: CoveredLine[] = [];
    // A split cell shows one side's number, so keeping the lines on the anchor's side keeps one column.
    for (const line of ownElements(body, '[data-slot="diff-viewer-line"]')) {
        const part = coveredLine(line, live);
        if (part) covered.push(part);
    }
    const side = column ?? anchorSide(covered);
    const onSide = covered.filter((line) => line[side] !== undefined);
    const first = onSide.at(0);
    const last = onSide.at(-1);
    if (!first || !last) return null;
    const startLine = first[side] ?? 0;
    const endLine = last[side] ?? 0;
    const start = first.from > 0 && textOf(side, startLine) === first.shown ? { startColumn: first.from } : {};
    const end = last.to < last.shown.length && textOf(side, endLine) === last.shown ? { endColumn: last.to } : {};
    return { side, startLine, endLine, ...start, ...end };
}

/** The side a unified selection anchors on: the first line's; for an unchanged first line, the last line's, else new. */
function anchorSide(covered: readonly CoveredLine[]): DiffAnchorSide {
    const first = covered.at(0);
    if (first?.new === undefined) return 'old';
    if (first.old === undefined) return 'new';
    const last = covered.at(-1);
    return last?.new === undefined ? 'old' : 'new';
}

/** What `ranges` cover of one line element, or `null` when none reaches into its text. */
function coveredLine(line: HTMLElement, ranges: readonly Range[]): CoveredLine | null {
    const cell = line.closest<HTMLElement>('[data-slot="diff-viewer-cell"]');
    const shown = line.textContent ?? '';
    const length = shown.length;
    for (const range of ranges) {
        if (!range.intersectsNode(line)) continue;
        const whole = document.createRange();
        whole.selectNodeContents(line);
        const from = range.compareBoundaryPoints(Range.START_TO_START, whole) > 0 ? offsetIn(line, range.startContainer, range.startOffset) : 0;
        const to = range.compareBoundaryPoints(Range.END_TO_END, whole) < 0 ? offsetIn(line, range.endContainer, range.endOffset) : length;
        // A range merely touching the line's edge covers none of it; an empty line counts only
        // when the range passes over it, not when it ends where the line starts (a triple-click).
        const passes = length === 0 && range.compareBoundaryPoints(Range.START_TO_START, whole) < 0 && range.compareBoundaryPoints(Range.END_TO_END, whole) > 0;
        if (to > from || passes) {
            return { old: lineNumber(cell?.dataset['oldLine']), new: lineNumber(cell?.dataset['newLine']), from, to, shown };
        }
    }
    return null;
}

/** The UTF-16 offset of a boundary point in the text of `line`. */
function offsetIn(line: HTMLElement, container: Node, offset: number): number {
    const before = document.createRange();
    before.selectNodeContents(line);
    before.setEnd(container, offset);
    return before.toString().length;
}

function lineNumber(value: string | undefined): number | undefined {
    const number = Number(value);
    return value === undefined || value === '' || !Number.isInteger(number) ? undefined : number;
}

/**
 * The anchor `range` points at, with its `text`: lines `startLine..endLine` of its side as the
 * rows hold them, joined by `\n`. `null` when the rows do not hold every one of those lines.
 */
export function anchorOf(rows: readonly DiffRow[], range: DiffAnchorRange): DiffAnchor | null {
    const lines: string[] = [];
    // A collapsed placeholder row stands for lines it does not show: never anchor text.
    for (const row of rows.filter((each) => each.kind !== 'collapsed')) {
        const number = range.side === 'old' ? row.oldNo : row.newNo;
        const text = range.side === 'old' ? row.oldLine : row.newLine;
        if (number !== undefined && number >= range.startLine && number <= range.endLine && text !== undefined) lines.push(text);
    }
    if (range.endLine < range.startLine || lines.length !== range.endLine - range.startLine + 1) return null;
    return columnsFit(range, lines) ? { ...range, text: lines.join('\n') } : null;
}

/** `range`'s columns fall inside its first and last lines, and on one line the start comes before the end. */
function columnsFit(range: DiffAnchorRange, lines: readonly string[]): boolean {
    if (range.startColumn === undefined && range.endColumn === undefined) return true;
    const last = lines.at(-1)?.length ?? 0;
    const { startColumn = 0, endColumn = last } = range;
    const inside = within(startColumn, lines[0]?.length ?? 0) && within(endColumn, last);
    return inside && (range.startLine < range.endLine || startColumn < endColumn);
}

function within(column: number, length: number): boolean {
    return column >= 0 && column <= length;
}
