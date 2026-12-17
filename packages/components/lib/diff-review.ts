/**
 * The review model of `ui-diff-viewer`: threads that point at lines (or a text
 * selection inside them), each holding a conversation between people and
 * agents, plus the pure functions the viewer and an app share:
 *
 * - {@link anchorThreads} / {@link anchorThread} follow a thread to its text
 *   after the file changed, or mark it outdated (the GitHub way: outdated is a
 *   flag beside open/resolved, never a resolved state).
 * - {@link applySuggestion} patches a text with a thread's actionable
 *   suggested change.
 * - {@link threadAgents} lists the agents taking part in a thread.
 *
 * Everything here is pure and framework-free, so it runs on a server, in a
 * worker, or in a host-format converter (`diff-review-format.ts`).
 */

import { computeTextDiff, splitLines } from './text-diff';

/** How urgent a thread is; colours its edge, its anchored line and the header count. */
export type DiffSeverity = 'error' | 'warning' | 'info';

/** Every {@link DiffSeverity}, most urgent first. */
export const DIFF_SEVERITIES: readonly DiffSeverity[] = ['error', 'warning', 'info'];

/** A thread is open until someone resolves it. Outdated is separate: see {@link DiffThread.outdated}. */
export type DiffThreadState = 'open' | 'resolved';

/** Which text a thread points into. */
export type DiffAnchorSide = 'old' | 'new';

/** Where a thread points. Follows GitHub's shape (side + start/end line) plus columns. */
export interface DiffAnchor {
    readonly side: DiffAnchorSide;
    /** 1-based first line on that side (GitHub: `start_line`). */
    readonly startLine: number;
    /** 1-based last line, inclusive (GitHub: `line`). Equal to `startLine` for one line. */
    readonly endLine: number;
    /** UTF-16 offset into the start line where a text selection begins. Absent: the whole line. */
    readonly startColumn?: number;
    /** UTF-16 offset into the end line where the selection ends, exclusive. Absent: the end of the line. */
    readonly endColumn?: number;
    /**
     * The anchored lines, in full, as they read when the thread was written:
     * `startLine..endLine` joined by `\n`, without a final line break. The
     * columns select inside them. {@link anchorThread} compares against it, and
     * an outdated thread shows it as the code it was written against.
     */
    readonly text: string;
}

/** What an author is. People and agents carry the same fields; `kind` says which. */
export type DiffAuthorKind = 'person' | 'agent';

/** Which agent wrote a message: its product and, when known, its model. */
export interface DiffAgentIdentity {
    /** e.g. "Claude Code". */
    readonly product: string;
    /** e.g. "Opus 5.5". */
    readonly model?: string;
}

/** A person or an agent taking part in a review. */
export interface DiffAuthor {
    readonly id: string;
    readonly name: string;
    readonly kind: DiffAuthorKind;
    /** Agents only: the product and model shown beside the name. */
    readonly agent?: DiffAgentIdentity;
    /** The author's picture, for people and agents alike. */
    readonly avatarUrl?: string;
}

/** Where a suggested change stands. */
export type DiffSuggestionState = 'open' | 'accepted' | 'declined';

/** A replacement for the anchored text, proposed in a message. */
export interface DiffSuggestion {
    /**
     * The replacement. For a line anchor these are the new lines: a final line
     * break is not an extra line, and `''` deletes the anchored lines. For a
     * column anchor it replaces the selected text exactly.
     */
    readonly text: string;
    readonly state: DiffSuggestionState;
}

/** `pending` is a draft the app has not posted yet; `streaming` an agent still writing. Absent means sent. */
export type DiffMessageStatus = 'sent' | 'pending' | 'streaming';

/** One message of a thread's conversation. */
export interface DiffMessage {
    readonly id: string;
    readonly author: DiffAuthor;
    /** Markdown. */
    readonly body: string;
    /** ISO 8601. */
    readonly createdAt: string;
    /** The id of the message this one answers. */
    readonly replyTo?: string;
    /** Ids of the authors mentioned with `@`. */
    readonly mentions?: readonly string[];
    readonly suggestion?: DiffSuggestion;
    readonly status?: DiffMessageStatus;
    /** The app's own data, carried untouched. */
    readonly meta?: Readonly<Record<string, unknown>>;
}

