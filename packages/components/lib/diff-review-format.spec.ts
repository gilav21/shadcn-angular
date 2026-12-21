import { describe, expect, it } from 'vitest';
import { applySuggestion, type DiffAnchor, type DiffAuthor, type DiffMessage, type DiffThread } from './diff-review';
import {
    AT_USERNAME,
    DIFF_REVIEW_FIELDS,
    RDJSON_SEVERITY,
    SARIF_SEVERITY,
    anchoredText,
    buildAuthor,
    buildReplyChains,
    checkReviewFormat,
    editSuggestion,
    fitEdits,
    fenceSuggestion,
    hostNumbers,
    isObject,
    isoTime,
    objectsOf,
    textOf,
    parseMentions,
    parseSuggestionFence,
    PLAIN_FENCE,
    readMarkdown,
    roundTripDrops,
    withMentions,
    writeMarkdown,
    rangeAnchor,
    sameFile,
    suggestionsOnWholeLines,
    utf16Column,
    type DiffReviewContext,
    type DiffReviewDrop,
    type DiffReviewFormat,
    type DiffReviewRead,
    type DiffReviewSample,
    type DiffReviewSkip,
    type DiffReviewWrite,
    readHost,
    skipAll,
    contextLines,
} from './diff-review-format';
import { BITBUCKET_DC_MENTION } from './diff-review-bitbucket-dc';
import { GITHUB_MENTION } from './diff-review-github';

const CART = [
    "import { Injectable, computed, signal } from '@angular/core';",
    "import type { Product } from './product';",
    '',
    'export interface CartLine {',
    '    product: Product;',
    '    quantity: number;',
    '}',
    '',
    "@Injectable({ providedIn: 'root' })",
    'export class CartService {',
    '    private readonly lines = signal<CartLine[]>([]);',
    '',
    '    readonly count = computed(() => this.lines().length);',
    '',
    '    readonly total = computed(() =>',
    '        this.lines().reduce((sum, line) => sum + line.product.price * line.quantity, 0),',
    '    );',
    '',
    '    remove(sku: string): void {',
    '        this.lines.update((lines) => lines.filter((line) => line.product.sku !== sku));',
    '    }',
    '}',
];
const OLD_CART = CART.map((line) => line.replace('quantity: number', 'qty: number'));
const CTX: DiffReviewContext = { path: 'src/app/cart.service.ts', oldText: OLD_CART.join('\n') + '\n', newText: CART.join('\n') + '\n' };

// ---------------------------------------------------------------------------
// "acme-review": an app's own host format, a flat comment list in the shape
// most hosts use. Built only from the shared helpers, as a new converter is.
// ---------------------------------------------------------------------------

interface AcmeComment {
    id: number;
    in_reply_to?: number;
    path: string;
    side: 'LEFT' | 'RIGHT';
    line: number;
    start_line?: number;
    body: string;
    user: { login: string; avatar?: string | null; agent?: { product: string; model?: string } };
    created_at: string;
    level?: string;
    resolved?: boolean;
    outdated?: boolean;
}
interface AcmeReview {
    comments: AcmeComment[];
}

function acmeMessage(comment: AcmeComment, replyTo: string | undefined): DiffMessage {
    const { body, suggestion } = parseSuggestionFence(textOf(comment.body));
    const { login, avatar, agent } = comment.user;
    return {
        id: String(comment.id),
        author: buildAuthor({ id: login, name: login, avatarUrl: avatar, agent }),
        body,
        createdAt: comment.created_at,
        ...(replyTo ? { replyTo } : {}),
        ...(suggestion ? { suggestion: { text: suggestion.text, state: 'open' as const } } : {}),
    };
}

function acmeRead(data: AcmeReview, ctx: DiffReviewContext): DiffReviewRead {
    const list: unknown = data?.comments;
    if (!Array.isArray(list)) return { threads: [], skipped: [{ item: data, reason: 'not an Acme review' }] };
    const unread: DiffReviewSkip[] = [];
    const comments = objectsOf(list as (AcmeComment | null)[], 'a comment', unread).filter((comment) => {
        if (comment.path !== ctx.path) return false;
        if (!isObject(comment.user)) unread.push({ item: comment, reason: 'comment has no user' });
        return isObject(comment.user);
    });
    const { chains, skipped } = buildReplyChains(comments, {
        id: (comment) => comment.id,
        parentId: (comment) => comment.in_reply_to,
        createdAt: (comment) => comment.created_at,
    });
    const threads: DiffThread[] = [];
    for (const { root, items } of chains) {
        const first = root.item;
        const side = first.side === 'LEFT' ? 'old' : 'new';
        const startLine = first.start_line ?? first.line;
        const text = anchoredText(side === 'old' ? ctx.oldText : ctx.newText, startLine, first.line);
        if (text === undefined) {
            skipped.push({ item: first, reason: `line ${first.line} is not in ${ctx.path}` });
            continue;
        }
        threads.push({
            id: root.id,
            anchor: { side, startLine, endLine: first.line, text },
            severity: SARIF_SEVERITY.read(first.level),
            state: first.resolved ? 'resolved' : 'open',
            outdated: first.outdated,
            messages: items.map((link) => acmeMessage(link.item, link.replyTo)),
        });
    }
    return { threads, skipped: [...unread, ...skipped] };
}

function acmeComment(thread: DiffThread, message: DiffMessage, ctx: DiffReviewContext): AcmeComment {
    const { anchor } = thread;
    const root = message === thread.messages[0];
    const fence = message.suggestion ? '\n\n' + fenceSuggestion(message.suggestion.text) : '';
    return {
        id: Number(message.id),
        ...(message.replyTo ? { in_reply_to: Number(message.replyTo) } : {}),
        path: ctx.path,
        side: anchor.side === 'old' ? 'LEFT' : 'RIGHT',
        line: anchor.endLine,
        ...(anchor.startLine === anchor.endLine ? {} : { start_line: anchor.startLine }),
        body: message.body + fence,
        user: { login: message.author.id, avatar: message.author.avatarUrl, agent: message.author.agent },
        created_at: message.createdAt,
        ...(root ? { level: SARIF_SEVERITY.write(thread.severity), resolved: thread.state === 'resolved', outdated: thread.outdated === true } : {}),
    };
}

/** What acme cannot hold: columns, mentions, a settled suggestion's state. */
function acmeDrops(thread: DiffThread): DiffReviewDrop[] {
    const drops: DiffReviewDrop[] = [];
    if (thread.anchor.startColumn !== undefined || thread.anchor.endColumn !== undefined) drops.push({ threadId: thread.id, field: 'anchor.columns' });
    if (thread.messages.some((m) => m.mentions?.length)) drops.push({ threadId: thread.id, field: 'messages.mentions' });
    if (thread.messages.some((m) => m.suggestion && m.suggestion.state !== 'open')) drops.push({ threadId: thread.id, field: 'messages.suggestion' });
    return drops;
}

