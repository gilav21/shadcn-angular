/**
 * SARIF 2.1.0 static-analysis results → `DiffThread`s (import only).
 *
 * Checked against the OASIS SARIF 2.1.0 Errata 01 standard and its JSON
 * schema (docs.oasis-open.org, 2026-12-13): §3.27 result, §3.30 region,
 * §3.14.27 columnKind, §3.19 toolComponent, §3.55–3.57 fix, artifactChange,
 * replacement.
 *
 * - Each result about the review's file is a thread with one message, written
 *   by the tool as an agent (D5): `tool.driver.name`, with its
 *   `semanticVersion` or `version` as the model. The body is the message
 *   (markdown when given, else text, or the rule's message string filled
 *   with the arguments), then the rule id, linked to the rule's `helpUri`.
 * - Severity: the result's `level`; absent, the rule's
 *   `defaultConfiguration.level`, else `warning` (§3.27.10). A result whose
 *   `kind` is not `fail` defaults to `none`, a neutral thread. `pass` and
 *   `notApplicable` results are not findings and are skipped.
 * - Where: the first location's `physicalLocation`; the file matches by its
 *   `artifactLocation.uri` (or the run's `artifacts[index]`), relative or
 *   absolute (under the `root` option when given). Regions are 1-based with an exclusive `endColumn`; columns count
 *   in the run's `columnKind`, UTF-16 code units when it is absent. A region
 *   without columns is its lines whole; one ending at column 1 of the next
 *   line ends with the line before it.
 * - Resolved: suppressed (a suppression not `underReview` or `rejected`), or
 *   `baselineState: 'absent'` (the result is gone).
 * - A fix becomes the suggestion when its replacements touch only this file
 *   and fit its lines (see `findingThread`); others are listed in `skipped`.
 * - Thread ids: the result's `guid`, else `<tool>#<run>.<result>` (1-based).
 * - Time: the run's invocation end (or start) time; without one, the
 *   format's `createdAt` option, else the time of reading.
 */

import { SARIF_SEVERITY, buildAuthor, isObject, listOf, objectsOf, textOf, readHost, findingThread, rangeAnchor, sameFile, utf16Column, contextLines, idText, takeText, skipReason, withRule, type DiffColumnUnit, type DiffFindingFix, type DiffReviewContext, type DiffReviewFormat, type DiffReviewRead, type DiffReviewSkip, type DiffTextRange } from './diff-review-format';
import type { DiffAuthor, DiffThread } from './diff-review';

/** `message` / `multiformatMessageString`. */
export interface SarifMessage {
    readonly text?: string;
    readonly markdown?: string;
    readonly id?: string;
    readonly arguments?: readonly string[];
}

/** `region`: 1-based lines and columns, `endColumn` exclusive. */
export interface SarifRegion {
    readonly startLine?: number;
    readonly startColumn?: number;
    readonly endLine?: number;
    readonly endColumn?: number;
    readonly charOffset?: number;
    readonly charLength?: number;
}

/** `artifactLocation`. */
export interface SarifArtifactLocation {
    readonly uri?: string;
    readonly uriBaseId?: string;
    readonly index?: number;
}

export interface SarifPhysicalLocation {
    readonly artifactLocation?: SarifArtifactLocation;
    readonly region?: SarifRegion;
}

export interface SarifLocation {
    readonly physicalLocation?: SarifPhysicalLocation;
}

/** `replacement`: the region to delete and what to insert there. */
export interface SarifReplacement {
    readonly deletedRegion: SarifRegion;
    readonly insertedContent?: { readonly text?: string };
}

export interface SarifArtifactChange {
    readonly artifactLocation: SarifArtifactLocation;
    readonly replacements: readonly SarifReplacement[];
}

export interface SarifFix {
    readonly description?: SarifMessage;
    readonly artifactChanges: readonly SarifArtifactChange[];
}

export interface SarifSuppression {
    readonly kind?: 'inSource' | 'external';
    readonly status?: 'accepted' | 'underReview' | 'rejected';
}

export type SarifLevel = 'none' | 'note' | 'warning' | 'error';

/** `toolComponentReference`: the part of the tool that holds a rule; without one, its driver. */
export interface SarifToolComponentReference {
    readonly name?: string;
    readonly index?: number;
    readonly guid?: string;
}

