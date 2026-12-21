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

/** `severity` when it is one of {@link DIFF_SEVERITIES}; one an app's data names otherwise (`critical`) is none. */
export function knownSeverity(severity: DiffSeverity | undefined): DiffSeverity | undefined {
    return severity !== undefined && DIFF_SEVERITIES.includes(severity) ? severity : undefined;
}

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

/**
 * The anchored lines as they read with `replacement` in place of the selection: the text before
 * it on the first line and after it on the last stay. A whole-line anchor is `replacement` itself.
 */
export function selectionReplaced(anchor: DiffAnchor, replacement: string): string {
    if (anchor.startColumn === undefined && anchor.endColumn === undefined) return replacement;
    const lines = anchor.text.split(/\r\n|\r|\n/);
    return lines[0].slice(0, anchor.startColumn ?? 0) + replacement + (lines.at(-1) ?? '').slice(anchor.endColumn ?? Infinity);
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

/*
 * The block patterns below read a line's text after its indent, which the reader measures in
 * columns (a tab reaching the next multiple of 4), so a pattern never counts spaces itself.
 */
/** Text opening a fenced code block: its fence. A backtick fence's info string holds no backtick (that is inline code). */
const FENCE_OPEN = /^(`{3,}(?=[^`]*$)|~{3,})/;
/** Text that can close a fenced code block: a bare fence. */
const FENCE_CLOSE = /^(`{3,}|~{3,})[ \t]*$/;
/** A list item's marker: a bullet or an ordinal, then a space, a tab or the line's end. */
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)/;
/** A list item that may interrupt paragraph text: a bullet or the ordinal 1, with content (CommonMark 5.2). */
const INTERRUPTING_ITEM = /^(?:[-*+]|1[.)])[ \t]+\S/;
/** An ATX heading, or a thematic break: a line that is a block of its own, never paragraph text. */
const OWN_BLOCK = /^(?:#{1,6}(?:[ \t]|$)|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;
/** A setext heading's underline, which ends the paragraph text above it. */
const SETEXT = /^(?:=+|-+)[ \t]*$/;
/** An HTML block (CommonMark 4.6): what opens it, and how it ends. */
interface HtmlBlock {
    readonly opens: RegExp;
    /**
     * The end of a block whose content renders nothing (a raw text element, a comment, a
     * processing instruction, a declaration, CDATA): its lines are blanked up to it. Without one,
     * a blank line ends the block and its lines render as raw HTML, read as text.
     */
    readonly ends?: RegExp;
    /** What writes the end, from the opening's match. */
    readonly closing?: (open: RegExpExecArray) => string;
    /** Whether it may interrupt paragraph text (kind 7, a lone tag, may not). */
    readonly interrupts: boolean;
}
/** The tag names that open an HTML block of kind 6. */
const BLOCK_TAGS = 'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';
/** The seven kinds of HTML block, in CommonMark's order. The line holding the end is the block's last; the rest of it is raw HTML. */
const HTML_BLOCKS: readonly HtmlBlock[] = [
    { opens: /^<(pre|script|style|textarea)(?:[ \t>]|$)/i, ends: /<\/(?:pre|script|style|textarea)>/i, closing: (open) => `</${open[1].toLowerCase()}>`, interrupts: true },
    { opens: /^<!--/, ends: /-->/, closing: () => '-->', interrupts: true },
    { opens: /^<\?/, ends: /\?>/, closing: () => '?>', interrupts: true },
    { opens: /^<![A-Za-z]/, ends: />/, closing: () => '>', interrupts: true },
    { opens: /^<!\[CDATA\[/, ends: /\]\]>/, closing: () => ']]>', interrupts: true },
    { opens: new RegExp(String.raw`^</?(?:${BLOCK_TAGS})(?:[ \t>]|/>|$)`, 'i'), interrupts: true },
    { opens: /^<\/?[A-Za-z][A-Za-z\d-]*(?:[ \t][^<>]*)?\/?>[ \t]*$/, interrupts: false },
];
/** An HTML tag in raw HTML, which renders nothing. */
const HTML_TAG = /<\/?[A-Za-z][^<>]*>/g;
/**
 * A URL with a scheme, from where it starts: it names no one, so an `@` in its path or query is no
 * mention. Its end is the next space, `<`, `>`, backtick or table cell's `|`.
 */
const URL_AT = /[A-Za-z][A-Za-z\d+.-]{1,31}:\/\/[^\s<>`|]*/y;
/** The parts of an inline open or closing tag (CommonMark 6.6), read in turn by `tagEnd`. */
const TAG_NAME = /<\/?[A-Za-z][A-Za-z\d-]*/y;
const ATTRIBUTE_NAME = /\s+[A-Za-z_:][\w.:-]*/y;
const ATTRIBUTE_VALUE = /\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*")/y;
const OPEN_TAG_END = /\s*\/?>/y;
const CLOSING_TAG_END = /\s*>/y;
/** The columns from which an indented line is code, not text. */
const CODE_INDENT = 4;
/**
 * The most quotes and list items held one inside another, so a hostile body reads in linear
 * time: no review comment nests deeper, so a body that would is not read past that line.
 */
