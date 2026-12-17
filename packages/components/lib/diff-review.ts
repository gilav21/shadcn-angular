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

import { splitLines } from './text-diff';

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
 * Pass `before`, the text the thread was last anchored against, whenever you
 * have it (Accept's patch, an app's own edit): one copy left elsewhere only
 * shows the lines moved if `before` held them once. A copy that was already
 * there (a second `return null;`, a class with the same method) is another
 * place's code, and the thread whose own lines changed reads as `outdated`.
 *
 * `state` is never touched: an open thread stays open, a resolved one stays
 * resolved. A thread already outdated is returned as it is, since its anchor
 * describes a text that is gone. The thread object is returned unchanged
 * (same reference) when nothing changed, so signal consumers see no update.
 *
 * Pass a {@link DiffTextIndex} when anchoring many threads: a string is
 * indexed on every call. {@link anchorThreads} does that for you.
 */
export function anchorThread(thread: DiffThread, current: string | DiffTextIndex, before?: string | DiffTextIndex): DiffThread {
    if (thread.outdated) return thread;
    const index = typeof current === 'string' ? indexText(current) : current;
    const { anchor } = thread;
    const lines = anchorLines(anchor);
    // A range that does not span its own text cannot be trusted anywhere: applySuggestion refuses it too.
    if (lines.length !== anchor.endLine - anchor.startLine + 1) return { ...thread, outdated: true };
    if (holdsAt(index, lines, anchor.startLine)) return thread;
    const starts = exactMatches(index, lines);
    if (starts.length !== 1 || !heldOnce(before, lines)) return { ...thread, outdated: true };
    const startLine = starts[0];
    return { ...thread, anchor: { ...anchor, startLine, endLine: startLine + lines.length - 1 } };
}

/** Whether `before` held `lines` exactly once; with no `before` there is nothing to tell a copy by. */
function heldOnce(before: string | DiffTextIndex | undefined, lines: readonly string[]): boolean {
    if (before === undefined) return true;
    return exactMatches(typeof before === 'string' ? indexText(before) : before, lines).length === 1;
}

/** Each side's text indexed once, on first use; a side whose text is not given has none. */
function sideIndexes(texts: DiffReviewTexts): (side: DiffAnchorSide) => DiffTextIndex | undefined {
    const indexes = new Map<DiffAnchorSide, DiffTextIndex>();
    return (side) => {
        const text = side === 'old' ? texts.oldText : texts.newText;
        if (text === undefined) return undefined;
        let index = indexes.get(side);
        if (!index) {
            index = indexText(text);
            indexes.set(side, index);
        }
        return index;
    };
}

/**
 * Re-anchor every thread (see {@link anchorThread}), indexing each side's text
 * once. Threads on a side whose text is not given are returned untouched. The
 * array keeps its order; unchanged threads keep their identity. `before`
 * holds the texts the threads were last anchored against: pass them whenever
 * you have them, as after Accept, so a thread whose own lines changed is not
 * moved onto a copy that was already elsewhere.
 */
export function anchorThreads(threads: readonly DiffThread[], texts: DiffReviewTexts, before: DiffReviewTexts = {}): DiffThread[] {
    const indexFor = sideIndexes(texts);
    const beforeFor = sideIndexes(before);
    return threads.map((thread) => {
        const index = indexFor(thread.anchor.side);
        return index ? anchorThread(thread, index, beforeFor(thread.anchor.side)) : thread;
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
