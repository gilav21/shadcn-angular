/**
 * Bitbucket Cloud pull request comments as `DiffThread`s, and back.
 *
 * Reads the `values` of
 * `GET /2.0/repositories/{workspace}/{repo_slug}/pullrequests/{id}/comments`
 * (every page joined). `write` gives the same shape back; posting goes
 * through `POST …/comments` (`content.raw`, `inline`, `parent.id`) and
 * `POST …/comments/{comment_id}/resolve`.
 *
 * Checked against Bitbucket Cloud's OpenAPI description
 * (api.bitbucket.org/swagger.json: `comment`, `pullrequest_comment`,
 * `comment_resolution`, `account`, `app_user`) on 2026-12-13.
 */

import type { DiffAgentIdentity, DiffAnchorSide, DiffMessage, DiffThread } from './diff-review';
import {
    anchoredText,
    contextLines,
    skipAll,
    buildAuthor,
    notAList,
    buildReplyChains,
    hostNumbers,
    PLAIN_FENCE,
    readMarkdown,
    requireTexts,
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
    textOf,
    suggestionsOnWholeLines,
    readHost,
} from './diff-review-format';

/** An `account` (a `user`, or an `app_user` for an app's bot). */
export interface BitbucketCloudAccount {
    readonly type?: string;
    readonly display_name?: string;
    readonly nickname?: string;
    readonly uuid?: string;
    readonly account_id?: string;
    readonly links?: { readonly avatar?: { readonly href?: string } };
}

/**
 * Where an inline comment points: `to` is its line in the new file, `from` in
 * the old one (the last line of a multi-line comment); `start_to` /
 * `start_from` the first line of a multi-line comment.
 */
export interface BitbucketCloudInline {
    readonly path: string;
    readonly from?: number | null;
    readonly to?: number | null;
    readonly start_from?: number | null;
    readonly start_to?: number | null;
}

/** A `pullrequest_comment`, the fields a review uses. */
export interface BitbucketCloudComment {
    readonly id: number;
    readonly type?: 'pullrequest_comment';
    readonly content: { readonly raw: string; readonly markup?: 'markdown' | 'creole' | 'plaintext'; readonly html?: string };
    readonly user?: BitbucketCloudAccount | null;
    readonly created_on: string;
    readonly updated_on?: string;
    readonly deleted?: boolean;
    readonly parent?: { readonly id: number } | null;
    /** Absent on a comment on the whole pull request. */
    readonly inline?: BitbucketCloudInline | null;
    /** Present once the thread was resolved. */
    readonly resolution?: { readonly type: string; readonly user?: BitbucketCloudAccount; readonly created_on?: string } | null;
    readonly pending?: boolean;
}

/** Options for {@link bitbucketCloudReviewFormat}. */
export interface BitbucketCloudFormatOptions {
    /** Which agent an account is, or `undefined` for a person. Default: an `app_user` is an agent named after itself. */
    readonly agent?: (account: BitbucketCloudAccount) => DiffAgentIdentity | undefined;
}

type AgentOf = (account: BitbucketCloudAccount) => DiffAgentIdentity | undefined;

/**
 * `@{account id}`, how Bitbucket Cloud's raw markdown holds a mention. Not in
 * the API description; taken from comments Bitbucket returns. An account
 * known only by its `{uuid}` keeps the braces: `@{{uuid}}`.
 */
export const BITBUCKET_CLOUD_MENTION: DiffMentionSyntax = {
    pattern: /@\{(\{[^{}\s]+\}|[^{}\s]+)\}/g,
    write: (id) => `@{${id}}`,
};

const accountId = (account: BitbucketCloudAccount): string => account.account_id ?? account.uuid ?? account.nickname ?? 'unknown';
const accountName = (account: BitbucketCloudAccount): string => account.display_name ?? account.nickname ?? accountId(account);
const defaultAgent: AgentOf = (account) => (account.type === 'app_user' ? { product: accountName(account) } : undefined);

interface Placed {
    readonly anchor?: { readonly side: DiffAnchorSide; readonly startLine: number; readonly endLine: number };
    readonly reason?: string;
}

/**
 * Where an inline comment points: the side both its first and last line are
 * on, the new one first; a range with no such side spans both files.
 */
