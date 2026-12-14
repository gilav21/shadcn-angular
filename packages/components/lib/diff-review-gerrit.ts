/**
 * Gerrit change comments ⇄ `DiffThread`s.
 *
 * Reads the body of `GET /changes/{change-id}/comments` (a map from file path
 * to `CommentInfo` lists) and writes the same shape. Checked against the
 * Gerrit REST API, "Change Endpoints" (`CommentInfo`, `CommentInput`,
 * `CommentRange`, `FixSuggestionInfo`, `FixReplacementInfo`) and "REST API"
 * (timestamps), gerrit-review.googlesource.com, 2026-12-13.
 *
 * - A comment points at `line`, or at a `range`
 *   `{ start_line, start_character, end_line, end_character }`: lines 1-based,
 *   characters 0-based, the end exclusive, which are D1's columns as they are.
 *   `side: 'PARENT'` is the old side; `REVISION` (the default) the new one.
 *   A range over whole lines reads as a line anchor; characters past their
 *   line (the text changed since) anchor the whole lines, outdated.
 * - Conversations follow `in_reply_to`. A thread is resolved when its last
 *   comment, by time, has `unresolved: false` (Gerrit keeps a thread's state
 *   on its last comment).
 * - Timestamps are UTC `yyyy-mm-dd hh:mm:ss.fffffffff`; they read as ISO 8601
 *   to the millisecond.
 * - A comment's `fix_suggestions` becomes its suggestion: the first fix whose
 *   replacements all touch this file and stay inside what the comment points
 *   at. A fix that does not is listed in `skipped`, not lost; so is every fix
 *   of an outdated thread, whose ranges are another text's.
 * - With the `patchSet` option, a thread whose first comment is on another
 *   patch set is outdated.
 * - Gerrit does not say which accounts are agents. By default a service user
 *   (`tags: ['SERVICE_USER']`) is one, named by its display name; pass
 *   `agentOf` to decide otherwise.
 *
 * Not held, so listed in `dropped` on write: severity, outdated, mentions,
 * a suggestion's accepted or declined state, a time that does not parse
 * (written as the Unix epoch), a thread id that is not its
 * first message's id, a message id another thread in the file already uses
 * (a review's message ids are unique only per thread, Gerrit's comment ids
 * across the change: the later one is written as `<id>-<n>`), an account id
 * that is not a number, a message after
 * the first answering nothing (Gerrit chains every reply), one-sided or
 * whole-line columns, and an agent `agentOf` would not recognise again.
 */

import type { DiffAgentIdentity, DiffAnchor, DiffAnchorSide, DiffMessage, DiffThread } from './diff-review';
import {
    anchorLastLine,
    anchoredText,
    buildAuthor,
    buildReplyChains,
    endsAtLineStart,
    editSuggestion,
    rangeAnchor,
    rangeEndLine,
    type DiffReviewContext,
    type DiffReviewDrop,
    type DiffReviewFormat,
    type DiffReviewRead,
    type DiffReviewSkip,
    type DiffReviewWrite,
    type DiffTextEdit,
    type DiffTextRange,
} from './diff-review-format';
import { splitLines } from './text-diff';

/** `AccountInfo`, the fields a review needs. */
export interface GerritAccount {
    readonly _account_id: number;
    readonly name?: string;
    readonly display_name?: string;
    readonly username?: string;
    readonly email?: string;
    readonly avatars?: readonly { readonly url: string; readonly height?: number }[];
    readonly tags?: readonly string[];
}

/** `CommentRange`: lines 1-based, characters 0-based, the end exclusive. */
export interface GerritRange {
    readonly start_line: number;
    readonly start_character: number;
    readonly end_line: number;
    readonly end_character: number;
}

/** `FixReplacementInfo`. */
export interface GerritFixReplacement {
    readonly path: string;
    readonly range: GerritRange;
    readonly replacement: string;
}

/** `FixSuggestionInfo`. */
export interface GerritFixSuggestion {
    readonly fix_id?: string;
    readonly description: string;
    readonly replacements: readonly GerritFixReplacement[];
}