/** A conversation about one anchored range. */
export interface DiffThread {
    readonly id: string;
    readonly anchor: DiffAnchor;
    readonly severity?: DiffSeverity;
    readonly state: DiffThreadState;
    /** The anchored code changed since the thread was written. Independent of `state`. */
    readonly outdated?: boolean;
    readonly messages: readonly DiffMessage[];
}

/** The texts threads are anchored against. A side left out leaves its threads untouched. */
export interface DiffReviewTexts {
    readonly oldText?: string;
    readonly newText?: string;
}

/**
 * A text's lines with a lookup from line text to every 1-based line holding
 * it. Build it once with {@link indexText} and anchor every thread against it.
 */
export interface DiffTextIndex {
    readonly lines: readonly string[];
    readonly positions: ReadonlyMap<string, readonly number[]>;
}

const LINE_BREAK = /\r\n|\r|\n/;

/** Index a text for {@link anchorThread}. Linear in its length. */
export function indexText(text: string): DiffTextIndex {
    const lines = splitLines(text);
    const positions = new Map<string, number[]>();
    lines.forEach((line, i) => {
        const list = positions.get(line);
        if (list) list.push(i + 1);
        else positions.set(line, [i + 1]);
    });
    return { lines, positions };
}

/** The lines an anchor was written against. `text` uses `\n`, but any break spelling reads the same. */
function anchorLines(anchor: DiffAnchor): string[] {
    return anchor.text.split(LINE_BREAK);
}

/** Whether `index` holds `lines` starting at the 1-based `start`. Out of range reads `undefined`, never a line. */
function holdsAt(index: DiffTextIndex, lines: readonly string[], start: number): boolean {
    return lines.every((line, i) => index.lines[start - 1 + i] === line);
}

/**
 * The 1-based starts where `lines` occur in `index`, at most two (enough to
 * tell one from many). Candidates come from the anchor's rarest line, so a
 * thread on a line of `}` costs no more than its rarest neighbour.
 */
function exactMatches(index: DiffTextIndex, lines: readonly string[]): number[] {
    let pivot = 0;
    let candidates: readonly number[] = [];
    for (let i = 0; i < lines.length; i++) {
        const at = index.positions.get(lines[i]) ?? [];
        if (at.length === 0) return [];
        if (i === 0 || at.length < candidates.length) {
            pivot = i;
            candidates = at;
        }
    }
    const starts: number[] = [];
    for (const line of candidates) {
        const start = line - pivot;
        if (holdsAt(index, lines, start)) starts.push(start);
        if (starts.length > 1) break;
    }
    return starts;
}

/**
 * Re-anchor one thread against the current text of its side:
 *
 * - its lines still read the same where it points → returned as it is;
 * - they read the same at exactly one other place (lines were inserted above,
 *   or the block moved) → it follows them, columns kept;
 * - otherwise (the text was edited, deleted, or now occurs at several places,
 *   or the anchor's range does not span as many lines as its text) → marked `outdated`, still pointing where it was written. Never a fuzzy
 *   guess: two exact copies are as unknown as none.
 *
 * Pass `before`, the text the thread was anchored against, whenever you have
 * it (Accept's patch, an app's own edit): the thread then follows its own
 * lines through a diff of the two texts, as a host does, instead of looking
 * for their text. Lines the diff keeps move with it; lines it rewrote leave
 * the thread `outdated` unless the change wrote them anew at exactly one place
 * (the block moved). A copy that was already elsewhere (a second
 * `return null;`, a class with the same method) is never taken for its lines.
 * A thread whose text `before` does not hold where it points, or a change too
 * large for the diff to finish (`computeTextDiff`'s cost cap), is anchored as
 * without it.
 *
 * `state` is never touched: an open thread stays open, a resolved one stays
 * resolved. A thread already outdated is returned as it is, since its anchor
 * describes a text that is gone. The thread object is returned unchanged
 * (same reference) when nothing changed, so signal consumers see no update.
 *
 * Pass a {@link DiffTextIndex} when anchoring many threads: a string is
 * indexed on every call. {@link anchorThreads} does that for you, and diffs
 * `before` once per side, where this diffs it on every call.
 */
