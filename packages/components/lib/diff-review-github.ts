/**
 * GitHub pull request review comments as `DiffThread`s, and back.
 *
 * Reads what GitHub returns: the REST review comments of a pull request
 * (`GET /repos/{owner}/{repo}/pulls/{pull_number}/comments`) and, optionally,
 * the GraphQL `reviewThreads` of the same pull request, the only place GitHub
 * says whether a conversation is resolved. `write` gives the same shape back,
 * so a review stored as GitHub JSON round-trips; posting it goes through
 * GitHub's create endpoints, which take a subset of these fields.
 *
 * Checked against docs.github.com (REST pulls/comments and pulls/reviews,
 * GraphQL PullRequestReviewThread) on 2026-12-13.
 */

import type { DiffAgentIdentity, DiffAnchorSide, DiffMessage, DiffSeverity, DiffThread } from './diff-review';
import {
    anchoredText,
    contextLines,
    idText,
    skipAll,
    buildAuthor,
    buildReplyChains,
    hostNumbers,
    PLAIN_FENCE,
    readMarkdown,
    roundTripDrops,
    writeMarkdown,
    type DiffMentionSyntax,
    type DiffReplyLink,
    type DiffReviewContext,
    type DiffReviewFormat,
    type DiffReviewRead,
    type DiffReviewSkip,
    type DiffReviewWrite,
    objectsOf,
    listOf,
    textOf,
    suggestionsOnWholeLines,
    readHost,
} from './diff-review-format';
import { splitLines } from './text-diff';

/** GitHub's diff side: `LEFT` is the old file (deletions), `RIGHT` the new one. */
export type GitHubSide = 'LEFT' | 'RIGHT';

/** The fields of GitHub's Simple User a review uses. `user.type` is `"Bot"` for an app's account. */
export interface GitHubUser {
    readonly login: string;
    readonly id?: number;
    readonly name?: string | null;
    readonly avatar_url?: string | null;
    readonly type?: string;
}

/** A REST pull request review comment, the fields a review uses. */
export interface GitHubReviewComment {
    readonly id: number;
    /** The thread's first comment; GitHub has no replies to replies. */
    readonly in_reply_to_id?: number | null;
    readonly path: string;
    /** The last line; `null` once the comment is outdated (then `original_line` holds it). */
    readonly line?: number | null;
    readonly original_line?: number | null;
    /** The first line of a multi-line comment, else `null`. */
    readonly start_line?: number | null;
    readonly original_start_line?: number | null;
    readonly side?: GitHubSide | null;
    readonly start_side?: GitHubSide | null;
    /** `file` for a comment on the whole file, which has no line to anchor. */
    readonly subject_type?: 'line' | 'file';
    /** The diff up to and including the commented line, as it read when the comment was written. */
    readonly diff_hunk?: string;
    readonly body: string;
    /** `null` for a deleted account. */
    readonly user: GitHubUser | null;
    readonly created_at: string;
    /** Set on Copilot code review comments only. */
    readonly copilot_code_review_severity?: 'low' | 'medium' | 'high' | null;
}

/** A GraphQL `PullRequestReviewThread`, the fields a review uses: its state, and its comments' ids. */
export interface GitHubReviewThread {
    readonly isResolved: boolean;
    readonly isOutdated?: boolean;
    readonly comments: { readonly nodes: readonly { readonly databaseId?: number | null; readonly fullDatabaseId?: string | null }[] };
}

/** A pull request's review as GitHub returns it: REST comments, plus the GraphQL threads when the app fetched them. */
export interface GitHubReview {
    readonly comments: readonly GitHubReviewComment[];
    /** Without them every thread reads as open, and outdated only when its `line` is `null`. */
    readonly threads?: readonly GitHubReviewThread[];
}

/** Options for {@link githubReviewFormat}. */
export interface GitHubFormatOptions {
    /**
     * Which agent a user is, or `undefined` for a person. Default: a `Bot`
     * account is an agent whose product is its name.
     */
    readonly agent?: (user: GitHubUser) => DiffAgentIdentity | undefined;
}