/** `CommentInfo`. */
export interface GerritComment {
    readonly id: string;
    readonly path?: string;
    readonly side?: 'REVISION' | 'PARENT';
    readonly parent?: number;
    readonly line?: number;
    readonly range?: GerritRange;
    readonly in_reply_to?: string;
    readonly message: string;
    readonly updated: string;
    readonly author?: GerritAccount;
    readonly unresolved?: boolean;
    readonly patch_set?: number;
    readonly commit_id?: string;
    readonly fix_suggestions?: readonly GerritFixSuggestion[];
}

/** What `GET /changes/{id}/comments` returns: comments by file path. */
export type GerritComments = Readonly<Record<string, readonly GerritComment[]>>;

/** Options of {@link gerritFormat}. */
export interface GerritFormatOptions {
    /** Which accounts are agents, and which. Default: service users, named by their display name. */
    readonly agentOf?: (account: GerritAccount) => DiffAgentIdentity | undefined;
    /**
     * The patch set the texts are. The endpoint returns the comments of every
     * patch set; one on another patch set points at that patch set's lines, so
     * its thread is outdated. Default: every comment is on the texts given.
     */
    readonly patchSet?: number;
}

const SUGGESTED_CHANGE = 'Suggested change';

/** A service user is a bot account: an agent named by its display name. */
export const gerritServiceUserAgent = (account: GerritAccount): DiffAgentIdentity | undefined =>
    account.tags?.includes('SERVICE_USER') ? { product: accountName(account) } : undefined;

function accountName(account: GerritAccount): string {
    return account.display_name ?? account.name ?? account.username ?? String(account._account_id);
}

const GERRIT_TIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?$/;

/** A Gerrit timestamp as ISO 8601, to the millisecond; `undefined` when it is not one. */
function isoTime(updated: string): string | undefined {
    const match = GERRIT_TIME.exec(updated);
    if (!match) return undefined;
    const [, date, time, fraction = ''] = match;
    return `${date}T${time}.${fraction.padEnd(3, '0').slice(0, 3)}Z`;
}

/** An ISO time the way Gerrit writes it; the Unix epoch when it does not parse, since Gerrit holds no other. */
function gerritTime(createdAt: string): string {
    const time = Date.parse(createdAt);
    return new Date(Number.isNaN(time) ? 0 : time).toISOString().replace('T', ' ').replace('Z', '000000');
}

const toRange = (range: GerritRange): DiffTextRange => ({
    startLine: range.start_line,
    startColumn: range.start_character,
    endLine: range.end_line,
    endColumn: range.end_character,
});

/** Where a comment points, or why it cannot be placed. */
function readAnchor(comment: GerritComment, ctx: DiffReviewContext): { anchor?: DiffAnchor; outdated?: boolean; reason?: string } {
    const side: DiffAnchorSide = comment.side === 'PARENT' ? 'old' : 'new';
    const text = side === 'old' ? ctx.oldText : ctx.newText;
    const { range } = comment;
    const startLine = range?.start_line ?? comment.line;
    // A range ending at character 0 ends on the line before, the way rangeAnchor reads it.
    const endLine = range ? rangeEndLine(toRange(range)) : comment.line;
    if (!startLine || !endLine) return { reason: 'file comment has no line' };
    const anchor = range ? rangeAnchor(side, text, toRange(range)) : undefined;
    if (anchor) return { anchor };
    const lines = anchoredText(text, startLine, endLine);
    if (lines === undefined) return { reason: `lines ${startLine}..${endLine} are not in ${ctx.path}` };
    // A range whose characters no longer fit its lines: the text changed since.
    return { anchor: { side, startLine, endLine, text: lines }, outdated: range !== undefined };
}

