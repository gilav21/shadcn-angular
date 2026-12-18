/**
 * Gitea and Forgejo pull request review comments as `DiffThread`s, and back.
 *
 * Forgejo is a fork of Gitea and keeps its review API: the same
 * `PullReviewComment` JSON, plus Forgejo's `extra_lines_count` for a comment
 * on several lines. So one reader serves both, and there are two formats only
 * because they differ in what `write` can hold: {@link GITEA_REVIEW_FORMAT}
 * one line per comment, {@link FORGEJO_REVIEW_FORMAT} a range.
 *
 * Reads the comments of a pull request's reviews
 * (`GET /repos/{owner}/{repo}/pulls/{index}/reviews/{id}/comments`, every
 * review's list joined). `write` gives the same shape back; posting goes
 * through `POST …/pulls/{index}/reviews` (`path`, `body`, `old_position`,
 * `new_position`), `POST …/pulls/{index}/comments/{id}/replies` and
 * `POST …/pulls/comments/{id}/resolve`.
 *
 * Checked against Gitea's and Forgejo's `modules/structs/pull_review.go` and
 * docs.gitea.com (API 28.4) on 2026-12-13.
 */

import type { DiffAgentIdentity, DiffAnchorSide, DiffMessage, DiffThread } from './diff-review';
import {
    AT_USERNAME,
    anchoredText,
    buildAuthor,
    notAList,
    hostNumbers,
    PLAIN_FENCE,
    readMarkdown,
    requireTexts,
    roundTripDrops,
    writeMarkdown,
    type DiffReviewContext,
    type DiffReviewFormat,
    type DiffReviewRead,
    type DiffReviewSkip,
    type DiffReviewWrite,
    objectsOf,
    textOf,
    suggestionsOnWholeLines,
    validRead,
} from './diff-review-format';

/** The fields of a Gitea / Forgejo user a review uses. */
export interface GiteaUser {
    readonly id?: number;
    readonly login: string;
    readonly full_name?: string;
    readonly avatar_url?: string | null;
}

/** A `PullReviewComment`. */
export interface GiteaReviewComment {
    readonly id: number;
    readonly body: string;
    readonly user: GiteaUser | null;
    /** Who resolved the conversation; `null` while it is open. */
    readonly resolver?: GiteaUser | null;
    readonly pull_request_review_id?: number;
    readonly created_at: string;
    readonly path: string;
    readonly commit_id?: string;
    readonly original_commit_id?: string;
    readonly diff_hunk?: string;
    /** The line in the new file, or 0 when the comment is on the old side. */
    readonly position?: number;
    /** The line in the old file, or 0 when the comment is on the new side. */
    readonly original_position?: number;
    /** Forgejo: lines after the commented one the comment also covers (0 = one line). */
    readonly extra_lines_count?: number;
}

/** Options for {@link giteaReviewFormat}. */
export interface GiteaFormatOptions {
    /** Which agent a user is, or `undefined` for a person. Gitea marks no bot accounts, so by default everyone is a person. */
    readonly agent?: (user: GiteaUser) => DiffAgentIdentity | undefined;
    /** Whether the host keeps `extra_lines_count` (Forgejo) so `write` can hold a range. */
    readonly ranges?: boolean;
}

type AgentOf = (user: GiteaUser) => DiffAgentIdentity | undefined;

/** Gitea's stand-in for a user it cannot name (a deleted account). */
const GHOST: GiteaUser = { id: -1, login: 'Ghost' };

interface Placement {
    readonly side: DiffAnchorSide;
    readonly startLine: number;
    readonly endLine: number;
}

/** A comment's anchor, or the reason it has none. */
type Placed = { readonly anchor: Placement; readonly reason?: never } | { readonly anchor?: never; readonly reason: string };