function acmeWrite(threads: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<AcmeReview> {
    return {
        data: { comments: threads.flatMap((thread) => thread.messages.map((message) => acmeComment(thread, message, ctx))) },
        dropped: threads.flatMap((thread) => acmeDrops(thread)),
    };
}

const ACME: DiffReviewFormat<AcmeReview> = { id: 'acme-review', read: (data, ctx) => readHost(data, (safe) => acmeRead(safe, ctx)), write: acmeWrite };

/** A comment without one of its fields. */
const without =
    (key: keyof AcmeComment) =>
    (comment: AcmeComment): AcmeComment => {
        const copy = { ...comment };
        delete copy[key];
        return copy;
    };

const DANA = { login: 'dana', avatar: 'https://example.com/dana.png' };
const BOT = { login: 'review-bot', avatar: null, agent: { product: 'Claude Code', model: 'Opus 5.5' } };
const at = (minute: number): string => `2026-12-11T10:${String(minute).padStart(2, '0')}:00Z`;
const on = (side: 'LEFT' | 'RIGHT', line: number, start?: number) => ({ path: CTX.path, side, line, ...(start ? { start_line: start } : {}) });

/** A real-shaped review: a conversation, an agent thread with revised suggestions, a resolved one, an outdated one, two malformed comments. */
const REVIEW: AcmeReview = {
    comments: [
        { id: 101, ...on('RIGHT', 19), body: 'Should `remove` also clear the discount?', user: DANA, created_at: at(1) },
        { id: 201, ...on('RIGHT', 16, 15), level: 'warning', body: 'Floating-point money.\n\n```suggestion\n    readonly totalCents = computed(() =>\n        this.lines().reduce((sum, line) => sum + line.product.priceCents * line.quantity, 0),\n```', user: BOT, created_at: at(2) },
        { id: 103, in_reply_to: 102, ...on('RIGHT', 19), body: 'Agreed, adding it.', user: DANA, created_at: at(9) },
        { id: 102, in_reply_to: 101, ...on('RIGHT', 19), body: 'Yes: a line can carry a discount.', user: BOT, created_at: at(4) },
        { id: 202, in_reply_to: 201, ...on('RIGHT', 16, 15), body: 'Why not a Decimal type?', user: DANA, created_at: at(5) },
        { id: 203, in_reply_to: 201, ...on('RIGHT', 16, 15), body: 'Revised:\n\n````suggestion\n    readonly totalCents = computed(() =>\n        sumCents(this.lines()), // ```cents```\n````', user: BOT, created_at: at(7) },
        { id: 301, ...on('LEFT', 6), level: 'note', resolved: true, body: '`qty` is unclear.', user: DANA, created_at: at(3) },
        { id: 401, ...on('RIGHT', 13), outdated: true, level: 'error', body: 'Count lines or items?', user: BOT, created_at: at(6) },
        { id: 501, in_reply_to: 999, ...on('RIGHT', 13), body: 'Reply to a deleted comment.', user: DANA, created_at: at(8) },
        { id: 601, ...on('RIGHT', 400), body: 'Points past the end of the file.', user: BOT, created_at: at(8) },
        { id: 701, path: 'src/app/other.ts', side: 'RIGHT', line: 1, body: 'Another file.', user: DANA, created_at: at(8) },
    ],
};
const SAMPLES: DiffReviewSample<AcmeReview>[] = [{ name: 'cart review', data: REVIEW, ctx: CTX, threads: 4, skipped: 2 }];

/** Threads as their own JSON: the format that holds every field, to break one field at a time. */
const JSON_FORMAT: DiffReviewFormat<DiffThread[]> = {
    id: 'json',
    read: (data) => readHost(data, (safe) => ({ threads: Array.isArray(safe) ? structuredClone(safe) : [], skipped: [] })),
    write: (threads) => ({ data: structuredClone([...threads]), dropped: [] }),
};
/** The same, reading threads as they are: what the checker reports when a format skips no check. */
const LAX_JSON_FORMAT: DiffReviewFormat<DiffThread[]> = {
    ...JSON_FORMAT,
    read: (data) => ({ threads: Array.isArray(data) ? structuredClone(data) : [], skipped: [] }),
};
const AGENT_THREAD: DiffThread = {
    id: 't-total',
    anchor: { side: 'new', startLine: 15, endLine: 16, startColumn: 21, endColumn: 88, text: CART.slice(14, 16).join('\n') },
    severity: 'warning',
    state: 'resolved',
    outdated: true,
    messages: [
        { id: 'm1', author: buildAuthor({ id: 'dana', name: 'Dana Levi' }), body: 'Is this safe for money?', createdAt: at(1) },
        {
            id: 'm2',
            author: buildAuthor({ id: 'bot', name: 'Review bot', agent: { product: 'Claude Code', model: 'Opus 5.5' } }),
            body: 'No: use integer cents. @gemini @dana to double-check.',
            createdAt: at(2),
            replyTo: 'm1',
            mentions: ['gemini', 'dana'],
            suggestion: { text: CART[14] + '\n        sumCents(this.lines()),', state: 'open' },
        },
    ],
};
const JSON_SAMPLES: DiffReviewSample<DiffThread[]>[] = [{ data: [AGENT_THREAD], ctx: CTX, threads: 1, skipped: 0 }];

describe('checkReviewFormat', () => {
    it('passes a correct format, including one that lists what its host cannot hold', () => {
        expect(checkReviewFormat(ACME, SAMPLES)).toEqual([]);

        const { threads } = ACME.read(REVIEW, CTX);
        expect(threads.map((t) => [t.id, t.anchor.side, t.anchor.startLine, t.anchor.endLine, t.severity, t.state, !!t.outdated])).toEqual([
            ['101', 'new', 19, 19, undefined, 'open', false],
            ['201', 'new', 15, 16, 'warning', 'open', false],
            ['301', 'old', 6, 6, 'info', 'resolved', false],
            ['401', 'new', 13, 13, 'error', 'open', true],
        ]);
        expect(threads[0].messages.map((m) => [m.id, m.replyTo, m.author.kind])).toEqual([
            ['101', undefined, 'person'],
            ['102', '101', 'agent'],
            ['103', '102', 'person'],
        ]);

        const noSeverity: DiffReviewFormat<AcmeReview> = {
            ...ACME,
            id: 'acme-no-severity',
            write: (list, ctx) => {
                const written = acmeWrite(list, ctx);
                return {
                    data: { comments: written.data.comments.map(without('level')) },
                    dropped: [...written.dropped, ...list.map((t) => ({ threadId: t.id, field: 'severity' as const }))],
                };
            },
        };
        expect(checkReviewFormat(noSeverity, SAMPLES)).toEqual([]);

        // A host that renumbers what it stores (and says so), and normalises what carries no meaning:
        // a suggestion's final line break, the order of mentions.
        const renumbered: DiffReviewFormat<DiffThread[]> = {
            ...JSON_FORMAT,
            id: 'renumbering-host',
            write: (list) => ({
                // ...and returns the threads newest first.
                data: [...list].reverse().map((t) => ({
                    ...t,
                    id: 'new-' + t.id,
                    messages: t.messages.map((m) => ({
                        ...m,
                        id: 'n' + m.id,
                        ...(m.replyTo ? { replyTo: 'n' + m.replyTo } : {}),
                        ...(m.mentions ? { mentions: [...m.mentions].reverse() } : {}),
                        ...(m.suggestion ? { suggestion: { ...m.suggestion, text: m.suggestion.text + '\n' } } : {}),
                    })),
                })),
                dropped: list.flatMap((t) => [{ threadId: t.id, field: 'id' as const }, { threadId: t.id, field: 'messages.id' as const }]),
            }),
        };
        // A second conversation on the same lines: only its first message tells the two apart.
        const sameLines: DiffThread = { ...AGENT_THREAD, id: 't-total-2', severity: undefined, messages: [{ ...AGENT_THREAD.messages[0], id: 'm9', body: 'Rename to totalCents?' }] };
        expect(checkReviewFormat(renumbered, [{ data: [AGENT_THREAD, sameLines], ctx: CTX, threads: 2 }])).toEqual([]);

        // Reads the host's comment list, writes its create-review payload: another shape, so toInput bridges it.
        const payload: DiffReviewFormat<AcmeReview, { review: AcmeReview }> = { ...ACME, write: (list, ctx) => ({ ...acmeWrite(list, ctx), data: { review: acmeWrite(list, ctx).data } }) };
        expect(checkReviewFormat(payload, SAMPLES, (written) => written.review)).toEqual([]);
    });

    const writeWith = (edit: (comments: AcmeComment[]) => AcmeComment[]) => (list: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<AcmeReview> => {
        const written = acmeWrite(list, ctx);
        return { ...written, data: { comments: edit(written.data.comments) } };
    };
    const skipsNothing = (data: AcmeReview, ctx: DiffReviewContext): DiffReviewRead => ({ ...acmeRead(data, ctx), skipped: [] });

    it.each([
        {
            broken: 'a read that throws on a malformed item',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => {
                if (data.comments.some((c) => c.in_reply_to === 999)) throw new Error('unknown parent 999');
                return acmeRead(data, ctx);
            } },
            problem: 'read threw: unknown parent 999',
        },
        {
            broken: 'a write that loses reply order',
            format: { ...ACME, write: writeWith((comments) => comments.map((c) => ({ ...c, created_at: at(0) })).reverse()) },
            problem: 'thread 201: round trip lost messages.id, messages.author, messages.body, messages.createdAt, messages.suggestion without listing it in dropped',
        },
        {
            broken: 'a read that loses malformed items instead of skipping them',
            format: { ...ACME, read: skipsNothing },
            problem: 'skipped 0 items, expected 2 (malformed items belong in skipped)',
        },
        {
            broken: 'a read that loses a thread',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => {
                const read = acmeRead(data, ctx);
                return { ...read, threads: read.threads.slice(1) };
            } },
            problem: 'read 3 threads, expected 4',
        },
        {
            broken: 'a read that leaves the anchor text empty',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => {
                const read = acmeRead(data, ctx);
                return { ...read, threads: read.threads.map((t) => ({ ...t, anchor: { ...t.anchor, text: '' } })) };
            } },
            problem: 'thread 201: anchor text does not hold one line per anchored line',
        },
        {
            broken: 'a read that throws on input that is not the host\'s shape',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => (Array.isArray(data.comments) ? acmeRead(data, ctx) : JSON.parse('{')) },
            problem: 'read threw or answered no { threads, skipped } on {}',
        },
        {
            broken: 'a read that throws on a null comment',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => acmeRead({ comments: data.comments.map((comment) => ({ ...comment, path: comment.path })) }, ctx) },
            problem: 'read threw or answered no { threads, skipped } on a null last in the sample.comments',
        },
        {
            broken: 'a read that throws when the first comment is null',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => acmeRead({ comments: data.comments.length > 0 && data.comments[0].path ? data.comments : [] }, ctx) },
            problem: 'read threw or answered no { threads, skipped } on a null first in the sample.comments',
        },
        {
            broken: 'a read that throws on a list field holding an object',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => acmeRead({ comments: [...data.comments] }, ctx) },
            problem: 'read threw or answered no { threads, skipped } on the sample.comments set to an object of its entries',
        },
        {
            broken: 'a read that takes an object with a first entry for a list',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => acmeRead({ comments: data.comments[0] ? [...data.comments] : [] }, ctx) },
            problem: 'read threw or answered no { threads, skipped } on the sample.comments set to an object of its entries',
        },
        {
            broken: 'a read that throws on a null field',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => acmeRead({ comments: data.comments.map((c) => c && { ...c, user: { ...c.user, login: c.user.login } }) }, ctx) },
            problem: 'read threw or answered no { threads, skipped } on the sample.comments[0].user set to null',
        },
        {
            broken: 'a read that throws on a number for text',
            format: { ...ACME, read: (data: AcmeReview, ctx: DiffReviewContext) => acmeRead({ comments: data.comments.map((c) => c && { ...c, body: c.body.trimEnd() }) }, ctx) },
            problem: 'read threw or answered no { threads, skipped } on the sample.comments[0].body set to 42',
        },
        {
            broken: 'a read that answers malformed input with threads the viewer cannot render',
            format: { ...ACME, read: acmeRead },
            problem: 'thread 101: message 101 createdAt null is not an ISO 8601 time, on the sample.comments[0].created_at set to null',
        },
    ])('reports $broken', ({ format, problem }) => {
        expect(checkReviewFormat(format, SAMPLES)).toContain(`acme-review sample cart review: ${problem}`);
    });

    const lastMessage = (t: DiffThread, edit: (m: DiffMessage) => DiffMessage): DiffThread => ({ ...t, messages: [...t.messages.slice(0, -1), edit(t.messages.at(-1) as DiffMessage)] });
    it.each([
        { field: 'id', lose: (t: DiffThread): DiffThread => ({ ...t, id: 't-other' }), problem: 'lost in the round trip' },
        { field: 'anchor.side', lose: (t: DiffThread): DiffThread => ({ ...t, anchor: { ...t.anchor, side: 'old' } }) },
        { field: 'anchor.lines', lose: (t: DiffThread): DiffThread => ({ ...t, anchor: { ...t.anchor, startLine: 16, endLine: 17 } }) },
        { field: 'anchor.columns', lose: (t: DiffThread): DiffThread => ({ ...t, anchor: { ...t.anchor, endColumn: undefined } }) },
        { field: 'anchor.text', lose: (t: DiffThread): DiffThread => ({ ...t, anchor: { ...t.anchor, text: t.anchor.text.trim() } }) },
        { field: 'severity', lose: (t: DiffThread): DiffThread => ({ ...t, severity: undefined }) },
        { field: 'state', lose: (t: DiffThread): DiffThread => ({ ...t, state: 'open' }) },
        { field: 'outdated', lose: (t: DiffThread): DiffThread => ({ ...t, outdated: undefined }) },
        { field: 'messages.id', lose: (t: DiffThread) => lastMessage(t, (m) => ({ ...m, id: 'm-other' })) },
        { field: 'messages.author', lose: (t: DiffThread) => lastMessage(t, (m) => ({ ...m, author: { ...m.author, agent: { product: 'Claude Code' } } })) },
        { field: 'messages.body', lose: (t: DiffThread) => lastMessage(t, (m) => ({ ...m, body: m.body + '!' })) },
        { field: 'messages.createdAt', lose: (t: DiffThread) => lastMessage(t, (m) => ({ ...m, createdAt: '2026-12-12T10:00:00Z' })) },
        { field: 'messages.replyTo', lose: (t: DiffThread) => lastMessage(t, (m) => ({ ...m, replyTo: undefined })) },
        { field: 'messages.mentions', lose: (t: DiffThread) => lastMessage(t, (m) => ({ ...m, mentions: [...(m.mentions ?? []), 'zoe'] })) },
        { field: 'messages.suggestion', lose: (t: DiffThread) => lastMessage(t, (m) => ({ ...m, suggestion: { text: 'x', state: 'accepted' as const } })) },
        { field: 'messages', lose: (t: DiffThread): DiffThread => ({ ...t, messages: t.messages.slice(0, 1) }), problem: 'round trip lost messages (2 became 1) without listing it in dropped' },
    ])('reports a write that loses $field', ({ field, lose, problem }) => {
        const lossy: DiffReviewFormat<DiffThread[]> = { ...JSON_FORMAT, write: (list) => ({ data: list.map(lose), dropped: [] }) };
        const expected = problem ?? `round trip lost ${field} without listing it in dropped`;
        expect(checkReviewFormat(lossy, JSON_SAMPLES)).toEqual([`json sample 1: thread t-total: ${expected}`]);
    });
});