export function anchorThread(thread: DiffThread, current: string | DiffTextIndex, before?: string): DiffThread {
    const index = typeof current === 'string' ? indexText(current) : current;
    return anchorAgainst(thread, index, before === undefined ? undefined : revisionOf(before, index));
}

/** How the lines of the text before map into the current one: an exact diff of the two. */
interface Revision {
    readonly before: DiffTextIndex;
    /** A line before → its line now, for every line the diff keeps. */
    readonly kept: ReadonlyMap<number, number>;
    /** The lines now that the diff adds or rewrites. */
    readonly written: ReadonlySet<number>;
}

function revisionOf(before: string, current: DiffTextIndex): Revision | undefined {
    const kept = new Map<number, number>();
    const written = new Set<number>();
    // The index's lines joined with a break after each: splitLines reads back the same lines.
    const currentText = current.lines.map((line) => `${line}\n`).join('');
    const diff = computeTextDiff(before, currentText, { wordDiff: false });
    // Past the cost cap the middle is one block replacement: it says nothing of where lines went.
    if (diff.degraded) return undefined;
    for (const row of diff.rows) {
        if (row.newNo === undefined) continue;
        if (row.kind === 'equal' && row.oldNo !== undefined) kept.set(row.oldNo, row.newNo);
        else written.add(row.newNo);
    }
    return { before: indexText(before), kept, written };
}

function anchorAgainst(thread: DiffThread, index: DiffTextIndex, revision: Revision | undefined): DiffThread {
    if (thread.outdated) return thread;
    const { anchor } = thread;
    const lines = anchorLines(anchor);
    // A range that does not span its own text cannot be trusted anywhere: applySuggestion refuses it too.
    if (lines.length !== anchor.endLine - anchor.startLine + 1) return { ...thread, outdated: true };
    if (revision && holdsAt(revision.before, lines, anchor.startLine)) return followed(thread, lines, index, revision);
    if (holdsAt(index, lines, anchor.startLine)) return thread;
    const starts = exactMatches(index, lines);
    return starts.length === 1 ? movedTo(thread, starts[0]) : { ...thread, outdated: true };
}

/** A thread whose lines `revision.before` holds: where the diff keeps them, or their one new copy. */
function followed(thread: DiffThread, lines: readonly string[], index: DiffTextIndex, revision: Revision): DiffThread {
    const { startLine } = thread.anchor;
    const start = revision.kept.get(startLine);
    if (start !== undefined && lines.every((...[, i]) => revision.kept.get(startLine + i) === start + i)) return movedTo(thread, start);
    const starts = exactMatches(index, lines);
    const rewritten = starts.length === 1 && lines.every((...[, i]) => revision.written.has(starts[0] + i));
    return rewritten ? movedTo(thread, starts[0]) : { ...thread, outdated: true };
}

/** The thread starting at `startLine`, itself when it already does. */
function movedTo(thread: DiffThread, startLine: number): DiffThread {
    const { anchor } = thread;
    if (startLine === anchor.startLine) return thread;
    return { ...thread, anchor: { ...anchor, startLine, endLine: startLine + anchor.endLine - anchor.startLine } };
}

/**
 * Re-anchor every thread (see {@link anchorThread}), indexing each side's text
 * once. Threads on a side whose text is not given are returned untouched. The
 * array keeps its order; unchanged threads keep their identity. `before`
 * holds the texts the threads were anchored against: pass them whenever you
 * have them, as after Accept, so each thread follows its own lines through
 * the change rather than any copy of their text.
 */
export function anchorThreads(threads: readonly DiffThread[], texts: DiffReviewTexts, before: DiffReviewTexts = {}): DiffThread[] {
    type Side = { readonly index: DiffTextIndex; readonly revision: Revision | undefined } | undefined;
    const indexes = new Map<DiffAnchorSide, Side>();
    const sideOf = (side: DiffAnchorSide): Side => {
        if (!indexes.has(side)) {
            const text = side === 'old' ? texts.oldText : texts.newText;
            const was = side === 'old' ? before.oldText : before.newText;
            const index = text === undefined ? undefined : indexText(text);
            indexes.set(side, index && { index, revision: was === undefined ? undefined : revisionOf(was, index) });
        }
        return indexes.get(side);
    };
    return threads.map((thread) => {
        const side = sideOf(thread.anchor.side);
        return side ? anchorAgainst(thread, side.index, side.revision) : thread;
    });
}

