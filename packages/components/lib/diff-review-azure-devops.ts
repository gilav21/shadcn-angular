/**
 * Azure DevOps (Repos) pull request threads ⇄ `DiffThread`s.
 *
 * Reads the body of `GET …/pullRequests/{id}/threads` (`{ value: [...] }`) or
 * a bare array of threads, and writes the same shape. Checked against
 * Pull Request Threads - List / Create (REST 7.1) and the
 * `CommentThreadContext`, `CommentPosition` and `CommentThreadStatus` pages
 * (learn.microsoft.com, 2026-12-13).
 *
 * - A thread points through `threadContext`: `filePath` (repository-rooted,
 *   `/src/app.ts`) and `rightFileStart/End` (the new side) or
 *   `leftFileStart/End` (the old side), each `{ line, offset }`. Lines are
 *   1-based. Microsoft's pages disagree on the offset's base (the REST pages
 *   say it starts at 0, the extension API page at 1); this converter takes
 *   the extension API's 1-based reading, the end being the offset after the
 *   last character, so a whole line runs from offset 1 to its length + 1, and
 *   offset 1 at both ends (what many tools post) is the whole lines from the
 *   start line through the end line, on one line or several.
 * - `status`: `active` and `pending` are open; `fixed`, `wontFix`, `closed`
 *   and `byDesign` are resolved; `unknown` or none is open. Numbers (0–6) are
 *   read as the enum. A resolved thread is written `fixed`.
 * - Comments answer `parentCommentId` (0 for none). System comments, deleted
 *   comments and deleted threads are left out; threads without a file
 *   (pull request comments) and threads on other files are not this file's.
 * - A suggestion is a fenced `suggestion` block in the comment, the way the
 *   light-bulb button writes it; only an open one can be held.
 *
 * Not held, so listed in `dropped` on write: severity, outdated, mentions,
 * a suggestion's accepted or declined state, ids that are not positive
 * whole numbers (Azure numbers threads and comments), and an agent author the
 * format's `agentOf` would not recognise again.
 */

import type { DiffAgentIdentity, DiffAnchor, DiffAnchorSide, DiffMessage, DiffThread } from './diff-review';
import {
    anchoredText,
    anchorLastLine,
    buildAuthor,
    buildReplyChains,
    type DiffReviewContext,
    type DiffReviewDrop,
    type DiffReviewFormat,
    type DiffReviewRead,
    type DiffReviewSkip,
    type DiffReviewWrite,
    endsAtLineStart,
    fenceSuggestion,
    parseSuggestionFence,
    PLAIN_FENCE,
    rangeAnchor,
    rangeEndLine,
} from './diff-review-format';

/** `CommentPosition`: a 1-based line and a character offset in it. */
export interface AzureDevOpsPosition {
    readonly line: number;
    readonly offset: number;
}

/** `CommentThreadContext`: the file and the span on either side. */
export interface AzureDevOpsThreadContext {
    readonly filePath: string;
    readonly leftFileStart?: AzureDevOpsPosition | null;
    readonly leftFileEnd?: AzureDevOpsPosition | null;
    readonly rightFileStart?: AzureDevOpsPosition | null;
    readonly rightFileEnd?: AzureDevOpsPosition | null;
}

/** `IdentityRef`, the fields a review needs. */
export interface AzureDevOpsIdentity {
    readonly id: string;
    readonly displayName: string;
    readonly uniqueName?: string;
    readonly imageUrl?: string;
}

/** `CommentType`, by name or number. */
export type AzureDevOpsCommentType = 'unknown' | 'text' | 'codeChange' | 'system' | number;

/** A `Comment` of a thread. */
export interface AzureDevOpsComment {
    readonly id: number;
    readonly parentCommentId?: number;
    readonly author: AzureDevOpsIdentity;
    readonly content?: string;
    readonly publishedDate: string;
    readonly lastUpdatedDate?: string;
    readonly commentType?: AzureDevOpsCommentType;
    readonly isDeleted?: boolean;
}

/** `CommentThreadStatus`, by name or by its number (0–6). */
export type AzureDevOpsThreadStatus = 'unknown' | 'active' | 'fixed' | 'wontFix' | 'closed' | 'byDesign' | 'pending' | number;

/** A `GitPullRequestCommentThread`. */
export interface AzureDevOpsThread {
    readonly id: number;
    readonly status?: AzureDevOpsThreadStatus;
    readonly threadContext?: AzureDevOpsThreadContext | null;
    readonly comments: readonly AzureDevOpsComment[];
    readonly publishedDate?: string;
    readonly isDeleted?: boolean;
}

/** What the threads list returns: `{ value, count }`, or the bare array. */
export type AzureDevOpsThreads = { readonly value: readonly AzureDevOpsThread[]; readonly count?: number } | readonly AzureDevOpsThread[];