function placement(inline: BitbucketCloudInline): Placed {
    const endOn = (side: DiffAnchorSide): number | null | undefined => (side === 'new' ? inline.to : inline.from);
    if (endOn('new') == null && endOn('old') == null) return { reason: 'the comment has no line' };
    const ranged = inline.start_to != null || inline.start_from != null;
    const startOn = (side: DiffAnchorSide): number | null | undefined => {
        if (!ranged) return endOn(side);
        return side === 'new' ? inline.start_to : inline.start_from;
    };
    // An unchanged line can carry both numbers: the side is the one both ends are on, the new one first.
    const side = (['new', 'old'] as const).find((candidate) => endOn(candidate) != null && startOn(candidate) != null);
    if (!side) return { reason: 'a range from the old side to the new one fits no single-side anchor' };
    const startLine = startOn(side) ?? 0;
    const endLine = endOn(side) ?? 0;
    if (startLine < 1) return { reason: 'the comment has no line' };
    return startLine <= endLine ? { anchor: { side, startLine, endLine } } : { reason: `lines ${startLine}..${endLine} run backwards` };
}

function readMessage(link: DiffReplyLink<BitbucketCloudComment>, agentOf: AgentOf): DiffMessage {
    const comment = link.item;
    const account = comment.user ?? { display_name: 'Former user' };
    const { body, suggestion, mentions } = readMarkdown(textOf(comment.content?.raw), BITBUCKET_CLOUD_MENTION, PLAIN_FENCE);
    return {
        id: link.id,
        author: buildAuthor({ id: accountId(account), name: accountName(account), avatarUrl: account.links?.avatar?.href, agent: agentOf(account) }),
        body,
        createdAt: comment.created_on,
        ...(link.replyTo ? { replyTo: link.replyTo } : {}),
        ...(mentions ? { mentions } : {}),
        ...(suggestion ? { suggestion: { text: suggestion.text, state: 'open' as const } } : {}),
        ...(comment.pending ? { status: 'pending' as const } : {}),
    };
}

/**
 * The deleted comments no remaining comment answers. Bitbucket still returns
 * them, emptied; one with replies stays, so its replies keep their place.
 */
function silentDeletions(comments: readonly BitbucketCloudComment[]): Set<BitbucketCloudComment> {
    const silent = new Set(comments.filter((comment) => comment.deleted));
    const byId = new Map(comments.map((comment) => [comment.id, comment]));
    const parentOf = (comment: BitbucketCloudComment): BitbucketCloudComment | undefined => (comment.parent ? byId.get(comment.parent.id) : undefined);
    for (const comment of comments) {
        if (comment.deleted) continue;
        // Every deleted comment above a remaining one is answered. One already found stops the climb: those above it are found too.
        let above = parentOf(comment);
        while (above && silent.delete(above)) above = parentOf(above);
    }
    return silent;
}

/**
 * Where each comment sits: its own inline place, else (a reply returned without one) the place of
 * the comment it answers, so a reply follows its thread's file. `undefined` on a comment on the
 * whole pull request, or a reply whose chain reaches no placed comment. Every comment climbed past
 * has the same place, so a long chain is climbed once.
 */
function placesOf(comments: readonly BitbucketCloudComment[]): ReadonlyMap<BitbucketCloudComment, BitbucketCloudInline | undefined> {
    const byId = new Map(comments.map((comment) => [comment.id, comment]));
    const places = new Map<BitbucketCloudComment, BitbucketCloudInline | undefined>();
    for (const comment of comments) {
        const climbed: BitbucketCloudComment[] = [];
        let at: BitbucketCloudComment | undefined = comment;
        while (at && !places.has(at)) {
            // Set before climbing on, so a reply cycle ends here, unplaced.
            places.set(at, at.inline ?? undefined);
            climbed.push(at);
            at = at.inline || !at.parent ? undefined : byId.get(at.parent.id);
        }
        const place = at ? places.get(at) : climbed.at(-1)?.inline;
        for (const passed of climbed) places.set(passed, place ?? undefined);
    }
    return places;
}