/**
 * The message holding the thread's actionable suggestion, if any. A later
 * suggestion revises the earlier ones, so only the newest counts, and only
 * while it is open: once it is accepted or declined, the older suggestions it
 * replaced do not come back. Drafts (`pending`) and messages still
 * `streaming` are not suggestions yet.
 */
export function activeSuggestion(thread: DiffThread): DiffMessage | undefined {
    for (let i = thread.messages.length - 1; i >= 0; i--) {
        const message = thread.messages[i];
        const delivered = message.status === undefined || message.status === 'sent';
        if (message.suggestion && delivered) return message.suggestion.state === 'open' ? message : undefined;
    }
    return undefined;
}

/** One line of a text: its content is `[start, end)`, its line break `[end, next)`. */
interface LineSpan {
    readonly start: number;
    readonly end: number;
    readonly next: number;
}

/** Where each line of `text` sits, numbered as {@link indexText} numbers them. */
function lineSpans(text: string): LineSpan[] {
    const spans: LineSpan[] = [];
    const breaks = new RegExp(LINE_BREAK.source, 'g');
    let start = text.startsWith('\uFEFF') ? 1 : 0;
    breaks.lastIndex = start;
    for (let found = breaks.exec(text); found; found = breaks.exec(text)) {
        spans.push({ start, end: found.index, next: breaks.lastIndex });
        start = breaks.lastIndex;
    }
    if (start < text.length) spans.push({ start, end: text.length, next: text.length });
    return spans;
}

/** The anchor's lines as they read in `text`, or `undefined` when they do not read as written. */
function anchoredSpans(text: string, spans: readonly LineSpan[], anchor: DiffAnchor): LineSpan[] | undefined {
    const lines = anchorLines(anchor);
    // slice() would count a negative line from the end of the file.
    if (!Number.isInteger(anchor.startLine) || anchor.startLine < 1) return undefined;
    if (anchor.endLine - anchor.startLine + 1 !== lines.length) return undefined;
    const range = spans.slice(anchor.startLine - 1, anchor.endLine);
    const holds =
        range.length === lines.length && range.every((span, i) => text.slice(span.start, span.end) === lines[i]);
    return holds ? range : undefined;
}

/** The line break the patch writes: the anchored lines' own, else the file's first, else `\n`. */
function lineBreakAt(text: string, from: number): string {
    return LINE_BREAK.exec(text.slice(from))?.[0] ?? LINE_BREAK.exec(text)?.[0] ?? '\n';
}

/** An absent column, or a whole UTF-16 offset. */
const isColumn = (column: number | undefined): boolean => column === undefined || (Number.isInteger(column) && column >= 0);

/** Replace the selected text (a column anchor) with `replacement`, its breaks spelled as the file's. */
function replaceSelection(text: string, range: readonly LineSpan[], anchor: DiffAnchor, replacement: string): string | undefined {
    if (!isColumn(anchor.startColumn) || !isColumn(anchor.endColumn)) return undefined;
    const first = range[0];
    const last = range.at(-1) ?? first;
    const from = first.start + (anchor.startColumn ?? 0);
    const to = anchor.endColumn === undefined ? last.end : last.start + anchor.endColumn;
    if (from > first.end || to > last.end || from > to) return undefined;
    const patch = replacement.replaceAll(new RegExp(LINE_BREAK.source, 'g'), lineBreakAt(text, first.start));
    return text.slice(0, from) + patch + text.slice(to);
}

/** Replace the anchored lines with the replacement's lines; no lines deletes them with their break. */
function replaceLines(text: string, spans: readonly LineSpan[], range: readonly LineSpan[], replacement: string): string {
    const first = range[0];
    const last = range.at(-1) ?? first;
    const lines = splitLines(replacement);
    if (lines.length > 0) {
        return text.slice(0, first.start) + lines.join(lineBreakAt(text, first.start)) + text.slice(last.end);
    }
    if (last.next > last.end) return text.slice(0, first.start) + text.slice(last.next);
    // The last line of a file without a final break: the break before it goes instead.
    const before = spans[spans.indexOf(first) - 1];
    return text.slice(0, before ? before.end : first.start) + text.slice(last.end);
}

