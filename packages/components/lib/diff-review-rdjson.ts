/**
 * reviewdog Diagnostic Format (rdjson / rdjsonl) → `DiffThread`s (import only).
 *
 * Checked against reviewdog's `proto/rdf/reviewdog.proto`, its JSON schema
 * and the rdf README (github.com/reviewdog/reviewdog, 2026-12-13). The format
 * is marked "Proposed / Experimental" there.
 *
 * - Reads a `DiagnosticResult` (`{ source, severity, diagnostics }`, rdjson)
 *   or the diagnostics of an rdjsonl stream, parsed one per line, as an array.
 * - Each diagnostic about the review's file is a one-message thread written
 *   by its source as an agent (D5): the diagnostic's `source.name`, else the
 *   result's, else the format's `source` option. The body is the message, then
 *   the rule `code`, linked to its `url`.
 * - Severity: the diagnostic's, else the result's: `ERROR`, `WARNING`,
 *   `INFO` (or 1–3). `UNKNOWN_SEVERITY` (0) is what proto3 JSON writes for
 *   an unset severity, so it falls back too; with neither the thread is neutral.
 * - proto3 JSON also writes an unset line or column as 0 and an unset `end`
 *   as `{}`: those are read as absent.
 * - Positions: lines and columns start at 1; a column counts UTF-8 bytes and
 *   is converted to UTF-16; the end is exclusive. Without columns a range is
 *   line-wise: `start` alone is that line, `start`..`end` runs to the end of
 *   the end line, its break included. A column alone at the start with no end
 *   is an insertion point.
 * - A line-wise suggestion's text is whole lines, with or without the last
 *   break (reviewdog's diff parser leaves it out).
 * - `suggestions` together are the fix: the edits become the suggestion when
 *   they fit the lines (see `findingThread`), otherwise they are skipped.
 * - Thread ids: `<source>#<n>`, n the diagnostic's 1-based position. Threads
 *   are open (the format has no resolved state). Time: the format's
 *   `createdAt` option, else the time of reading (the format carries none).
 */

import type { DiffSeverity, DiffThread } from './diff-review';
import {
    RDJSON_SEVERITY,
    buildAuthor,
    findingThread,
    rangeAnchor,
    sameFile,
    utf16Column,
    contextLines,
    withRule,
    idText,
    takeText,
    skipReason,
    type DiffFindingFix,
    type DiffReviewContext,
    type DiffReviewFormat,
    type DiffReviewRead,
    type DiffReviewSkip,
    type DiffTextRange,
    isObject,
    listOf,
    textOf,
    readHost,
} from './diff-review-format';

/** `Position`: 1-based line, 1-based column in UTF-8 bytes. */
export interface RdjsonPosition {
    readonly line?: number;
    readonly column?: number;
}

/** `Range`: `end` exclusive, optional. */
export interface RdjsonRange {
    readonly start: RdjsonPosition;
    readonly end?: RdjsonPosition;
}

export interface RdjsonLocation {
    readonly path: string;
    readonly range?: RdjsonRange;
}

/** `Severity`, by name or number. */
export type RdjsonSeverity = 'UNKNOWN_SEVERITY' | 'ERROR' | 'WARNING' | 'INFO' | 0 | 1 | 2 | 3;

export interface RdjsonSource {
    readonly name: string;
    readonly url?: string;
}

export interface RdjsonCode {
    readonly value: string;
    readonly url?: string;
}

/** `Suggestion`: replace `range` with `text`; an empty range inserts. */
export interface RdjsonSuggestion {
    readonly range: RdjsonRange;
    readonly text: string;
}

/** `Diagnostic`. */
export interface RdjsonDiagnostic {
    readonly message: string;
    readonly location: RdjsonLocation;
    readonly severity?: RdjsonSeverity;
    readonly source?: RdjsonSource;
    readonly code?: RdjsonCode;
    readonly suggestions?: readonly RdjsonSuggestion[];
    readonly original_output?: string;
}

/** `DiagnosticResult` (rdjson). */
export interface RdjsonResult {
    readonly source?: RdjsonSource;
    readonly severity?: RdjsonSeverity;
    readonly diagnostics: readonly RdjsonDiagnostic[];
}

/** An rdjson result, or the diagnostics of an rdjsonl stream. */
export type RdjsonInput = RdjsonResult | readonly RdjsonDiagnostic[];