/** Why a fix cannot be the comment's suggestion, or its suggested text. */
function fixSuggestion(fix: GerritFixSuggestion, anchor: DiffAnchor, path: string): { text?: string; reason?: string } {
    const replacements = fix.replacements ?? [];
    if (replacements.length === 0 || replacements.some((replacement) => !replacement?.range)) return { reason: 'fix has a replacement without a range' };
    if (replacements.some((replacement) => replacement.path !== path)) return { reason: 'fix changes another file' };
    const edits: DiffTextEdit[] = replacements.map((replacement) => ({ range: toRange(replacement.range), text: replacement.replacement ?? '' }));
    const text = editSuggestion(anchor, edits);
    return text === undefined ? { reason: 'fix changes text outside the comment' } : { text };
}

/**
 * The suggestion a comment's fixes make to `anchor`: the first fix it can hold. The fixes it
 * cannot hold, and the alternatives after the one it holds, are skipped.
 */
function readSuggestion(comment: GerritComment, anchor: DiffAnchor, path: string, skipped: DiffReviewSkip[]): string | undefined {
    let suggestion: string | undefined;
    for (const fix of comment.fix_suggestions ?? []) {
        if (suggestion !== undefined) {
            skipped.push({ item: fix, reason: `alternative fix for ${comment.id} not shown` });
            continue;
        }
        const { text, reason } = fixSuggestion(fix, anchor, path);
        if (reason) skipped.push({ item: fix, reason });
        suggestion = text;
    }
    return suggestion;
}

const otherPatchSet = (comment: GerritComment, options: GerritFormatOptions): boolean =>
    options.patchSet !== undefined && comment.patch_set !== undefined && comment.patch_set !== options.patchSet;

/** An outdated comment's fixes, listed as skipped: their ranges are another text's. */
function skipFixes(comment: GerritComment, skipped: DiffReviewSkip[]): undefined {
    for (const fix of comment.fix_suggestions ?? []) skipped.push({ item: fix, reason: `fix on outdated comment ${comment.id} not shown` });
    return undefined;
}

function readMessage(comment: PublishedComment, replyTo: string | undefined, suggestion: string | undefined, options: GerritFormatOptions): DiffMessage {
    const account = comment.author;
    const agentOf = options.agentOf ?? gerritServiceUserAgent;
    return {
        id: comment.id,
        author: buildAuthor({ id: account._account_id, name: accountName(account), avatarUrl: account.avatars?.[0]?.url, agent: agentOf(account) }),
        body: comment.message,
        createdAt: isoTime(comment.updated) ?? comment.updated,
        ...(replyTo ? { replyTo } : {}),
        ...(suggestion === undefined ? {} : { suggestion: { text: suggestion, state: 'open' as const } }),
    };
}

/** A published comment: it has an author. */
type PublishedComment = GerritComment & { readonly author: GerritAccount };

/** Comments a thread can be built from: published (with an author) and stamped with a Gerrit time. */
function placeable(comments: readonly GerritComment[], skipped: DiffReviewSkip[]): PublishedComment[] {
    return comments.filter((comment): comment is PublishedComment => {
        let reason: string | undefined;
        if (!comment?.author) reason = 'comment has no author';
        else if (!isoTime(comment.updated ?? '')) reason = `updated ${String(comment.updated)} is not a Gerrit timestamp`;
        if (reason) skipped.push({ item: comment, reason });
        return reason === undefined;
    });
}

function read(data: GerritComments, ctx: DiffReviewContext, options: GerritFormatOptions): DiffReviewRead {
    const skipped: DiffReviewSkip[] = [];
    const given: unknown = data;
    if (typeof given !== 'object' || given === null || Array.isArray(given)) {
        return { threads: [], skipped: [{ item: data, reason: 'not a Gerrit comments map' }] };
    }
    const list: unknown = data[ctx.path] ?? [];
    if (!Array.isArray(list)) return { threads: [], skipped: [{ item: list, reason: `comments of ${ctx.path} are not a list` }] };
    const comments = placeable(list, skipped);
    const { chains, skipped: unplaced } = buildReplyChains(comments, {
        id: (comment) => comment.id,
        parentId: (comment) => comment.in_reply_to,
        createdAt: (comment) => isoTime(comment.updated),
    });
    skipped.push(...unplaced);
    const threads: DiffThread[] = [];
    for (const { root, items } of chains) {
        const { anchor, outdated, reason } = readAnchor(root.item, ctx);
        if (!anchor) {
            skipped.push({ item: root.item, reason: reason ?? 'comment has no anchor' });
            continue;
        }
        const last = items.at(-1)?.item ?? root.item;
        const stale = outdated || otherPatchSet(root.item, options);
        const suggestionOf = (comment: GerritComment): string | undefined =>
            stale ? skipFixes(comment, skipped) : readSuggestion(comment, anchor, ctx.path, skipped);
        threads.push({
            id: root.id,
            anchor,
            state: last.unresolved ? 'open' : 'resolved',
            ...(stale ? { outdated: true } : {}),
            messages: items.map((link) => readMessage(link.item, link.replyTo, suggestionOf(link.item), options)),
        });
    }
    return { threads, skipped };
}

