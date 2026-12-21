/**
 * GitLab merge request discussions as `DiffThread`s, and back.
 *
 * Reads what `GET /projects/:id/merge_requests/:iid/discussions` returns:
 * each discussion is a thread, its notes the messages. `write` gives the same
 * shape back, so a review stored as GitLab JSON round-trips; posting goes
 * through the discussions API (`POST …/discussions` with `position[…]`,
 * `POST …/discussions/:id/notes`, `PUT …/discussions/:id?resolved=true`).
 *
 * Checked against docs.gitlab.com (Discussions API, Notes API, Suggestions
 * API, "Suggest changes") on 2026-12-13.
 */

import type { DiffAgentIdentity, DiffAnchorSide, DiffMessage, DiffSuggestion, DiffThread } from './diff-review';
import {
    AT_USERNAME,
    anchoredText,
    contextLines,
    buildAuthor,
    notAList,
    hostNumbers,
    readMarkdown,
    requireTexts,
    roundTripDrops,
    unchangedLinePairs,
    writeMarkdown,
    type DiffLinePairs,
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

/** A GitLab user as notes carry it. `bot` is set on bot users (project, group and service accounts). */
export interface GitLabUser {
    readonly id?: number;
    readonly username: string;
    readonly name: string;
    readonly avatar_url?: string | null;
    readonly bot?: boolean;
}

/** One end of a multi-line comment's `line_range`. */
export interface GitLabLinePoint {
    readonly line_code?: string;
    readonly type?: 'new' | 'old' | null;
    readonly old_line?: number | null;
    readonly new_line?: number | null;
}

/**
 * Where a diff note points. An added line has only `new_line`, a removed one
 * only `old_line`, an unchanged one both. `line_range` spans a multi-line
 * comment; the position's own line is its last.
 */
export interface GitLabPosition {
    readonly base_sha?: string;
    readonly start_sha?: string;
    readonly head_sha?: string;
    readonly position_type?: 'text' | 'image' | 'file';
    readonly old_path?: string | null;
    readonly new_path?: string | null;
    readonly old_line?: number | null;
    readonly new_line?: number | null;
    readonly line_range?: { readonly start: GitLabLinePoint; readonly end: GitLabLinePoint } | null;
}

/** A suggestion GitLab parsed from a note's ```` ```suggestion ```` block; `applied` once it was committed. */
export interface GitLabSuggestion {
    readonly id: number;
    readonly from_line?: number;
    readonly to_line?: number;
    readonly appliable?: boolean;
    readonly applied: boolean;
}

export interface GitLabNote {
    readonly id: number;
    readonly type?: 'DiffNote' | 'DiscussionNote' | null;
    readonly body: string;
    /** Missing only on a note from a deleted account. */
    readonly author?: GitLabUser | null;
    readonly created_at: string;
    /** GitLab's own notes ("changed this line"), not a comment anyone wrote. */
    readonly system?: boolean;
    readonly resolvable?: boolean;
    readonly resolved?: boolean;
    readonly position?: GitLabPosition | null;
    readonly suggestions?: readonly GitLabSuggestion[];
}

export interface GitLabDiscussion {
    readonly id: string;
    readonly individual_note?: boolean;
    readonly notes: readonly GitLabNote[];
}

/** Options for {@link gitlabReviewFormat}. */
export interface GitLabFormatOptions {
    /** Which agent a user is, or `undefined` for a person. Default: a `bot` user is an agent named after itself. */
    readonly agent?: (user: GitLabUser) => DiffAgentIdentity | undefined;
    /**
     * The merge request's current head commit (`diff_refs.head_sha`), which the context's new
     * text is of. With it a discussion whose position is on another head is outdated: GitLab
     * moves a position to the new head while its lines are still there, and leaves it behind
     * otherwise. Without it every discussion is taken to be on the texts given.
     */
    readonly headSha?: string;
}

type AgentOf = (user: GitLabUser) => DiffAgentIdentity | undefined;

const defaultAgent: AgentOf = (user) => (user.bot ? { product: user.name } : undefined);

/** GitLab's stand-in for a deleted user, for a note that names no author. */
const GHOST: GitLabUser = { username: 'ghost', name: 'Ghost User' };

interface Placement {
    readonly side: DiffAnchorSide;
    readonly startLine: number;
    readonly endLine: number;
}

/** A line of `side` at a point, when the point has one. */
const lineOn = (point: GitLabLinePoint | GitLabPosition, side: DiffAnchorSide): number | null | undefined =>
    side === 'new' ? point.new_line : point.old_line;

/** A note's anchor, or the reason it has none. */
type Placed = { readonly anchor: Placement; readonly reason?: never } | { readonly anchor?: never; readonly reason: string };

/**
 * The side both ends of a note have a line on, the new one first: an
 * unchanged line has both, so a range from removed lines down to an unchanged
 * one is on the old side.
 */
function placement(position: GitLabPosition): Placed {
    if (position.new_line == null && position.old_line == null) return { reason: 'the note has no line' };
    const start = position.line_range?.start ?? position;
    const side = (['new', 'old'] as const).find((candidate) => lineOn(position, candidate) != null && lineOn(start, candidate) != null);
    if (!side) return { reason: 'a range from the old side to the new one fits no single-side anchor' };
    const startLine = lineOn(start, side) ?? 0;
    const endLine = lineOn(position, side) ?? 0;
    return startLine <= endLine ? { anchor: { side, startLine, endLine } } : { reason: `lines ${startLine}..${endLine} run backwards` };
}

/**
 * Whether a discussion is about `path` at all: general comments and other files are not this
 * file's review. One whose notes cannot be told apart is read, so it is skipped with its reason.
 */
function isOnPath(discussion: GitLabDiscussion, path: string): boolean {
    const notes: unknown = discussion.notes;
    if (!Array.isArray(notes) || !isObject(notes[0])) return true;
    const position = (notes[0] as GitLabNote).position;
    return !!position && (position.new_path === path || position.old_path === path);
}

/** Blank lines at either end gone, line breaks as `\n`: the body of a note whose suggestion did not fit. */
function plainBody(markdown: string): string {
    const lines = markdown.split(/\r\n|\r|\n/);
    const filled = (line: string): boolean => line.trim() !== '';
    const first = lines.findIndex(filled);
    if (first < 0) return '';
    let last = lines.length - 1;
    while (!filled(lines[last])) last--;
    return lines.slice(first, last + 1).join('\n');
}

/**
 * A note as a message. A suggestion counts only when its `-N+M` covers exactly
 * the anchored lines (GitLab measures from the commented line, the range's
 * last); any other stays in the body as written, never applied to lines the
 * thread does not point at.
 */
function readNote(note: GitLabNote, rootId: string | undefined, anchor: Placement, agentOf: AgentOf): DiffMessage {
    const parts = readMarkdown(textOf(note.body), AT_USERNAME);
    const fence = parts.suggestion;
    const fits = !!fence && anchor.endLine - fence.linesAbove === anchor.startLine && fence.linesBelow === 0;
    const applied = listOf(note.suggestions).at(-1)?.applied === true;
    const suggestion: DiffSuggestion | undefined = fits ? { text: fence.text, state: applied ? 'accepted' : 'open' } : undefined;
    const user = note.author ?? GHOST;
    return {
        id: String(note.id),
        author: buildAuthor({ id: user.username, name: user.name, avatarUrl: user.avatar_url, agent: agentOf(user) }),
        body: fence && !fits ? plainBody(textOf(note.body)) : parts.body,
        createdAt: note.created_at,
        ...(rootId ? { replyTo: rootId } : {}),
        ...(parts.mentions ? { mentions: parts.mentions } : {}),
        ...(suggestion ? { suggestion } : {}),
    };
}

/** Whether a position stayed on another head than `headSha`, the one the texts are of. */
function leftBehind(position: GitLabPosition | null | undefined, headSha: string | undefined): boolean {
    const writtenOn = position?.head_sha;
    return !!headSha && !!writtenOn && writtenOn !== headSha;
}

function readDiscussion(discussion: GitLabDiscussion, ctx: DiffReviewContext, agentOf: AgentOf, headSha: string | undefined): DiffThread | DiffReviewSkip {
    const given: unknown = discussion.notes;
    if (!Array.isArray(given)) return { item: discussion, reason: 'the notes of the discussion are not a list' };
    if (discussion.notes.some((note) => !isObject(note))) return { item: discussion, reason: 'a note of the discussion is not a note' };
    if (discussion.notes.some((note) => typeof note.id !== 'number')) return { item: discussion, reason: 'a note of the discussion has no id' };
    const notes = discussion.notes.filter((note) => !note.system);
    const root = notes[0];
    if (typeof discussion.id !== 'string' || discussion.id === '' || !root) return { item: discussion, reason: 'the discussion has no id or no notes' };
    const { anchor, reason } = placement(root.position ?? {});
    if (!anchor) return { item: discussion, reason };
    const text = anchoredText(contextLines(ctx, anchor.side), anchor.startLine, anchor.endLine);
    if (text === undefined) return { item: discussion, reason: `lines ${anchor.startLine}..${anchor.endLine} are not in ${ctx.path}` };
    return {
        id: discussion.id,
        anchor: { ...anchor, text },
        state: root.resolved ? 'resolved' : 'open',
        ...(leftBehind(root.position, headSha) ? { outdated: true } : {}),
        messages: notes.map((note, i) => readNote(note, i === 0 ? undefined : String(root.id), anchor, agentOf)),
    };
}

function readDiscussions(data: readonly GitLabDiscussion[], ctx: DiffReviewContext, agentOf: AgentOf, headSha: string | undefined): DiffReviewRead {
    const wrong = notAList(data, 'a GitLab discussions list');
    if (wrong) return wrong;
    const threads: DiffThread[] = [];
    const skipped: DiffReviewSkip[] = [];
    const seen = new Set<string>();
    for (const discussion of objectsOf(data ?? [], 'a discussion', skipped).filter((item) => isOnPath(item, ctx.path))) {
        const read = readDiscussion(discussion, ctx, agentOf, headSha);
        if ('reason' in read) skipped.push(read);
        else if (seen.has(read.id)) skipped.push({ item: discussion, reason: `duplicate discussion id ${read.id}` });
        else {
            seen.add(read.id);
            threads.push(read);
        }
    }
    return { threads, skipped };
}

/**
 * The position GitLab holds for an anchor: the last line, and the range when
 * there is one. An unchanged line (`unchanged`, from the context's texts)
 * has both numbers, as GitLab requires.
 */
function writePosition(thread: DiffThread, path: string, unchanged: DiffLinePairs): GitLabPosition {
    const { side, startLine, endLine } = thread.anchor;
    const point = (line: number): GitLabLinePoint => {
        const other = unchanged[side].get(line);
        const own = side === 'new' ? { new_line: line } : { old_line: line };
        if (other === undefined) return { type: side, ...own };
        // GitLab's `type` is `new` only for an added line: an unchanged one is `old`.
        return { type: 'old', ...own, ...(side === 'new' ? { old_line: other } : { new_line: other }) };
    };
    const { type, ...end } = point(endLine);
    return {
        position_type: 'text',
        old_path: path,
        new_path: path,
        ...end,
        ...(startLine === endLine ? {} : { line_range: { start: point(startLine), end: { type, ...end } } }),
    };
}

function writeDiscussion(thread: DiffThread, numbers: ReadonlyMap<string, number>, path: string, unchanged: DiffLinePairs): GitLabDiscussion {
    const position = writePosition(thread, path, unchanged);
    const lines = thread.anchor.endLine - thread.anchor.startLine;
    return {
        id: thread.id,
        individual_note: false,
        notes: thread.messages.map((message) => {
            const id = numbers.get(message.id) ?? 0;
            return {
                id,
                type: 'DiffNote',
                body: writeMarkdown(message, AT_USERNAME, { linesAbove: lines, linesBelow: 0 }),
                author: {
                    username: message.author.id,
                    name: message.author.name,
                    ...(message.author.avatarUrl ? { avatar_url: message.author.avatarUrl } : {}),
                    bot: message.author.kind === 'agent',
                },
                created_at: message.createdAt,
                system: false,
                resolvable: true,
                resolved: thread.state === 'resolved',
                position,
                ...(message.suggestion ? { suggestions: [{ id, applied: message.suggestion.state === 'accepted' }] } : {}),
            };
        }),
    };
}

/**
 * GitLab's merge request discussions as `DiffThread`s, and back.
 *
 * - A discussion is a thread; its notes (GitLab's own `system` notes left
 *   out) are the messages, every reply answering the first note. General
 *   comments and other files' discussions are not this file's review.
 * - The side is new when the position has a `new_line` (added or unchanged
 *   lines), else old; `line_range` gives a range, the position's line its
 *   end. A range from one side to the other is skipped with the reason.
 * - Resolved: the first note's `resolved`. GitLab's API has no severity, and
 *   no outdated flag: pass `headSha` and a discussion left on another head is
 *   outdated, so its suggestion cannot be applied to today's lines. It shows
 *   today's code at its old line numbers: the note does not carry its own.
 * - Suggestions: ```` ```suggestion:-N+M ````, counted from the commented line
 *   (the range's last); accepted once GitLab's suggestion is `applied`.
 * - Mentions: `@username` in the body, code left out.
 *
 * `write` gives the same shape back; its `dropped` lists what GitLab cannot
 * hold: columns, severity, outdated, replies to a later note, a declined
 * suggestion, the old side of a thread on unchanged lines (such a line has
 * both numbers, and reads back on the new side), an agent's model unless `options.agent` restores it, and note
 * ids that are not numbers (renumbered). The discussion id is kept as is.
 */
export function gitlabReviewFormat(options: GitLabFormatOptions = {}): DiffReviewFormat<readonly GitLabDiscussion[]> {
    const agentOf = options.agent ?? defaultAgent;
    const read = (data: readonly GitLabDiscussion[], ctx: DiffReviewContext): DiffReviewRead => readHost(data, (safe) => readDiscussions(safe, ctx, agentOf, options.headSha));
    const write = (threads: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<readonly GitLabDiscussion[]> => {
        requireTexts(ctx, 'GitLab');
        const numbers = hostNumbers(threads);
        const unchanged = unchangedLinePairs(ctx);
        const data = threads.map((thread, i) => writeDiscussion(suggestionsOnWholeLines(thread), numbers[i], ctx.path, unchanged));
        return { data, dropped: roundTripDrops(threads, read(data, ctx).threads) };
    };
    return { id: 'gitlab', read, write };
}

/** GitLab with the default options: a `bot` user is an agent. */
export const GITLAB_REVIEW_FORMAT = gitlabReviewFormat();
