/**
 * Bitbucket Data Center (Server) pull request comments as `DiffThread`s, and
 * back.
 *
 * Reads what
 * `GET /rest/api/latest/projects/{key}/repos/{slug}/pull-requests/{id}/comments?path=…&anchorState=ALL`
 * returns: top-level comments, each with its replies nested in `comments`.
 * `write` gives the same shape back; posting goes through `POST …/comments`
 * (`text`, `anchor`, `parent.id`), and a suggestion is applied with
 * `POST …/comments/{commentId}/apply-suggestion`.
 *
 * Checked against Bitbucket Data Center 9.2's OpenAPI description
 * (`RestComment`, `RestCommentThreadDiffAnchor`, `CommentThreadDiffAnchor`,
 * `RestMultilineCommentMarker`, `RestApplicationUser`, the comments
 * endpoints) and its "Commenting on a pull request" documentation on
 * 2026-12-13.
 */

import type { DiffAgentIdentity, DiffAnchorSide, DiffMessage, DiffThread } from './diff-review';
import {
    AT_USERNAME,
    anchoredText,
    contextLines,
    skipAll,
    buildAuthor,
    notAList,
    buildReplyChains,
    hostNumbers,
    isoTime,
    PLAIN_FENCE,
    readMarkdown,
    requireTexts,
    roundTripDrops,
    unchangedLinePairs,
    writeMarkdown,
    type DiffReplyLink,
    type DiffLinePairs,
    type DiffMentionSyntax,
    type DiffReviewContext,
    type DiffReviewFormat,
    type DiffReviewRead,
    type DiffReviewSkip,
    type DiffReviewWrite,
    objectsOf,
    listOf,
    isObject,
    textOf,
    suggestionsOnWholeLines,
    readHost,
} from './diff-review-format';

/** A `RestApplicationUser`. `SERVICE` is an account for an app, not a person. */
export interface BitbucketDcUser {
    readonly id?: number;
    readonly name: string;
    readonly displayName?: string;
    readonly slug?: string;
    readonly emailAddress?: string;
    readonly avatarUrl?: string;
    readonly type?: 'NORMAL' | 'SERVICE';
}

export type BitbucketDcLineType = 'ADDED' | 'CONTEXT' | 'REMOVED';

const PLAIN_USERNAME = /^\w(?:[\w.-]*\w)?$/;

/**
 * Bitbucket Data Center's mentions: `@name`, or `@"name"` for a user name
 * with other characters, such as an e-mail address.
 */
export const BITBUCKET_DC_MENTION: DiffMentionSyntax = {
    pattern: new RegExp(String.raw`${AT_USERNAME.pattern.source}|(?<![\w.+-])@"([^"\r\n]+)"`, 'g'),
    write: (id) => (PLAIN_USERNAME.test(id) ? `@${id}` : `@"${id}"`),
};

/**
 * A comment's anchor in a file's diff: `line` in the file `fileType` names
 * (`FROM` the old file, `TO` the new one), `multilineMarker.startLine` the
 * first line of a multi-line comment. `orphaned` once the code it was on is
 * gone from the pull request's diff.
 */
export interface BitbucketDcAnchor {
    readonly line?: number;
    readonly lineType?: BitbucketDcLineType;
    readonly fileType?: 'FROM' | 'TO';
    /** A plain path when posting; Bitbucket returns a path object. */
    readonly path?: string | { readonly toString: string };
    readonly srcPath?: string | { readonly toString: string };
    readonly fromHash?: string;
    readonly toHash?: string;
    readonly diffType?: 'COMMIT' | 'EFFECTIVE' | 'RANGE';
    readonly orphaned?: boolean;
    readonly multilineMarker?: { readonly startLine: number; readonly startLineType: BitbucketDcLineType };
}