/** Options of {@link azureDevOpsFormat}. */
export interface AzureDevOpsFormatOptions {
    /** Which identities are agents, and which: Azure DevOps does not say. Default: nobody. */
    readonly agentOf?: (identity: AzureDevOpsIdentity) => DiffAgentIdentity | undefined;
}

/** The status names in `CommentThreadStatus` order, so a number reads as its name. */
const STATUS_NAMES: readonly string[] = ['unknown', 'active', 'fixed', 'wontFix', 'closed', 'byDesign', 'pending'];
const RESOLVED: ReadonlySet<string> = new Set(['fixed', 'wontFix', 'closed', 'byDesign']);
const SYSTEM_COMMENT = 3;

const statusName = (status: AzureDevOpsThreadStatus | undefined): string =>
    typeof status === 'number' ? STATUS_NAMES[status] ?? 'unknown' : status ?? 'unknown';

/** Repository-rooted paths start with `/`; the context's may not. */
const samePath = (filePath: string | undefined, path: string): boolean =>
    filePath !== undefined && filePath.replace(/^\/+/, '') === path.replace(/^\/+/, '');

const isSystem = (comment: AzureDevOpsComment): boolean =>
    comment.commentType === 'system' || comment.commentType === SYSTEM_COMMENT;

/** A comment that is not shown: deleted, a system note, or (malformed) without an author. */
const hidden = (comment: AzureDevOpsComment): boolean => comment.isDeleted === true || isSystem(comment) || !comment.author;

/** The threads of the list, `undefined` when `data` is neither the list body nor an array. */
function threadList(data: AzureDevOpsThreads | null | undefined): readonly AzureDevOpsThread[] | undefined {
    if (Array.isArray(data)) return data;
    const value: unknown = (data as { readonly value?: unknown } | null | undefined)?.value;
    return Array.isArray(value) ? value : undefined;
}

interface Span {
    readonly side: DiffAnchorSide;
    readonly start: AzureDevOpsPosition;
    readonly end: AzureDevOpsPosition;
}

/** The side the context points at, the new side first. */
function contextSpan(context: AzureDevOpsThreadContext): Span | undefined {
    const { rightFileStart, rightFileEnd, leftFileStart, leftFileEnd } = context;
    if (rightFileStart) return { side: 'new', start: rightFileStart, end: rightFileEnd ?? rightFileStart };
    if (leftFileStart) return { side: 'old', start: leftFileStart, end: leftFileEnd ?? leftFileStart };
    return undefined;
}

/**
 * The anchor for a span. Offsets are 1-based, the end after the last
 * character; `offset: 1` at both ends is the whole lines from start to end. Offsets
 * outside their lines (the text changed since) anchor the whole lines and
 * mark the thread outdated.
 */
function spanAnchor(span: Span, ctx: DiffReviewContext): { anchor: DiffAnchor; outdated: boolean } | undefined {
    const text = span.side === 'old' ? ctx.oldText : ctx.newText;
    const { start, end } = span;
    const wholeLine = start.offset === 1 && end.offset === 1;
    const range = { startLine: start.line, startColumn: start.offset - 1, endLine: end.line, endColumn: end.offset - 1 };
    const anchor = wholeLine ? undefined : rangeAnchor(span.side, text, range);
    if (anchor) return { anchor, outdated: false };
    // Offset 1 at both ends names its end line whole; a column-0 end elsewhere ends on the line before.
    const endLine = wholeLine ? end.line : rangeEndLine(range);
    const lines = anchoredText(text, start.line, endLine);
    if (lines === undefined) return undefined;
    return { anchor: { side: span.side, startLine: start.line, endLine, text: lines }, outdated: !wholeLine };
}

/** The positions written for an anchor: its columns plus one, or its lines whole. */
function anchorSpan(anchor: DiffAnchor): { start: AzureDevOpsPosition; end: AzureDevOpsPosition } {
    const lastLength = anchorLastLine(anchor).length;
    return {
        start: { line: anchor.startLine, offset: (anchor.startColumn ?? 0) + 1 },
        end: { line: anchor.endLine, offset: (anchor.endColumn ?? lastLength) + 1 },
    };
}

/** A comment of the conversation and the id it answers. */
interface Placed {
    readonly comment: AzureDevOpsComment;
    readonly replyTo?: string;
}

/**
 * A thread's comments, oldest first, each with the id it answers; `parentCommentId: 0` answers nothing.
 * Deleted and system comments still hold the conversation together: they are left out, and a reply to one
 * answers the nearest comment above it that is shown.
 */