/** The anchor as a Gerrit range: its columns, or its lines whole. */
function anchorRange(anchor: DiffAnchor): GerritRange {
    const lastLength = anchorLastLine(anchor).length;
    return {
        start_line: anchor.startLine,
        start_character: anchor.startColumn ?? 0,
        end_line: anchor.endLine,
        end_character: anchor.endColumn ?? lastLength,
    };
}

/**
 * The range a comment points at. Whole lines whose last one is empty end at
 * character 0 of the line after it: ending at character 0 of the empty line
 * itself would read back as ending on the line before.
 */
function commentRange(anchor: DiffAnchor): GerritRange {
    const range = anchorRange(anchor);
    const emptyEnd = !hasColumns(anchor) && range.end_character === 0 && anchor.endLine > anchor.startLine;
    return emptyEnd ? { ...range, end_line: anchor.endLine + 1 } : range;
}

const hasColumns = (anchor: DiffAnchor): boolean => anchor.startColumn !== undefined || anchor.endColumn !== undefined;

/** A suggestion as a fix: the selection replaced, or the anchored lines (with their break, to delete them). */
function writeFix(anchor: DiffAnchor, text: string, path: string): GerritFixSuggestion {
    const range = anchorRange(anchor);
    const deletesLines = !hasColumns(anchor) && text === '';
    const lines = hasColumns(anchor) ? text : splitLines(text).join('\n');
    const replacement: GerritFixReplacement = deletesLines
        ? { path, range: { ...range, end_line: anchor.endLine + 1, end_character: 0 }, replacement: '' }
        : { path, range, replacement: lines };
    return { description: SUGGESTED_CHANGE, replacements: [replacement] };
}

function writeAccount(message: DiffMessage): GerritAccount {
    const { author } = message;
    const id = /^\d+$/.test(author.id) ? Number(author.id) : 0;
    return { _account_id: id, display_name: author.name, ...(author.kind === 'agent' ? { tags: ['SERVICE_USER'] } : {}), ...(author.avatarUrl ? { avatars: [{ url: author.avatarUrl }] } : {}) };
}

/**
 * The comment id each thread's messages are written with. A message keeps its id unless an
 * earlier thread in the file has it: then it is `<id>-<n>`, the first `n` no message uses.
 * `write` sees one file: an app that merges several files into one review gives its messages
 * ids unique across them.
 */
function commentIds(threads: readonly DiffThread[]): Map<string, string>[] {
    const used = new Set(threads.flatMap((thread) => thread.messages.map((message) => message.id)));
    const taken = new Set<string>();
    return threads.map((thread) => {
        const ids = new Map<string, string>();
        for (const { id } of thread.messages) {
            if (ids.has(id)) continue;
            let written = id;
            let n = 1;
            while (taken.has(written) || (written !== id && used.has(written))) written = `${id}-${++n}`;
            taken.add(written);
            ids.set(id, written);
        }
        return ids;
    });
}