/** A `RestComment`, the fields a review uses; replies are nested in `comments`. */
export interface BitbucketDcComment {
    readonly id: number;
    readonly version?: number;
    readonly text: string;
    readonly author: BitbucketDcUser;
    /** Milliseconds since 1970. */
    readonly createdDate: number;
    readonly updatedDate?: number;
    readonly comments?: readonly BitbucketDcComment[];
    /** `BLOCKER` makes the comment a task. */
    readonly severity?: 'NORMAL' | 'BLOCKER';
    readonly state?: 'OPEN' | 'PENDING' | 'RESOLVED';
    readonly threadResolved?: boolean;
    readonly anchor?: BitbucketDcAnchor;
}

/** Options for {@link bitbucketDcReviewFormat}. */
export interface BitbucketDcFormatOptions {
    /** Which agent a user is, or `undefined` for a person. Default: a `SERVICE` user is an agent named after itself. */
    readonly agent?: (user: BitbucketDcUser) => DiffAgentIdentity | undefined;
}

type AgentOf = (user: BitbucketDcUser) => DiffAgentIdentity | undefined;

const defaultAgent: AgentOf = (user) => (user.type === 'SERVICE' ? { product: user.displayName ?? user.name } : undefined);

const pathOf = (path: BitbucketDcAnchor['path']): string | undefined => (typeof path === 'object' ? path?.toString : path);

/** A comment with the comment it answers, flattened out of the nesting. */
interface Flat {
    readonly comment: BitbucketDcComment;
    readonly parentId?: number;
}

/** A comment before its replies, in their order. A loop, not recursion: a payload may nest deeper than the call stack. */
function flatten(comments: readonly BitbucketDcComment[]): Flat[] {
    const flat: Flat[] = [];
    const waiting: Flat[] = comments.map((comment) => ({ comment })).reverse();
    for (let next = waiting.pop(); next; next = waiting.pop()) {
        flat.push(next);
        const parentId = next.comment?.id;
        for (const reply of [...listOf(next.comment?.comments)].reverse()) waiting.push({ comment: reply, parentId });
    }
    return flat;
}

interface Placed {
    readonly anchor?: { readonly side: DiffAnchorSide; readonly startLine: number; readonly endLine: number };
    readonly outdated?: boolean;
    readonly reason?: string;
}

const sideOfLineType = (type: BitbucketDcLineType | undefined): DiffAnchorSide | undefined => {
    if (type === 'ADDED') return 'new';
    return type === 'REMOVED' ? 'old' : undefined;
};

/** Where an anchor points: the file `fileType` names (else the side its line type implies), from the marker's start line. */
function placement(anchor: BitbucketDcAnchor): Placed {
    const side: DiffAnchorSide = anchor.fileType === 'FROM' || (!anchor.fileType && anchor.lineType === 'REMOVED') ? 'old' : 'new';
    const endLine = anchor.line;
    if (typeof endLine !== 'number' || endLine < 1) return { reason: 'the comment has no line' };
    const marker = anchor.multilineMarker;
    const startSide = sideOfLineType(marker?.startLineType);
    if (startSide && startSide !== side) return { reason: 'a range from the old side to the new one fits no single-side anchor' };
    const startLine = marker?.startLine ?? endLine;
    if (startLine > endLine) return { reason: `lines ${startLine}..${endLine} run backwards` };
    return { anchor: { side, startLine, endLine }, outdated: anchor.orphaned === true };
}

function readMessage(link: DiffReplyLink<BitbucketDcComment>, agentOf: AgentOf): DiffMessage {
    const comment = link.item;
    const user = comment.author;
    const { body, suggestion, mentions } = readMarkdown(textOf(comment.text), BITBUCKET_DC_MENTION, PLAIN_FENCE);
    return {
        id: link.id,
        author: buildAuthor({ id: user.name, name: user.displayName ?? user.name, avatarUrl: user.avatarUrl, agent: agentOf(user) }),
        body,
        createdAt: isoTime(comment.createdDate) ?? '',
        ...(link.replyTo ? { replyTo: link.replyTo } : {}),
        ...(mentions ? { mentions } : {}),
        ...(suggestion ? { suggestion: { text: suggestion.text, state: 'open' as const } } : {}),
        ...(comment.state === 'PENDING' ? { status: 'pending' as const } : {}),
    };
}