/**
 * `text` with the thread's actionable suggestion ({@link activeSuggestion})
 * applied, for Accept to hand the app (D4).
 *
 * A line anchor has its lines replaced by the suggestion's lines; a column
 * anchor has only the selected text replaced. Everything outside the anchor is
 * kept byte for byte: the file's line breaks (the suggestion's own are written
 * the file's way), its final newline or the lack of one, a byte-order mark.
 *
 * `undefined` when there is nothing safe to apply: no open suggestion, an
 * outdated thread, an anchor on the old side, columns that are not whole
 * offsets inside their lines, or anchored lines that no longer read as written (re-anchor with {@link anchorThread} first: an applied
 * suggestion shifts the threads below it).
 */
export function applySuggestion(text: string, thread: DiffThread): string | undefined {
    const suggestion = activeSuggestion(thread)?.suggestion;
    const { anchor } = thread;
    if (!suggestion || thread.outdated || anchor.side !== 'new') return undefined;
    const spans = lineSpans(text);
    const range = anchoredSpans(text, spans, anchor);
    if (!range) return undefined;
    const selection = anchor.startColumn !== undefined || anchor.endColumn !== undefined;
    return selection
        ? replaceSelection(text, range, anchor, suggestion.text)
        : replaceLines(text, spans, range, suggestion.text);
}

/**
 * The thread's agents, each once, in the order they joined the conversation:
 * by writing a message, or by being mentioned in one (`mentions`, resolved
 * against `known`, the agents the app offers). A mentioned id that is not a
 * known agent (a person, or an agent the app no longer offers) is left out.
 */
export function threadAgents(thread: DiffThread, known: readonly DiffAuthor[] = []): DiffAuthor[] {
    const agents = new Map<string, DiffAuthor>();
    const byId = new Map(known.map((author) => [author.id, author]));
    for (const message of thread.messages) {
        if (message.author.kind === 'agent' && !agents.has(message.author.id)) {
            agents.set(message.author.id, message.author);
        }
        for (const id of message.mentions ?? []) {
            const mentioned = byId.get(id);
            if (mentioned?.kind === 'agent' && !agents.has(id)) agents.set(id, mentioned);
        }
    }
    return [...agents.values()];
}

/** A line opening a fenced code block: its fence. A backtick fence's info string holds no backtick (that is inline code). */
const FENCE_OPEN = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
/** A line that can close a fenced code block: a bare fence. */
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
/** A quote's marker, with the one space it may take. */
const QUOTE_MARKER = /^ {0,3}> ?/;
/** A list item's marker (a bullet or an ordinal), then the spaces before its content, or the line's end. */
const LIST_MARKER = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))(?:([ \t]+)|$)/;
/** A list item that may interrupt paragraph text: a bullet or the ordinal 1, with content (CommonMark 5.2). */
const INTERRUPTING_ITEM = /^ {0,3}(?:[-*+]|1[.)])[ \t]+\S/;
/** An ATX heading, or a thematic break: a line that is a block of its own, never paragraph text. */
const OWN_BLOCK = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;
/** A setext heading's underline, which ends the paragraph text above it. */
const SETEXT = /^ {0,3}(?:=+|-+)[ \t]*$/;
/** The columns from which an indented line is code, not text. */
const CODE_INDENT = 4;

/** What {@link proseOf} keeps. */
export interface DiffProseOptions {
    /**
     * Keep quoted text, read by the same rules, as a host does when it notifies whoever a quote
     * names. Without it a quote is blanked: an agent a reply quotes is not asked again.
     */
    readonly quotes?: boolean;
}

/**
 * What a markdown `body` says in its own words, at the same offsets: fenced and indented code,
 * code spans and (unless `options.quotes`) quotes are blanked to spaces, read by CommonMark's
 * block structure, quotes and list items included. An `@name` there shows text rather than calls
 * anyone, so the viewer's agent mentions and every format's `parseMentions` read mentions from this.
 */
export function proseOf(body: string, options: DiffProseOptions = {}): string {
    // A CR becomes a space, not nothing, so a CRLF body keeps its offsets and its fences still close.
    return new ProseReader(body.replaceAll('\r', ' ').split('\n'), options.quotes === true).read();
}