/** Options of {@link rdjsonFormat}. */
export interface RdjsonFormatOptions {
    /** The tool's name when neither the diagnostic nor the result names its source. Default `reviewdog`. */
    readonly source?: string;
    /** The time of every finding. Default: the time of reading. */
    readonly createdAt?: string;
    /**
     * The repository root the tool ran in, as a path or `file://` URI. With it an absolute
     * path must be this root plus the review's path; without it any absolute path ending in
     * the review's path matches, which in a monorepo takes in another package's file too.
     */
    readonly root?: string;
}

const NUMBERED_SEVERITY: readonly (DiffSeverity | undefined)[] = [undefined, 'error', 'warning', 'info'];

function severity(level: RdjsonSeverity | undefined): DiffSeverity | undefined {
    return typeof level === 'number' ? NUMBERED_SEVERITY[level] : RDJSON_SEVERITY.read(level);
}

/** A 1-based UTF-8 byte column as a UTF-16 offset into `line`. */
const column = (line: string, byte: number): number | undefined => utf16Column(line, byte - 1, 'utf8');

/**
 * An rdjson range as a 0-based UTF-16 range over `lines`, or `undefined` when
 * it is not inside them. Line-wise without columns; the end of the end line
 * when only the end lacks one.
 */
function toRange(given: RdjsonRange | undefined, lines: readonly string[]): DiffTextRange | undefined {
    const range = setRange(given);
    const startLine = range?.start.line ?? 0;
    const startText = lineAt(lines, startLine);
    if (!range || startText === undefined) return undefined;
    const { start, end } = range;
    if (start.column === undefined && end?.column === undefined) return lineWise(startLine, startText, end?.line);
    const startColumn = start.column === undefined ? 0 : column(startText, start.column);
    // No end: an insertion point at the start.
    const { endLine, endColumn } = end ? endOf(end, startLine, lines) : { endLine: startLine, endColumn: startColumn };
    return startColumn === undefined || endColumn === undefined ? undefined : { startLine, startColumn, endLine, endColumn };
}

/** A number proto3 JSON did set: its 0 is the unset value. */
const set = (value: number | undefined): number | undefined => value || undefined;

/** The range with proto3's unset values (0, an empty `end`) left out; `undefined` without a start. */
function setRange(range: RdjsonRange | undefined): RdjsonRange | undefined {
    if (!range?.start) return undefined;
    const position = ({ line, column }: RdjsonPosition): RdjsonPosition => ({ line: set(line), column: set(column) });
    const end = range.end && position(range.end);
    return { start: position(range.start), ...(end?.line ?? end?.column ? { end } : {}) };
}

/** The 1-based line's text, `undefined` past the file. */
function lineAt(lines: readonly string[], line: number): string | undefined {
    return Number.isInteger(line) && line >= 1 && line <= lines.length ? lines[line - 1] : undefined;
}

/** A range without columns: the start line alone, without its break, or through the end line, its break included. */
function lineWise(startLine: number, startText: string, endLine: number | undefined): DiffTextRange {
    if (endLine === undefined) return { startLine, startColumn: 0, endLine: startLine, endColumn: startText.length };
    return { startLine, startColumn: 0, endLine: endLine + 1, endColumn: 0 };
}

/** Where a range with columns ends: its byte column converted, or the end of its line without one. */
function endOf(end: RdjsonPosition, startLine: number, lines: readonly string[]): { endLine: number; endColumn: number | undefined } {
    const endLine = end.line ?? startLine;
    const endText = lineAt(lines, endLine);
    // Column 1 of the line after the last: the end of the file, break included.
    if (endText === undefined) return { endLine, endColumn: end.column === 1 ? 0 : undefined };
    return { endLine, endColumn: end.column === undefined ? endText.length : column(endText, end.column) };
}

/**
 * A suggestion's text as an edit of its range. A line-wise range takes in the end
 * line's break, but reviewdog's own producers (its diff parser) write the new lines
 * joined without a final break, as the proto's `"abc\r\ndef"` example reads: the
 * break is put back, unless the text deletes the lines or already ends in one.
 */
function lineText(suggestion: RdjsonSuggestion): string {
    const text = textOf(suggestion.text);
    const range = setRange(suggestion.range);
    // Only a start..end range takes in a break; `start` alone is the line without its own.
    const lineWise = range?.end?.line !== undefined && range.start.column === undefined && range.end.column === undefined;
    return lineWise && text !== '' && !text.endsWith('\n') ? text + '\n' : text;
}