function writeComment(thread: DiffThread, ids: ReadonlyMap<string, string>, i: number, path: string): GerritComment {
    const { anchor } = thread;
    const message = thread.messages[i];
    const range = hasColumns(anchor) || anchor.startLine !== anchor.endLine ? commentRange(anchor) : undefined;
    // Gerrit chains every reply; a message answering nothing follows the one before it.
    const replyTo = i === 0 ? undefined : message.replyTo ?? thread.messages[i - 1].id;
    const { suggestion } = message;
    return {
        id: ids.get(message.id) ?? message.id,
        path,
        ...(anchor.side === 'old' ? { side: 'PARENT' as const } : {}),
        // CommentInput: with a range, `line` is the range's end line.
        line: range?.end_line ?? anchor.endLine,
        ...(range ? { range } : {}),
        ...(replyTo ? { in_reply_to: ids.get(replyTo) ?? replyTo } : {}),
        message: message.body,
        updated: gerritTime(message.createdAt),
        author: writeAccount(message),
        unresolved: thread.state === 'open',
        ...(suggestion?.state === 'open' ? { fix_suggestions: [writeFix(anchor, suggestion.text, path)] } : {}),
    };
}

function authorKept(message: DiffMessage, account: GerritAccount, agentOf: NonNullable<GerritFormatOptions['agentOf']>): boolean {
    const agent = agentOf(account);
    const { author } = message;
    const kind = agent ? 'agent' : 'person';
    // `007` and ids past 2^53 come back as other text, so they are not kept.
    return account._account_id > 0 && String(account._account_id) === author.id && author.kind === kind && author.agent?.product === agent?.product && author.agent?.model === agent?.model;
}

function drops(thread: DiffThread, ids: ReadonlyMap<string, string>, options: GerritFormatOptions): DiffReviewDrop[] {
    const { anchor, messages } = thread;
    const renamed = (id: string): boolean => (ids.get(id) ?? id) !== id;
    const agentOf = options.agentOf ?? gerritServiceUserAgent;
    const lastLength = anchorLastLine(anchor).length;
    const oneSided = (anchor.startColumn === undefined) !== (anchor.endColumn === undefined);
    const whole = anchor.startColumn === 0 && anchor.endColumn === lastLength;
    const moved = endsAtLineStart(anchor);
    const lost = [
        // The thread reads back with its first comment's id, as written.
        ['id', thread.id !== messages[0]?.id || (messages[0] !== undefined && renamed(messages[0].id))],
        ['messages.id', messages.some((message) => renamed(message.id))],
        ['anchor.lines', moved],
        ['anchor.columns', oneSided || whole || moved],
        ['anchor.text', moved],
        ['severity', thread.severity !== undefined],
        ['outdated', thread.outdated === true],
        ['messages.createdAt', messages.some((message) => Number.isNaN(Date.parse(message.createdAt)))],
        ['messages.author', !messages.every((message) => authorKept(message, writeAccount(message), agentOf))],
        ['messages.replyTo', messages.some((message, i) => i > 0 && message.replyTo === undefined)],
        ['messages.mentions', messages.some((message) => message.mentions?.length)],
        ['messages.suggestion', messages.some((message) => message.suggestion && message.suggestion.state !== 'open')],
    ] as const;
    return lost.filter(([, gone]) => gone).map(([field]) => ({ threadId: thread.id, field }));
}

function write(threads: readonly DiffThread[], ctx: DiffReviewContext, options: GerritFormatOptions): DiffReviewWrite<GerritComments> {
    const dropped: DiffReviewDrop[] = [];
    const ids = commentIds(threads);
    const comments = threads.flatMap((thread, t) => {
        dropped.push(...drops(thread, ids[t], options));
        return thread.messages.map((...[, i]) => writeComment(thread, ids[t], i, ctx.path));
    });
    return { data: { [ctx.path]: comments }, dropped };
}

/** The Gerrit format. Pass `agentOf` to decide which accounts are agents (default: service users). */
export function gerritFormat(options: GerritFormatOptions = {}): DiffReviewFormat<GerritComments> {
    return {
        id: 'gerrit',
        read: (data, ctx) => read(data, ctx, options),
        write: (threads, ctx) => write(threads, ctx, options),
    };
}