describe('readHost', () => {
    it('reads around a value that cannot be text, skipping the item the app passed in, and gives up on the data only when the reader throws', () => {
        // What JSON.parse makes of an object with its own `toString`: String() and a template throw on it.
        const broken = { ...AGENT_THREAD, id: 't-broken', severity: JSON.parse('{ "toString": null, "valueOf": null }') as DiffThread['severity'] };
        const read = JSON_FORMAT.read([AGENT_THREAD, broken], CTX);
        expect(read.threads.map((thread) => thread.id)).toEqual(['t-total']);
        const byTemplate = readHost([broken], ([item]) => ({ threads: [], skipped: [{ item, reason: `severity ${item.severity}` }] }));
        expect(byTemplate.skipped[0].item).toBe(broken);
        const throwing: DiffReviewFormat<DiffThread[]> = {
            ...JSON_FORMAT,
            read: (data) =>
                readHost(data, () => {
                    throw new Error('no such field');
                }),
        };
        expect(throwing.read([AGENT_THREAD], CTX)).toEqual({ threads: [], skipped: [{ item: [AGENT_THREAD], reason: 'the data could not be read: no such field' }] });
        expect(checkReviewFormat(throwing, [{ name: 'one thread', data: [AGENT_THREAD], ctx: CTX, threads: 1, skipped: 0 }]).join('\n')).toContain('the data could not be read: no such field, on');
    });
});