/** Comments that cannot be messages: no author, or no creation time. Their replies then answer an unknown comment. */
function readable(flat: readonly Flat[], skipped: DiffReviewSkip[]): Flat[] {
    const problem = (comment: BitbucketDcComment): string | undefined => {
        if (!isObject(comment)) return 'not a comment';
        if (!comment.author?.name) return 'the comment has no author';
        return isoTime(comment.createdDate) === undefined ? 'the comment has no creation time' : undefined;
    };
    return flat.filter(({ comment }) => {
        const reason = problem(comment);
        if (reason) skipped.push({ item: comment, reason });
        return !reason;
    });
}

function readComments(data: readonly BitbucketDcComment[], ctx: DiffReviewContext, agentOf: AgentOf): DiffReviewRead {
    const wrong = notAList(data, 'a Bitbucket Data Center comment list');
    if (wrong) return wrong;
    const skipped: DiffReviewSkip[] = [];
    const roots = objectsOf(data ?? [], 'a comment', skipped).filter((comment) => pathOf(comment.anchor?.path) === ctx.path);
    const flat = readable(flatten(roots), skipped);
    const chains = buildReplyChains(flat, {
        id: (entry) => entry.comment.id,
        parentId: (entry) => entry.parentId,
        createdAt: (entry) => isoTime(entry.comment.createdDate),
    });
    for (const { item, reason } of chains.skipped) skipped.push({ item: (item as Flat).comment, reason });
    const threads: DiffThread[] = [];
    for (const { root, items } of chains.chains) {
        const { anchor, outdated, reason } = placement(root.item.comment.anchor ?? {});
        const text = anchor && anchoredText(contextLines(ctx, anchor.side), anchor.startLine, anchor.endLine);
        if (!anchor || text === undefined) {
            const why = reason ?? `lines ${anchor?.startLine}..${anchor?.endLine} are not in ${ctx.path}`;
            skipAll(skipped, items.map((link) => link.item.comment), why);
            continue;
        }
        threads.push({
            id: root.id,
            anchor: { ...anchor, text },
            state: root.item.comment.threadResolved ? 'resolved' : 'open',
            ...(outdated ? { outdated: true } : {}),
            messages: items.map((link) => readMessage({ ...link, item: link.item.comment }, agentOf)),
        });
    }
    return { threads, skipped };
}

/** The anchor of a thread; an unchanged line (`unchanged`, from the context's texts) anchors as `CONTEXT`. */
function writeAnchor(thread: DiffThread, path: string, unchanged: DiffLinePairs): BitbucketDcAnchor {
    const { side, startLine, endLine } = thread.anchor;
    const lineType = (line: number): BitbucketDcLineType => {
        if (unchanged[side].has(line)) return 'CONTEXT';
        return side === 'new' ? 'ADDED' : 'REMOVED';
    };
    return {
        line: endLine,
        lineType: lineType(endLine),
        fileType: side === 'new' ? 'TO' : 'FROM',
        path,
        srcPath: path,
        diffType: 'EFFECTIVE',
        ...(thread.outdated ? { orphaned: true } : {}),
        ...(startLine === endLine ? {} : { multilineMarker: { startLine, startLineType: lineType(startLine) } }),
    };
}