/** `reportingDescriptorReference`. */
export interface SarifRuleReference {
    readonly id?: string;
    readonly index?: number;
    readonly toolComponent?: SarifToolComponentReference;
}

/** `result`. */
export interface SarifResult {
    readonly ruleId?: string;
    readonly ruleIndex?: number;
    readonly rule?: SarifRuleReference;
    readonly kind?: 'pass' | 'open' | 'informational' | 'notApplicable' | 'review' | 'fail';
    readonly level?: SarifLevel;
    readonly message: SarifMessage;
    readonly locations?: readonly SarifLocation[];
    readonly guid?: string;
    readonly suppressions?: readonly SarifSuppression[] | null;
    readonly baselineState?: 'new' | 'unchanged' | 'updated' | 'absent';
    readonly fixes?: readonly SarifFix[];
}

/** `reportingDescriptor`, the fields a review needs. */
export interface SarifRule {
    readonly id: string;
    readonly name?: string;
    readonly helpUri?: string;
    readonly defaultConfiguration?: { readonly level?: SarifLevel };
    readonly messageStrings?: Readonly<Record<string, SarifMessage>>;
}

/** `toolComponent`. */
export interface SarifToolComponent {
    readonly name: string;
    readonly guid?: string;
    readonly fullName?: string;
    readonly version?: string;
    readonly semanticVersion?: string;
    readonly informationUri?: string;
    readonly rules?: readonly SarifRule[];
}

/** `run`. */
export interface SarifRun {
    /** `extensions`: plugins and rule packs with rules of their own. */
    readonly tool: { readonly driver: SarifToolComponent; readonly extensions?: readonly SarifToolComponent[] | null };
    readonly results?: readonly SarifResult[] | null;
    readonly columnKind?: 'utf16CodeUnits' | 'unicodeCodePoints';
    readonly invocations?: readonly { readonly startTimeUtc?: string; readonly endTimeUtc?: string }[];
    readonly artifacts?: readonly { readonly location?: SarifArtifactLocation }[];
    /** §3.14.14: what each `uriBaseId` stands for. */
    readonly originalUriBaseIds?: Readonly<Record<string, SarifArtifactLocation>>;
}

/** `sarifLog`. */
export interface SarifLog {
    readonly version: string;
    readonly $schema?: string;
    readonly runs: readonly SarifRun[] | null;
}

/** Options of {@link sarifFormat}. */
export interface SarifFormatOptions {
    /** The time of a result when its run has no invocation time. Default: the time of reading. */
    readonly createdAt?: string;
    /**
     * The repository root the tool ran in, as a path or `file://` URI. With it an absolute
     * path must be this root plus the review's path; without it any absolute path ending in
     * the review's path matches, which in a monorepo takes in another package's file too.
     */
    readonly root?: string;
}

const NOT_FINDINGS: ReadonlySet<string | undefined> = new Set(['pass', 'notApplicable']);
const OPEN_SUPPRESSIONS: ReadonlySet<string> = new Set(['underReview', 'rejected']);

/** What a run's results share: the tool, its rules, its column unit, its time. */
interface RunScope {
    readonly run: SarifRun;
    readonly ruleOf: (result: SarifResult) => SarifRule | undefined;
    readonly number: number;
    readonly author: DiffAuthor;
    readonly unit: DiffColumnUnit;
    readonly createdAt: string;
    readonly ctx: DiffReviewContext;
    readonly lines: readonly string[];
    readonly root?: string;
}

/** `items` by a text key, the first of each: looked up once per result, so not searched each time. */
function byKey<T>(items: readonly T[], keyOf: (item: T) => unknown): ReadonlyMap<unknown, T> {
    const found = new Map<unknown, T>();
    for (const item of items) {
        const key = isObject(item) ? keyOf(item) : undefined;
        if (typeof key === 'string' && !found.has(key)) found.set(key, item);
    }
    return found;
}

/** §3.27.5: a result's id is its rule's, or has one more part (`CA1000/1` of `CA1000`). */
const parentId = (id: string): string => id.slice(0, Math.max(0, id.lastIndexOf('/')));

/**
 * Finds the rule of each result of `run`: in the extension the result names (§3.52, CodeQL's
 * rule packs) or else in the driver, by its index, or by its id when the index leads to another rule.
 */