const MAX_NESTING = 100;

/**
 * What a markdown `body` says in its own words, at the same offsets: fenced and indented code,
 * code spans, HTML comments and raw HTML blocks, and quotes are blanked to spaces, read by
 * CommonMark's block structure, quotes and list items included. An `@name` there shows or quotes
 * text rather than calls anyone, so the viewer's agent mentions and every format's
 * `parseMentions` read mentions from this. Raw HTML is read by CommonMark's rules, not a
 * browser's: an HTML block runs to its end condition, so malformed HTML that a browser lets run
 * on (a comment its quote ends first, a `<!--` inside a `<pre>`) may hide text read here as prose.
 */
export function proseOf(body: string): string {
    return readProse(body).text;
}

/**
 * `markdown` with the fenced code or HTML block it leaves open at its end closed, so a block
 * appended after it is read as markdown. A fence closes on a line of its own, and only at the top
 * level: inside a quote or list item, the unindented text after it ends the fence. An HTML block
 * ends on the line holding its end, so `-->` or `</pre>` goes on the last line, inside any quote
 * or list item, since an unclosed comment would hide all that follows in the page.
 */
export function closeOpenBlock(markdown: string): string {
    let end = markdown.length;
    while (markdown[end - 1] === '\n' || markdown[end - 1] === '\r') end--;
    // Read without the trailing breaks: the blank line they make would end a quote, and with it the block, which the page still leaves open.
    const open = readProse(markdown.slice(0, end)).openBlock;
    if (open === undefined) return markdown;
    if (open.fence) {
        // A body cut at a line's end already ends the code's last line: one more break would add a line.
        const lineEnd = end < markdown.length ? '' : '\n';
        return `${markdown}${lineEnd}${open.closing}`;
    }
    return `${markdown.slice(0, end)} ${open.closing}`;
}

/** A fenced code block: its opening line, and its closing line or -1 when it runs to the end. */
export interface FencedBlock {
    readonly start: number;
    end: number;
}

/**
 * The fenced code blocks of `lines` outside any quote or list item, as CommonMark reads them: a
 * fence inside a container ends with it, and a fence's content is never read for others.
 */
export function topLevelFences(lines: readonly string[]): readonly FencedBlock[] {
    const reader = new ProseReader(lines);
    reader.read();
    return reader.fences;
}

function readProse(body: string): ProseReader {
    // Offsets hold: a lone CR is a line break too, and the CR of a CRLF a space, so its fences still close.
    const reader = new ProseReader(body.replaceAll(/\r(?!\n)/g, '\n').replaceAll('\r', ' ').split('\n'));
    reader.read();
    return reader;
}

/** A block holding others: a quote, or a list item whose content is indented `width` columns. */
interface Container {
    readonly quote: boolean;
    readonly width: number;
    /** Whether the item has content yet: one that begins with a blank line ends at a second (CommonMark 5.2). */
    filled: boolean;
}

/**
 * A place in a line: a character index, and the column reached. The column may lie inside a tab
 * at that index, which then still reaches the next multiple of 4 from it.
 */
interface At {
    readonly from: number;
    readonly column: number;
}

/** The text of a line after an `At` and its indent: where it starts, at which column, how many columns it is indented, and the text. */
interface Rest {
    readonly start: number;
    readonly column: number;
    readonly indent: number;
    readonly text: string;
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
    text = '';
    /** The fence or HTML block left open at the end, and what closes it; a fence only outside any container. */
    openBlock: { readonly fence: boolean; readonly closing: string } | undefined;
    private readonly out: string[];
    private readonly containers: Container[] = [];
    private leaf: 'paragraph' | 'fence' | 'html' | 'code' | null = null;
    /** The open fence's marker, or the open HTML block; and the text that closes either. */
    private end = '';
    private html: HtmlBlock | undefined;
    private closing = '';
    private paragraph: Piece[] = [];
    /** Whether a comment in an HTML block that a blank line ends is open past the line read last. */
    private rawComment = false;
    /** Every fenced code block outside any quote or list item, by its opening and closing line; `end` -1 when open at the end. */
    readonly fences: FencedBlock[] = [];
    /** The top-level fence open now, if any. */
    private topFence: FencedBlock | undefined;
    /** Set once a line would nest past the cap: the rest of the body is not read. */
    private hidden = false;