/** `@login`: letters, digits and single hyphens, an Enterprise Managed User's `_shortcode`, and an app's `[bot]` suffix. No part of a package's scope (`@foo.bar/baz`) is one. */
export const GITHUB_MENTION: DiffMentionSyntax = {
    pattern: /(?<![\w.+-])@([A-Za-z\d](?:-?[A-Za-z\d])*(?:_[A-Za-z\d]+)?(?:\[bot\])?)(?![\w/-]|\.[\w.-]*\/)/g,
    write: (id) => `@${id}`,
};

/** Copilot's levels: the only severity GitHub writes. */
// A Map, not an object: a level named `constructor` must not read an inherited member.
const COPILOT_SEVERITY: ReadonlyMap<string, DiffSeverity> = new Map([['high', 'error'], ['medium', 'warning'], ['low', 'info']]);

/** A deleted account, as GitHub shows it. */
const GHOST: GitHubUser = { login: 'ghost' };

const sideOf = (side: GitHubSide | null | undefined): DiffAnchorSide => (side === 'LEFT' ? 'old' : 'new');

const defaultAgent = (user: GitHubUser): DiffAgentIdentity | undefined =>
    user.type === 'Bot' ? { product: user.name ?? user.login } : undefined;

/**
 * The last `count` lines of one side of a diff hunk: the commented lines as
 * they read when the comment was written, since GitHub cuts the hunk there.
 */
export function hunkLines(hunk: string | undefined, side: DiffAnchorSide, count: number): string | undefined {
    if (!hunk) return undefined;
    const other = side === 'old' ? '+' : '-';
    const lines = splitLines(hunk)
        .filter((line) => !line.startsWith('@@') && !line.startsWith('\\') && !line.startsWith(other))
        .map((line) => line.slice(1));
    return lines.length >= count ? lines.slice(-count).join('\n') : undefined;
}

/** A thread's state from the GraphQL threads, keyed by every comment id they hold. */
function threadStates(threads: readonly GitHubReviewThread[] = []): Map<string, GitHubReviewThread> {
    const byComment = new Map<string, GitHubReviewThread>();
    for (const thread of threads) {
        for (const node of listOf(thread?.comments?.nodes)) {
            const id = node?.fullDatabaseId ?? node?.databaseId;
            if (id !== null && id !== undefined) byComment.set(idText(id), thread);
        }
    }
    return byComment;
}

/** Where the first comment points, or why it cannot be anchored. */
interface Placement {
    readonly side: DiffAnchorSide;
    readonly startLine: number;
    readonly endLine: number;
    readonly outdated: boolean;
    readonly text?: string;
    readonly reason?: string;
}

interface LineRange {
    readonly startLine: number;
    readonly endLine: number;
}

/** The lines a current comment points at today. */
function currentRange(root: GitHubReviewComment): LineRange {
    const endLine = root.line ?? 0;
    return { startLine: root.start_line ?? endLine, endLine };
}

/** The lines an outdated comment was written on. */
function originalRange(root: GitHubReviewComment): LineRange {
    const endLine = root.original_line ?? root.line ?? 0;
    return { startLine: root.original_start_line ?? endLine, endLine };
}

/** Why the first comment cannot be anchored, before its text is looked up. */
function unanchorable(root: GitHubReviewComment, side: DiffAnchorSide, endLine: number): string | undefined {
    if (root.subject_type === 'file') return 'a comment on the whole file has no line to anchor';
    if (endLine < 1) return 'it has no line';
    const ranged = (root.start_line ?? root.original_start_line) != null;
    return ranged && root.start_side && sideOf(root.start_side) !== side
        ? 'a range from the old side to the new one fits no single-side anchor'
        : undefined;
}

function placement(root: GitHubReviewComment, state: GitHubReviewThread | undefined, ctx: DiffReviewContext): Placement {
    const side = sideOf(root.side);
    const outdated = state?.isOutdated ?? root.line == null;
    const { startLine, endLine } = outdated ? originalRange(root) : currentRange(root);
    const base = { side, startLine, endLine, outdated };
    const reason = unanchorable(root, side, endLine);
    if (reason) return { ...base, reason };
    const fromText = anchoredText(contextLines(ctx, side), startLine, endLine);
    const fromHunk = hunkLines(textOf(root.diff_hunk), side, endLine - startLine + 1);
    // An outdated comment shows the code it was written against: the hunk's, not today's.
    const text = outdated ? fromHunk ?? fromText : fromText ?? fromHunk;
    return text === undefined ? { ...base, reason: `lines ${startLine}..${endLine} are not in ${ctx.path}` } : { ...base, text };
}