function ruleFinder(run: SarifRun): (result: SarifResult) => SarifRule | undefined {
    const extensions = listOf(run.tool.extensions);
    const byGuid = byKey(extensions, (extension) => extension.guid);
    const byName = byKey(extensions, (extension) => extension.name);
    const rulesById = new Map<SarifToolComponent, ReadonlyMap<unknown, SarifRule>>();
    const holderOf = ({ index, guid, name }: SarifToolComponentReference): SarifToolComponent =>
        (index === undefined ? undefined : extensions[index]) ?? byGuid.get(guid) ?? byName.get(name) ?? run.tool.driver;
    return (result) => {
        const holder = holderOf(result.rule?.toolComponent ?? {});
        const rules = listOf(holder.rules);
        const index = result.rule?.index ?? result.ruleIndex;
        const id = idText(result.rule?.id ?? result.ruleId);
        const indexed = index === undefined ? undefined : rules[index];
        if (isObject(indexed) && (!id || indexed.id === id || indexed.id === parentId(id))) return indexed;
        const known = rulesById.get(holder) ?? byKey(rules, (rule) => rule.id);
        rulesById.set(holder, known);
        return known.get(id) ?? known.get(parentId(id));
    };
}

/**
 * An embedded link (§3.11.6), or a code span, in which nothing is one. Bounded, so a text of
 * brackets alone reads in linear time.
 */
const CODE_OR_LINK = /`[^`\n]+`|\[((?:[^[\]\\\n]|\\.){1,500})\]\(([^()\s]{1,2000})\)/g;
/** A link to one of the result's related locations, by its id: it leads nowhere outside the log. */
const LOCATION_ID = /^\d+$/;
const WEB_LINK = /^https?:\/\//i;

/** `text` with its code spans kept, its links read by `link`, and what is between them by `between`, given what follows it. */
function mapText(text: string, link: (label: string, target: string, whole: string) => string, between: (part: string, next: string) => string): string {
    let out = '';
    let at = 0;
    for (const match of text.matchAll(CODE_OR_LINK)) {
        const [whole] = match;
        const label = match.at(1);
        out += between(text.slice(at, match.index), whole) + (label === undefined ? whole : link(label, match[2], whole));
        at = match.index + whole.length;
    }
    return out + between(text.slice(at), '');
}

const WORD = /[\p{L}\p{N}]/u;
/** What opens a tag after `<`, an entity after `&`, and an escape or a hard break after a backslash. */
const TAG_START = /[A-Za-z/!?]/;
const ENTITY_REST = /^#?\w{1,40};/;
const ESCAPABLE = /[^\w ]|_/;

/** Whether markdown would read the character at `at` as more than itself; `after` is what follows `text`. */
function isMarkup(text: string, at: number, after: string): boolean {
    const next = text.charAt(at + 1);
    switch (text[at]) {
        case '<': return TAG_START.test(next);
        case '&': return ENTITY_REST.test(text.slice(at + 1, at + 43));
        // The middle of a link, or the end of a link definition's label.
        case ']': return next === '(' || next === '[' || next === ':';
        // Before a link, it would make it an image, which loads its address.
        case '!': return next === '' && after.startsWith('[');
        // At the end what follows is a code span or a link.
        case '\\': return next === '' || ESCAPABLE.test(next);
        default: return true;
    }
}

/** `text` with the characters markdown would read inside a line escaped, and no others: an app without a markdown component shows the body as it is. */
function escapeInline(text: string, after = ''): string {
    return text.replaceAll(/[*_~]+|[\\`<&\]!]/g, (found: string, at: number) => {
        if (!/[*_~]/.test(found)) return isMarkup(text, at, after) ? '\\' + found : found;
        // An underscore between letters (snake_case) and a lone tilde (~/src) mark nothing.
        const inWord = found.startsWith('_') && WORD.test(text.charAt(at - 1)) && WORD.test(text.charAt(at + found.length));
        return inWord || found === '~' ? found : Array.from(found, (mark) => '\\' + mark).join('');
    });
}

/** Text that would make its line a block of its own: a heading, a list item, a quote, an underline, a table's row. */
const BLOCK_START = /^(?:#{1,6}(?:\s|$)|[-+](?:\s|$)|-[-:|]|:-|[>=|])/;
/** The number of an ordered list item. */
const ORDINAL = /^\d{1,9}(?=[.)](?:\s|$))/;