    constructor(private readonly lines: readonly string[]) {
        this.out = [...lines];
    }

    read(): void {
        this.lines.forEach((line, index) => this.readLine(line, index));
        const fence = this.leaf === 'fence' && this.containers.length === 0;
        // A comment left open in a block a blank line ends must be closed too.
        const closing = this.leaf === 'html' && this.rawComment ? '-->' : this.closing;
        const html = this.leaf === 'html' && closing !== '';
        this.openBlock = fence || html ? { fence, closing } : undefined;
        this.closeLeaf();
        this.text = this.out.join('\n');
    }

    private readLine(line: string, index: number): void {
        if (this.hidden) {
            this.blank(index);
            return;
        }
        const { matched, at } = this.continued(line);
        if (matched < this.containers.length) {
            if (this.lazy(line, at)) {
                this.paragraph.push({ line: index, from: restOf(line, at).start });
                this.blankIfQuoted(index);
                return;
            }
            this.closeLeaf();
            this.containers.splice(matched);
        }
        if (this.leaf === 'fence' || this.leaf === 'html') {
            this.rawLine(line, restOf(line, at), index);
        } else {
            const inner = this.opened(line, at);
            if (this.hidden) {
                this.closeLeaf();
                this.blank(index);
            } else {
                this.leafLine(line, inner, index);
            }
        }
        this.blankIfQuoted(index);
    }

    /** How many open containers `line` continues, and where its text after their markers and indents starts. */
    private continued(line: string): { matched: number; at: At } {
        let at: At = { from: 0, column: 0 };
        let matched = 0;
        for (const container of this.containers) {
            const next = container.quote ? quoteIn(line, at) : itemIn(line, at, container);
            if (next === undefined) break;
            at = next;
            matched++;
        }
        return { matched, at };
    }

    /** Whether `line`, which leaves some containers open, continues their paragraph text lazily. */
    private lazy(line: string, at: At): boolean {
        if (this.leaf !== 'paragraph') return false;
        const rest = restOf(line, at);
        return rest.text !== '' && !(rest.indent < CODE_INDENT && (startsLeaf(rest.text) || rest.text.startsWith('>') || LIST_MARKER.test(rest.text)));
    }

    /** Opens the quotes and list items that start at `at`, one inside the other; returns where the leaf text starts. */
    private opened(line: string, at: At): At {
        let inner = at;
        let next = this.containerAt(line, inner);
        while (next !== undefined) {
            inner = next;
            next = this.containerAt(line, inner);
        }
        return inner;
    }

    /** Opens the quote or list item that starts at `at`, if one does; returns where its content starts. */
    private containerAt(line: string, at: At): At | undefined {
        const rest = restOf(line, at);
        if (rest.indent >= CODE_INDENT) return undefined;
        const quote = rest.text.startsWith('>');
        const marker = quote || OWN_BLOCK.test(rest.text) ? null : LIST_MARKER.exec(rest.text);
        // A list item interrupts paragraph text only as a bullet or the ordinal 1, with content.
        if (!quote && (!marker || (this.leaf === 'paragraph' && !INTERRUPTING_ITEM.test(rest.text)))) return undefined;
        if (this.containers.length >= MAX_NESTING) {
            this.hidden = true;
            return undefined;
        }
        if (quote) return this.open({ quote: true, width: 0, filled: true }, afterQuote(line, rest));
        const content = itemContent(line, rest, marker?.[0].length ?? 0);
        const filled = restOf(line, content).text !== '';
        return this.open({ quote: false, width: content.column - at.column, filled }, content);
    }

    private open(container: Container, content: At): At {
        this.closeLeaf();
        this.containers.push(container);
        return content;
    }