/** A thread's messages nested as Bitbucket nests them: each under the message it answers, else under the first. */
function writeThread(thread: DiffThread, numbers: ReadonlyMap<string, number>, anchor: BitbucketDcAnchor): BitbucketDcComment {
    const { messages } = thread;
    // Each reply nests under the earlier message it answers, else under the first: a parent always
    // comes before its child, so a reply to itself or to a later message cannot nest forever.
    const seen = new Map<string, number>();
    const parents = messages.map((message, i) => {
        const parent = seen.get(message.replyTo ?? '') ?? 0;
        seen.set(message.id, i);
        return parent;
    });
    // From the last message up, so each one's replies are written before it: a deep thread needs no deep call stack.
    const replies = messages.map((): BitbucketDcComment[] => []);
    for (let i = messages.length - 1; i > 0; i--) {
        // Collected last to first.
        replies[i].reverse();
        replies[parents[i]].push({ ...writeComment(messages[i], numbers), comments: replies[i] });
    }
    replies[0]?.reverse();
    return {
        ...writeComment(messages[0], numbers),
        anchor,
        threadResolved: thread.state === 'resolved',
        comments: replies[0],
    };
}

function writeComment(message: DiffMessage, numbers: ReadonlyMap<string, number>): BitbucketDcComment {
    const { author } = message;
    return {
        id: numbers.get(message.id) ?? 0,
        text: writeMarkdown(message, BITBUCKET_DC_MENTION),
        author: {
            name: author.id,
            displayName: author.name,
            type: author.kind === 'agent' ? 'SERVICE' : 'NORMAL',
            ...(author.avatarUrl ? { avatarUrl: author.avatarUrl } : {}),
        },
        createdDate: Date.parse(message.createdAt),
        severity: 'NORMAL',
        state: message.status === 'pending' ? 'PENDING' : 'OPEN',
    };
}

/**
 * Bitbucket Data Center's pull request comments as `DiffThread`s, and back.
 *
 * - A thread is a top-level comment anchored in the file, its replies nested
 *   in `comments` (replies to replies kept).
 * - `fileType` `FROM` is the old side, `TO` the new one; `line` the last
 *   line, `multilineMarker.startLine` the first. A range whose start line
 *   type is on the other side is skipped with the reason.
 * - Resolved: the first comment's `threadResolved`. Outdated: an `orphaned`
 *   anchor (list them with `anchorState=ALL`).
 * - Suggestions: a ```` ```suggestion ```` block; with several in one comment
 *   (Bitbucket applies them by `suggestionIndex`) the last is the
 *   suggestion and the others stay in the body.
 * - Mentions: `@username`; author ids are user names. `PENDING` comments
 *   read as drafts. A `SERVICE` user is an agent.
 * - A task (`severity: BLOCKER`) reads as a comment: our severity is not a
 *   task.
 *
 * `write` gives the same shape back; its `dropped` lists what Bitbucket
 * cannot hold: columns, severity, a settled suggestion's state, an agent's
 * model unless `options.agent` restores it, an outdated thread's code (it
 * reads back as today's lines), and ids that are not numbers. An anchored
 * line both texts share is written as `CONTEXT`, the others as `ADDED` or
 * `REMOVED`.
 */
export function bitbucketDcReviewFormat(options: BitbucketDcFormatOptions = {}): DiffReviewFormat<readonly BitbucketDcComment[]> {
    const agentOf = options.agent ?? defaultAgent;
    const read = (data: readonly BitbucketDcComment[], ctx: DiffReviewContext): DiffReviewRead => readHost(data, (safe) => readComments(safe, ctx, agentOf));
    const write = (threads: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<readonly BitbucketDcComment[]> => {
        requireTexts(ctx, 'Bitbucket Data Center');
        const numbers = hostNumbers(threads);
        const unchanged = unchangedLinePairs(ctx);
        // A thread without messages has nothing to post: `roundTripDrops` lists it whole.
        const data = threads.map(suggestionsOnWholeLines).flatMap((thread, i) => (thread.messages.length > 0 ? [writeThread(thread, numbers[i], writeAnchor(thread, ctx.path, unchanged))] : []));
        return { data, dropped: roundTripDrops(threads, read(data, ctx).threads) };
    };
    return { id: 'bitbucket-dc', read, write };
}

/** Bitbucket Data Center with the default options: a `SERVICE` user is an agent. */
export const BITBUCKET_DC_REVIEW_FORMAT = bitbucketDcReviewFormat();