/** A line that stays text: no block opens in it, and its indent is under the four columns that make code. */
function escapeLine(line: string): string {
    const text = line.trimStart();
    const indent = line.slice(0, line.length - text.length);
    const kept = indent.includes('\t') ? '   ' : indent.slice(0, 3);
    if (BLOCK_START.test(text)) return `${kept}\\${text}`;
    const ordinal = ORDINAL.exec(text)?.[0];
    return ordinal ? `${kept}${ordinal}\\${text.slice(ordinal.length)}` : kept + text;
}

/** Plain text (§3.11.3) as markdown that shows it as written: its characters, and its line breaks. */
function plainAsMarkdown(text: string): string {
    const link = (label: string, target: string, whole: string): string => {
        const written = label.replaceAll(/\\([[\]\\])/g, '$1');
        if (LOCATION_ID.test(target)) return escapeInline(written);
        if (!WEB_LINK.test(target)) return escapeInline(whole);
        // Every bracket escaped, or one of the label's could end it.
        const shown = written.split(/([[\]])/).map((part) => (part === '[' || part === ']' ? '\\' + part : escapeInline(part)));
        return `[${shown.join('')}](${target})`;
    };
    const lines = mapText(text.replaceAll(/\r\n?/g, '\n'), link, escapeInline).split('\n').map(escapeLine);
    // Two spaces before a break keep it; a blank line parts paragraphs as it is.
    return lines.map((line, i) => (line.trim() && lines[i + 1]?.trim() ? line + '  ' : line)).join('\n');
}

/** The most text a message's arguments may add: a few placeholders and one long argument could otherwise fill the memory. */
const MAX_ARGUMENT_TEXT = 100_000;

/** The message, from the result or the rule's message strings, with `{0}`… filled in, as markdown; `undefined` when its arguments add more than {@link MAX_ARGUMENT_TEXT}, or than the read may copy. */
function messageText(result: SarifResult, rule: SarifRule | undefined): string | undefined {
    const message = result.message ?? {};
    const template = message.id ? rule?.messageStrings?.[message.id] : undefined;
    const markdown = message.markdown ?? (message.text === undefined ? template?.markdown : undefined);
    let added = 0;
    // §3.11.5: `{{` and `}}` are literal braces; only `{n}` is a placeholder.
    const text = textOf(markdown ?? message.text ?? template?.text).replaceAll(/\{\{|\}\}|\{(\d+)\}/g, (found, index: string | undefined) => {
        if (index === undefined) return found[0];
        const argument: unknown = listOf(message.arguments)[Number(index)];
        if (typeof argument !== 'string') return found;
        added += argument.length;
        return added > MAX_ARGUMENT_TEXT ? '' : argument;
    });
    if (added > MAX_ARGUMENT_TEXT || !takeText(added)) return undefined;
    if (markdown === undefined) return plainAsMarkdown(text);
    return mapText(text, (label, target, whole) => (LOCATION_ID.test(target) ? label : whole), (part) => part);
}

/** How much of what the log says once a result's thread repeats: the tool's name, its rule and the rule's message. */
function sharedText(result: SarifResult, rule: SarifRule | undefined, scope: RunScope): number {
    const template = result.message?.id ? rule?.messageStrings?.[result.message.id] : undefined;
    const shared = [scope.author.name, rule?.id, rule?.helpUri, rule?.defaultConfiguration?.level, template?.text, template?.markdown];
    return shared.reduce((length, text) => length + textOf(text).length, 0);
}

function body(result: SarifResult, rule: SarifRule | undefined, text: string): string {
    const id = idText(result.ruleId ?? result.rule?.id ?? rule?.id);
    if (!id) return text;
    return withRule(text, id, rule?.helpUri);
}

/** §3.27.10: the result's level, else the rule's default for a failure, else `warning`; `none` for other kinds. */
function level(result: SarifResult, rule: SarifRule | undefined): SarifLevel {
    if (result.level) return result.level;
    if (result.kind !== undefined && result.kind !== 'fail') return 'none';
    return rule?.defaultConfiguration?.level ?? 'warning';
}

/** A URI with a scheme, or a root path: one a base does not apply to. */
const ABSOLUTE_URI = /^(?:\/|[A-Za-z][\w+.-]*:)/;
/** How many bases a `uriBaseId` may chain through before the chain counts as a loop. */
const MAX_BASES = 8;

/** Longer than any path a system takes: a longer address is left unread, as every result may name it again. */
const MAX_ADDRESS = 8_192;