    /** The rest of `line` from `at`: a blank line, indented code, or a block of its own or paragraph text. */
    private leafLine(line: string, at: At, index: number): void {
        const rest = restOf(line, at);
        if (rest.text === '') {
            // A blank line ends paragraph text; indented code runs on over it.
            if (this.leaf !== 'code') this.closeLeaf();
        } else if (rest.indent < CODE_INDENT) {
            this.blockLine(line, rest, index);
        } else if (this.leaf === 'paragraph') {
            this.paragraph.push({ line: index, from: rest.start });
        } else {
            this.leaf = 'code';
            this.blank(index);
        }
    }

    /** Text indented less than code: a fence, an HTML block, an underline, a heading or break, or paragraph text. */
    private blockLine(line: string, rest: Rest, index: number): void {
        const fence = FENCE_OPEN.exec(rest.text)?.[1];
        const html = this.htmlAt(rest.text);
        if (fence) {
            this.closeLeaf();
            this.leaf = 'fence';
            this.end = fence;
            this.closing = fence;
            this.topFence = undefined;
            if (this.containers.length === 0) {
                this.topFence = { start: index, end: -1 };
                this.fences.push(this.topFence);
            }
            this.blank(index);
        } else if (html) {
            this.closeLeaf();
            this.leaf = 'html';
            this.html = html.block;
            this.closing = html.block.closing?.(html.open) ?? '';
            // The end may be on the opening line: `<!-->` is a whole comment.
            this.rawLine(line, rest, index);
        } else if (this.leaf === 'paragraph' && SETEXT.test(rest.text)) {
            this.closeLeaf();
        } else if (OWN_BLOCK.test(rest.text)) {
            this.closeLeaf();
            this.out[index] = line.slice(0, rest.start) + blankInline(rest.text);
        } else {
            if (this.leaf !== 'paragraph') this.closeLeaf();
            this.leaf = 'paragraph';
            this.paragraph.push({ line: index, from: rest.start });
        }
    }

    /** A line inside a fence or an HTML block: blanked up to the block's end, if it ends here; text after an HTML block's end renders. */
    private rawLine(line: string, rest: Rest, index: number): void {
        if (this.leaf === 'fence') {
            this.blank(index);
            const close = rest.indent < CODE_INDENT ? FENCE_CLOSE.exec(rest.text)?.[1] : undefined;
            if (close?.[0] === this.end[0] && close.length >= this.end.length) {
                this.leaf = null;
                if (this.topFence) this.topFence.end = index;
            }
            return;
        }
        const ends = this.html?.ends;
        if (ends === undefined) {
            // A blank line ends the block; until then its lines are raw HTML, whose text renders.
            if (rest.text === '') {
                this.leaf = null;
                this.rawComment = false;
                return;
            }
            const raw = this.rawComment ? rawHtmlInComment(rest.text) : rawHtml(rest.text);
            this.out[index] = line.slice(0, rest.start) + raw.text;
            this.rawComment = raw.open;
            return;
        }
        const found = ends.exec(rest.text);
        if (found === null) {
            this.blank(index);
            return;
        }
        const after = rest.start + found.index + found[0].length;
        // The rest of the line is raw HTML too: no code spans there, but a comment still renders nothing.
        this.out[index] = ' '.repeat(after) + rawHtml(line.slice(after)).text;
        this.leaf = null;
    }

    /** The HTML block `text` opens, if any; a lone tag does not interrupt paragraph text. */
    private htmlAt(text: string): { block: HtmlBlock; open: RegExpExecArray } | undefined {
        for (const block of HTML_BLOCKS) {
            const open = block.opens.exec(text);
            if (open && (block.interrupts || this.leaf !== 'paragraph')) return { block, open };
        }
        return undefined;
    }

    /** Ends the open leaf block; paragraph text has its code spans and HTML comments blanked, which never cross it. */
    private closeLeaf(): void {
        if (this.leaf === 'paragraph') {
            const pieces = this.paragraph;
            const read = blankInline(pieces.map((piece) => this.out[piece.line].slice(piece.from)).join('\n')).split('\n');
            pieces.forEach((piece, at) => {
                this.out[piece.line] = this.out[piece.line].slice(0, piece.from) + read[at];
            });
            this.paragraph = [];
        }
        this.leaf = null;
    }

    private blankIfQuoted(index: number): void {
        if (this.containers.some((container) => container.quote)) this.blank(index);
    }

    private blank(index: number): void {
        this.out[index] = ' '.repeat(this.out[index].length);
    }
}

/** Whether text, not indented as code, opens a leaf block that interrupts paragraph text: a fence, an HTML block, a heading or a break. */
function startsLeaf(text: string): boolean {
    return FENCE_OPEN.test(text) || OWN_BLOCK.test(text) || HTML_BLOCKS.some(({ opens, interrupts }) => interrupts && opens.test(text));
}