describe('checkReviewFormat on invalid threads', () => {
    const withMessage = (edit: Partial<DiffMessage>): DiffThread => ({ ...AGENT_THREAD, messages: [{ ...AGENT_THREAD.messages[0], ...edit }] });
    it.each([
        { name: 'a thread that is not an object', data: [null as unknown as DiffThread], problem: 'a thread is not an object' },
        { name: 'messages that are not a list', data: [{ ...AGENT_THREAD, messages: 5 as unknown as DiffMessage[] }], problem: 'thread t-total: it has no messages' },
        { name: 'columns past their line', data: [{ ...AGENT_THREAD, anchor: { ...AGENT_THREAD.anchor, endColumn: 400 } }], problem: 'thread t-total: anchor columns 21..400 are not whole offsets inside their lines' },
        { name: 'columns running backwards', data: [{ ...AGENT_THREAD, anchor: { ...AGENT_THREAD.anchor, endLine: 15, text: CART[14], startColumn: 20, endColumn: 4 } }], problem: 'thread t-total: anchor columns 20..4 run backwards' },
        { name: 'a thread id that is not a string', data: [{ ...AGENT_THREAD, id: 7 as unknown as string }], problem: 'thread 7: it has no id' },
        { name: 'mentions that are not author ids', data: [withMessage({ mentions: [4521] as unknown as string[] })], problem: 'thread t-total: message m1 mentions are not a list of author ids' },
        { name: 'a reply before the message it answers', data: [{ ...AGENT_THREAD, messages: [...AGENT_THREAD.messages].reverse() }], problem: 'thread t-total: message m2 replies to m1, not an earlier message of its thread' },
        { name: 'a person with an agent identity', data: [withMessage({ author: { id: 'dana', name: 'Dana', kind: 'person', agent: { product: 'Claude Code' } } })], problem: 'thread t-total: message m1 has an author whose kind and agent identity disagree (an agent names its product, a person has none)' },
        { name: 'an agent without one', data: [withMessage({ author: { id: 'bot', name: 'Bot', kind: 'agent' } })], problem: 'thread t-total: message m1 has an author whose kind and agent identity disagree (an agent names its product, a person has none)' },
        { name: 'outdated as a string', data: [{ ...AGENT_THREAD, outdated: 'false' as unknown as boolean }], problem: 'thread t-total: outdated is not a boolean' },
        { name: 'a time that is not ISO 8601', data: [withMessage({ createdAt: 'Dec 11 2026 10:04' })], problem: 'thread t-total: message m1 createdAt Dec 11 2026 10:04 is not an ISO 8601 time' },
    ])('reports $name', ({ data, problem }) => {
        expect(checkReviewFormat(LAX_JSON_FORMAT, [{ data, ctx: CTX }])).toContain(`json sample 1: ${problem}`);
    });

    it('reports a write whose threads come back invalid, instead of throwing', () => {
        const authorless: DiffReviewFormat<DiffThread[]> = {
            ...JSON_FORMAT,
            write: (list) => ({ data: list.map((t) => ({ ...t, messages: t.messages.map((m) => ({ ...m, author: undefined as unknown as DiffAuthor })) })), dropped: [] }),
        };
        expect(checkReviewFormat(authorless, JSON_SAMPLES)).toEqual([
            'json sample 1: after write, read 0 threads, expected 1',
            'json sample 1: after write, skipped 1 items, expected 0 (malformed items belong in skipped)',
            'json sample 1: after write, it skipped what it wrote: thread t-total: message m1 has no valid author (id, name, person or agent)',
        ]);
        const twice: DiffReviewFormat<DiffThread[]> = { ...JSON_FORMAT, write: (list) => ({ data: [...list, ...list], dropped: [] }) };
        expect(checkReviewFormat(twice, JSON_SAMPLES)).toEqual([
            'json sample 1: after write, skipped 1 items, expected 0 (malformed items belong in skipped)',
            'json sample 1: after write, it skipped what it wrote: thread t-total repeats the id of an earlier thread',
        ]);
        for (const drop of [null, { threadId: 't-total', field: 'avatar' }]) {
            const badDrop: DiffReviewFormat<DiffThread[]> = { ...JSON_FORMAT, write: (list) => ({ data: [...list], dropped: [drop as unknown as DiffReviewDrop] }) };
            expect(checkReviewFormat(badDrop, JSON_SAMPLES)).toEqual(['json sample 1: write dropped an entry that is not { threadId, field } with a known field']);
        }
    });
});