/**
 * §3.4.4: a relative `uri` sits under its `uriBaseId`, which the run's
 * `originalUriBaseIds` may resolve (in turn through its own base). A base the
 * run does not resolve (`%SRCROOT%` as ESLint writes it) is taken to be the
 * repository root, so the `uri` stays as it is.
 */
function resolvedUri(location: SarifArtifactLocation | undefined, run: SarifRun, depth: number): string | undefined {
    const uri = textOf(location?.uri) || undefined;
    if (uri && uri.length > MAX_ADDRESS) return undefined;
    const baseId = location?.uriBaseId;
    if (uri === undefined || !baseId || ABSOLUTE_URI.test(uri) || depth >= MAX_BASES) return uri;
    const base = resolvedUri(run.originalUriBaseIds?.[baseId], run, depth + 1);
    if (!base) return uri;
    return base.endsWith('/') ? base + uri : `${base}/${uri}`;
}

function artifactUri(location: SarifArtifactLocation | undefined, run: SarifRun): string | undefined {
    const indexed = location?.index === undefined ? undefined : run.artifacts?.[location.index]?.location;
    return resolvedUri(location?.uri ? location : indexed, run, 0);
}

/** Whether a location is in the review's file. Addresses the run gives once are put together for every result, so they count as text taken. */
function isHere(location: SarifArtifactLocation | undefined, scope: RunScope): boolean {
    if (!takeText(0)) return false;
    const uri = artifactUri(location, scope.run);
    takeText(textOf(uri).length);
    return sameFile(uri, scope.ctx.path, scope.root);
}

/** Why a region gave no range: character offsets alone (§3.30.2), which are not read, or lines outside the file. */
const regionMiss = (region: SarifRegion | undefined, what: string): string =>
    region && !region.startLine && region.charOffset !== undefined
        ? `${what} region is given only by character offsets, which are not read`
        : `${what} region is not in the file`;

/** A SARIF region as a 0-based UTF-16 range over the file's lines, or `undefined` when it is not inside them. */
function regionRange(region: SarifRegion | undefined, scope: RunScope): DiffTextRange | undefined {
    const startLine = region?.startLine;
    if (!region || !startLine) return undefined;
    const endLine = region.endLine ?? startLine;
    const startText = scope.lines[startLine - 1];
    const endText = scope.lines[endLine - 1];
    const column = (text: string | undefined, value: number | undefined, fallback: number): number | undefined => {
        if (value === undefined) return text === undefined ? undefined : fallback;
        // Column 1 of the line after the last one: the end of the file, break included.
        if (text === undefined) return value === 1 ? 0 : undefined;
        return utf16Column(text, value - 1, scope.unit);
    };
    const startColumn = column(startText, region.startColumn, 0);
    const endColumn = column(endText, region.endColumn, endText?.length ?? 0);
    if (startColumn === undefined || endColumn === undefined) return undefined;
    return { startLine, startColumn, endLine, endColumn };
}

/** The result's fixes that touch only this file, each as edits; the others are skipped. */
function fixesOf(result: SarifResult, scope: RunScope, skipped: DiffReviewSkip[]): DiffFindingFix[] {
    const fixes: DiffFindingFix[] = [];
    for (const fix of objectsOf(listOf(result.fixes), 'a fix', skipped)) {
        const changes = listOf(fix.artifactChanges);
        if (changes.length === 0 || changes.some((change) => !isObject(change))) {
            skipped.push({ item: fix, reason: changes.length === 0 ? 'fix has no changes' : 'fix has an empty change' });
            continue;
        }
        const here = changes.every((change) => isHere(change.artifactLocation, scope));
        const replacements = here ? changes.flatMap((change) => change.replacements ?? []) : [];
        const edits = replacements.flatMap((replacement) => {
            const range = regionRange(replacement?.deletedRegion, scope);
            return range ? [{ range, text: textOf(replacement.insertedContent?.text) }] : [];
        });
        if (here && edits.length === replacements.length) fixes.push({ item: fix, edits });
        else if (here) {
            const missed = replacements.find((replacement) => !regionRange(replacement?.deletedRegion, scope));
            skipped.push({ item: fix, reason: skipReason(regionMiss(missed?.deletedRegion, 'fix')) });
        } else skipped.push({ item: fix, reason: skipReason('fix changes another file') });
    }
    return fixes;
}

