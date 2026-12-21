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
    closeOpenBlock,
    proseOf,
    selectionReplaced,
    topLevelFences,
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
 * throwing; {@link readHost} makes sure of both, and skips what the viewer could not render.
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
 * The most text one read may copy out of the file and out of what a log says once for many results.
 * A few bytes of a hostile payload can ask for the whole file, ten thousand times over.
 */
const MAX_COPIED_TEXT = 50_000_000;

/** What is left of {@link MAX_COPIED_TEXT} in the read running now; none runs outside {@link readHost}, which never waits. */
let copyBudget: { left: number } | null = null;

/** Count `length` characters about to be copied into a thread, or walked to place one, `false` when this read has taken all it may. */
export function takeText(length: number): boolean {
    if (!copyBudget) return true;
    if (copyBudget.left <= 0) return false;
    copyBudget.left -= length;
    return true;
}

const COPIED_ALL = `the threads hold over ${MAX_COPIED_TEXT} characters of code and rule text: what came after is left out`;

/** Why a finding was skipped: `reason`, unless the read had by then taken all the text it may ({@link takeText}). */
export const skipReason = (reason: string): string => (takeText(0) ? reason : COPIED_ALL);

/** A side's text, or its lines already split: what a read that places many threads on it passes ({@link contextLines}). */
export type DiffLines = string | readonly string[];

const asLines = (text: DiffLines): readonly string[] => (typeof text === 'string' ? splitLines(text) : text);

interface SplitText {
    readonly text: string;
    readonly lines: readonly string[];
}
const SPLIT_TEXTS = new WeakMap<DiffReviewContext, Partial<Record<DiffAnchorSide, SplitText>>>();

/** The lines of one side of the context, `undefined` without its text: split once, however many threads are placed on them. */
export function contextLines(ctx: DiffReviewContext, side: DiffAnchorSide): readonly string[] | undefined {
    const text = side === 'old' ? ctx.oldText : ctx.newText;
    if (text === undefined) return undefined;
    const split = SPLIT_TEXTS.get(ctx);
    const kept = split?.[side];
    if (kept?.text === text) return kept.lines;
    const lines = splitLines(text);
    SPLIT_TEXTS.set(ctx, { ...split, [side]: { text, lines } });
    return lines;
}

/**
 * Lines `startLine..endLine` (1-based, inclusive) of `text`, joined by `\n`:
 * the `anchor.text` a converter fills in from the context's texts. `undefined`
 * when there is no text, the range is not inside it, or the read has copied all it may ({@link takeText}).
 */