function placement(comment: GiteaReviewComment): Placed {
    const newLine = comment.position ?? 0;
    const oldLine = comment.original_position ?? 0;
    const side: DiffAnchorSide = newLine > 0 ? 'new' : 'old';
    const startLine = side === 'new' ? newLine : oldLine;
    if (!Number.isInteger(startLine) || startLine < 1) return { reason: 'the comment has no line' };
    const extra = comment.extra_lines_count ?? 0;
    return Number.isInteger(extra) && extra >= 0
        ? { anchor: { side, startLine, endLine: startLine + extra } }
        : { reason: `extra_lines_count ${extra} is not a line count` };
}

/** Gitea has no reply field: the comments on one line are one conversation, oldest first. */
interface Conversation {
    readonly anchor: Placement;
    readonly comments: GiteaReviewComment[];
}

function conversations(comments: readonly GiteaReviewComment[], skipped: DiffReviewSkip[]): Conversation[] {
    const byLine = new Map<string, Conversation>();
    const ids = new Set<number>();
    for (const comment of comments) {
        const { anchor, reason } = placement(comment);
        if (!anchor) skipped.push({ item: comment, reason });
        else if (!Number.isSafeInteger(comment.id) || ids.has(comment.id)) skipped.push({ item: comment, reason: `comment id ${comment.id} is missing or repeated` });
        else {
            ids.add(comment.id);
            const key = `${anchor.side}:${anchor.startLine}:${anchor.endLine}`;
            const conversation = byLine.get(key) ?? { anchor, comments: [] };
            conversation.comments.push(comment);
            byLine.set(key, conversation);
        }
    }
    const time = (comment: GiteaReviewComment): number => Date.parse(comment.created_at) || 0;
    for (const { comments: list } of byLine.values()) list.sort((a, b) => time(a) - time(b));
    return [...byLine.values()];
}

function readComment(comment: GiteaReviewComment, rootId: string | undefined, agentOf: AgentOf): DiffMessage {
    const user = comment.user ?? GHOST;
    const { body, suggestion, mentions } = readMarkdown(textOf(comment.body), AT_USERNAME, PLAIN_FENCE);
    return {
        id: String(comment.id),
        author: buildAuthor({ id: user.login, name: user.full_name || user.login, avatarUrl: user.avatar_url, agent: agentOf(user) }),
        body,
        createdAt: comment.created_at,
        ...(rootId ? { replyTo: rootId } : {}),
        ...(mentions ? { mentions } : {}),
        ...(suggestion ? { suggestion: { text: suggestion.text, state: 'open' as const } } : {}),
    };
}

function readComments(data: readonly GiteaReviewComment[], ctx: DiffReviewContext, agentOf: AgentOf): DiffReviewRead {
    const wrong = notAList(data, 'a Gitea review comment list');
    if (wrong) return wrong;
    const skipped: DiffReviewSkip[] = [];
    const threads: DiffThread[] = [];
    const onPath = objectsOf(data ?? [], 'a review comment', skipped).filter((comment) => comment.path === ctx.path);
    for (const { anchor, comments } of conversations(onPath, skipped)) {
        const root = comments[0];
        const text = anchoredText(anchor.side === 'old' ? ctx.oldText : ctx.newText, anchor.startLine, anchor.endLine);
        if (text === undefined) {
            skipped.push(...comments.map((item) => ({ item, reason: `lines ${anchor.startLine}..${anchor.endLine} are not in ${ctx.path}` })));
            continue;
        }
        const rootId = String(root.id);
        threads.push({
            id: rootId,
            anchor: { ...anchor, text },
            state: comments.some((comment) => comment.resolver) ? 'resolved' : 'open',
            messages: comments.map((comment, i) => readComment(comment, i === 0 ? undefined : rootId, agentOf)),
        });
    }
    return { threads, skipped };
}

/** The lines a host writes for an anchor, and whether they are all of it. */
interface WrittenLines {
    readonly line: number;
    readonly extra?: number;
    readonly whole: boolean;
}