function resolved(result: SarifResult): boolean {
    // A suppression that is not an object says nothing. One rejected or under review leaves the finding open, whatever the others say.
    const suppressions = listOf(result.suppressions).filter((suppression) => isObject(suppression));
    const suppressed = suppressions.length > 0 && suppressions.every(({ status }) => !OPEN_SUPPRESSIONS.has(status ?? 'accepted'));
    return suppressed || result.baselineState === 'absent';
}

/** One result as a thread, `undefined` when it is about another file, or skipped with its reason. */
function readResult(result: SarifResult, index: number, scope: RunScope, skipped: DiffReviewSkip[]): DiffThread | undefined {
    const physical = result.locations?.[0]?.physicalLocation;
    if (!isHere(physical?.artifactLocation, scope)) return undefined;
    const skip = (reason: string): undefined => {
        skipped.push({ item: result, reason: skipReason(reason) });
        return undefined;
    };
    const rule = scope.ruleOf(result);
    if (!takeText(sharedText(result, rule, scope))) return skip('the rule texts are too long to repeat');
    const text = messageText(result, rule);
    const range = regionRange(physical?.region, scope);
    const anchor = range && rangeAnchor('new', scope.lines, range);
    if (NOT_FINDINGS.has(result.kind)) return skip(`a ${result.kind} result is not a finding`);
    if (!text) return skip(text === undefined ? `the message's arguments add more than ${MAX_ARGUMENT_TEXT} characters` : 'result has no message');
    if (!anchor) return skip(regionMiss(physical?.region, 'result'));
    const finding = {
        id: result.guid ?? `${scope.author.name}#${scope.number}.${index + 1}`,
        anchor,
        severity: SARIF_SEVERITY.read(level(result, rule)),
        state: resolved(result) ? ('resolved' as const) : ('open' as const),
        author: scope.author,
        body: body(result, rule, text),
        createdAt: scope.createdAt,
        fixes: fixesOf(result, scope, skipped),
    };
    return findingThread(finding, scope.lines, skipped);
}

function runScope(run: SarifRun, number: number, ctx: DiffReviewContext, options: SarifFormatOptions, readAt: string): RunScope {
    const { driver } = run.tool;
    const model = driver.semanticVersion ?? driver.version;
    const invocation = run.invocations?.[0];
    return {
        run,
        ruleOf: ruleFinder(run),
        number,
        author: buildAuthor({ id: driver.name, name: driver.name, agent: { product: driver.name, ...(model ? { model } : {}) } }),
        unit: run.columnKind === 'unicodeCodePoints' ? 'codePoint' : 'utf16',
        createdAt: invocation?.endTimeUtc ?? invocation?.startTimeUtc ?? options.createdAt ?? readAt,
        ctx,
        lines: contextLines(ctx, 'new') ?? [],
        root: options.root,
    };
}

function read(data: SarifLog, ctx: DiffReviewContext, options: SarifFormatOptions): DiffReviewRead {
    const threads: DiffThread[] = [];
    const skipped: DiffReviewSkip[] = [];
    const readAt = new Date().toISOString();
    // `runs: null` is a log whose tool did not run (§3.13.4): nothing to read, nothing malformed.
    const log: unknown = data;
    const runs: unknown = typeof log === 'object' && log !== null ? data.runs ?? [] : undefined;
    if (!Array.isArray(runs)) return { threads, skipped: [{ item: data, reason: 'not a SARIF log' }] };
    (runs as readonly SarifRun[]).forEach((run, r) => {
        if (!run?.tool?.driver?.name) {
            skipped.push({ item: run, reason: 'run has no tool name' });
            return;
        }
        const scope = runScope(run, r + 1, ctx, options, readAt);
        listOf(run.results).forEach((result, i) => {
            if (!isObject(result)) {
                skipped.push({ item: result, reason: 'not a result' });
                return;
            }
            const thread = readResult(result, i, scope, skipped);
            if (thread) threads.push(thread);
        });
    });
    return { threads, skipped };
}

/** The SARIF 2.1.0 import format: every result about the file becomes an agent's thread. */
export function sarifFormat(options: SarifFormatOptions = {}): DiffReviewFormat<SarifLog> {
    return { id: 'sarif', read: (data, ctx) => readHost(data, (safe) => read(safe, ctx, options)) };
}