describe('suggestion fences', () => {
    it.each([
        { name: 'GitHub', body: 'Use cents.\n\n```suggestion\nconst total = 0;\n```\n', text: 'const total = 0;', above: 0, below: 0, rest: 'Use cents.' },
        { name: 'GitLab -N+M', body: '```suggestion:-2+1\na\nb\n```\nPlease check.', text: 'a\nb', above: 2, below: 1, rest: 'Please check.' },
        { name: 'tildes holding backticks, CRLF', body: 'Fix:\r\n~~~suggestion\r\n```ts\r\nx();\r\n```\r\n~~~', text: '```ts\nx();\n```', above: 0, below: 0, rest: 'Fix:' },
        { name: 'after inline code that looks like a fence', body: '```suggestion``` blocks work too.\n```suggestion\nx\n```', text: 'x', above: 0, below: 0, rest: '```suggestion``` blocks work too.' },
        { name: 'a longer fence holding a fence', body: '````suggestion\n```ts\nx\n```\n````', text: '```ts\nx\n```', above: 0, below: 0, rest: '' },
        { name: 'an indented fence', body: '  ```suggestion\n    if (x) {\n  ```', text: '  if (x) {', above: 0, below: 0, rest: '' },
        { name: 'a tab-indented fence line as content', body: '```suggestion\n\t```\n```', text: '\t```', above: 0, below: 0, rest: '' },
        { name: 'a fence line with an info string as content', body: '```suggestion\n```js\n```', text: '```js', above: 0, below: 0, rest: '' },
        { name: 'two suggestions: the later one', body: 'Option A:\n```suggestion\na\n```\nOption B:\n```suggestion\nb\n```', text: 'b', above: 0, below: 0, rest: 'Option A:\n```suggestion\na\n```\nOption B:' },
        { name: 'between two paragraphs', body: 'Use cents.\n```suggestion\nx\n```\nAlso rename it.', text: 'x', above: 0, below: 0, rest: 'Use cents.\n\nAlso rename it.' },
        { name: 'after an indented code example', body: '    npm test\n\n```suggestion\nx\n```', text: 'x', above: 0, below: 0, rest: '    npm test' },
        { name: 'deleting the lines', body: '```suggestion\n```', text: '', above: 0, below: 0, rest: '' },
        { name: 'one empty line', body: '```suggestion\n\n```', text: '\n', above: 0, below: 0, rest: '' },
    ])('reads $name', ({ body, text, above, below, rest }) => {
        expect(parseSuggestionFence(body)).toEqual({ body: rest, suggestion: { text, linesAbove: above, linesBelow: below } });
    });

    it.each([
        { name: 'an unclosed fence', body: 'Truncated:\n```suggestion\nremove();' },
        { name: 'an unclosed suggestion revising a closed one', body: '```suggestion\nreturn a;\n```\nActually:\n```suggestion\nreturn b;' },
        { name: 'an example inside another code block', body: 'Write it as:\n\n````md\n```suggestion\nx\n```\n````' },
        { name: 'two backticks (inline code, not a fence)', body: '``suggestion\nx\n``' },
        { name: 'a fence indented four spaces (a code block)', body: '    ```suggestion\n    x\n```' },
    ])('finds no suggestion in $name', ({ body }) => {
        expect(parseSuggestionFence(body)).toEqual({ body });
    });

    it('writes a fence that reads back to the same lines and offsets', () => {
        for (const text of ['', '\n', 'a\nb', 'a\n\n', 'Run it:\n```sh\nnpm test\n```', 'inline ````` runs']) {
            expect(parseSuggestionFence(fenceSuggestion(text)).suggestion).toEqual({ text, linesAbove: 0, linesBelow: 0 });
        }
        expect(fenceSuggestion('a\r\nb\r\n', { linesAbove: 1 })).toBe('```suggestion:-1+0\na\nb\n```');
        expect(parseSuggestionFence(fenceSuggestion('x', { linesBelow: 3 })).suggestion).toEqual({ text: 'x', linesAbove: 0, linesBelow: 3 });
        expect(() => fenceSuggestion('x', { linesAbove: -1 })).toThrow(RangeError);
        expect(() => fenceSuggestion('x', { linesBelow: 1.5 })).toThrow(RangeError);
    });

    it('reads GitLab offsets as plain code on the other hosts', () => {
        const body = 'Option A:\n```suggestion\na\n```\nGitLab form:\n```suggestion:-1+0\nb\n```';
        expect(parseSuggestionFence(body, PLAIN_FENCE)).toEqual({
            body: 'Option A:\n\nGitLab form:\n```suggestion:-1+0\nb\n```',
            suggestion: { text: 'a', linesAbove: 0, linesBelow: 0 },
        });
    });
});

describe('severity maps', () => {
    it('read host levels case-insensitively and write back the first matching name', () => {
        expect(['error', 'Warning', 'NOTE', 'none', 'fatal', 3].map((level) => SARIF_SEVERITY.read(level))).toEqual(['error', 'warning', 'info', undefined, undefined, undefined]);
        expect([...['error', 'warning', 'info'] as const, undefined].map((severity) => SARIF_SEVERITY.write(severity))).toEqual(['error', 'warning', 'note', 'none']);
        expect(RDJSON_SEVERITY.read('INFO')).toBe('info');
        expect(RDJSON_SEVERITY.write(undefined)).toBe('UNKNOWN_SEVERITY');
    });
});

describe('buildAuthor', () => {
    it('builds a person or an agent with only the fields the host gave', () => {
        expect(buildAuthor({ id: 4521, name: 'dana', avatarUrl: null })).toStrictEqual({ id: '4521', name: 'dana', kind: 'person' });
        expect(buildAuthor({ id: 'bot', name: 'Review bot', avatarUrl: 'https://example.com/bot.png', agent: { product: 'Gemini Carbon', model: '' } })).toStrictEqual({
            id: 'bot',
            name: 'Review bot',
            kind: 'agent',
            agent: { product: 'Gemini Carbon' },
            avatarUrl: 'https://example.com/bot.png',
        });
    });
});

describe('buildReplyChains', () => {
    it('orders replies by time when all have one, otherwise by input order, never before their parent', () => {
        const comments = [
            { id: 1, parent: undefined, time: at(1) },
            { id: 2, parent: 1, time: at(5) },
            { id: 3, parent: 1, time: at(3) },
            { id: 4, parent: 2, time: at(2) },
            { id: 10, parent: undefined, time: at(1) },
            { id: 11, parent: 10, time: undefined },
            { id: 12, parent: 10, time: at(4) },
            { id: 13, parent: 10, time: at(2) },
        ];
        const { chains } = buildReplyChains(comments, { id: (c) => c.id, parentId: (c) => c.parent, createdAt: (c) => c.time });
        expect(chains.map((chain) => chain.items.map((link) => `${link.id}<${link.replyTo ?? ''}`))).toEqual([
            ['1<', '3<1', '2<1', '4<2'],
            ['10<', '11<10', '12<10', '13<10'],
        ]);
        // Replies stamped before the one they answer wait for it, then go oldest first among all that waited.
        const early = [
            { id: 1, parent: undefined, time: at(1) },
            { id: 2, parent: 1, time: at(9) },
            { id: 3, parent: 2, time: at(4) },
            { id: 4, parent: 2, time: at(2) },
            { id: 5, parent: 4, time: at(3) },
            { id: 6, parent: 1, time: at(10) },
        ];
        const [waited] = buildReplyChains(early, { id: (c) => c.id, parentId: (c) => c.parent, createdAt: (c) => c.time }).chains;
        expect(waited.items.map((link) => link.id)).toEqual(['1', '2', '4', '5', '3', '6']);
    });

    it('places a payload of tens of thousands of comments, each answering the one before, in either order', () => {
        const count = 30_000;
        const long = Array.from({ length: count }, (...[, i]) => ({ id: i, parent: i === 0 ? undefined : i - 1 }));
        for (const comments of [long, [...long].reverse()]) {
            const { chains, skipped } = buildReplyChains(comments, { id: (c) => c.id, parentId: (c) => c.parent });
            expect([chains.length, skipped.length]).toEqual([1, 0]);
            expect(chains[0].items.every((link, i) => link.id === String(i))).toBe(true);
        }
        // All answering one comment stamped after them.
        const early = Array.from({ length: 200_000 }, (...[, i]) => ({ id: i + 2, parent: 1, at: i }));
        const { chains } = buildReplyChains([{ id: 0, parent: undefined, at: 0 }, { id: 1, parent: 0, at: 1e9 }, ...early], {
            id: (c) => c.id,
            parentId: (c) => c.parent,
            createdAt: (c) => new Date(c.at).toISOString(),
        });
        expect(chains[0].items.every((link, i) => link.id === String(i))).toBe(true);
    });

    it('skips more comments at once than a call takes arguments', () => {
        const skipped: DiffReviewSkip[] = [];
        skipAll(skipped, Array.from({ length: 200_000 }, (...[, id]) => ({ id })), 'comment has no anchor');
        expect([skipped.length, skipped.at(-1)]).toEqual([200_000, { item: { id: 199_999 }, reason: 'comment has no anchor' }]);
    });

    it('skips comments it cannot place, each with its reason', () => {
        const comments = [
            { id: 1, parent: null },
            { id: 2, parent: 1 },
            { id: 2, parent: 1 },
            { id: null, parent: 1 },
            { id: 3, parent: 4 },
            { id: 4, parent: 3 },
            { id: 5, parent: 77 },
            { id: 6, parent: 2 },
        ];
        const { chains, skipped } = buildReplyChains(comments, { id: (c) => c.id, parentId: (c) => c.parent });
        expect(chains.map((chain) => chain.items.map((link) => link.id))).toEqual([['1', '2']]);
        expect(skipped.map((skip) => [skip.item, skip.reason])).toEqual([
            [comments[2], 'duplicate comment id 2'],
            [comments[3], 'comment has no id'],
            [comments[4], 'reply cycle'],
            [comments[5], 'reply cycle'],
            [comments[6], 'reply to unknown comment 77'],
            [comments[7], 'reply to ambiguous comment id 2'],
        ]);
    });
});