type AgentOf = (user: GitHubUser) => DiffAgentIdentity | undefined;

function readMessage(link: DiffReplyLink<GitHubReviewComment>, agentOf: AgentOf): DiffMessage {
    const comment = link.item;
    const user = comment.user ?? GHOST;
    const { body, suggestion, mentions } = readMarkdown(textOf(comment.body), GITHUB_MENTION, PLAIN_FENCE);
    return {
        id: link.id,
        author: buildAuthor({ id: user.login, name: user.name ?? user.login, avatarUrl: user.avatar_url, agent: agentOf(user) }),
        body,
        createdAt: comment.created_at,
        ...(mentions ? { mentions } : {}),
        ...(suggestion ? { suggestion: { text: suggestion.text, state: 'open' as const } } : {}),
    };
}

/** The read for `data` that is not a `{ comments, threads }` review (the REST list alone, say), else `undefined`. */
function notAReview(data: GitHubReview | null | undefined): DiffReviewRead | undefined {
    if (data === null || data === undefined) return undefined;
    const { comments, threads } = data as { comments?: unknown; threads?: unknown };
    if (typeof data === 'object' && !Array.isArray(data) && Array.isArray(comments ?? []) && Array.isArray(threads ?? [])) return undefined;
    return { threads: [], skipped: [{ item: data, reason: 'not a GitHub review { comments, threads }' }] };
}

/**
 * The comment each one answers. Replies whose first comment is not in the payload (it was deleted,
 * or is on a page not fetched) still are one conversation, as GitHub shows it: they answer the
 * oldest of them.
 */
function parentIds(comments: readonly GitHubReviewComment[]): (comment: GitHubReviewComment) => number | null | undefined {
    const present = new Set<number | null | undefined>(comments.map((comment) => comment.id));
    const oldest = new Map<number, GitHubReviewComment>();
    for (const comment of comments) {
        const parent = comment.in_reply_to_id;
        if (parent == null || comment.id == null || present.has(parent)) continue;
        const first = oldest.get(parent);
        if (!first || Date.parse(comment.created_at) < Date.parse(first.created_at)) oldest.set(parent, comment);
    }
    return (comment) => {
        const parent = comment.in_reply_to_id;
        const first = parent == null ? undefined : oldest.get(parent);
        if (!first) return parent;
        return first === comment ? undefined : first.id;
    };
}

function readReview(data: GitHubReview, ctx: DiffReviewContext, agentOf: AgentOf): DiffReviewRead {
    const wrong = notAReview(data);
    if (wrong) return wrong;
    const unreadable: DiffReviewSkip[] = [];
    const all = objectsOf(data?.comments ?? [], 'a review comment', unreadable);
    const comments = all.filter((comment) => comment.path === ctx.path);
    const { chains, skipped: unplaced } = buildReplyChains(comments, {
        id: (comment) => comment.id,
        parentId: parentIds(all),
        createdAt: (comment) => comment.created_at,
    });
    const skipped: DiffReviewSkip[] = [...unreadable, ...unplaced];
    const states = threadStates(listOf(data?.threads));
    const threads: DiffThread[] = [];
    for (const { root, items } of chains) {
        const state = states.get(root.id);
        const { reason, text, ...anchor } = placement(root.item, state, ctx);
        if (text === undefined) {
            // The replies go with their first comment: nothing is dropped silently.
            skipAll(skipped, items.map((link) => link.item), reason ?? 'unanchored');
            continue;
        }
        const severity = COPILOT_SEVERITY.get(root.item.copilot_code_review_severity ?? '');
        threads.push({
            id: root.id,
            anchor: { side: anchor.side, startLine: anchor.startLine, endLine: anchor.endLine, text },
            ...(severity ? { severity } : {}),
            state: state?.isResolved ? 'resolved' : 'open',
            ...(anchor.outdated ? { outdated: true } : {}),
            messages: items.map((link) => readMessage(link, agentOf)),
        });
    }
    return { threads, skipped };
}