function readComments(data: readonly BitbucketCloudComment[], ctx: DiffReviewContext, agentOf: AgentOf): DiffReviewRead {
    const wrong = notAList(data, 'a Bitbucket Cloud comment list');
    if (wrong) return wrong;
    const unreadable: DiffReviewSkip[] = [];
    const all = objectsOf(data ?? [], 'a comment', unreadable);
    const places = placesOf(all);
    const onPath = all.filter((comment) => places.get(comment)?.path === ctx.path);
    const silent = silentDeletions(onPath);
    const comments = onPath.filter((comment) => !silent.has(comment));
    const { chains, skipped: unplaced } = buildReplyChains(comments, {
        id: (comment) => comment.id,
        parentId: (comment) => comment.parent?.id,
        createdAt: (comment) => comment.created_on,
    });
    const skipped: DiffReviewSkip[] = [...unreadable, ...Array.from(silent, (item) => ({ item, reason: 'the comment was deleted' })), ...unplaced];
    const threads: DiffThread[] = [];
    for (const { root, items } of chains) {
        const { anchor, reason } = placement(root.item.inline ?? { path: ctx.path });
        const text = anchor && anchoredText(contextLines(ctx, anchor.side), anchor.startLine, anchor.endLine);
        if (!anchor || text === undefined) {
            const why = reason ?? `lines ${anchor?.startLine}..${anchor?.endLine} are not in ${ctx.path}`;
            skipAll(skipped, items.map((link) => link.item), why);
            continue;
        }
        threads.push({
            id: root.id,
            anchor: { ...anchor, text },
            state: root.item.resolution ? 'resolved' : 'open',
            messages: items.map((link) => readMessage(link, agentOf)),
        });
    }
    return { threads, skipped };
}

function writeInline(thread: DiffThread, path: string): BitbucketCloudInline {
    const { side, startLine, endLine } = thread.anchor;
    const start = startLine === endLine ? null : startLine;
    return side === 'new' ? { path, from: null, to: endLine, start_from: null, start_to: start } : { path, from: endLine, to: null, start_from: start, start_to: null };
}

function writeComments(thread: DiffThread, numbers: ReadonlyMap<string, number>, path: string): BitbucketCloudComment[] {
    const inline = writeInline(thread, path);
    const rootId = numbers.get(thread.messages[0]?.id) ?? 0;
    return thread.messages.map((message, i) => {
        const parent = i === 0 ? undefined : numbers.get(message.replyTo ?? '') ?? rootId;
        const { author } = message;
        return {
            id: numbers.get(message.id) ?? 0,
            type: 'pullrequest_comment',
            content: { raw: writeMarkdown(message, BITBUCKET_CLOUD_MENTION), markup: 'markdown' },
            user: {
                type: author.kind === 'agent' ? 'app_user' : 'user',
                display_name: author.name,
                account_id: author.id,
                ...(author.avatarUrl ? { links: { avatar: { href: author.avatarUrl } } } : {}),
            },
            created_on: message.createdAt,
            ...(parent === undefined ? {} : { parent: { id: parent } }),
            inline,
            ...(i === 0 && thread.state === 'resolved' ? { resolution: { type: 'comment_resolution' } } : {}),
            ...(message.status === 'pending' ? { pending: true } : {}),
        };
    });
}

/**
 * Bitbucket Cloud's pull request comments as `DiffThread`s, and back.
 *
 * - A thread is a top-level inline comment and its replies (`parent.id`,
 *   replies to replies kept). Comments on the whole pull request and on
 *   other files are not this file's review.
 * - The new side when `inline.to` is set (`start_to..to`), else the old side
 *   (`start_from..from`).
 * - Resolved: the first comment has a `resolution`. The API describes no
 *   outdated flag, no severity and no suggestions; a ```` ```suggestion ````
 *   block an agent wrote is still read as the message's suggestion.
 * - Mentions: `@{account id}` in the raw markdown. Author ids are account ids.
 * - `pending` comments read as drafts (`status: 'pending'`).
 *
 * `write` gives the same shape back; its `dropped` lists what Bitbucket Cloud
 * cannot hold: columns, severity, outdated, a settled suggestion's state, an
 * agent's model unless `options.agent` restores it, and ids that are not
 * numbers.
 */
export function bitbucketCloudReviewFormat(options: BitbucketCloudFormatOptions = {}): DiffReviewFormat<readonly BitbucketCloudComment[]> {
    const agentOf = options.agent ?? defaultAgent;
    const read = (data: readonly BitbucketCloudComment[], ctx: DiffReviewContext): DiffReviewRead => readHost(data, (safe) => readComments(safe, ctx, agentOf));
    const write = (threads: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<readonly BitbucketCloudComment[]> => {
        requireTexts(ctx, 'Bitbucket Cloud');
        const numbers = hostNumbers(threads);
        const data = threads.flatMap((thread, i) => writeComments(suggestionsOnWholeLines(thread), numbers[i], ctx.path));
        return { data, dropped: roundTripDrops(threads, read(data, ctx).threads) };
    };
    return { id: 'bitbucket-cloud', read, write };
}

/** Bitbucket Cloud with the default options: an `app_user` is an agent. */
export const BITBUCKET_CLOUD_REVIEW_FORMAT = bitbucketCloudReviewFormat();