/** Where `line` continues a quote from `at`, if it does: after its `>` and one column of the space or tab after it. */
function quoteIn(line: string, at: At): At | undefined {
    const rest = restOf(line, at);
    return rest.indent < CODE_INDENT && rest.text.startsWith('>') ? afterQuote(line, rest) : undefined;
}

/** After the quote marker that starts `rest`: past `>` and one column of the space or tab after it. */
function afterQuote(line: string, rest: Rest): At {
    const at = { from: rest.start + 1, column: rest.column + 1 };
    return line[at.from] === ' ' || line[at.from] === '\t' ? advance(line, at, 1) : at;
}

/**
 * Where `item`'s content continues on `line`, if it does: a line indented to it, or a blank
 * line, unless the item is still empty, which a blank line ends (CommonMark 5.2).
 */
function itemIn(line: string, at: At, item: Container): At | undefined {
    const rest = restOf(line, at);
    if (rest.text === '') return item.filled ? at : undefined;
    if (rest.indent < item.width) return undefined;
    item.filled = true;
    return advance(line, at, item.width);
}

/**
 * Where a list item's content starts, its marker `length` long starting `rest`: at its first
 * text, or one column past the marker when there is none or it is indented as code (CommonMark 5.2).
 */
function itemContent(line: string, rest: Rest, length: number): At {
    const marker: At = { from: rest.start + length, column: rest.column + length };
    const content = restOf(line, marker);
    if (content.text === '' || content.indent > CODE_INDENT) return advance(line, marker, 1);
    return { from: content.start, column: content.column };
}

/** The text of `line` after `at` and the spaces and tabs that indent it. */
function restOf(line: string, at: At): Rest {
    let start = at.from;
    let column = at.column;
    while (line[start] === ' ' || line[start] === '\t') column = columnAfter(line[start++], column);
    return { start, column, indent: column - at.column, text: line.slice(start) };
}

/** `at` moved `columns` columns on through spaces and tabs; a tab it ends inside stays ahead, partly behind the column. */
function advance(line: string, at: At, columns: number): At {
    const column = at.column + columns;
    let from = at.from;
    let reached = at.column;
    while ((line[from] === ' ' || line[from] === '\t') && columnAfter(line[from], reached) <= column) reached = columnAfter(line[from++], reached);
    return { from, column };
}

/** The column after `char` that starts at `column`: a tab reaches the next multiple of 4. */
function columnAfter(char: string, column: number): number {
    return char === '\t' ? column + 4 - (column % 4) : column + 1;
}

/**
 * Code spans, HTML comments and tags, and URLs blanked, read left to right so whichever opens first holds
 * (a backtick in a comment is no span), and a backslash-escaped backtick or `<` opens neither.
 * Line breaks inside stay, so every line keeps its place.
 */
function blankInline(text: string): string {
    return new InlineScan(text).read();
}

/** A line of raw HTML that a comment from an earlier line of its block opens inside, as {@link rawHtml} reads it. */
function rawHtmlInComment(text: string): { text: string; open: boolean } {
    const close = text.indexOf('-->');
    if (close < 0) return { text: ' '.repeat(text.length), open: true };
    return rawHtml(text, close + 3);
}

/**
 * A line of raw HTML as the text it renders, read from `from` (blanked before it): its tags and
 * comments blanked. `open` when a comment is open at the line's end.
 */
function rawHtml(text: string, from = 0): { text: string; open: boolean } {
    let kept = from;
    const scan = new InlineScan(text);
    let out = ' '.repeat(kept);
    for (let open = text.indexOf('<!--', kept); open >= 0; open = text.indexOf('<!--', kept)) {
        const end = scan.commentEnd(open);
        if (end < 0) return { text: out + blankTags(text.slice(kept, open)) + blankedRange(text, open, text.length), open: true };
        out += blankTags(text.slice(kept, open)) + blankedRange(text, open, end);
        kept = end;
    }
    return { text: out + blankTags(text.slice(kept)), open: false };
}

/**
 * Where an inline open or closing tag starting at `at` ends, or -1 when none starts there. Each
 * part is taken whole: giving one back could never leave a `>` next, so no backtracking is lost.
 */
