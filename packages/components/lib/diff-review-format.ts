/**
 * How reviews from a host (GitHub, GitLab, …) or an agent/linter format
 * (SARIF, rdjson) become `DiffThread`s, and back.
 *
 * There is no shared standard for review comments, so each source gets a
 * converter: a plain object implementing {@link DiffReviewFormat}. The
 * built-in converters are not special; an app's own format for a product the
 * library has never heard of is built the same way, from the shared helpers
 * here, and proves itself with {@link checkReviewFormat}.
 *
 * No registry, no DI: an app imports the format it needs and passes
 * `format.read(json, { path }).threads` to the viewer's `[threads]`.
 */

import {
    DIFF_SEVERITIES,
    type DiffAgentIdentity,
    type DiffAnchor,
    type DiffAnchorSide,
    type DiffAuthor,
    type DiffMessage,
    type DiffSeverity,
    type DiffThread,
} from './diff-review';
import { computeTextDiff, splitLines } from './text-diff';

/** What a converter knows besides the host's JSON: the file and, when the app has them, its two texts. */
export interface DiffReviewContext {
    /** The file the review is about, as the host spells its path. */
    readonly path: string;
    readonly oldText?: string;
    readonly newText?: string;
}

/** An input item a converter could not read, and why. */
export interface DiffReviewSkip {
    readonly item: unknown;
    readonly reason: string;
}

/** The result of {@link DiffReviewFormat.read}. Malformed items land in `skipped`, never in an exception. */
export interface DiffReviewRead {
    readonly threads: DiffThread[];
    readonly skipped: DiffReviewSkip[];
}

/**
 * A part of a thread {@link checkReviewFormat} compares after a round trip.
 * `anchor.columns` covers both columns; the `messages.*` fields cover every
 * message of the thread.
 */
export type DiffReviewField =
    | 'id'
    | 'anchor.side'
    | 'anchor.lines'
    | 'anchor.columns'
    | 'anchor.text'
    | 'severity'
    | 'state'
    | 'outdated'
    | 'messages.id'
    | 'messages.author'
    | 'messages.body'
    | 'messages.createdAt'
    | 'messages.replyTo'
    | 'messages.mentions'
    | 'messages.suggestion';

/** Every field {@link checkReviewFormat} compares, in the order it reports them. */
export const DIFF_REVIEW_FIELDS: readonly DiffReviewField[] = [
    'id',
    'anchor.side',
    'anchor.lines',
    'anchor.columns',
    'anchor.text',
    'severity',
    'state',
    'outdated',
    'messages.id',
    'messages.author',
    'messages.body',
    'messages.createdAt',
    'messages.replyTo',
    'messages.mentions',
    'messages.suggestion',
];

/** A field of a thread the host cannot hold, so `write` left it out. */
export interface DiffReviewDrop {
    readonly threadId: string;
    readonly field: DiffReviewField;
}

/** The result of {@link DiffReviewFormat.write}: the host's data, and what it could not carry. */
export interface DiffReviewWrite<T> {
    readonly data: T;
    readonly dropped: DiffReviewDrop[];
}

/**
 * A review format. `read` turns the host's data into threads; the optional
 * `write` turns threads back into it, listing in `dropped` every field the
 * host cannot hold (a column on GitHub, a severity on GitLab) — never
 * silently lost. The contract covers the fields in {@link DIFF_REVIEW_FIELDS};
 * an author's `avatarUrl` and a message's `status` and `meta` are the app's
 * presentation and data, which hosts are not expected to keep. Import-only
 * formats (SARIF, rdjson) leave `write` out. `read` answers any input without
 * throwing; ending it with {@link validRead} skips what the viewer could not render.
 */