function conversation(thread: AzureDevOpsThread, skipped: DiffReviewSkip[]): Placed[] | undefined {
    const comments = thread.comments ?? [];
    for (const comment of comments) if (!comment.isDeleted && !comment.author) skipped.push({ item: comment, reason: 'comment has no author' });
    const first = comments.find((comment) => !comment.parentCommentId);
    // Every comment is one conversation: those answering nothing follow the first one.
    const { chains, skipped: unplaced } = buildReplyChains(comments, {
        id: (comment) => comment.id,
        parentId: (comment) => (comment === first ? undefined : comment.parentCommentId || first?.id),
        createdAt: (comment) => comment.publishedDate,
    });
    skipped.push(...unplaced.filter(({ item }) => !hidden(item as AzureDevOpsComment)));
    for (const chain of chains.slice(1)) {
        const lost = chain.items.filter((link) => !hidden(link.item));
        skipped.push(...lost.map((link) => ({ item: link.item, reason: 'comment outside its thread' })));
    }
    const links = chains[0]?.items ?? [];
    const parentOf = new Map(links.map((link) => [link.id, link.replyTo]));
    const gone = new Set(links.filter((link) => hidden(link.item)).map((link) => link.id));
    const shown = (id: string | undefined): string | undefined => {
        let at = id;
        while (at !== undefined && gone.has(at)) at = parentOf.get(at);
        return at;
    };
    return links
        .filter((link) => !hidden(link.item))
        .map((link) => ({ comment: link.item, replyTo: link.item.parentCommentId ? shown(link.replyTo) : undefined }));
}

function readMessage(comment: AzureDevOpsComment, replyTo: string | undefined, options: AzureDevOpsFormatOptions): DiffMessage {
    // Azure has no `suggestion:-N+M` form: read as offsets, a GitLab block would patch the wrong lines.
    const { body, suggestion } = parseSuggestionFence(comment.content ?? '', PLAIN_FENCE);
    const { author } = comment;
    return {
        id: String(comment.id),
        author: buildAuthor({ id: author.id, name: author.displayName, avatarUrl: author.imageUrl, agent: options.agentOf?.(author) }),
        body,
        createdAt: comment.publishedDate,
        ...(replyTo ? { replyTo } : {}),
        ...(suggestion ? { suggestion: { text: suggestion.text, state: 'open' as const } } : {}),
    };
}

function readThread(thread: AzureDevOpsThread, ctx: DiffReviewContext, options: AzureDevOpsFormatOptions, skipped: DiffReviewSkip[]): DiffThread | undefined {
    const context = thread.threadContext;
    const span = context ? contextSpan(context) : undefined;
    if (!span) {
        skipped.push({ item: thread, reason: 'thread on the file has no line' });
        return undefined;
    }
    const placed = spanAnchor(span, ctx);
    if (!placed) {
        skipped.push({ item: thread, reason: `lines ${span.start.line}..${span.end.line} are not in ${ctx.path}` });
        return undefined;
    }
    const comments = conversation(thread, skipped);
    if (!comments?.length) {
        skipped.push({ item: thread, reason: 'thread has no comment' });
        return undefined;
    }
    return {
        id: String(thread.id),
        anchor: placed.anchor,
        state: RESOLVED.has(statusName(thread.status)) ? 'resolved' : 'open',
        ...(placed.outdated ? { outdated: true } : {}),
        messages: comments.map(({ comment, replyTo }) => readMessage(comment, replyTo, options)),
    };
}

function read(data: AzureDevOpsThreads, ctx: DiffReviewContext, options: AzureDevOpsFormatOptions): DiffReviewRead {
    const skipped: DiffReviewSkip[] = [];
    const threads: DiffThread[] = [];
    const list = threadList(data);
    if (!list) return { threads, skipped: [{ item: data, reason: 'not an Azure DevOps threads list' }] };
    for (const thread of list) {
        if (!thread || thread.isDeleted || !samePath(thread.threadContext?.filePath, ctx.path)) continue;
        const read = readThread(thread, ctx, options, skipped);
        if (read) threads.push(read);
    }
    return { threads, skipped };
}

const isHostId = (id: string): boolean => /^[1-9]\d*$/.test(id);

/** Comment ids as Azure numbers them: the message's own when every one is a positive whole number, else 1, 2, 3… */
function commentIds(thread: DiffThread): Map<string, number> {
    const own = thread.messages.every((message) => isHostId(message.id));
    return new Map(thread.messages.map((message, i) => [message.id, own ? Number(message.id) : i + 1]));
}

/** Thread ids as Azure numbers them: each thread's own when it is a positive whole number not taken before, else the next free number. */
function threadIds(threads: readonly DiffThread[]): number[] {
    const used = new Set<number>();
    const own = threads.map((thread) => {
        const id = Number(thread.id);
        if (!isHostId(thread.id) || used.has(id)) return undefined;
        used.add(id);
        return id;
    });
    let next = Math.max(0, ...used);
    return own.map((id) => id ?? ++next);
}