/** A block holding others: a quote, or a list item whose content starts at `column`. */
interface Container {
    readonly quote: boolean;
    readonly column: number;
}

/** Where a line's part of paragraph text starts. */
interface Piece {
    readonly line: number;
    readonly from: number;
}

/**
 * Reads markdown lines one by one as CommonMark's block parser does: each line first continues
 * the open quotes and list items, or continues paragraph text lazily, then may open new ones,
 * and what is left is a leaf block's line.
 */
class ProseReader {
    private readonly out: string[];
    private readonly containers: Container[] = [];
    private leaf: 'paragraph' | 'fence' | 'code' | null = null;
    private fence = '';
    private paragraph: Piece[] = [];

    constructor(private readonly lines: readonly string[], private readonly keepQuotes: boolean) {
        this.out = [...lines];
    }

    read(): string {
        this.lines.forEach((line, index) => this.readLine(line, index));
        this.closeLeaf();
        return this.out.join('\n');
    }

    private readLine(line: string, index: number): void {
        const { matched, from } = this.continued(line);
        if (matched < this.containers.length) {
            const rest = line.slice(from);
            if (this.leaf === 'paragraph' && rest.trim() !== '' && !startsBlock(rest, LIST_MARKER)) {
                this.paragraph.push({ line: index, from });
                this.blankIfQuoted(index);
                return;
            }
            this.closeLeaf();
            this.containers.splice(matched);
        }
        if (this.leaf === 'fence') {
            this.fenceLine(line.slice(from), index);
            return;
        }
        const start = this.opened(line, from);
        this.leafLine(line, start, index);
        this.blankIfQuoted(index);
    }

    /** How many open containers `line` continues, and where its text after their markers starts. */
    private continued(line: string): { matched: number; from: number } {
        let from = 0;
        let matched = 0;
        for (const container of this.containers) {
            const rest = line.slice(from);
            const step = container.quote ? QUOTE_MARKER.exec(rest)?.[0].length : itemIndent(rest, container.column);
            if (step === undefined) break;
            from += step;
            matched++;
        }
        return { matched, from };
    }

    /** Opens the quotes and list items that start at `from`; returns where the leaf text starts. */
    private opened(line: string, from: number): number {
        const rest = line.slice(from);
        if (indentOf(rest) >= CODE_INDENT) return from;
        const quote = QUOTE_MARKER.exec(rest)?.[0];
        if (quote !== undefined) return this.open({ quote: true, column: 0 }, line, from + quote.length);
        const marker = OWN_BLOCK.test(rest) ? null : LIST_MARKER.exec(rest);
        // A list item interrupts paragraph text only as a bullet or the ordinal 1, with content.
        if (!marker || (this.leaf === 'paragraph' && !INTERRUPTING_ITEM.test(rest))) return from;
        const cut = contentStart(rest, marker);
        return this.open({ quote: false, column: columnsOf(rest.slice(0, cut)) }, line, from + cut);
    }

    private open(container: Container, line: string, from: number): number {
        this.closeLeaf();
        this.containers.push(container);
        return this.opened(line, from);
    }

    /** The rest of `line` from `start`: a blank line, indented code, a fence, an underline, a heading or break, or paragraph text. */
    private leafLine(line: string, start: number, index: number): void {
        const rest = line.slice(start);
        if (rest.trim() === '') {
            // A blank line ends paragraph text; indented code runs on over it.
            if (this.leaf !== 'code') this.closeLeaf();
            return;
        }
        if (indentOf(rest) >= CODE_INDENT && this.leaf !== 'paragraph') {
            this.leaf = 'code';
            this.blank(index);
            return;
        }
        const fence = FENCE_OPEN.exec(rest)?.[1];
        if (fence) {
            this.closeLeaf();
            this.leaf = 'fence';
            this.fence = fence;
            this.blank(index);
        } else if (this.leaf === 'paragraph' && SETEXT.test(rest)) {
            this.closeLeaf();
        } else if (OWN_BLOCK.test(rest)) {
            this.closeLeaf();
            this.out[index] = line.slice(0, start) + blankCodeSpans(rest);
        } else {
            if (this.leaf !== 'paragraph') this.closeLeaf();
            this.leaf = 'paragraph';
            this.paragraph.push({ line: index, from: start });
        }
    }