describe('mentions', () => {
    it('reads @usernames outside code, each once, and writes the missing ones as a last paragraph', () => {
        const body = [
            'Thanks @dana. Ask @review-bot, not `@Injectable` or dana@example.com:\n\n```ts\n@Component({})\n```\n@dana again, @ops/team.',
            // An indented code block is code; an indented list continuation is not.
            'A stray ` here.\n\n    @Input() name: string;\n\n@gemini sees `x`.',
            '- Rename it\n  everywhere\n\n    and tell @ops.lead',
            // A quote and code after a heading call no one, as the viewer reads them.
            '> @claude-bot suggested clamping\n\n# Notes\n    @Output() look',
        ].join('\n\n');
        expect(parseMentions(body, AT_USERNAME)).toEqual(['dana', 'review-bot', 'gemini', 'ops.lead']);
        // A URL names no one, in any host's syntax; an @ after a slash in prose still does.
        const linked = 'See [her post](https://mastodon.social/@alice) or https://x.com/search?q=@bob, cc @dana/@erin.';
        const packages = 'Bump @angular-devkit/build, @foo.bar/baz and @claude-ai/sdk@2.';
        for (const syntax of [AT_USERNAME, GITHUB_MENTION, BITBUCKET_DC_MENTION]) expect(parseMentions(linked, syntax)).toEqual(['erin']);
        for (const syntax of [AT_USERNAME, GITHUB_MENTION, BITBUCKET_DC_MENTION]) expect(parseMentions(packages, syntax)).toEqual([]);
        // A lone CR is a line break too, so the fence closes before the mention.
        expect(parseMentions('~~~ts\r@Input()\r~~~\r@dana', AT_USERNAME)).toEqual(['dana']);
        // A CRLF is one break, not a blank line: the quote goes on.
        expect(parseMentions('> quoted\r\nstill @erin', AT_USERNAME)).toEqual([]);
        // A mention the body only quotes is written too: not every host notifies inside a quote.
        expect(withMentions('> @dana wrote this', ['dana'], AT_USERNAME)).toBe('> @dana wrote this\n\n@dana');
        // An HTML comment the body leaves open is closed first, or the mention would be inside it.
        // It ends on its last line, so inside a quote too; the trailing break would end the quote first.
        expect(withMentions('<!-- template, cut off\nReview this', ['dana'], AT_USERNAME)).toBe('<!-- template, cut off\nReview this -->\n\n@dana');
        expect(withMentions('> <!-- note\n', ['dana'], AT_USERNAME)).toBe('> <!-- note -->\n\n@dana');
        expect(withMentions('<details>\n<!-- notes, cut off', ['dana'], AT_USERNAME)).toBe('<details>\n<!-- notes, cut off -->\n\n@dana');
        expect(withMentions('Agreed.', ['dana', 'gemini', 'ops.lead'], AT_USERNAME)).toBe('Agreed.\n\n@dana @gemini @ops.lead');
        // Hosts match user names in any case: @Dana already mentions dana.
        expect(withMentions('Agreed, @Dana.', ['dana'], AT_USERNAME)).toBe('Agreed, @Dana.');
        expect(withMentions('Agreed, @dana.', ['Dana'], AT_USERNAME)).toBe('Agreed, @dana.');
        expect(withMentions('', ['dana'], AT_USERNAME)).toBe('@dana');
    });

    it('writes a message as markdown that reads back to its body, mentions and suggestion', () => {
        const message: DiffMessage = {
            id: 'm',
            author: buildAuthor({ id: 'bot', name: 'bot' }),
            body: 'Use cents, @dana?',
            createdAt: at(1),
            mentions: ['dana', 'gemini'],
            suggestion: { text: 'const total = 0;', state: 'open' },
        };
        const markdown = writeMarkdown(message, AT_USERNAME, { linesAbove: 1 });
        expect(markdown).toBe('Use cents, @dana?\n\n@gemini\n\n```suggestion:-1+0\nconst total = 0;\n```');
        expect(readMarkdown(markdown, AT_USERNAME)).toEqual({
            body: 'Use cents, @dana?\n\n@gemini',
            suggestion: { text: 'const total = 0;', linesAbove: 1, linesBelow: 0 },
            mentions: ['dana', 'gemini'],
        });
        expect(readMarkdown('No one.', AT_USERNAME)).toEqual({ body: 'No one.' });
        // A body cut off inside a code fence: the suggestion still reads as one.
        const cut = writeMarkdown({ ...message, body: 'See:\n~~~~ts\nfoo()', mentions: undefined }, AT_USERNAME);
        expect(readMarkdown(cut, AT_USERNAME)).toEqual({ body: 'See:\n~~~~ts\nfoo()\n~~~~', suggestion: { text: 'const total = 0;', linesAbove: 0, linesBelow: 0 } });
        // A fence a list item leaves open ends with the item, cut off at the end or ended by text after it:
        // the suggestion after it reads as one, and a fence in an item is never the suggestion.
        const fix = { text: 'const total = 0;', linesAbove: 0, linesBelow: 0 };
        for (const body of ['- Steps:\n  ```ts\n  const x = 1;', '1. Change this:\n   ```ts\n   const a = 1;\nThen run tests.', '- ```ts\n  const x = 1;']) {
            expect(readMarkdown(writeMarkdown({ ...message, body, mentions: undefined }, AT_USERNAME), AT_USERNAME)).toEqual({ body, suggestion: fix });
        }
        expect(readMarkdown('- Example:\n  ```suggestion\n  x\n  ```', AT_USERNAME)).toEqual({ body: '- Example:\n  ```suggestion\n  x\n  ```' });
        // So does a mention added after it, the body cut at a line's end gaining no line.
        const cutMention = writeMarkdown({ ...message, body: 'See:\n```ts\nfoo()\n', suggestion: undefined, mentions: ['dana'] }, AT_USERNAME);
        expect(readMarkdown(cutMention, AT_USERNAME)).toEqual({ body: 'See:\n```ts\nfoo()\n```\n\n@dana', mentions: ['dana'] });
        // A fence the body closes (a closing run may be longer than the opening one) is left as it is.
        const closed = 'Before:\n```ts\nfoo()\n````\nAfter.';
        expect(readMarkdown(writeMarkdown({ ...message, body: closed, mentions: undefined }, AT_USERNAME), AT_USERNAME).body).toBe(closed);
    });
});