/** The diagnostic's suggestions as one fix, all or nothing: a suggestion outside the file is skipped with the rest. */
function suggestionFixes(diagnostic: RdjsonDiagnostic, scope: Scope, skipped: DiffReviewSkip[]): DiffFindingFix[] {
    const suggestions = listOf(diagnostic.suggestions);
    const edits = suggestions.flatMap((suggestion) => {
        const range = toRange(suggestion?.range, scope.lines);
        return range ? [{ range, text: lineText(suggestion) }] : [];
    });
    if (edits.length === suggestions.length) return edits.length > 0 ? [{ item: suggestions, edits }] : [];
    skipped.push({ item: suggestions, reason: 'suggestion range is not in the file' });
    return [];
}

/** Fenced code, a code span, an escape, or a `<` that would open a tag; `<https://…>` is a link. */
const CODE_OR_TAG = /(`{3,})[\s\S]*?(?:\1|$)|`[^`\n]+`|\\.|<https?:|<(?=[A-Za-z/!?])/g;

/**
 * The message as reviewdog posts it, as markdown, but with no HTML in it: linters write types
 * (`Promise<void>`), whose `<void>` would vanish as an unknown tag.
 */
const messageText = (message: string): string => message.replaceAll(CODE_OR_TAG, (found) => (found === '<' ? String.raw`\<` : found));

function body(diagnostic: RdjsonDiagnostic): string {
    const { code } = diagnostic;
    const rule = idText(code?.value);
    const text = messageText(diagnostic.message);
    if (!rule) return text;
    return withRule(text, rule, code?.url);
}

interface Scope {
    readonly result?: RdjsonResult;
    readonly ctx: DiffReviewContext;
    readonly lines: readonly string[];
    readonly source: string;
    readonly createdAt: string;
    readonly root?: string;
}

/** One diagnostic as a thread, `undefined` when it is about another file, or skipped with its reason. */
function readDiagnostic(diagnostic: RdjsonDiagnostic, index: number, scope: Scope, skipped: DiffReviewSkip[]): DiffThread | undefined {
    if (!sameFile(diagnostic.location?.path, scope.ctx.path, scope.root)) return undefined;
    const range = toRange(diagnostic.location.range, scope.lines);
    const anchor = range && rangeAnchor('new', scope.lines, range);
    const skip = (reason: string): undefined => {
        skipped.push({ item: diagnostic, reason: skipReason(reason) });
        return undefined;
    };
    if (!textOf(diagnostic.message)) return skip('diagnostic has no message');
    if (!anchor) return skip('diagnostic range is not in the file');
    const name = diagnostic.source?.name || scope.result?.source?.name || scope.source;
    if (!takeText(textOf(name).length)) return skip('the source name is too long to repeat');
    const finding = {
        id: `${name}#${index + 1}`,
        anchor,
        severity: severity(diagnostic.severity) ?? severity(scope.result?.severity),
        state: 'open' as const,
        author: buildAuthor({ id: name, name, agent: { product: name } }),
        body: body(diagnostic),
        createdAt: scope.createdAt,
        fixes: suggestionFixes(diagnostic, scope, skipped),
    };
    return findingThread(finding, scope.lines, skipped);
}

function read(data: RdjsonInput, ctx: DiffReviewContext, options: RdjsonFormatOptions): DiffReviewRead {
    const result = Array.isArray(data) ? undefined : (data as RdjsonResult | null | undefined);
    const diagnostics: unknown = result ? result.diagnostics ?? [] : data;
    if (!Array.isArray(diagnostics)) return { threads: [], skipped: [{ item: data, reason: 'not an rdjson result or rdjsonl diagnostics' }] };
    const scope: Scope = {
        result: result ?? undefined,
        ctx,
        lines: contextLines(ctx, 'new') ?? [],
        source: options.source ?? 'reviewdog',
        createdAt: options.createdAt ?? new Date().toISOString(),
        root: options.root,
    };
    const threads: DiffThread[] = [];
    const skipped: DiffReviewSkip[] = [];
    (diagnostics as readonly RdjsonDiagnostic[]).forEach((diagnostic, i) => {
        if (!isObject(diagnostic)) {
            skipped.push({ item: diagnostic, reason: 'not a diagnostic' });
            return;
        }
        const thread = readDiagnostic(diagnostic, i, scope, skipped);
        if (thread) threads.push(thread);
    });
    return { threads, skipped };
}

/** The reviewdog rdjson / rdjsonl import format: every diagnostic about the file becomes an agent's thread. */
export function rdjsonFormat(options: RdjsonFormatOptions = {}): DiffReviewFormat<RdjsonInput> {
    return { id: 'rdjson', read: (data, ctx) => readHost(data, (safe) => read(safe, ctx, options)) };
}