function writeComment(message: DiffMessage, ids: ReadonlyMap<string, number>): AzureDevOpsComment {
    const { author, suggestion } = message;
    const fence = suggestion?.state === 'open' ? fenceSuggestion(suggestion.text) : '';
    return {
        id: ids.get(message.id) ?? 0,
        parentCommentId: message.replyTo === undefined ? 0 : ids.get(message.replyTo) ?? 0,
        author: { id: author.id, displayName: author.name, ...(author.avatarUrl ? { imageUrl: author.avatarUrl } : {}) },
        content: [message.body, fence].filter((part) => part !== '').join('\n\n'),
        publishedDate: message.createdAt,
        commentType: 'text',
    };
}

/** What `read` makes of a written comment's text: its body, and the suggestion it fences. */
function readBack(comment: AzureDevOpsComment): ReturnType<typeof parseSuggestionFence> {
    return parseSuggestionFence(comment.content ?? '', PLAIN_FENCE);
}

/** The text of a message's open suggestion, the only state Azure can hold. */
function openSuggestion(message: DiffMessage): string | undefined {
    return message.suggestion?.state === 'open' ? message.suggestion.text : undefined;
}

/** Whether `agentOf` reads the written identity back as the same author kind and agent. */
function authorKept(message: DiffMessage, written: AzureDevOpsComment, options: AzureDevOpsFormatOptions): boolean {
    const agent = options.agentOf?.(written.author);
    const { author } = message;
    return author.kind === (agent ? 'agent' : 'person') && author.agent?.product === agent?.product && author.agent?.model === agent?.model;
}

/** Every field of `thread` Azure DevOps cannot hold. */
function drops(thread: DiffThread, written: AzureDevOpsThread, options: AzureDevOpsFormatOptions): DiffReviewDrop[] {
    const { comments } = written;
    const { anchor, messages } = thread;
    const { startColumn, endColumn } = anchor;
    const lastLength = anchorLastLine(anchor).length;
    // Azure holds both offsets or none: one column alone, or columns over the whole lines, read back differently.
    const oneSided = (startColumn === undefined) !== (endColumn === undefined);
    // Offset 1 at both ends reads back as whole lines.
    const whole = startColumn === 0 && (endColumn === lastLength || endColumn === 0);
    const moved = endsAtLineStart(anchor) && (startColumn ?? 0) !== 0;
    const lost = [
        ['id', String(written.id) !== thread.id],
        ['anchor.lines', moved],
        ['anchor.columns', oneSided || whole || moved],
        ['anchor.text', moved],
        ['severity', thread.severity !== undefined],
        ['outdated', thread.outdated === true],
        ['messages.id', !messages.every((message) => isHostId(message.id))],
        ['messages.author', !messages.every((message, i) => authorKept(message, comments[i], options))],
        ['messages.body', messages.some((message, i) => readBack(comments[i]).body !== message.body)],
        ['messages.mentions', messages.some((message) => message.mentions?.length)],
        ['messages.suggestion', messages.some((message, i) => readBack(comments[i]).suggestion?.text !== openSuggestion(message))],
    ] as const;
    return lost.filter(([, gone]) => gone).map(([field]) => ({ threadId: thread.id, field }));
}

function write(threads: readonly DiffThread[], ctx: DiffReviewContext, options: AzureDevOpsFormatOptions): DiffReviewWrite<AzureDevOpsThreads> {
    const filePath = '/' + ctx.path.replace(/^\/+/, '');
    const dropped: DiffReviewDrop[] = [];
    const threadId = threadIds(threads);
    const value = threads.map((thread, i): AzureDevOpsThread => {
        const ids = commentIds(thread);
        const { start, end } = anchorSpan(thread.anchor);
        const span = thread.anchor.side === 'new' ? { rightFileStart: start, rightFileEnd: end } : { leftFileStart: start, leftFileEnd: end };
        const written: AzureDevOpsThread = {
            id: threadId[i],
            status: thread.state === 'resolved' ? 'fixed' : 'active',
            threadContext: { filePath, ...span },
            comments: thread.messages.map((message) => writeComment(message, ids)),
        };
        dropped.push(...drops(thread, written, options));
        return written;
    });
    return { data: { value, count: value.length }, dropped };
}

/**
 * The Azure DevOps format. Pass `agentOf` to mark the identities that are
 * agents (a build service, a review bot): the host does not say which.
 */
export function azureDevOpsFormat(options: AzureDevOpsFormatOptions = {}): DiffReviewFormat<AzureDevOpsThreads> {
    return {
        id: 'azure-devops',
        read: (data, ctx) => read(data, ctx, options),
        write: (threads, ctx) => write(threads, ctx, options),
    };
}