describe('host ids and times', () => {
    it('keeps numeric ids and numbers the others above every one in use, per thread', () => {
        const thread = (...ids: string[]): DiffThread => ({ ...AGENT_THREAD, messages: ids.map((id) => ({ ...AGENT_THREAD.messages[0], id })) });
        const numbers = hostNumbers([thread('t-1', '42', 'm-2', '7', '42', '007'), thread('m-2', '42', '8')]);
        expect(numbers.map((map) => [...map])).toEqual([
            [['t-1', 43], ['42', 42], ['m-2', 44], ['7', 7], ['007', 45]],
            // Ids need only be unique in their thread: the second thread's are numbered apart.
            [['m-2', 46], ['42', 47], ['8', 8]],
        ]);
        // Above the last safe integer there is no next number: the lowest free ones are given.
        expect([...hostNumbers([thread('9007199254740991', 'a', '1', 'b')])[0].values()]).toEqual([9007199254740991, 2, 1, 3]);
    });

    it('turns epoch milliseconds into ISO 8601 and refuses anything else', () => {
        expect(isoTime(Date.UTC(2026, 11, 11, 10, 4))).toBe('2026-12-11T10:04:00.000Z');
        expect([undefined, '1765447440000', Number.NaN, 1e20].map(isoTime)).toEqual([undefined, undefined, undefined, undefined]);
    });
});

describe('roundTripDrops', () => {
    it('lists every field a re-read thread lost, matching renumbered threads by anchor and first message', () => {
        const renumbered: DiffThread = {
            ...AGENT_THREAD,
            id: '7',
            anchor: { ...AGENT_THREAD.anchor, startColumn: undefined, endColumn: undefined },
            severity: undefined,
            messages: AGENT_THREAD.messages.map((m, i) => ({ ...m, id: String(i + 1), replyTo: i === 0 ? undefined : '1' })),
        };
        const other: DiffThread = { ...AGENT_THREAD, id: '8', anchor: { ...AGENT_THREAD.anchor, startLine: 1, endLine: 2 } };
        // The host returned the threads in another order: position would pair the wrong one.
        expect(roundTripDrops([AGENT_THREAD], [other, renumbered])).toEqual(
            ['id', 'anchor.columns', 'severity', 'messages.id'].map((field) => ({ threadId: 't-total', field })),
        );
        const lostReply: DiffThread = { ...AGENT_THREAD, messages: AGENT_THREAD.messages.slice(0, 1) };
        expect(roundTripDrops([AGENT_THREAD], [lostReply]).map((d) => d.field)).toEqual([
            'messages.id', 'messages.author', 'messages.body', 'messages.createdAt', 'messages.replyTo', 'messages.mentions', 'messages.suggestion',
        ]);
        expect(roundTripDrops([AGENT_THREAD], []).map((d) => d.field)).toEqual([...DIFF_REVIEW_FIELDS]);
        // Not its id, place or start time: the thread was lost, whatever sits at its position.
        const stranger: DiffThread = { ...other, messages: other.messages.map((m) => ({ ...m, createdAt: at(30) })) };
        expect(roundTripDrops([AGENT_THREAD], [stranger]).map((d) => d.field)).toEqual([...DIFF_REVIEW_FIELDS]);
        // Two threads cannot both have become the one re-read thread.
        const twin: DiffThread = { ...AGENT_THREAD, id: 't-twin' };
        expect(roundTripDrops([AGENT_THREAD, twin], [renumbered]).filter((d) => d.threadId === 't-twin').map((d) => d.field)).toEqual([...DIFF_REVIEW_FIELDS]);
        // More of id, place and start time shared wins over what comes first.
        const sameId: DiffThread = { ...stranger, id: AGENT_THREAD.id };
        expect(roundTripDrops([AGENT_THREAD], [sameId, renumbered]).map((d) => d.field)).toEqual(['id', 'anchor.columns', 'severity', 'messages.id']);
        // A whole project's review, in no quadratic time.
        const many = Array.from({ length: 30_000 }, (...[, i]): DiffThread => ({ ...AGENT_THREAD, id: `t${i}` }));
        expect(roundTripDrops(many, [...many].reverse())).toEqual([]);
    });
});

describe('rangeAnchor', () => {
    const text = CTX.newText;
    const range = (startLine: number, startColumn: number, endLine: number, endColumn: number) => ({ startLine, startColumn, endLine, endColumn });

    it('anchors a selection with its columns, and the lines it spans as the text', () => {
        expect(rangeAnchor('new', text, range(15, 13, 16, 30))).toEqual({
            side: 'new',
            startLine: 15,
            endLine: 16,
            startColumn: 13,
            endColumn: 30,
            text: CART.slice(14, 16).join('\n'),
        });
    });

    it('reads a range over whole lines, or up to column 0 of the next line, as a line anchor', () => {
        const lines = { side: 'new', startLine: 15, endLine: 16, text: CART.slice(14, 16).join('\n') };
        expect(rangeAnchor('new', text, range(15, 0, 16, CART[15].length))).toEqual(lines);
        expect(rangeAnchor('new', text, range(15, 0, 17, 0))).toEqual(lines);
    });

    it('takes a side of the context split once, and again when its text changes', () => {
        const ctx = { ...CTX, oldText: 'before' };
        const lines = contextLines(ctx, 'new');
        expect(lines).toEqual(CART);
        expect([contextLines(ctx, 'old'), contextLines({ path: ctx.path }, 'new')]).toEqual([['before'], undefined]);
        expect(contextLines(ctx, 'new')).toBe(lines);
        ctx.oldText = 'after';
        expect(contextLines(ctx, 'old')).toEqual(['after']);
    });

    it('is undefined for a range outside the text', () => {
        expect(rangeAnchor('new', text, range(15, 0, 99, 0))).toBeUndefined();
        expect(rangeAnchor('new', text, range(13, 0, 13, CART[12].length + 1))).toBeUndefined();
        expect(rangeAnchor('new', text, range(13, 9, 13, 4))).toBeUndefined();
        expect(rangeAnchor('new', undefined, range(13, 0, 13, 4))).toBeUndefined();
    });
});