export interface DiffReviewFormat<TIn, TOut = TIn> {
    /** A short stable name: `'github'`, `'acme-review'`. */
    readonly id: string;
    read(data: TIn, ctx: DiffReviewContext): DiffReviewRead;
    write?(threads: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<TOut>;
}

// ---------------------------------------------------------------------------
// Anchors
// ---------------------------------------------------------------------------

/**
 * Lines `startLine..endLine` (1-based, inclusive) of `text`, joined by `\n`:
 * the `anchor.text` a converter fills in from the context's texts. `undefined`
 * when there is no text or the range is not inside it.
 */
export function anchoredText(text: string | undefined, startLine: number, endLine: number): string | undefined {
    if (text === undefined || !Number.isInteger(startLine) || !Number.isInteger(endLine)) return undefined;
    const lines = splitLines(text);
    if (startLine < 1 || endLine < startLine || endLine > lines.length) return undefined;
    return lines.slice(startLine - 1, endLine).join('\n');
}

/** The lines both texts share: each side's line number mapped to the other side's. */
export interface DiffLinePairs {
    readonly old: ReadonlyMap<number, number>;
    readonly new: ReadonlyMap<number, number>;
}

/**
 * Refuse a context without both texts, for a host whose comments carry no
 * code: its `read` can anchor nothing without them, so a `write` could not
 * measure what it dropped, nor tell an unchanged line from a changed one.
 *
 * @throws RangeError naming the host when a text is missing.
 */
export function requireTexts(ctx: DiffReviewContext, host: string): void {
    if (ctx.oldText === undefined || ctx.newText === undefined) {
        throw new RangeError(`${host} needs the old and the new text of ${ctx.path} to write its review`);
    }
}

/**
 * The unchanged lines of the context's diff, for a host that gives such a
 * line both numbers. Empty unless the context has both texts.
 */
export function unchangedLinePairs(ctx: DiffReviewContext): DiffLinePairs {
    if (ctx.oldText === undefined || ctx.newText === undefined) return { old: new Map(), new: new Map() };
    const equal = computeTextDiff(ctx.oldText, ctx.newText, { wordDiff: false }).rows.filter((row) => row.kind === 'equal');
    const pairs = equal.flatMap((row) => (row.oldNo !== undefined && row.newNo !== undefined ? [[row.oldNo, row.newNo] as const] : []));
    return {
        old: new Map(pairs),
        new: new Map(pairs.map(([oldNo, newNo]) => [newNo, oldNo])),
    };
}

// ---------------------------------------------------------------------------
// Text ranges and edits (hosts and linters that carry columns)
// ---------------------------------------------------------------------------

/**
 * A span of a text in the anchor's own units: 1-based lines, UTF-16 columns
 * counted from 0, the end exclusive (Gerrit's `CommentRange`, D1's columns).
 * A converter turns its host's positions into this first.
 */
export interface DiffTextRange {
    readonly startLine: number;
    readonly startColumn: number;
    readonly endLine: number;
    readonly endColumn: number;
}

/** A replacement of one range: what a SARIF fix, an rdjson suggestion or a Gerrit fix suggestion holds. */
export interface DiffTextEdit {
    readonly range: DiffTextRange;
    readonly text: string;
}

const isOffset = (value: number, max: number): boolean => Number.isInteger(value) && value >= 0 && value <= max;

/**
 * The last line a range holds text of: its end line, or the line before when
 * it ends at column 0 of a later line (it ends with that line's break).
 */
export function rangeEndLine(range: Pick<DiffTextRange, 'startLine' | 'endLine' | 'endColumn'>): number {
    return range.endColumn === 0 && range.endLine > range.startLine ? range.endLine - 1 : range.endLine;
}

/**
 * The anchor for a range of `text` on `side`, or `undefined` when the range is
 * not inside the text (lines past the end, columns past their line, or a
 * one-line range running backwards).
 *
 * A range ending at column 0 of a later line ends with the line before it,
 * break included (SARIF §3.30.2, rdjson's line-wise ranges). Columns that
 * cover their lines whole are left out, so a whole-line selection is a line
 * anchor and both read the same.
 */
export function rangeAnchor(side: DiffAnchorSide, text: string | undefined, range: DiffTextRange): DiffAnchor | undefined {
    if (text === undefined) return undefined;
    const lines = splitLines(text);
    const { startLine, startColumn } = range;
    const endLine = rangeEndLine(range);
    const toNextLine = endLine !== range.endLine;
    const anchored = anchoredText(text, startLine, endLine);
    if (anchored === undefined) return undefined;
    const last = lines[endLine - 1];
    const endColumn = toNextLine ? last.length : range.endColumn;
    if (!isOffset(startColumn, lines[startLine - 1].length) || !isOffset(endColumn, last.length)) return undefined;
    if (startLine === endLine && startColumn > endColumn) return undefined;
    const whole = startColumn === 0 && endColumn === last.length;
    return { side, startLine, endLine, text: anchored, ...(whole ? {} : { startColumn, endColumn }) };
}

/** Where each anchored line starts in the anchored lines joined by `\n`, plus a final `\n`. */
function lineStarts(lines: readonly string[]): number[] {
    const starts: number[] = [];
    let offset = 0;
    for (const line of lines) {
        starts.push(offset);
        offset += line.length + 1;
    }
    return starts;
}

/** An edit as `[start, end)` offsets into the anchored block. */
interface BlockSpan {
    readonly start: number;
    readonly end: number;
    readonly text: string;
}

/** An edit as offsets into the anchored block, or `undefined` when it reaches outside the anchored lines. */
function blockSpan(anchor: DiffAnchor, lines: readonly string[], starts: readonly number[], edit: DiffTextEdit): BlockSpan | undefined {
    const at = (line: number, column: number): number | undefined => {
        const i = line - anchor.startLine;
        // Column 0 of the line after the anchor: the anchored lines with their final break.
        if (i === lines.length && column === 0) return starts[i - 1] + lines[i - 1].length + 1;
        return i >= 0 && i < lines.length && isOffset(column, lines[i].length) ? starts[i] + column : undefined;
    };
    const start = at(edit.range.startLine, edit.range.startColumn);
    const end = at(edit.range.endLine, edit.range.endColumn);
    return start === undefined || end === undefined || start > end ? undefined : { start, end, text: edit.text };
}

/** The patched anchored lines in `DiffSuggestion.text` form, or `undefined` when the edits joined them with the next line. */
function patchedLines(patched: string): string | undefined {
    if (patched === '') return '';
    if (!patched.endsWith('\n')) return undefined;
    const lines = patched.slice(0, -1);
    return lines === '' || lines.endsWith('\n') ? lines + '\n' : lines;
}

/** The anchor's last line, an empty one included (`splitLines` would drop it). */
export const anchorLastLine = (anchor: DiffAnchor): string => anchor.text.split(LINE_BREAK).at(-1) ?? '';

/**
 * The suggestion `edits` make to the anchored text, as {@link DiffSuggestion}
 * text: for a line anchor the anchored lines once edited, for a column anchor
 * the selected text once edited. `undefined` when there is no edit, an edit
 * reaches outside what the anchor holds (an edit may end at column 0 of the
 * next line: that removes the last anchored line's break), two edits overlap,
 * or the edits leave the last line without its break.
 */
export function editSuggestion(anchor: DiffAnchor, edits: readonly DiffTextEdit[]): string | undefined {
    if (edits.length === 0) return undefined;
    const lines = anchor.text.split(LINE_BREAK);
    const starts = lineStarts(lines);
    const block = lines.join('\n') + '\n';
    const selection = anchor.startColumn !== undefined || anchor.endColumn !== undefined;
    const from = selection ? anchor.startColumn ?? 0 : 0;
    const to = selection ? (starts.at(-1) ?? 0) + (anchor.endColumn ?? (lines.at(-1) ?? '').length) : block.length;
    const spans = edits.map((edit) => blockSpan(anchor, lines, starts, edit));
    let patched = '';
    let position = from;
    // By start, then end: an insertion at a replacement's start goes first, whatever order the tool listed them in.
    const ordered = [...spans].sort((a, b) => (a?.start ?? 0) - (b?.start ?? 0) || (a?.end ?? 0) - (b?.end ?? 0));
    for (const span of ordered) {
        if (!span || span.start < position || span.end > to) return undefined;
        patched += block.slice(position, span.start) + span.text;
        position = span.end;
    }
    patched = (patched + block.slice(position, to)).replaceAll(/\r\n?/g, '\n');
    return selection ? patched : patchedLines(patched);
}

/** An anchor and the suggestion its edits make, from {@link fitEdits}. */
export interface DiffFittedEdits {
    readonly anchor: DiffAnchor;
    readonly suggestion: string;
}

/**
 * Fit a linter's fix to a thread: on `anchor` itself when the edits stay
 * inside it, otherwise on the whole lines spanning the anchor and every edit,
 * so the fix stays actionable. `undefined` when neither holds the edits (they
 * overlap, or leave a line without its break) or `text` is missing.
 */
export function fitEdits(text: string | undefined, anchor: DiffAnchor, edits: readonly DiffTextEdit[]): DiffFittedEdits | undefined {
    const direct = editSuggestion(anchor, edits);
    if (direct !== undefined) return { anchor, suggestion: direct };
    const startLine = Math.min(anchor.startLine, ...edits.map((edit) => edit.range.startLine));
    const endLine = Math.max(anchor.endLine, ...edits.map((edit) => rangeEndLine(edit.range)));
    const lines = anchoredText(text, startLine, endLine);
    if (lines === undefined || edits.length === 0) return undefined;
    const widened: DiffAnchor = { side: anchor.side, startLine, endLine, text: lines };
    const suggestion = editSuggestion(widened, edits);
    return suggestion === undefined ? undefined : { anchor: widened, suggestion };
}

/** How a tool counts columns: UTF-16 code units (D1's own), Unicode code points, or UTF-8 bytes. */
export type DiffColumnUnit = 'utf16' | 'codePoint' | 'utf8';

const utf8Length = (codePoint: number): number => {
    if (codePoint < 0x80) return 1;
    if (codePoint < 0x800) return 2;
    return codePoint < 0x10000 ? 3 : 4;
};

/**
 * A 0-based column counted in `unit` as a UTF-16 offset into `line`.
 * `undefined` when it is past the line's end or falls inside a character
 * (the third byte of a euro sign).
 */
export function utf16Column(line: string, column: number, unit: DiffColumnUnit): number | undefined {
    if (!Number.isInteger(column) || column < 0) return undefined;
    if (unit === 'utf16') return column <= line.length ? column : undefined;
    let counted = 0;
    let offset = 0;
    for (const char of line) {
        if (counted >= column) break;
        counted += unit === 'utf8' ? utf8Length(char.codePointAt(0) ?? 0) : 1;
        offset += char.length;
    }
    return counted === column ? offset : undefined;
}

/** A relative path in one spelling: `/` separators, no `./` or `/` in front. */
const relativePath = (path: string): string => path.replaceAll('\\', '/').replace(/^(?:\.\/|\/)+/, '');

/** An absolute path or URI: `/home/…`, `C:/…`, `file:///…`. */
const ABSOLUTE = /^(?:\/|[A-Za-z]:\/|[A-Za-z][\w+.-]*:)/;

/**
 * A path or URI in one spelling: percent-escapes decoded, `/` separators, a
 * local `file:` URI as its path (`file:///p`, `file://localhost/p`, `file:/p`),
 * no `/` before a drive, and the drive letter lower-cased (drives ignore case).
 */
function plainPath(value: string): string {
    let decoded = value;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        // A stray `%` is a literal character in a plain path, not an escape.
    }
    return decoded
        .replaceAll('\\', '/')
        .replace(/^file:(?:\/\/(?:localhost)?)?(?=\/)/i, '')
        .replace(/^\/?([A-Za-z]):\//, (...[, drive]: string[]) => `${drive.toLowerCase()}:/`);
}

/**
 * Whether a path a tool reported names the review's file. A relative path
 * (`src/app.ts`, `./src/app.ts`) must be the same path. An absolute one (a
 * root path, a drive path, a `file://` URI) must be `root` + `/` + it when
 * the repository root the tool ran in is given; without one it must end in
 * `/` + it, which in a monorepo also matches another package's file of the
 * same relative path. Windows separators and percent-escapes are read as such.
 */
export function sameFile(reported: string | undefined, path: string, root?: string): boolean {
    if (!reported) return false;
    const want = relativePath(path);
    const got = plainPath(reported);
    if (!ABSOLUTE.test(got)) return relativePath(got) === want;
    if (root === undefined) return got.endsWith('/' + want);
    let base = plainPath(root);
    while (base.endsWith('/')) base = base.slice(0, -1);
    return got === base + '/' + want;
}

/** Whether a range written for `anchor` reads back on other lines: it ends at column 0 of a later line, which {@link rangeEndLine} reads as the line before. */
export const endsAtLineStart = (anchor: DiffAnchor): boolean => anchor.endColumn === 0 && anchor.endLine > anchor.startLine;

/** One alternative fix a tool proposes for a finding: its edits to this file, and the tool's own fix object. */
export interface DiffFindingFix {
    readonly item: unknown;
    readonly edits: readonly DiffTextEdit[];
}

/** A linter or agent finding, already placed: what {@link findingThread} turns into a thread. */
export interface DiffFinding {
    readonly id: string;
    readonly anchor: DiffAnchor;
    readonly severity?: DiffSeverity;
    readonly state: DiffThread['state'];
    /** The tool, as an agent author (D5). */
    readonly author: DiffAuthor;
    readonly body: string;
    readonly createdAt: string;
    readonly fixes: readonly DiffFindingFix[];
}

/**
 * A finding as a one-message thread. The first fix {@link fitEdits} can hold
 * becomes the message's open suggestion (the anchor widening to whole lines
 * when the fix reaches past it); every fix before it that cannot be held is
 * listed in `skipped`, and every fix after it as an alternative not shown, so
 * none is lost silently.
 */
export function findingThread(finding: DiffFinding, text: string | undefined, skipped: DiffReviewSkip[]): DiffThread {
    let fitted: DiffFittedEdits | undefined;
    for (const fix of finding.fixes) {
        if (fitted) {
            skipped.push({ item: fix.item, reason: `alternative fix for ${finding.id} not shown` });
            continue;
        }
        fitted = fitEdits(text, finding.anchor, fix.edits);
        if (!fitted) skipped.push({ item: fix.item, reason: `fix for ${finding.id} cannot be shown as a suggestion on its lines` });
    }
    const message: DiffMessage = {
        id: finding.id,
        author: finding.author,
        body: finding.body,
        createdAt: finding.createdAt,
        ...(fitted ? { suggestion: { text: fitted.suggestion, state: 'open' as const } } : {}),
    };
    return {
        id: finding.id,
        anchor: fitted?.anchor ?? finding.anchor,
        ...(finding.severity ? { severity: finding.severity } : {}),
        state: finding.state,
        messages: [message],
    };
}

// ---------------------------------------------------------------------------
// Suggestion fences
// ---------------------------------------------------------------------------

/** A suggested change found in a message body. */
export interface DiffSuggestionFence {
    /** The replacement lines, in `DiffSuggestion.text` form. */
    readonly text: string;
    /** GitLab's `-N`: lines above the anchor the suggestion also replaces. 0 elsewhere. */
    readonly linesAbove: number;
    /** GitLab's `+M`: lines below the anchor the suggestion also replaces. 0 elsewhere. */
    readonly linesBelow: number;
}

/** A message body split into its prose and its suggestion. */
export interface DiffSuggestionBody {
    /** The body without the suggestion block and without blank lines at either end, line breaks as `\n`. */
    readonly body: string;
    readonly suggestion?: DiffSuggestionFence;
}

/** Options for {@link fenceSuggestion}: GitLab's line offsets. Either one writes the `-N+M` form. */
export interface DiffSuggestionFenceOptions {
    readonly linesAbove?: number;
    readonly linesBelow?: number;
}

const LINE_BREAK = /\r\n|\r|\n/;
const SUGGESTION_INFO = /^suggestion(?::-(\d+)\+(\d+))?$/;
const PLAIN_SUGGESTION_INFO = /^suggestion$/;

/** Options for {@link parseSuggestionFence}. */
export interface DiffSuggestionParseOptions {
    /**
     * Whether `suggestion:-N+M` is a suggestion (default `true`). Only GitLab
     * reads the offsets; on another host the block is plain code, and a
     * reader that took it would apply it to the wrong lines.
     */
    readonly offsets?: boolean;
}

/** Suggestion fences as every host but GitLab reads them: `suggestion` only. */
export const PLAIN_FENCE: DiffSuggestionParseOptions = { offsets: false };

interface FenceOpening {
    readonly indent: number;
    readonly marker: string;
    readonly info: string;
}

/** Leading spaces: CommonMark indents a fence with up to three spaces, never a tab. */
function leadingSpaces(line: string): number {
    let count = 0;
    while (line[count] === ' ') count++;
    return count;
}

/** The end of the run of `char` starting at `from`. */
function runEnd(line: string, from: number, char: string): number {
    let end = from;
    while (line[end] === char) end++;
    return end;
}

/** A CommonMark fence opening: up to three spaces, three or more backticks or tildes, an info string. */
function fenceOpening(line: string): FenceOpening | undefined {
    const indent = leadingSpaces(line);
    const char = line[indent];
    if (indent > 3 || (char !== '`' && char !== '~')) return undefined;
    const end = runEnd(line, indent, char);
    const info = line.slice(end);
    // A backtick fence's info string cannot hold a backtick (CommonMark 4.5).
    if (end - indent < 3 || (char === '`' && info.includes('`'))) return undefined;
    return { indent, marker: line.slice(indent, end), info: info.trim() };
}

/**
 * Whether `line` closes a fence opened with `marker`: up to three spaces, at
 * least as many of the same character, then only spaces or tabs.
 */
function closesFence(line: string, marker: string): boolean {
    const indent = leadingSpaces(line);
    const end = runEnd(line, indent, marker[0]);
    if (indent > 3 || end - indent < marker.length) return false;
    return /^[ \t]*$/.test(line.slice(end));
}

/** `lines` joined by `\n` without the blank lines at either end; inner indentation is kept. */
function withoutBlankEdges(lines: readonly string[]): string {
    const filled = (line: string): boolean => line.trim() !== '';
    const first = lines.findIndex(filled);
    if (first < 0) return '';
    let last = lines.length - 1;
    while (!filled(lines[last])) last--;
    return lines.slice(first, last + 1).join('\n');
}

/** The index of the line closing the fence opened at `open`, or -1 when it runs to the end. */
function fenceEnd(lines: readonly string[], open: number, marker: string): number {
    for (let i = open + 1; i < lines.length; i++) {
        if (closesFence(lines[i], marker)) return i;
    }
    return -1;
}

/** A content line with up to `indent` leading spaces removed, as CommonMark does inside an indented fence. */
function unindent(line: string, indent: number): string {
    let cut = 0;
    while (cut < indent && line[cut] === ' ') cut++;
    return line.slice(cut);
}

/**
 * Lines in `DiffSuggestion.text` form: joined by `\n`, with a final `\n` only
 * when the last line is empty, so `splitLines` gives the same lines back (an
 * empty suggestion deletes; one empty line is `'\n'`).
 */
function suggestionText(lines: readonly string[]): string {
    const joined = lines.join('\n');
    return lines.at(-1) === '' ? joined + '\n' : joined;
}

/** Where a suggestion block sits: its opening and closing line indexes, its fence and its info match. */
interface SuggestionBlock {
    readonly start: number;
    readonly end: number;
    readonly opening: FenceOpening;
    readonly info: RegExpExecArray;
}

/**
 * The last closed suggestion block of `lines`, other fenced blocks skipped
 * whole; none when a suggestion fence after it is left open.
 */
function lastSuggestionBlock(lines: readonly string[], infoPattern: RegExp): SuggestionBlock | undefined {
    let found: SuggestionBlock | undefined;
    let i = 0;
    while (i < lines.length) {
        const opening = fenceOpening(lines[i]);
        const end = opening ? fenceEnd(lines, i, opening.marker) : i;
        const info = opening && infoPattern.exec(opening.info);
        // A later suggestion cut off revises the earlier ones into something unknown: none acts.
        if (end < 0) return info ? undefined : found;
        if (opening && info) found = { start: i, end, opening, info };
        i = end + 1;
    }
    return found;
}

/**
 * Find the suggested change in a markdown body: a fenced code block
 * whose info string is `suggestion` (GitHub) or `suggestion:-N+M` (GitLab).
 * Fences follow CommonMark: backticks or tildes, three or more, closed by at
 * least as many of the same; other code blocks are skipped whole, so an
 * example inside one is not mistaken for a suggestion. An unclosed suggestion
 * fence is not a suggestion (a truncated body must not delete code), and it
 * leaves no earlier one acting in its place; it stays in the body. With
 * several suggestion blocks the last one is the suggestion,
 * as a later suggestion revises an earlier one, and the others stay in the
 * body: a writer appending its block after the body then reads back the same.
 * With `offsets: false` a `suggestion:-N+M` block is plain code.
 */
export function parseSuggestionFence(markdown: string, options: DiffSuggestionParseOptions = {}): DiffSuggestionBody {
    const lines = markdown.split(LINE_BREAK);
    const block = lastSuggestionBlock(lines, options.offsets === false ? PLAIN_SUGGESTION_INFO : SUGGESTION_INFO);
    if (!block) return { body: withoutBlankEdges(lines) };
    const { start, end, opening, info } = block;
    const content = lines.slice(start + 1, end).map((line) => unindent(line, opening.indent));
    // Prose on both sides of the block stays two paragraphs, not one.
    const body = [withoutBlankEdges(lines.slice(0, start)), withoutBlankEdges(lines.slice(end + 1))]
        .filter((part) => part !== '')
        .join('\n\n');
    const suggestion = {
        text: suggestionText(content),
        linesAbove: Number(info[1] ?? 0),
        linesBelow: Number(info[2] ?? 0),
    };
    return { body, suggestion };
}

/**
 * A suggestion as a fenced block for a message body, GitHub's form, or
 * GitLab's `suggestion:-N+M` when an option is given. The fence is longer than
 * any run of backticks in the text, so code containing a fence stays inside.
 * {@link parseSuggestionFence} reads it back to the same lines.
 *
 * @throws RangeError when an offset is not a whole number of lines, which no
 * host could read back.
 */
export function fenceSuggestion(text: string, options: DiffSuggestionFenceOptions = {}): string {
    const { linesAbove, linesBelow } = options;
    for (const offset of [linesAbove, linesBelow]) {
        if (offset !== undefined && !(Number.isInteger(offset) && offset >= 0)) {
            throw new RangeError(`suggestion line offset ${offset} is not a whole number of lines`);
        }
    }
    let longest = 0;
    for (const run of text.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
    const fence = '`'.repeat(Math.max(3, longest + 1));
    const offsets = linesAbove === undefined && linesBelow === undefined;
    const info = offsets ? 'suggestion' : `suggestion:-${linesAbove ?? 0}+${linesBelow ?? 0}`;
    return [fence + info, ...splitLines(text), fence].join('\n');
}

// ---------------------------------------------------------------------------
// Mentions
// ---------------------------------------------------------------------------

/** How a host spells an @mention in a message body. */
export interface DiffMentionSyntax {
    /**
     * Matches one mention; its first group that matched is the mentioned
     * author's id (alternatives, such as a quoted form, use one group each).
     */
    readonly pattern: RegExp;
    /** The text that mentions `id`. */
    write(id: string): string;
}

/**
 * `@username` as GitLab, Gitea, Forgejo and Bitbucket Data Center write it:
 * letters, digits, `_`, `.` and `-`, not ending in `.` or `-`, so a sentence's
 * full stop is not part of the name. Not after a word character, which keeps
 * e-mail addresses out.
 */
export const AT_USERNAME: DiffMentionSyntax = {
    pattern: /(?<![\w.+-])@(\w(?:[\w.-]*\w)?)(?![\w@/])/g,
    write: (id) => `@${id}`,
};

/** Code spans: a run of backticks closed by a run of the same length (CommonMark 6.1). */
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;

/** A list item's first line: a bullet or an ordinal, then a space or the line's end. */
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const PARAGRAPH_BREAK = /\n[ \t]*\n/;

const isBlank = (line: string): boolean => line.trim() === '';
const isIndented = (line: string): boolean => line.startsWith('    ') || line.startsWith('\t');

/** The index after the indented code block starting at `start`: its indented and blank lines. */
function indentedBlockEnd(lines: readonly string[], start: number): number {
    let end = start;
    while (end < lines.length && (isIndented(lines[end]) || isBlank(lines[end]))) end++;
    return end;
}

/**
 * Whether a list goes on past a prose line: a list item starts one, a line
 * that is not indented after a blank one ends it, and blank or indented lines
 * leave it as it was.
 */
function stillInList(line: string, inList: boolean, afterBlank: boolean): boolean {
    if (isBlank(line) || isIndented(line)) return inList;
    return LIST_ITEM.test(line) || (inList && !afterBlank);
}

/**
 * The markdown with code blocks and code spans blanked: a decorator in code
 * is not a mention. A code block is fenced, or indented after a blank line
 * outside a list (CommonMark 4.4); a code span never crosses a paragraph.
 */
function proseOnly(markdown: string): string {
    const lines = markdown.split(LINE_BREAK);
    const prose: string[] = [];
    let inList = false;
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        const opening = fenceOpening(line);
        const afterBlank = prose.length === 0 || isBlank(prose.at(-1) ?? '');
        if (opening) {
            const end = fenceEnd(lines, i, opening.marker);
            prose.push('');
            i = end < 0 ? lines.length : end + 1;
        } else if (isIndented(line) && afterBlank && !inList) {
            prose.push('');
            i = indentedBlockEnd(lines, i);
        } else {
            inList = stillInList(line, inList, afterBlank);
            prose.push(line);
            i++;
        }
    }
    return prose
        .join('\n')
        .split(PARAGRAPH_BREAK)
        .map((paragraph) => paragraph.replace(CODE_SPAN, ' '))
        .join('\n\n');
}

/**
 * The ids a body mentions, each once, in the order they first appear. Code
 * blocks and code spans are skipped, so `` `@Injectable` `` is not a mention.
 */
export function parseMentions(markdown: string, syntax: DiffMentionSyntax): string[] {
    const pattern = new RegExp(syntax.pattern.source, syntax.pattern.flags.includes('g') ? syntax.pattern.flags : syntax.pattern.flags + 'g');
    const ids = [...proseOnly(markdown).matchAll(pattern)].flatMap((match) => match.slice(1).find(Boolean) ?? []);
    return [...new Set(ids)];
}

/**
 * `body` with every id of `mentions` spelled as the host's @mention text, so
 * the host notifies them (D15). A mention the body already spells is left
 * where it is, in any letter case, as the hosts match user names; the others
 * are added as a last paragraph.
 */
export function withMentions(body: string, mentions: readonly string[] | undefined, syntax: DiffMentionSyntax): string {
    const present = new Set(parseMentions(body, syntax).map((id) => id.toLowerCase()));
    const missing = (mentions ?? []).filter((id) => !present.has(id.toLowerCase()));
    if (missing.length === 0) return body;
    return withBlock(body, missing.map((id) => syntax.write(id)).join(' '));
}

/** A host comment's markdown read into a message's parts. */
export interface DiffMarkdownParts {
    readonly body: string;
    readonly suggestion?: DiffSuggestionFence;
    /** Present only when the body mentions someone. */
    readonly mentions?: readonly string[];
}

/**
 * Split a host comment into body, suggestion ({@link parseSuggestionFence},
 * which `fence` configures) and mentions ({@link parseMentions}).
 */
export function readMarkdown(markdown: string, syntax: DiffMentionSyntax, fence?: DiffSuggestionParseOptions): DiffMarkdownParts {
    const { body, suggestion } = parseSuggestionFence(markdown, fence);
    const mentions = parseMentions(body, syntax);
    return { body, ...(suggestion ? { suggestion } : {}), ...(mentions.length > 0 ? { mentions } : {}) };
}

/**
 * A message as host markdown: its body, its mentions as @text
 * ({@link withMentions}), and its suggestion as a fenced block after them
 * ({@link fenceSuggestion}; pass GitLab's offsets in `fence`).
 * {@link readMarkdown} reads it back.
 */
export function writeMarkdown(message: DiffMessage, syntax: DiffMentionSyntax, fence?: DiffSuggestionFenceOptions): string {
    const body = withMentions(message.body, message.mentions, syntax);
    if (!message.suggestion) return body;
    return withBlock(body, fenceSuggestion(message.suggestion.text, fence));
}

/**
 * `markdown` followed by `block` (a mention line, a suggestion fence), a blank
 * line between. A fence the markdown leaves open (a truncated or streamed body)
 * is closed first, or a reader would take the block for more of its code.
 */
export function withBlock(markdown: string, block: string): string {
    if (markdown === '') return block;
    const open = openFence(markdown);
    if (open === undefined) return `${markdown}\n\n${block}`;
    // A body cut at a line's end already ends the code's last line: one more break would add a line.
    const lineEnd = /[\r\n]$/.test(markdown) ? '' : '\n';
    return `${markdown}${lineEnd}${open}\n\n${block}`;
}

/** The marker of the fence `markdown` leaves open at its end, `undefined` when none is. */
function openFence(markdown: string): string | undefined {
    const lines = splitLines(markdown);
    let marker: string | undefined;
    for (const line of lines) {
        if (marker === undefined) marker = fenceOpening(line)?.marker;
        else if (closesFence(line, marker)) marker = undefined;
    }
    return marker;
}

/**
 * The read for `data` that is not the list a host returns (an object, text, a
 * number): nothing read, the input skipped as `not <what>`. `undefined` when
 * `data` is a list, or nothing at all, which reads as no comments.
 */
export function notAList(data: unknown, what: string): DiffReviewRead | undefined {
    if (data === null || data === undefined || Array.isArray(data)) return undefined;
    return { threads: [], skipped: [{ item: data, reason: `not ${what}` }] };
}

/**
 * The entries of a host list that are objects. Every other entry (`null`, text,
 * a number) is skipped as `not <what>`, so nothing is dropped silently.
 */
export function objectsOf<T>(list: readonly T[], what: string, skipped: DiffReviewSkip[]): NonNullable<T>[] {
    return list.filter((entry): entry is NonNullable<T> => {
        if (isObject(entry)) return true;
        skipped.push({ item: entry, reason: `not ${what}` });
        return false;
    });
}

/** A host list field: the list, or no entries when the field holds anything else (`null`, an object, text). */
export function listOf<T>(value: readonly T[] | null | undefined): readonly T[] {
    return Array.isArray(value) ? value : [];
}

/** A host text field: the text, or empty when the field holds anything else (`null`, a number, an object). */
export function textOf(value: string | null | undefined): string {
    return typeof value === 'string' ? value : '';
}

/** Whether host data typed as an object really is one (hosts and hand-built files send `null`, text, numbers). */
export function isObject(value: unknown): value is object {
    return value !== null && typeof value === 'object';
}

// ---------------------------------------------------------------------------
// Host ids
// ---------------------------------------------------------------------------

const DECIMAL_ID = /^[1-9]\d*$/;

/**
 * Numbers for the message ids of `threads`, for a host that keeps ids as
 * integers: one map per thread, as a message id need only be unique in its
 * thread. An id that is a decimal number keeps it unless an earlier thread
 * took it; any other gets the next number above every one in use, in order, so
 * written comments never collide.
 */
export function hostNumbers(threads: readonly DiffThread[]): Map<string, number>[] {
    const numeric = (id: string): boolean => DECIMAL_ID.test(id) && Number.isSafeInteger(Number(id));
    const ids = threads.flatMap((thread) => thread.messages.map((message) => message.id));
    // Not Math.max(...ids): spreading a bulk export's ids overflows the argument limit.
    let next = ids.filter(numeric).reduce((max, id) => Math.max(max, Number(id)), 0) + 1;
    const taken = new Set<number>();
    return threads.map((thread) => {
        const numbers = new Map<string, number>();
        for (const { id } of thread.messages) {
            if (numbers.has(id)) continue;
            const number = numeric(id) && !taken.has(Number(id)) ? Number(id) : next++;
            taken.add(number);
            numbers.set(id, number);
        }
        return numbers;
    });
}

/** A Unix time in milliseconds as ISO 8601, `undefined` when it is not a time. */
export function isoTime(epochMs: unknown): string | undefined {
    if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) return undefined;
    const date = new Date(epochMs);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

// ---------------------------------------------------------------------------
// Severity
// ---------------------------------------------------------------------------

/** A two-way map between a host's level names and {@link DiffSeverity}. */
export interface DiffSeverityMap<T extends string> {
    /** The severity of a host level, matched case-insensitively; `undefined` for an unknown or neutral one. */
    read(level: unknown): DiffSeverity | undefined;
    /** The host level for a severity: the first name mapped to it, `undefined` when none is. */
    write(severity: DiffSeverity | undefined): T | undefined;
}

/** Build a {@link DiffSeverityMap} from the host's level names. Map a neutral level to `undefined`. */
export function severityMap<T extends string>(levels: Readonly<Record<T, DiffSeverity | undefined>>): DiffSeverityMap<T> {
    const entries = Object.entries(levels) as [T, DiffSeverity | undefined][];
    const byName = new Map(entries.map(([name, severity]) => [name.toLowerCase(), severity]));
    return {
        read: (level) => (typeof level === 'string' ? byName.get(level.toLowerCase()) : undefined),
        write: (severity) => entries.find(([, mapped]) => mapped === severity)?.[0],
    };
}

/** SARIF 2.1 `result.level`. */
export const SARIF_SEVERITY = severityMap({ error: 'error', warning: 'warning', note: 'info', none: undefined });

/** reviewdog rdjson `Diagnostic.severity`. */
export const RDJSON_SEVERITY = severityMap({ ERROR: 'error', WARNING: 'warning', INFO: 'info', UNKNOWN_SEVERITY: undefined });

// ---------------------------------------------------------------------------
// Authors
// ---------------------------------------------------------------------------

/** What a host says about a comment's author. */
export interface DiffAuthorInput {
    /** Hosts number their users; either form becomes a string id. */
    readonly id: string | number;
    readonly name: string;
    readonly avatarUrl?: string | null;
    /** Present for an agent (a bot account the app knows is an agent): its product and model. */
    readonly agent?: DiffAgentIdentity;
}

/** A {@link DiffAuthor} from a host's user: an agent when `agent` is given, a person otherwise. Empty fields are left out. */
export function buildAuthor(input: DiffAuthorInput): DiffAuthor {
    const author: DiffAuthor = { id: String(input.id), name: input.name, kind: input.agent ? 'agent' : 'person' };
    const agent = input.agent && {
        product: input.agent.product,
        ...(input.agent.model ? { model: input.agent.model } : {}),
    };
    return {
        ...author,
        ...(agent ? { agent } : {}),
        ...(input.avatarUrl ? { avatarUrl: input.avatarUrl } : {}),
    };
}

// ---------------------------------------------------------------------------
// Reply chains
// ---------------------------------------------------------------------------

/** An id as hosts spell it: a number, a string, or missing. */
export type DiffHostId = string | number | null | undefined;

/** How {@link buildReplyChains} reads a host's comments. */
export interface DiffReplyKeys<T> {
    id(item: T): DiffHostId;
    /** The comment this one answers; absent for a thread's first comment. */
    parentId(item: T): DiffHostId;
    /** ISO time used to order the replies; input order breaks ties, and is used for all when any reply has none. */
    createdAt?(item: T): string | null | undefined;
}

/** One comment of a chain, with the id of the comment it answers. */
export interface DiffReplyLink<T> {
    readonly item: T;
    readonly id: string;
    readonly replyTo?: string;
}

/** A thread's comments: its first comment, then every reply under it (at any depth), oldest first. */
export interface DiffReplyChain<T> {
    readonly root: DiffReplyLink<T>;
    readonly items: readonly DiffReplyLink<T>[];
}

/** The result of {@link buildReplyChains}. */
export interface DiffReplyChains<T> {
    readonly chains: DiffReplyChain<T>[];
    /** Comments without an id, with a duplicate id, answering an unknown or a duplicated id, or in a reply cycle. */
    readonly skipped: DiffReviewSkip[];
}

const keyOf = (value: DiffHostId): string | undefined =>
    value === null || value === undefined || value === '' ? undefined : String(value);

interface Indexed<T> {
    readonly link: DiffReplyLink<T>;
    readonly order: number;
    readonly time: number;
}

/** Index comments by id; those without one or repeating one are skipped. */
function indexComments<T>(
    items: readonly T[],
    keys: DiffReplyKeys<T>,
    skipped: DiffReviewSkip[],
    duplicates: Set<string>,
): Map<string, Indexed<T>> {
    const byId = new Map<string, Indexed<T>>();
    items.forEach((item, order) => {
        const id = keyOf(keys.id(item));
        if (id === undefined) skipped.push({ item, reason: 'comment has no id' });
        else if (byId.has(id)) {
            skipped.push({ item, reason: `duplicate comment id ${id}` });
            duplicates.add(id);
        } else {
            const time = Date.parse(keys.createdAt?.(item) ?? '');
            const replyTo = keyOf(keys.parentId(item));
            byId.set(id, { link: { item, id, ...(replyTo ? { replyTo } : {}) }, order, time });
        }
    });
    return byId;
}

/**
 * The id of the chain's first comment, or why there is none. A reply to an id
 * two comments share is ambiguous: it may answer the one that was skipped.
 */
function rootOf<T>(
    start: Indexed<T>,
    byId: ReadonlyMap<string, Indexed<T>>,
    duplicates: ReadonlySet<string>,
): { root?: string; reason?: string } {
    const seen = new Set<string>();
    let current = start;
    while (current.link.replyTo !== undefined) {
        if (seen.has(current.link.id)) return { reason: 'reply cycle' };
        seen.add(current.link.id);
        if (duplicates.has(current.link.replyTo)) return { reason: `reply to ambiguous comment id ${current.link.replyTo}` };
        const parent = byId.get(current.link.replyTo);
        if (!parent) return { reason: `reply to unknown comment ${current.link.replyTo}` };
        current = parent;
    }
    return { root: current.link.id };
}

const byOrder = <T>(a: Indexed<T>, b: Indexed<T>): number => a.order - b.order;
const byTime = <T>(a: Indexed<T>, b: Indexed<T>): number => a.time - b.time || a.order - b.order;

/**
 * Replies oldest first when every one has a time, else all in input order
 * (mixing the two is not a total order, and would leave the result to the
 * engine), then moved so no reply comes before the comment it answers: a
 * reply stamped earlier than its parent (clock skew, an edit) waits for it.
 */
function orderReplies<T>(rootId: string, replies: Indexed<T>[]): Indexed<T>[] {
    const timed = replies.every((entry) => !Number.isNaN(entry.time));
    const waiting = [...replies].sort(timed ? byTime : byOrder);
    const placed = new Set([rootId]);
    const ordered: Indexed<T>[] = [];
    while (waiting.length > 0) {
        // Every reply descends from the root, so each pass places at least one.
        const next = waiting.findIndex((entry) => placed.has(entry.link.replyTo ?? rootId));
        const [entry] = waiting.splice(next, 1);
        ordered.push(entry);
        placed.add(entry.link.id);
    }
    return ordered;
}

/**
 * Group a host's flat comment list into conversations by a parent-id field
 * (GitHub `in_reply_to_id`, Bitbucket `parent.id`, Gerrit `in_reply_to`).
 * Replies of replies join the same chain; each link keeps the id it answers.
 * Chains come in the order of their first comments; replies oldest first
 * when every reply has a time, otherwise in input order, and never before the
 * comment they answer.
 * Nothing is dropped silently: every comment that cannot be placed is in
 * `skipped` with the reason, ready for {@link DiffReviewRead.skipped}.
 */
export function buildReplyChains<T>(items: readonly T[], keys: DiffReplyKeys<T>): DiffReplyChains<T> {
    const skipped: DiffReviewSkip[] = [];
    const duplicates = new Set<string>();
    const byId = indexComments(items, keys, skipped, duplicates);
    const members = new Map<string, Indexed<T>[]>();
    for (const entry of byId.values()) {
        const { root, reason } = rootOf(entry, byId, duplicates);
        if (root === undefined) {
            skipped.push({ item: entry.link.item, reason: reason ?? 'unplaced comment' });
            continue;
        }
        const list = members.get(root) ?? [];
        list.push(entry);
        members.set(root, list);
    }
    const chains = [...members.entries()]
        .sort(([a], [b]) => (byId.get(a)?.order ?? 0) - (byId.get(b)?.order ?? 0))
        .map(([rootId, list]) => {
            const root = list.find((entry) => entry.link.id === rootId) ?? list[0];
            const replies = orderReplies(root.link.id, list.filter((entry) => entry !== root));
            return { root: root.link, items: [root, ...replies].map((entry) => entry.link) };
        });
    return { chains, skipped };
}

// ---------------------------------------------------------------------------
// Contract checker
// ---------------------------------------------------------------------------

/** One sample a format is checked against: host data, its context, and what reading it should yield. */
export interface DiffReviewSample<T> {
    /** Names the sample in the problems; defaults to its position. */
    readonly name?: string;
    readonly data: T;
    readonly ctx: DiffReviewContext;
    /** How many threads `read` must return. */
    readonly threads?: number;
    /** How many items `read` must skip (the sample's deliberately malformed ones). */
    readonly skipped?: number;
}

const STATES: ReadonlySet<unknown> = new Set(['open', 'resolved']);
const SIDES: ReadonlySet<unknown> = new Set(['old', 'new']);
const KINDS: ReadonlySet<unknown> = new Set(['person', 'agent']);
const SUGGESTION_STATES: ReadonlySet<unknown> = new Set(['open', 'accepted', 'declined']);
const SEVERITIES: ReadonlySet<unknown> = new Set(DIFF_SEVERITIES);

const isWhole = (value: unknown, min: number): boolean => typeof value === 'number' && Number.isInteger(value) && value >= min;
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
/** ISO 8601 date and time with a zone, as hosts send it: `2026-12-11T10:04:00Z`, `…T10:04:00.123+02:00`. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** The anchor's line range and text: a 1-based range, and one text line per anchored line. */
function anchorRangeProblem(anchor: DiffAnchor): string | undefined {
    if (!isWhole(anchor.startLine, 1) || !isWhole(anchor.endLine, anchor.startLine)) {
        return `anchor lines ${anchor.startLine}..${anchor.endLine} are not a 1-based range`;
    }
    const lines = typeof anchor.text === 'string' ? anchor.text.split(LINE_BREAK).length : -1;
    return lines === anchor.endLine - anchor.startLine + 1 ? undefined : 'anchor text does not hold one line per anchored line';
}

/** The columns of an anchor whose range and text are valid: whole offsets inside their lines, in order. */
function columnProblem(anchor: DiffAnchor): string | undefined {
    const { startColumn, endColumn } = anchor;
    const lines = anchor.text.split(LINE_BREAK);
    const inside = (column: number | undefined, line: string | undefined): boolean =>
        column === undefined || (isWhole(column, 0) && column <= (line ?? '').length);
    if (!inside(startColumn, lines[0]) || !inside(endColumn, lines.at(-1))) {
        return `anchor columns ${startColumn}..${endColumn} are not whole offsets inside their lines`;
    }
    const backwards = anchor.startLine === anchor.endLine && (startColumn ?? 0) > (endColumn ?? Infinity);
    return backwards ? `anchor columns ${startColumn}..${endColumn} run backwards` : undefined;
}

function anchorProblems(anchor: DiffAnchor | undefined): string[] {
    if (!isObject(anchor)) return ['it has no anchor'];
    const problems: string[] = [];
    if (!SIDES.has(anchor?.side)) problems.push(`anchor side ${String(anchor?.side)} is not old or new`);
    const range = anchor && anchorRangeProblem(anchor);
    const columns = anchor && !range ? columnProblem(anchor) : undefined;
    for (const problem of [range, columns]) if (problem) problems.push(problem);
    return problems;
}

/** The parts of a message a converter builds from host fields: its author and its suggestion. */
function messagePartProblems(message: DiffMessage): string[] {
    const problems: string[] = [];
    const { author, suggestion } = message;
    if (!isText(author?.id) || !isText(author.name) || !KINDS.has(author.kind)) {
        problems.push('has no valid author (id, name, person or agent)');
    } else if ((author.kind === 'agent') !== isText(author.agent?.product)) {
        problems.push('has an author whose kind and agent identity disagree (an agent names its product, a person has none)');
    }
    if (suggestion && (typeof suggestion.text !== 'string' || !SUGGESTION_STATES.has(suggestion.state))) {
        problems.push('has a malformed suggestion');
    }
    return problems;
}

function messageProblems(message: DiffMessage, earlier: ReadonlySet<string>): string[] {
    if (!isObject(message)) return ['a message is not an object'];
    const label = `message ${String(message.id)}`;
    const problems = messagePartProblems(message).map((problem) => `${label} ${problem}`);
    if (!isText(message.id)) problems.push('a message has no id');
    else if (earlier.has(message.id)) problems.push(`${label} repeats an id`);
    if (typeof message.body !== 'string') problems.push(`${label} has no body`);
    const { mentions } = message;
    if (mentions !== undefined && !(Array.isArray(mentions) && mentions.every(isText))) {
        problems.push(`${label} mentions are not a list of author ids`);
    }
    if (!ISO_TIME.test(String(message.createdAt)) || Number.isNaN(Date.parse(message.createdAt))) {
        problems.push(`${label} createdAt ${message.createdAt} is not an ISO 8601 time`);
    }
    if (message.replyTo !== undefined && !earlier.has(message.replyTo)) {
        problems.push(`${label} replies to ${message.replyTo}, not an earlier message of its thread`);
    }
    return problems;
}

/**
 * `read` as the viewer can render it: a thread the reader built from fields of the wrong kind
 * (an author name that is a number, a time that is not one, a repeated id) moves to `skipped`
 * with what is wrong with it. Every format's `read` ends here, whatever the host sent.
 */
export function validRead(read: DiffReviewRead): DiffReviewRead {
    const threads: DiffThread[] = [];
    const skipped = [...read.skipped];
    const ids = new Set<string>();
    for (const thread of read.threads) {
        const [problem] = threadProblems(thread);
        const reason = problem ?? (ids.has(thread.id) ? `thread ${thread.id} repeats the id of an earlier thread` : undefined);
        if (reason) skipped.push({ item: thread, reason });
        else threads.push(thread);
        if (!problem) ids.add(thread.id);
    }
    return { threads, skipped };
}

/** Everything structurally wrong with one thread, each prefixed with its id. */
function threadProblems(thread: DiffThread): string[] {
    if (!isObject(thread)) return ['a thread is not an object'];
    const problems = anchorProblems(thread.anchor);
    if (!isText(thread.id)) problems.push('it has no id');
    if (!STATES.has(thread.state)) problems.push(`state ${String(thread.state)} is not open or resolved`);
    if (thread.severity !== undefined && !SEVERITIES.has(thread.severity)) problems.push(`severity ${thread.severity} is unknown`);
    if (thread.outdated !== undefined && typeof thread.outdated !== 'boolean') problems.push('outdated is not a boolean');
    const messages: readonly DiffMessage[] = Array.isArray(thread.messages) ? thread.messages : [];
    if (messages.length === 0) problems.push('it has no messages');
    const earlier = new Set<string>();
    for (const message of messages) {
        problems.push(...messageProblems(message, earlier));
        earlier.add(message?.id);
    }
    return problems.map((problem) => `thread ${String(thread.id)}: ${problem}`);
}

/** Whether two suggestion texts give the same lines (a final break is not a line). */
const sameLines = (a: string, b: string): boolean => splitLines(a).join('\n') === splitLines(b).join('\n');

/** The 0-based position of the message a message answers, so renumbered ids still compare. */
const replyIndex = (thread: DiffThread, message: DiffMessage): number | undefined =>
    message.replyTo === undefined ? undefined : thread.messages.findIndex((other) => other.id === message.replyTo);

function sameAuthor(a: DiffAuthor, b: DiffAuthor): boolean {
    return (
        a.id === b.id &&
        a.name === b.name &&
        a.kind === b.kind &&
        a.agent?.product === b.agent?.product &&
        a.agent?.model === b.agent?.model
    );
}

function sameSuggestion(a: DiffMessage['suggestion'], b: DiffMessage['suggestion']): boolean {
    if (!a || !b) return a === b;
    return a.state === b.state && sameLines(a.text, b.text);
}

const sortedMentions = (message: DiffMessage): string[] => [...(message.mentions ?? [])].sort((x, y) => x.localeCompare(y));

function sameMentions(a: DiffMessage, b: DiffMessage): boolean {
    const [x, y] = [sortedMentions(a), sortedMentions(b)];
    return x.length === y.length && x.every((id, i) => id === y[i]);
}

type MessagePair = readonly [DiffMessage, DiffMessage];

/** Per field, whether every message pair agrees on it. */
const MESSAGE_FIELDS: readonly (readonly [DiffReviewField, (pair: MessagePair, a: DiffThread, b: DiffThread) => boolean])[] = [
    ['messages.id', ([x, y]) => x.id === y.id],
    ['messages.author', ([x, y]) => sameAuthor(x.author, y.author)],
    ['messages.body', ([x, y]) => x.body === y.body],
    ['messages.createdAt', ([x, y]) => Date.parse(x.createdAt) === Date.parse(y.createdAt)],
    ['messages.replyTo', ([x, y], a, b) => replyIndex(a, x) === replyIndex(b, y)],
    ['messages.mentions', ([x, y]) => sameMentions(x, y)],
    ['messages.suggestion', ([x, y]) => sameSuggestion(x.suggestion, y.suggestion)],
];

/** Per field, whether the two threads agree on it. */
const THREAD_FIELDS: readonly (readonly [DiffReviewField, (a: DiffThread, b: DiffThread) => boolean])[] = [
    ['id', (a, b) => a.id === b.id],
    ['anchor.side', (a, b) => a.anchor.side === b.anchor.side],
    ['anchor.lines', (a, b) => a.anchor.startLine === b.anchor.startLine && a.anchor.endLine === b.anchor.endLine],
    [
        'anchor.columns',
        (a, b) => a.anchor.startColumn === b.anchor.startColumn && a.anchor.endColumn === b.anchor.endColumn,
    ],
    ['anchor.text', (a, b) => a.anchor.text === b.anchor.text],
    ['severity', (a, b) => a.severity === b.severity],
    ['state', (a, b) => a.state === b.state],
    ['outdated', (a, b) => !!a.outdated === !!b.outdated],
];

/** The fields `before` lost on its way to `after`, leaving out those the write declared dropped. */
function lostFields(before: DiffThread, after: DiffThread, dropped: ReadonlySet<DiffReviewField>): string[] {
    const lost: string[] = THREAD_FIELDS.filter(([field, same]) => !dropped.has(field) && !same(before, after)).map(
        ([field]) => field,
    );
    if (before.messages.length !== after.messages.length) {
        return [...lost, `messages (${before.messages.length} became ${after.messages.length})`];
    }
    const pairs = before.messages.map((message, i): MessagePair => [message, after.messages[i]]);
    for (const [field, same] of MESSAGE_FIELDS) {
        if (!dropped.has(field) && !pairs.every((pair) => same(pair, before, after))) lost.push(field);
    }
    return lost;
}

/** Every field of `before` that `after` does not keep. A changed message count loses every message field. */
function changedFields(before: DiffThread, after: DiffThread): DiffReviewField[] {
    const changed = THREAD_FIELDS.filter(([, same]) => !same(before, after)).map(([field]) => field);
    if (before.messages.length !== after.messages.length) {
        return [...changed, ...MESSAGE_FIELDS.map(([field]) => field)];
    }
    const pairs = before.messages.map((message, i): MessagePair => [message, after.messages[i]]);
    return [...changed, ...MESSAGE_FIELDS.filter(([, same]) => !pairs.every((pair) => same(pair, before, after))).map(([field]) => field)];
}

/**
 * The `dropped` list of a write, measured instead of predicted: `after` is
 * what reading the written data gives back, and every field a thread does not
 * keep, compared as {@link checkReviewFormat} compares them, is listed. A
 * thread is matched to the re-read one sharing most of its id, its anchor's
 * side and lines, and its first message's time (a host may renumber ids, move
 * the anchor or rewrite the body, rarely all three); each re-read thread
 * matches once, and a thread sharing none lists every field. A format
 * computing `dropped` this way cannot lose a field silently.
 */
export function roundTripDrops(before: readonly DiffThread[], after: readonly DiffThread[]): DiffReviewDrop[] {
    const unmatched = new Set(after);
    return before.flatMap((thread) => {
        const other = matchOf(thread, [...unmatched]);
        if (other) unmatched.delete(other);
        const fields = other ? changedFields(thread, other) : DIFF_REVIEW_FIELDS;
        return fields.map((field) => ({ threadId: thread.id, field }));
    });
}

/** The re-read thread `thread` became: the first sharing the most of id, place and start time, none when it shares none. */
function matchOf(thread: DiffThread, candidates: readonly DiffThread[]): DiffThread | undefined {
    const { side, startLine, endLine } = thread.anchor;
    const score = (candidate: DiffThread): number =>
        Number(candidate.id === thread.id) +
        Number(candidate.anchor.side === side && candidate.anchor.startLine === startLine && candidate.anchor.endLine === endLine) +
        Number(candidate.messages[0]?.createdAt === thread.messages[0]?.createdAt);
    let best: DiffThread | undefined;
    let bestScore = 0;
    for (const candidate of candidates) {
        const candidateScore = score(candidate);
        if (candidateScore > bestScore) [best, bestScore] = [candidate, candidateScore];
    }
    return best;
}

/** What calling `read` gave: its result, or the problem with it. */
type ReadOutcome = { readonly read: DiffReviewRead; readonly problem?: never } | { readonly read?: never; readonly problem: string };

const thrown = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Call `read`, turning a throw or a malformed result into a problem. */
function safeRead<T>(format: Pick<DiffReviewFormat<T>, 'read'>, data: T, ctx: DiffReviewContext): ReadOutcome {
    try {
        const read = format.read(data, ctx);
        if (!Array.isArray(read?.threads) || !Array.isArray(read.skipped)) return { problem: 'read did not return { threads, skipped }' };
        return { read };
    } catch (error) {
        return { problem: `read threw: ${thrown(error)}` };
    }
}

/** Structural problems of one read: its threads, its skips, and the counts the sample expects. */
function readProblems(sample: Pick<DiffReviewSample<unknown>, 'threads' | 'skipped'>, result: DiffReviewRead): string[] {
    const problems = result.threads.flatMap(threadProblems);
    const ids = result.threads.map((thread) => thread?.id);
    const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (repeated.length > 0) problems.push(`thread ids repeat: ${[...new Set(repeated)].join(', ')}`);
    if (result.skipped.some((skip) => !isText(skip?.reason))) problems.push('a skipped item has no reason');
    if (sample.threads !== undefined && result.threads.length !== sample.threads) {
        problems.push(`read ${result.threads.length} threads, expected ${sample.threads}`);
    }
    if (sample.skipped !== undefined && result.skipped.length !== sample.skipped) {
        problems.push(`skipped ${result.skipped.length} items, expected ${sample.skipped} (malformed items belong in skipped)`);
    }
    return problems;
}

/**
 * The re-read thread at the same place with the same first message: how a
 * thread is found once the host renumbered ids, whatever order it returns.
 */
function counterpart(before: DiffThread, threads: readonly DiffThread[]): DiffThread | undefined {
    const { side, startLine, endLine } = before.anchor;
    return threads.find(
        (thread) =>
            thread.anchor.side === side &&
            thread.anchor.startLine === startLine &&
            thread.anchor.endLine === endLine &&
            thread.messages[0]?.body === before.messages[0]?.body,
    );
}

/** Problems of `read(write(threads))`: invalid threads, and everything lost that `dropped` does not list. */
function roundTripProblems<TIn, TOut>(
    format: DiffReviewFormat<TIn, TOut>,
    toInput: (written: TOut) => TIn,
    threads: readonly DiffThread[],
    ctx: DiffReviewContext,
): string[] {
    let written: DiffReviewWrite<TOut> | undefined;
    try {
        written = format.write?.(threads, ctx);
    } catch (error) {
        return [`write threw: ${thrown(error)}`];
    }
    if (!written || !Array.isArray(written.dropped)) return ['write did not return { data, dropped }'];
    let input: TIn;
    try {
        input = toInput(written.data);
    } catch (error) {
        return [`toInput threw: ${thrown(error)}`];
    }
    const { read: reread, problem } = safeRead(format, input, ctx);
    if (!reread) return [`after write, ${problem}`];
    // The written threads, all of them, each once: nothing duplicated, added or skipped.
    const invalid = [
        ...readProblems({ threads: threads.length, skipped: 0 }, reread),
        ...reread.skipped.map((skip) => `it skipped what it wrote: ${String(skip?.reason)}`),
    ];
    if (invalid.length > 0) return invalid.map((found) => `after write, ${found}`);
    const dropped = new Map<string, Set<DiffReviewField>>();
    const fields: ReadonlySet<unknown> = new Set(DIFF_REVIEW_FIELDS);
    if (!written.dropped.every((drop) => isText(drop?.threadId) && fields.has(drop.field))) {
        return ['write dropped an entry that is not { threadId, field } with a known field'];
    }
    for (const drop of written.dropped) dropped.set(drop.threadId, (dropped.get(drop.threadId) ?? new Set()).add(drop.field));
    return threads.flatMap((before, i) => {
        const fields = dropped.get(before.id) ?? new Set<DiffReviewField>();
        const after = fields.has('id') ? counterpart(before, reread.threads) ?? reread.threads[i] : reread.threads.find((thread) => thread.id === before.id);
        if (!after) return [`thread ${before.id}: lost in the round trip`];
        const lost = lostFields(before, after, fields);
        return lost.length > 0 ? [`thread ${before.id}: round trip lost ${lost.join(', ')} without listing it in dropped`] : [];
    });
}

/**
 * Check a format against the {@link DiffReviewFormat} contract on real-shaped
 * samples. Returns the problems found; an empty list means it passes. Plain
 * data in, plain strings out, so any test runner can assert on it:
 * `expect(checkReviewFormat(myFormat, samples)).toEqual([])`.
 *
 * For every sample: `read` does not throw and returns `{ threads, skipped }`;
 * every thread has an id (unique), a valid anchor (side, a 1-based line range,
 * whole columns inside their lines and in order, one text line per anchored
 * line), a state, a known severity,
 * and messages with unique ids, a valid author, an ISO time, and a `replyTo`
 * naming an earlier message; every skip has a reason; the counts match the
 * sample's `threads` / `skipped`. `read` also answers, without throwing and as validly, input
 * no host sends: other JSON types, and copies of the sample broken in one place
 * at any depth (a value set to `null` or to another JSON type, a `null` first or
 * last in a list). When the format has `write`,
 * `read(write(threads))` must keep every field in {@link DIFF_REVIEW_FIELDS},
 * message order included, except those its `dropped` lists for that thread.
 * Suggestions compare by their lines; reply targets by position, so a host that
 * renumbers ids passes once it lists `messages.id`, and threads whose `id` is
 * dropped are found by anchor and first message, in whatever order they return.
 *
 * A format whose `write` output is not what `read` takes (reading the host's
 * comment list, writing its create-review payload) passes `toInput`, turning
 * written data into readable data the way the host would.
 */
export function checkReviewFormat<T>(format: DiffReviewFormat<T, T>, samples: readonly DiffReviewSample<T>[]): string[];
export function checkReviewFormat<TIn, TOut>(
    format: DiffReviewFormat<TIn, TOut>,
    samples: readonly DiffReviewSample<TIn>[],
    toInput: (written: TOut) => TIn,
): string[];
export function checkReviewFormat<TIn, TOut>(
    format: DiffReviewFormat<TIn, TOut>,
    samples: readonly DiffReviewSample<TIn>[],
    toInput?: (written: TOut) => TIn,
): string[] {
    // Without toInput the first overload made TOut and TIn the same type.
    const reinput = toInput ?? ((written: TOut) => written as unknown as TIn);
    return samples.flatMap((sample, i) => {
        const label = `${format.id} sample ${sample.name ?? i + 1}`;
        const { read, problem } = safeRead(format, sample.data, sample.ctx);
        if (!read) return [`${label}: ${problem}`];
        const problems = [...readProblems(sample, read), ...malformedProblems(format, sample)];
        if (format.write && problems.length === 0) problems.push(...roundTripProblems(format, reinput, read.threads, sample.ctx));
        return problems.map((problem) => `${label}: ${problem}`);
    });
}

/** A malformed input, and how to name it in a problem. */
interface Malformed {
    readonly data: unknown;
    readonly what: string;
}

/** Input no host sends: other JSON types, and lists of nothing. */
const MALFORMED: readonly Malformed[] = [null, {}, [], 'text', 42, [null], [42]].map((data) => ({ data, what: JSON.stringify(data) }));

/**
 * What `read` makes of malformed input: it must answer, never throw (the {@link DiffReviewRead}
 * contract), and what it answers must be as valid as any read: the viewer renders it.
 */
function malformedProblems<T>(format: Pick<DiffReviewFormat<T>, 'read'>, sample: DiffReviewSample<T>): string[] {
    const inputs = [...MALFORMED, ...brokenCopies(sample.data, 'the sample')];
    return inputs.flatMap(({ data, what }) => {
        const { read } = safeRead(format, data as T, sample.ctx);
        if (!read) return [`read threw or answered no { threads, skipped } on ${what}`];
        return readProblems({}, read).map((problem) => `${problem}, on ${what}`);
    });
}

/**
 * Copies of `data`, each broken in one place at any depth: a value replaced by `null` or by a
 * value of another JSON type, or a `null` added first or last to a list.
 */
function brokenCopies(data: unknown, path: string): Malformed[] {
    const other = otherType(data);
    const here: Malformed[] = [
        { data: null, what: `${path} set to null` },
        { data: other, what: `${path} set to ${Array.isArray(data) ? 'an object of its entries' : JSON.stringify(other)}` },
    ];
    if (Array.isArray(data)) {
        const inner = data.flatMap((item, i) =>
            brokenCopies(item, `${path}[${i}]`).map(({ data: copy, what }) => ({ data: data.map((other, j) => (j === i ? copy : other)), what })),
        );
        return [...here, { data: [null, ...data], what: `a null first in ${path}` }, { data: [...data, null], what: `a null last in ${path}` }, ...inner];
    }
    if (!isObject(data)) return data === null ? [] : here;
    const inner = Object.entries(data).flatMap(([key, value]) =>
        brokenCopies(value, `${path}.${key}`).map(({ data: copy, what }) => ({ data: { ...data, [key]: copy }, what })),
    );
    return [...here, ...inner];
}

/**
 * A value of another JSON type than `value`: text for an object or a number, a number for text,
 * for a list an object holding its entries by index (`list[0]` reads, `list.some` throws).
 */
function otherType(value: unknown): unknown {
    if (Array.isArray(value)) return { ...value };
    return typeof value === 'string' ? 42 : 'text';
}