    private fenceLine(rest: string, index: number): void {
        this.blank(index);
        const close = FENCE_CLOSE.exec(rest)?.[1];
        if (close?.[0] === this.fence[0] && close.length >= this.fence.length) this.leaf = null;
    }

    /** Ends the open leaf block; paragraph text has its code spans blanked, which never cross it. */
    private closeLeaf(): void {
        if (this.leaf === 'paragraph') {
            const pieces = this.paragraph;
            const read = blankCodeSpans(pieces.map((piece) => this.out[piece.line].slice(piece.from)).join('\n')).split('\n');
            pieces.forEach((piece, at) => {
                this.out[piece.line] = this.out[piece.line].slice(0, piece.from) + read[at];
            });
            this.paragraph = [];
        }
        this.leaf = null;
    }

    private blankIfQuoted(index: number): void {
        if (!this.keepQuotes && this.containers.some((container) => container.quote)) this.blank(index);
    }

    private blank(index: number): void {
        this.out[index] = ' '.repeat(this.out[index].length);
    }
}

/** How much of `rest` is the indent of a list item's content at `column`; a blank line continues it too. Else undefined. */
function itemIndent(rest: string, column: number): number | undefined {
    if (rest.trim() === '') return 0;
    return indentOf(rest) >= column ? charsTo(rest, column) : undefined;
}

/**
 * Where a list item's content starts in its first line: after the marker and the spaces after
 * it, or one space past the marker when there is no content or it is indented as code.
 */
function contentStart(first: string, marker: RegExpExecArray): number {
    const after = marker[1].length + (marker[2] ?? '').length;
    if (first.slice(after).trim() === '' || columnsOf(first.slice(0, after)) - columnsOf(marker[1]) > CODE_INDENT) {
        return Math.min(marker[1].length + 1, first.length);
    }
    return after;
}

/** Whether `line`, not indented as code, starts a block: a fence, a quote, a heading or break, or an `item`. */
function startsBlock(line: string, item: RegExp): boolean {
    return indentOf(line) < CODE_INDENT && (FENCE_OPEN.test(line) || QUOTE_MARKER.test(line) || OWN_BLOCK.test(line) || item.test(line));
}

/** The columns `text` spans, a tab reaching the next multiple of 4. */
function columnsOf(text: string): number {
    let column = 0;
    for (const char of text) column = char === '\t' ? column + 4 - (column % 4) : column + 1;
    return column;
}

/** The columns of a line's leading spaces and tabs. */
function indentOf(line: string): number {
    return columnsOf(/^[ \t]*/.exec(line)?.[0] ?? '');
}

/** How many leading spaces and tabs of `line` reach `column`. */
function charsTo(line: string, column: number): number {
    let at = 0;
    while (columnsOf(line.slice(0, at)) < column && (line[at] === ' ' || line[at] === '\t')) at++;
    return at;
}

/** Blank each code span: a run of backticks up to the next run of the same length. */
function blankCodeSpans(text: string): string {
    let out = '';
    let at = 0;
    for (let open = text.indexOf('`'); open >= 0; open = text.indexOf('`', at)) {
        const run = runAt(text, open);
        const close = closingRun(text, open + run, run);
        if (close < 0) {
            out += text.slice(at, open + run);
            at = open + run;
        } else {
            // A span may run over lines of its paragraph; their breaks stay, so every line keeps its place.
            out += text.slice(at, open) + text.slice(open, close + run).replace(/[^\n]/g, ' ');
            at = close + run;
        }
    }
    return out + text.slice(at);
}

/** How many backticks run from `from`. */
function runAt(text: string, from: number): number {
    let end = from;
    while (text[end] === '`') end++;
    return end - from;
}

/** Where the next run of exactly `run` backticks from `from` starts, or -1. */
function closingRun(text: string, from: number, run: number): number {
    let at = text.indexOf('`', from);
    while (at >= 0) {
        const length = runAt(text, at);
        if (length === run) return at;
        at = text.indexOf('`', at + length);
    }
    return -1;
}