describe('editSuggestion and fitEdits', () => {
    const lines: DiffAnchor = { side: 'new', startLine: 15, endLine: 16, text: CART.slice(14, 16).join('\n') };
    const price = CART[15].indexOf('price');
    const toCents = { range: { startLine: 16, startColumn: price, endLine: 16, endColumn: price + 5 }, text: 'priceCents' };
    const renamed = { range: { startLine: 15, startColumn: 13, endLine: 15, endColumn: 18 }, text: 'totalCents' };

    it('applies edits inside a line anchor to its lines', () => {
        expect(editSuggestion(lines, [toCents, renamed])).toBe(CART.slice(14, 16).join('\n').replace('total', 'totalCents').replace('price', 'priceCents'));
        const deleteBoth = { range: { startLine: 15, startColumn: 0, endLine: 17, endColumn: 0 }, text: '' };
        expect(editSuggestion(lines, [deleteBoth])).toBe('');
        const blankLine = { range: { startLine: 15, startColumn: 0, endLine: 16, endColumn: CART[15].length }, text: '' };
        expect(editSuggestion(lines, [blankLine])).toBe('\n');
        const twoLines = { range: { startLine: 15, startColumn: 0, endLine: 16, endColumn: CART[15].length }, text: 'a\r\nb' };
        expect(editSuggestion(lines, [twoLines])).toBe('a\nb');
    });

    it('applies edits inside a selection to the selected text', () => {
        const selection: DiffAnchor = { ...lines, startLine: 16, startColumn: price - 13, endColumn: price + 5, text: CART[15] };
        expect(editSuggestion(selection, [toCents])).toBe('line.product.priceCents');
        // An insertion where a replacement starts: the same suggestion in either order.
        const unit = { range: { startLine: 16, startColumn: price, endLine: 16, endColumn: price }, text: 'unit' };
        expect(editSuggestion(selection, [unit, toCents])).toBe('line.product.unitpriceCents');
        expect(editSuggestion(selection, [toCents, unit])).toBe('line.product.unitpriceCents');
    });

    it('is undefined for edits it cannot hold', () => {
        const outside = { range: { startLine: 14, startColumn: 0, endLine: 14, endColumn: 0 }, text: 'x' };
        const overlapping = { ...toCents, range: { ...toCents.range, startColumn: price + 2 } };
        const joinsNext = { range: { startLine: 16, startColumn: 0, endLine: 17, endColumn: 0 }, text: 'x' };
        expect(editSuggestion(lines, [])).toBeUndefined();
        expect(editSuggestion(lines, [outside])).toBeUndefined();
        expect(editSuggestion(lines, [toCents, overlapping])).toBeUndefined();
        expect(editSuggestion(lines, [joinsNext])).toBeUndefined();
        const selection: DiffAnchor = { ...lines, startLine: 16, startColumn: price, endColumn: price + 5, text: CART[15] };
        expect(editSuggestion(selection, [{ ...toCents, range: { ...toCents.range, endColumn: price + 6 } }])).toBeUndefined();
    });

    it('fits a fix on its anchor, or on the whole lines spanning both', () => {
        const issue: DiffAnchor = { side: 'new', startLine: 16, endLine: 16, startColumn: price, endColumn: price + 5, text: CART[15] };
        expect(fitEdits(CTX.newText, issue, [toCents])).toEqual({ anchor: issue, suggestion: 'priceCents' });
        expect(fitEdits(CTX.newText, issue, [renamed])).toEqual({ anchor: lines, suggestion: CART.slice(14, 16).join('\n').replace('total', 'totalCents') });
        expect(fitEdits(CTX.newText, issue, [renamed, { ...renamed, text: 'sum' }])).toBeUndefined();
        expect(fitEdits(undefined, issue, [renamed])).toBeUndefined();
        // A generated fix can hold more edits than a call takes arguments.
        const inserts = Array.from({ length: 200_000 }, () => ({ range: { startLine: 15, startColumn: 0, endLine: 15, endColumn: 0 }, text: '' }));
        expect(fitEdits(CTX.newText, issue, inserts)).toEqual({ anchor: lines, suggestion: CART.slice(14, 16).join('\n') });
        const dropNext = { range: { startLine: 16, startColumn: 0, endLine: 17, endColumn: 0 }, text: '' };
        const onTotal: DiffAnchor = { side: 'new', startLine: 15, endLine: 15, startColumn: 13, endColumn: 18, text: CART[14] };
        expect(fitEdits(CTX.newText, onTotal, [dropNext])).toEqual({ anchor: lines, suggestion: CART[14] });
    });

    it('writes a suggestion on a selection as the whole lines it leaves, as the viewer applies it', () => {
        // The selection's text is literal (a final break adds a line); whole-line text is not.
        const toLineEnd: DiffAnchor = { side: 'new', startLine: 16, endLine: 16, startColumn: price, endColumn: CART[15].length, text: CART[15] };
        const whole: DiffAnchor = { ...toLineEnd, startColumn: 0 };
        const file = CART.join('\n') + '\n';
        const author: DiffAuthor = { id: 'dana', name: 'Dana', kind: 'person' };
        for (const [anchor, replacement] of [[toLineEnd, 'priceCents, 0);'], [toLineEnd, 'priceCents, 0);\n'], [whole, '']] as const) {
            const thread: DiffThread = { id: 't', anchor, state: 'open', messages: [{ id: 'm', author, body: 'Cents.', createdAt: at(1), suggestion: { text: replacement, state: 'open' } }] };
            const written = suggestionsOnWholeLines(thread);
            const viewer = applySuggestion(file, thread);
            expect(viewer).toBeDefined();
            expect(written.anchor.startColumn).toBeUndefined();
            expect(applySuggestion(file, written)).toBe(viewer);
        }
    });
});

describe('sameFile', () => {
    it('matches a relative path exactly, and an absolute one under the root or, without one, by its end', () => {
        const path = 'src/app/cart.service.ts';
        expect(sameFile('./src/app/cart.service.ts', path)).toBe(true);
        // A file really named with an escape, as a plain path and in a URI that escapes its `%`.
        for (const reported of ['docs/a%20b.md', 'file:///home/ci/docs/a%2520b.md']) expect(sameFile(reported, 'docs/a%20b.md')).toBe(true);
        expect(sameFile('docs/a%20b.md', 'docs/a b.md')).toBe(true);
        expect(sameFile('packages/admin/src/app/cart.service.ts', path)).toBe(false);
        expect(sameFile('file:///home/ci/shop/packages/admin/src/app/cart.service.ts', path)).toBe(true);
        expect(sameFile('file:///home/ci/shop/packages/admin/src/app/cart.service.ts', path, '/home/ci/shop')).toBe(false);
        for (const reported of ['file:///home/ci/shop/src/app/cart.service.ts', 'file:/home/ci/shop/src/app/cart.service.ts', 'file://localhost/home/ci/shop/src/app/cart.service.ts', '/home/ci/shop/src/app/cart%2Eservice.ts']) {
            expect(sameFile(reported, path, 'file:///home/ci/shop/')).toBe(true);
        }
        expect(sameFile('file:///c:/work/shop/src/app/cart.service.ts', path, 'C:\\work\\shop')).toBe(true);
    });
});

describe('utf16Column', () => {
    it('converts code point and UTF-8 byte columns, refusing one inside a character or past the line', () => {
        const line = 'café € 🛒 x';
        expect(utf16Column(line, 10, 'utf16')).toBe(10);
        expect(utf16Column(line, 9, 'codePoint')).toBe(10);
        expect(utf16Column(line, 15, 'utf8')).toBe(10);
        expect(utf16Column(line, 4, 'utf8')).toBeUndefined();
        expect(utf16Column(line, 12, 'utf16')).toBeUndefined();
        expect(utf16Column(line, 11, 'codePoint')).toBeUndefined();
    });
});