function writeReview(threads: readonly DiffThread[], ctx: DiffReviewContext): GitHubReview {
    const numbers = hostNumbers(threads);
    return {
        comments: threads.flatMap((thread, i) => threadComments(suggestionsOnWholeLines(thread), numbers[i], ctx.path)),
        threads: threads.map((thread, i) => ({
            isResolved: thread.state === 'resolved',
            isOutdated: thread.outdated === true,
            comments: { nodes: thread.messages.map((m) => ({ databaseId: numbers[i].get(m.id) })) },
        })),
    };
}

/**
 * GitHub's REST comments and GraphQL threads as `DiffThread`s, and back.
 *
 * - A thread is a first comment and its replies (`in_reply_to_id`; GitHub
 *   has no replies to replies: every reply names the first comment, whatever
 *   its writer answered, so no message gets a `replyTo`).
 *   Replies whose first comment is gone are a thread of their own, the oldest
 *   first.
 * - `side` LEFT is the old file, RIGHT the new one; a range is
 *   `start_line..line`. A range across both sides, and a comment on the whole
 *   file, are skipped with the reason.
 * - Outdated: the GraphQL thread's `isOutdated`, else a `null` `line`. An
 *   outdated thread points at `original_line` and shows the code of its
 *   `diff_hunk`, the code it was written against.
 * - Resolved: only the GraphQL threads say so; without them a thread is open.
 * - Severity: only Copilot code review writes one (high, medium, low).
 * - Suggestions: a ```suggestion fenced block; with several in one comment
 *   the last is the suggestion and the others stay in the body.
 * - Mentions: `@login` in the body, code left out.
 *
 * `write` gives the same shape back; its `dropped` lists what GitHub cannot
 * hold: columns, severities, which message a reply answers, a settled suggestion's state,
 * an agent's model unless `options.agent` restores it, and ids that are not
 * numbers (renumbered). A mention the body does not spell is added to it.
 */
export function githubReviewFormat(options: GitHubFormatOptions = {}): DiffReviewFormat<GitHubReview> {
    const agentOf = options.agent ?? defaultAgent;
    const read = (data: GitHubReview, ctx: DiffReviewContext): DiffReviewRead => readHost(data, (safe) => readReview(safe, ctx, agentOf));
    const write = (threads: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<GitHubReview> => {
        const data = writeReview(threads, ctx);
        return { data, dropped: roundTripDrops(threads, read(data, ctx).threads) };
    };
    return { id: 'github', read, write };
}

/** The diff hunk GitHub would hold for an anchor: its lines on their side. */
function anchorHunk(thread: DiffThread): string {
    const { side, startLine, text } = thread.anchor;
    const lines = text.split(/\r\n|\r|\n/);
    const count = lines.length;
    const prefix = side === 'old' ? '-' : '+';
    const header = side === 'old' ? `@@ -${startLine},${count} +${startLine},0 @@` : `@@ -${startLine},0 +${startLine},${count} @@`;
    return [header, ...lines.map((line) => prefix + line)].join('\n');
}

function threadComments(thread: DiffThread, numbers: ReadonlyMap<string, number>, path: string): GitHubReviewComment[] {
    const { anchor } = thread;
    const side: GitHubSide = anchor.side === 'old' ? 'LEFT' : 'RIGHT';
    const range = anchor.startLine === anchor.endLine ? null : anchor.startLine;
    const current = !thread.outdated;
    const rootId = numbers.get(thread.messages[0]?.id) ?? 0;
    const hunk = anchorHunk(thread);
    return thread.messages.map((message, i) => ({
        id: numbers.get(message.id) ?? 0,
        ...(i > 0 ? { in_reply_to_id: rootId } : {}),
        path,
        line: current ? anchor.endLine : null,
        original_line: anchor.endLine,
        start_line: current ? range : null,
        original_start_line: range,
        side,
        start_side: range === null ? null : side,
        subject_type: 'line' as const,
        diff_hunk: hunk,
        body: writeMarkdown(message, GITHUB_MENTION),
        user: {
            login: message.author.id,
            name: message.author.name,
            type: message.author.kind === 'agent' ? 'Bot' : 'User',
            ...(message.author.avatarUrl ? { avatar_url: message.author.avatarUrl } : {}),
        },
        created_at: message.createdAt,
    }));
}

/** GitHub with the default options: a `Bot` account is an agent. */
export const GITHUB_REVIEW_FORMAT = githubReviewFormat();