function tagEnd(text: string, at: number): number {
    let end = stickyEnd(TAG_NAME, text, at);
    if (end < 0) return -1;
    if (text[at + 1] === '/') return stickyEnd(CLOSING_TAG_END, text, end);
    for (let name = stickyEnd(ATTRIBUTE_NAME, text, end); name >= 0; name = stickyEnd(ATTRIBUTE_NAME, text, end)) {
        end = Math.max(name, stickyEnd(ATTRIBUTE_VALUE, text, name));
    }
    return stickyEnd(OPEN_TAG_END, text, end);
}

/** Where a match of the sticky `pattern` at `at` ends, or -1. */
function stickyEnd(pattern: RegExp, text: string, at: number): number {
    pattern.lastIndex = at;
    return pattern.test(text) ? pattern.lastIndex : -1;
}

/** `text` with its HTML tags blanked. */
function blankTags(text: string): string {
    return text.replace(HTML_TAG, (tag) => ' '.repeat(tag.length));
}

/**
 * One left-to-right pass over paragraph text. Each search for a closing backtick run or `-->`
 * resumes where the last one stopped, so the pass is linear in the text.
 */
class InlineScan {
    /** The start of every maximal backtick run, by its length, in order. */
    private readonly runs = new Map<number, number[]>();
    /** For each run length, how far its list has been passed. */
    private readonly passed = new Map<number, number>();
    /** Where the next `-->` is: unknown before the first search, -1 when there is none. */
    private close: number | undefined;

    constructor(private readonly text: string) {
        let at = text.indexOf('`');
        while (at >= 0) {
            const run = runAt(text, at);
            const starts = this.runs.get(run) ?? [];
            starts.push(at);
            this.runs.set(run, starts);
            at = text.indexOf('`', at + run);
        }
    }

    read(): string {
        const text = this.text;
        let out = '';
        let kept = 0;
        let at = 0;
        while (at < text.length) {
            const { to, code } = this.step(at);
            if (code) {
                out += text.slice(kept, at) + blankedRange(text, at, to);
                kept = to;
            }
            at = to;
        }
        return out + text.slice(kept);
    }

    /** Where the end of a comment opening at `open` is, or -1: `<!-->` and `<!--->` are whole comments (CommonMark 6.6). */
    commentEnd(open: number): number {
        if (this.text.startsWith('<!-->', open)) return open + 5;
        if (this.text.startsWith('<!--->', open)) return open + 6;
        if (this.close === undefined || (this.close >= 0 && this.close < open + 4)) this.close = this.text.indexOf('-->', open + 4);
        return this.close < 0 ? -1 : this.close + 3;
    }

    /** The text from `at` up to `to`: a code span or comment to blank, or text to keep. */
    private step(at: number): { to: number; code: boolean } {
        const char = this.text[at];
        if (char === '\\') return { to: at + 2, code: false };
        const url = this.urlAt(at);
        if (url > at) return { to: url, code: true };
        if (char === '`') {
            const run = runAt(this.text, at);
            const close = this.closingRun(at + run, run);
            return close < 0 ? { to: at + run, code: false } : { to: close + run, code: true };
        }
        if (this.text.startsWith('<!--', at)) {
            const end = this.commentEnd(at);
            return end < 0 ? { to: at + 4, code: false } : { to: end, code: true };
        }
        const tag = char === '<' ? tagEnd(this.text, at) : -1;
        if (tag >= 0) return { to: tag, code: true };
        return { to: at + 1, code: false };
    }

    /** Where a URL starting at `at` ends, at a word's start only; `at` when none starts there. */
    private urlAt(at: number): number {
        if (!/[A-Za-z]/.test(this.text[at]) || /[\w+.-]/.test(this.text[at - 1] ?? ' ')) return at;
        URL_AT.lastIndex = at;
        return at + (URL_AT.exec(this.text)?.[0].length ?? 0);
    }

    /** Where the next maximal run of exactly `run` backticks from `from` starts, or -1. Inside a span a backslash escapes nothing. */
    private closingRun(from: number, run: number): number {
        const starts = this.runs.get(run) ?? [];
        let next = this.passed.get(run) ?? 0;
        while (next < starts.length && starts[next] < from) next++;
        this.passed.set(run, next);
        return next < starts.length ? starts[next] : -1;
    }
}

/** `text` from `start` to `end` as spaces, its line breaks kept. */
function blankedRange(text: string, start: number, end: number): string {
    return text.slice(start, end).replace(/[^\n]/g, ' ');
}

/** How many backticks run from `from`. */
function runAt(text: string, from: number): number {
    let end = from;
    while (text[end] === '`') end++;
    return end - from;
}