export function anchoredText(text: DiffLines | undefined, startLine: number, endLine: number): string | undefined {
    if (text === undefined || !Number.isInteger(startLine) || !Number.isInteger(endLine)) return undefined;
    const lines = asLines(text);
    if (startLine < 1 || endLine < startLine || endLine > lines.length) return undefined;
    if (!takeText(0)) return undefined;
    const anchored = lines.slice(startLine - 1, endLine).join('\n');
    takeText(anchored.length);
    return anchored;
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
export function rangeAnchor(side: DiffAnchorSide, text: DiffLines | undefined, range: DiffTextRange): DiffAnchor | undefined {
    if (text === undefined) return undefined;
    const lines = asLines(text);
    const { startLine, startColumn } = range;
    const endLine = rangeEndLine(range);
    const toNextLine = endLine !== range.endLine;
    const anchored = anchoredText(lines, startLine, endLine);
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
    if (edits.length === 0 || !takeText(anchor.text.length)) return undefined;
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
export function fitEdits(text: DiffLines | undefined, anchor: DiffAnchor, edits: readonly DiffTextEdit[]): DiffFittedEdits | undefined {
    const direct = editSuggestion(anchor, edits);
    if (direct !== undefined) return { anchor, suggestion: direct };
    // Not Math.min(...edits): spreading a generated fix's edits overflows the argument limit.
    const startLine = edits.reduce((first, edit) => Math.min(first, edit.range.startLine), anchor.startLine);
    const endLine = edits.reduce((last, edit) => Math.max(last, rangeEndLine(edit.range)), anchor.endLine);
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
 * (the third byte of a euro sign), or the read has walked all it may ({@link takeText}).
 */
export function utf16Column(line: string, column: number, unit: DiffColumnUnit): number | undefined {
    if (!Number.isInteger(column) || column < 0) return undefined;
    if (unit === 'utf16') return column <= line.length ? column : undefined;
    // The walk is as long as the line, and a minified file is one line of them all.
    if (!takeText(Math.min(column, line.length))) return undefined;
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

/** `value` with its percent-escapes decoded; a stray `%` is a literal character in a plain path, not an escape. */
function decodedPath(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

/**
 * A path or URI in one spelling: `/` separators, a local `file:` URI as its
 * path (`file:///p`, `file://localhost/p`, `file:/p`), no `/` before a drive,
 * and the drive letter lower-cased (drives ignore case).
 */
function plainPath(value: string): string {
    return value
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
 * same relative path. Windows separators are read as such, and a percent-escape
 * as its character or, in a plain path (`docs/a%20b.md`), as it stands.
 */
export function sameFile(reported: string | undefined, path: string, root?: string): boolean {
    if (typeof reported !== 'string' || reported === '') return false;
    const decoded = decodedPath(reported);
    return isPathOf(plainPath(decoded), path, root) || (decoded !== reported && isPathOf(plainPath(reported), path, root));
}

function isPathOf(got: string, path: string, root: string | undefined): boolean {
    const want = relativePath(path);
    if (!ABSOLUTE.test(got)) return relativePath(got) === want;
    if (root === undefined) return got.endsWith('/' + want);
    let base = plainPath(decodedPath(root));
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
export function findingThread(finding: DiffFinding, text: DiffLines | undefined, skipped: DiffReviewSkip[]): DiffThread {
    let fitted: DiffFittedEdits | undefined;
    for (const fix of finding.fixes) {
        if (fitted) {
            skipped.push({ item: fix.item, reason: `alternative fix for ${shown(finding.id)} not shown` });
            continue;
        }
        fitted = fitEdits(text, finding.anchor, fix.edits);
        if (!fitted) skipped.push({ item: fix.item, reason: skipReason(`fix for ${shown(finding.id)} cannot be shown as a suggestion on its lines`) });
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

/** `lines` joined by `\n` without the blank lines at either end; inner indentation is kept. */
function withoutBlankEdges(lines: readonly string[]): string {
    const filled = (line: string): boolean => line.trim() !== '';
    const first = lines.findIndex(filled);
    if (first < 0) return '';
    let last = lines.length - 1;
    while (!filled(lines[last])) last--;
    return lines.slice(first, last + 1).join('\n');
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
 * The last closed suggestion block of `lines`, among the fenced blocks outside any quote or list
 * item, read as CommonMark reads them (a writer appends its block there, and a fence a list item
 * leaves open ends with the item); none when a suggestion fence after it is left open.
 */
function lastSuggestionBlock(lines: readonly string[], infoPattern: RegExp): SuggestionBlock | undefined {
    let found: SuggestionBlock | undefined;
    for (const { start, end } of topLevelFences(lines)) {
        const opening = fenceOpening(lines[start]);
        const info = opening && infoPattern.exec(opening.info);
        // A later suggestion cut off revises the earlier ones into something unknown: none acts.
        if (end < 0) return info ? undefined : found;
        if (opening && info) found = { start, end, opening, info };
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
    const fence = '`'.repeat(Math.max(3, longestTicks(text) + 1));
    const plain = linesAbove === undefined && linesBelow === undefined;
    const info = plain ? 'suggestion' : `suggestion:-${linesAbove ?? 0}+${linesBelow ?? 0}`;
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
 * e-mail addresses out, and not a name that goes on to a `/` or `@`: a package
 * (`@angular-devkit/build`) or a team, no part of which is a user.
 */
export const AT_USERNAME: DiffMentionSyntax = {
    pattern: /(?<![\w.+-])@(\w(?:[\w.-]*\w)?)(?=[.-]*(?:[^\w@/.-]|$))/g,
    write: (id) => `@${id}`,
};

/**
 * The ids a body calls, each once, in the order they first appear. Code and
 * quotes are skipped, as the viewer reads them ({@link proseOf}), so
 * `` `@Injectable` `` is not a mention, nor is a quoted one: a quote repeats
 * whom another message called, and an agent it names is not asked again.
 */
export function parseMentions(markdown: string, syntax: DiffMentionSyntax): string[] {
    const pattern = new RegExp(syntax.pattern.source, syntax.pattern.flags.includes('g') ? syntax.pattern.flags : syntax.pattern.flags + 'g');
    const ids = [...proseOf(markdown).matchAll(pattern)].flatMap((match) => match.slice(1).find(Boolean) ?? []);
    return [...new Set(ids)];
}

/**
 * `body` with every id of `mentions` spelled as the host's @mention text, so
 * the host notifies them (D15). A mention the body already spells is left
 * where it is, in any letter case, as the hosts match user names; the others,
 * one the body only quotes or shows as code too, are added as a last paragraph.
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
 * `thread` as a host that applies a suggestion to whole lines must write it. When a message
 * suggests a change to a selection, the anchor takes the selection's whole lines and each
 * suggestion becomes those lines with its text in place of the selection, so accepting it on
 * the host keeps the code around the selection.
 */
export function suggestionsOnWholeLines(thread: DiffThread): DiffThread {
    const { anchor } = thread;
    const selection = anchor.startColumn !== undefined || anchor.endColumn !== undefined;
    if (!selection || !thread.messages.some((message) => message.suggestion)) return thread;
    return {
        ...thread,
        anchor: { side: anchor.side, startLine: anchor.startLine, endLine: anchor.endLine, text: anchor.text },
        messages: thread.messages.map(({ suggestion, ...message }) =>
            suggestion ? { ...message, suggestion: { ...suggestion, text: suggestionText(selectionReplaced(anchor, suggestion.text).split(LINE_BREAK)) } } : message,
        ),
    };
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
 * line between. A fence or HTML block the markdown leaves open (a truncated or
 * streamed body) is closed first, or a reader would take the block for more of it.
 */
export function withBlock(markdown: string, block: string): string {
    if (markdown === '') return block;
    return `${closeOpenBlock(markdown)}\n\n${block}`;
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

/** A host id as text, empty when it is neither text nor a number. */
export function idText(value: unknown): string {
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/**
 * A host value as a reason shows it, its first 200 characters. Not `String` or a template: JSON can hold an object whose
 * own `toString` is not a function, on which both throw.
 */
export function shown(value: unknown): string {
    return isObject(value) ? 'an object' : String(value).slice(0, 200);
}

/** Skip every one of `items` for one `reason`. Not `push(...items)`, which overflows the argument limit on a bulk export. */
export function skipAll(skipped: DiffReviewSkip[], items: readonly unknown[], reason: string): void {
    for (const item of items) skipped.push({ item, reason });
}

const WEB_ADDRESS = /^https?:\/\//i;

/** The length of the longest run of backticks in `text`. */
function longestTicks(text: string): number {
    let longest = 0;
    for (const run of text.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
    return longest;
}

/** `text` as a code span no backtick or line break in it can end. */
function codeSpan(text: string): string {
    const line = text.replaceAll(/[\r\n]+/g, ' ');
    const ticks = '`'.repeat(longestTicks(line) + 1);
    // CommonMark takes one space off each end, which parts the text's own backticks from the span's.
    const pad = line.startsWith('`') || line.endsWith('`') ? ' ' : '';
    return ticks + pad + line + pad + ticks;
}

/**
 * `body` with the rule a finding broke named under it, linked when `url` is a web address: a log
 * can hold any other (`javascript:`), which not every markdown renderer refuses.
 */
export function withRule(body: string, rule: string, url: unknown): string {
    return withBlock(body, `Rule: ${ruleName(rule, url)}`);
}

function ruleName(rule: string, url: unknown): string {
    if (typeof url !== 'string' || !WEB_ADDRESS.test(url)) return codeSpan(rule);
    // What would end the link early.
    const address = url.replaceAll(/[\s()<>\\]/gu, (char) => {
        const encoded = encodeURIComponent(char);
        return encoded === char ? `%${char.codePointAt(0)?.toString(16)}` : encoded;
    });
    return `[${codeSpan(rule)}](${address})`;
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
 * Gives numbers not in `used`, one after the other: those above every one of them, or the lowest
 * left where `count` more would pass 2^53, past which adding one gives the same number again.
 */
export function freeNumbers(used: ReadonlySet<number>, count: number): () => number {
    // Not Math.max(...used): spreading a bulk export's ids overflows the argument limit.
    let last = Array.from(used).reduce((max, id) => Math.max(max, id), 0);
    if (last > Number.MAX_SAFE_INTEGER - count) last = 0;
    return () => {
        do last++;
        while (used.has(last));
        return last;
    };
}

/**
 * Numbers for the message ids of `threads`, for a host that keeps ids as
 * integers: one map per thread, as a message id need only be unique in its
 * thread. An id that is a decimal number keeps it unless an earlier thread
 * took it; any other gets the next of {@link freeNumbers}, in order, so written
 * comments never collide.
 */
export function hostNumbers(threads: readonly DiffThread[]): Map<string, number>[] {
    const numeric = (id: string): boolean => DECIMAL_ID.test(id) && Number.isSafeInteger(Number(id));
    const ids = threads.flatMap((thread) => thread.messages.map((message) => message.id));
    const next = freeNumbers(new Set(ids.filter(numeric).map(Number)), ids.length);
    const taken = new Set<number>();
    return threads.map((thread) => {
        const numbers = new Map<string, number>();
        for (const { id } of thread.messages) {
            if (numbers.has(id)) continue;
            const number = numeric(id) && !taken.has(Number(id)) ? Number(id) : next();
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
    const longest = Math.max(...entries.map(([name]) => name.length));
    return {
        // A log's own level is read for every finding: a longer one than any name is not walked for each.
        read: (level) => (typeof level === 'string' && level.length <= longest ? byName.get(level.toLowerCase()) : undefined),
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
    const author: DiffAuthor = { id: idText(input.id), name: input.name, kind: input.agent ? 'agent' : 'person' };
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

const keyOf = (value: DiffHostId): string | undefined => idText(value) || undefined;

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
            const time = Date.parse(textOf(keys.createdAt?.(item)));
            const replyTo = keyOf(keys.parentId(item));
            byId.set(id, { link: { item, id, ...(replyTo ? { replyTo } : {}) }, order, time });
        }
    });
    return byId;
}

/** A comment's thread: the id of its first comment, or why there is none. */
interface Placing {
    readonly root?: string;
    readonly reason?: string;
}

/**
 * The thread of `start`. A reply to an id two comments share is ambiguous: it may answer the one
 * that was skipped. Every comment passed on the way up has the same answer, so it is kept in
 * `known`: a long chain is climbed once, not once per reply.
 */
function rootOf<T>(
    start: Indexed<T>,
    byId: ReadonlyMap<string, Indexed<T>>,
    duplicates: ReadonlySet<string>,
    known: Map<string, Placing>,
): Placing {
    const climbed = new Set<string>();
    const climb = (): Placing => {
        let { id, replyTo } = start.link;
        for (;;) {
            const found = known.get(id);
            if (found) return found;
            if (climbed.has(id)) return { reason: 'reply cycle' };
            climbed.add(id);
            if (replyTo === undefined) return { root: id };
            if (duplicates.has(replyTo)) return { reason: `reply to ambiguous comment id ${replyTo}` };
            const parent = byId.get(replyTo);
            if (!parent) return { reason: `reply to unknown comment ${replyTo}` };
            ({ id, replyTo } = parent.link);
        }
    };
    const placing = climb();
    for (const id of climbed) known.set(id, placing);
    return placing;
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
    const ranked = [...replies].sort(timed ? byTime : byOrder).map((entry, rank): Ranked<T> => ({ entry, rank }));
    const placed = new Set([rootId]);
    const waiting = new Map<string, Ranked<T>[]>();
    const ordered: Indexed<T>[] = [];
    for (const next of ranked) {
        const parent = next.entry.link.replyTo ?? rootId;
        if (!placed.has(parent)) {
            const siblings = waiting.get(parent);
            if (siblings) siblings.push(next);
            else waiting.set(parent, [next]);
            continue;
        }
        // Placing it frees the replies that waited for it, all older than what is still to come: they go first, oldest first.
        const free = [next];
        for (let at = free.pop(); at; at = free.pop()) {
            const { id } = at.entry.link;
            ordered.push(at.entry);
            placed.add(id);
            // Newest first, so each goes at or near the end: inserted at the front, thousands take quadratic time.
            for (const reply of (waiting.get(id) ?? []).reverse()) insertOldestLast(free, reply);
            waiting.delete(id);
        }
    }
    return ordered;
}

/** A reply with its place in time order. */
interface Ranked<T> {
    readonly entry: Indexed<T>;
    readonly rank: number;
}

/** Add `reply` to `free`, which stays sorted with the oldest at its end. */
function insertOldestLast<T>(free: Ranked<T>[], reply: Ranked<T>): void {
    let low = 0;
    let high = free.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (free[middle].rank > reply.rank) low = middle + 1;
        else high = middle;
    }
    free.splice(low, 0, reply);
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
    const known = new Map<string, Placing>();
    for (const entry of byId.values()) {
        const { root, reason } = rootOf(entry, byId, duplicates, known);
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
        return `anchor lines ${shown(anchor.startLine)}..${shown(anchor.endLine)} are not a 1-based range`;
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
        return `anchor columns ${shown(startColumn)}..${shown(endColumn)} are not whole offsets inside their lines`;
    }
    const backwards = anchor.startLine === anchor.endLine && (startColumn ?? 0) > (endColumn ?? Infinity);
    return backwards ? `anchor columns ${startColumn}..${endColumn} run backwards` : undefined;
}

function anchorProblems(anchor: DiffAnchor | undefined): string[] {
    if (!isObject(anchor)) return ['it has no anchor'];
    const problems: string[] = [];
    if (!SIDES.has(anchor?.side)) problems.push(`anchor side ${shown(anchor?.side)} is not old or new`);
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
    const label = `message ${shown(message.id)}`;
    const problems = messagePartProblems(message).map((problem) => `${label} ${problem}`);
    if (!isText(message.id)) problems.push('a message has no id');
    else if (earlier.has(message.id)) problems.push(`${label} repeats an id`);
    if (typeof message.body !== 'string') problems.push(`${label} has no body`);
    const { mentions } = message;
    if (mentions !== undefined && !(Array.isArray(mentions) && mentions.every(isText))) {
        problems.push(`${label} mentions are not a list of author ids`);
    }
    if (!isText(message.createdAt) || !ISO_TIME.test(message.createdAt) || Number.isNaN(Date.parse(message.createdAt))) {
        problems.push(`${label} createdAt ${shown(message.createdAt)} is not an ISO 8601 time`);
    }
    if (message.replyTo !== undefined && !earlier.has(message.replyTo)) {
        problems.push(`${label} replies to ${shown(message.replyTo)}, not an earlier message of its thread`);
    }
    return problems;
}

/** Whether `value` is an object as JSON makes it, or a list: what a payload is walked through. */
function isPlain(value: unknown): value is Record<string, unknown> {
    if (!isObject(value)) return false;
    const proto: unknown = Object.getPrototypeOf(value);
    return Array.isArray(value) || proto === Object.prototype || proto === null;
}

/** Every object and list of a payload. A loop, not recursion: it may nest deeper than the call stack. */
function partsOf(data: unknown): Set<Record<string, unknown>> {
    const parts = new Set<Record<string, unknown>>();
    const waiting: unknown[] = [data];
    while (waiting.length > 0) {
        const value = waiting.pop();
        if (!isPlain(value) || parts.has(value)) continue;
        parts.add(value);
        for (const key of Object.keys(value)) waiting.push(value[key]);
    }
    return parts;
}

/** A payload a converter can read as its types say, and what each copied part of it was. */
interface Printable<T> {
    readonly data: T;
    readonly originals: ReadonlyMap<unknown, unknown>;
}

/**
 * `data` with every object able to become text. JSON can hold one that cannot, whose `toString` is
 * no function (Bitbucket Data Center sends its paths so), and a template, `Date.parse` or a sum
 * throws on it wherever a host was expected to send text or a number. Nothing is copied when
 * there is none.
 */
function printable<T>(data: T): Printable<T> {
    const parts = partsOf(data);
    const mute = (part: Record<string, unknown>): boolean => typeof part['toString'] !== 'function';
    const copies = new Map<unknown, Record<string, unknown>>();
    if (!Array.from(parts).some(mute)) return { data, originals: copies };
    for (const part of parts) copies.set(part, Array.isArray(part) ? (part.slice() as unknown as Record<string, unknown>) : { ...part });
    for (const [part, copy] of copies) {
        // Assigning `__proto__` would set the prototype; no host field has that name.
        for (const key of Object.keys(copy)) if (key !== '__proto__') copy[key] = copies.get(copy[key]) ?? copy[key];
        if (mute(part as Record<string, unknown>)) Object.defineProperty(copy, Symbol.toPrimitive, { value: () => '[object Object]' });
    }
    return { data: copies.get(data) as T, originals: new Map(Array.from(copies, ([part, copy]) => [copy, part])) };
}

/** Starts the reason a payload was skipped whole because reading it threw. */
const GAVE_UP = 'the data could not be read';

/**
 * How every format reads: `read` is given data it can take at its word ({@link printable}), what it
 * answers is checked ({@link validRead}), and skipped items are the ones the app passed in. Should
 * it throw all the same, the data is skipped whole with the reason: `read` always answers. What it
 * may copy is limited ({@link takeText}); past that, what is left out is listed, and why.
 */
export function readHost<T>(data: T, read: (data: T) => DiffReviewRead): DiffReviewRead {
    const outer = copyBudget;
    const budget = { left: MAX_COPIED_TEXT };
    copyBudget = budget;
    try {
        const safe = printable(data);
        const { threads, skipped } = validRead(read(safe.data));
        const items = skipped.map((skip) => ({ ...skip, item: safe.originals.get(skip.item) ?? skip.item }));
        if (budget.left <= 0) items.push({ item: data, reason: COPIED_ALL });
        return { threads, skipped: items };
    } catch (error) {
        return { threads: [], skipped: [{ item: data, reason: `${GAVE_UP}: ${thrown(error)}` }] };
    } finally {
        copyBudget = outer;
    }
}

/**
 * The threads the viewer can render, each other one listed in `skipped`
 * with what is wrong with it. {@link readHost} ends here, whatever the host sent.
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
    if (!STATES.has(thread.state)) problems.push(`state ${shown(thread.state)} is not open or resolved`);
    if (thread.severity !== undefined && !SEVERITIES.has(thread.severity)) problems.push(`severity ${shown(thread.severity)} is unknown`);
    if (thread.outdated !== undefined && typeof thread.outdated !== 'boolean') problems.push('outdated is not a boolean');
    const messages: readonly DiffMessage[] = Array.isArray(thread.messages) ? thread.messages : [];
    if (messages.length === 0) problems.push('it has no messages');
    const earlier = new Set<string>();
    for (const message of messages) {
        problems.push(...messageProblems(message, earlier));
        earlier.add(message?.id);
    }
    return problems.map((problem) => `thread ${shown(thread.id)}: ${problem}`);
}

/** Whether two suggestion texts give the same lines (a final break is not a line). */
const sameLines = (a: string, b: string): boolean => splitLines(a).join('\n') === splitLines(b).join('\n');

const MESSAGE_PLACES = new WeakMap<readonly DiffMessage[], ReadonlyMap<string, number>>();

/** Where each message of a thread is, the first of an id: read once per list, as every reply asks. */
function messagePlaces(messages: readonly DiffMessage[]): ReadonlyMap<string, number> {
    const kept = MESSAGE_PLACES.get(messages);
    if (kept) return kept;
    const places = new Map<string, number>();
    messages.forEach(({ id }, i) => {
        if (!places.has(id)) places.set(id, i);
    });
    MESSAGE_PLACES.set(messages, places);
    return places;
}

/** The 0-based position of the message a message answers, so renumbered ids still compare. */
const replyIndex = (thread: DiffThread, message: DiffMessage): number | undefined =>
    message.replyTo === undefined ? undefined : messagePlaces(thread.messages).get(message.replyTo) ?? -1;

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
    const match = matcher(after);
    return before.flatMap((thread) => {
        const other = match(thread);
        const fields = other ? changedFields(thread, other) : DIFF_REVIEW_FIELDS;
        return fields.map((field) => ({ threadId: thread.id, field }));
    });
}

/** What a thread may share with the one it was written from, the most telling first: all three of id, place and start time, then two, then one. */
const SHARED: readonly (readonly ('id' | 'place' | 'time')[])[] = [['id', 'place', 'time'], ['id', 'place'], ['id', 'time'], ['place', 'time'], ['id'], ['place'], ['time']];

function sharedKeys(thread: DiffThread): readonly string[] {
    const { side, startLine, endLine } = thread.anchor;
    const parts = { id: thread.id, place: `${side} ${startLine} ${endLine}`, time: thread.messages[0]?.createdAt };
    return SHARED.map((names, i) => JSON.stringify([i, ...names.map((name) => parts[name])]));
}

/**
 * Finds the re-read thread each written one became: the first left sharing the most of id, place
 * and start time, none when it shares none. Looked up by what they share, not by comparing every pair.
 */
function matcher(after: readonly DiffThread[]): (thread: DiffThread) => DiffThread | undefined {
    const left = new Set(after.keys());
    // Each key's threads, last first, so the first one left is at the end.
    const byKey = new Map<string, number[]>();
    for (let i = after.length - 1; i >= 0; i--) {
        for (const key of sharedKeys(after[i])) {
            const list = byKey.get(key);
            if (list) list.push(i);
            else byKey.set(key, [i]);
        }
    }
    const firstLeft = (key: string): number => {
        const list = byKey.get(key) ?? [];
        while (list.length > 0 && !left.has(list.at(-1) ?? -1)) list.pop();
        return list.at(-1) ?? Infinity;
    };
    return (thread) => {
        const [all, idPlace, idTime, placeTime, ...single] = sharedKeys(thread);
        for (const keys of [[all], [idPlace, idTime, placeTime], single]) {
            const found = Math.min(...keys.map(firstLeft));
            if (found === Infinity) continue;
            left.delete(found);
            return after[found];
        }
        return undefined;
    };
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
        // Answered only by giving up on all of it: one bad value lost every good thread.
        const gaveUp = read.skipped.find((skip) => skip.reason.startsWith(GAVE_UP));
        if (gaveUp) return [`${gaveUp.reason}, on ${what}`];
        return readProblems({}, read).map((problem) => `${problem}, on ${what}`);
    });
}

/** `String(…)`, a template and `Date.parse` all throw on it, and JSON can hold it. */
const UNPRINTABLE = { toString: null, valueOf: null };

/**
 * Copies of `data`, each broken in one place at any depth: a value replaced by `null`, by a
 * value of another JSON type or by an object that cannot be text, or a `null` added first or last to a list.
 */
function brokenCopies(data: unknown, path: string): Malformed[] {
    const other = otherType(data);
    const here: Malformed[] = [
        { data: null, what: `${path} set to null` },
        { data: other, what: `${path} set to ${Array.isArray(data) ? 'an object of its entries' : JSON.stringify(other)}` },
        { data: UNPRINTABLE, what: `${path} set to an object that cannot be text` },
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