type LineLayout = (anchor: Pick<DiffThread['anchor'], 'startLine' | 'endLine'>) => WrittenLines;

/** Gitea: one line, the last, where GitHub-shaped readers expect the comment. */
const ONE_LINE: LineLayout = ({ startLine, endLine }) => ({ line: endLine, whole: startLine === endLine });

/** Forgejo: the first line and `extra_lines_count` below it. */
const LINE_RANGE: LineLayout = ({ startLine, endLine }) => ({ line: startLine, extra: endLine - startLine, whole: true });

function writeComments(thread: DiffThread, numbers: ReadonlyMap<string, number>, path: string, layout: LineLayout): GiteaReviewComment[] {
    const { side } = thread.anchor;
    const { line, extra, whole } = layout(thread.anchor);
    return thread.messages.map((message, i) => ({
        id: numbers.get(message.id) ?? 0,
        // A suggestion for several lines would replace only the one line kept.
        body: writeMarkdown(whole ? message : { ...message, suggestion: undefined }, AT_USERNAME),
        user: {
            login: message.author.id,
            full_name: message.author.name,
            ...(message.author.avatarUrl ? { avatar_url: message.author.avatarUrl } : {}),
        },
        // The threads do not say who resolved one: Gitea's Ghost stands in.
        resolver: i === 0 && thread.state === 'resolved' ? GHOST : null,
        created_at: message.createdAt,
        path,
        position: side === 'new' ? line : 0,
        original_position: side === 'old' ? line : 0,
        ...(extra === undefined ? {} : { extra_lines_count: extra }),
    }));
}

/**
 * Gitea's (or Forgejo's) review comments as `DiffThread`s, and back.
 *
 * - The comments on one line (and, on Forgejo, the same extra lines) are one
 *   conversation, oldest first, as Gitea shows them; every reply answers the
 *   first comment. The thread id is the first comment's.
 * - `position` is the line in the new file, `original_position` the line in
 *   the old one (the other is 0). Forgejo's `extra_lines_count` extends the
 *   anchor down.
 * - Resolved: a comment of the conversation has a `resolver`. The API has no
 *   outdated flag, no severity and no bot marker; `options.agent` says which
 *   accounts are agents.
 * - Suggestions: Gitea does not apply them, but a ```` ```suggestion ```` block
 *   an agent wrote is read as the message's suggestion, for the viewer to
 *   offer. Mentions: `@username`, code left out.
 *
 * `write` gives the same shape back; its `dropped` lists what the host cannot
 * hold: a range (Gitea; Forgejo keeps it), columns, severity, outdated,
 * replies to a later comment, a settled suggestion's state, agents, and ids
 * that are not numbers.
 */
export function giteaReviewFormat(options: GiteaFormatOptions = {}): DiffReviewFormat<readonly GiteaReviewComment[]> {
    const agentOf: AgentOf = options.agent ?? (() => undefined);
    const ranges = options.ranges ?? false;
    const read = (data: readonly GiteaReviewComment[], ctx: DiffReviewContext): DiffReviewRead => validRead(readComments(data, ctx, agentOf));
    const write = (threads: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<readonly GiteaReviewComment[]> => {
        requireTexts(ctx, ranges ? 'Forgejo' : 'Gitea');
        const numbers = hostNumbers(threads);
        const data = threads.flatMap((thread, i) => writeComments(suggestionsOnWholeLines(thread), numbers[i], ctx.path, ranges ? LINE_RANGE : ONE_LINE));
        return { data, dropped: roundTripDrops(threads, read(data, ctx).threads) };
    };
    return { id: ranges ? 'forgejo' : 'gitea', read, write };
}

/** Gitea: one line per comment. */
export const GITEA_REVIEW_FORMAT = giteaReviewFormat();

/** Forgejo: Gitea's API plus `extra_lines_count`, so a range survives a write. */
export const FORGEJO_REVIEW_FORMAT = giteaReviewFormat({ ranges: true });
