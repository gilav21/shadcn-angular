import { describe, expect, it } from 'vitest';
import {
    BITBUCKET_DC_REVIEW_FORMAT,
    bitbucketDcReviewFormat,
    type BitbucketDcAnchor,
    type BitbucketDcComment,
    type BitbucketDcUser,
} from './diff-review-bitbucket-dc';
import { DIFF_REVIEW_FIELDS, checkReviewFormat } from './diff-review-format';
import { CART, CART_CTX, CART_PATH, CENTS, OLD_CART, VIEWER_THREADS, at, byThread } from './diff-review-host-fixtures';

const DANA: BitbucketDcUser = { id: 101, name: 'dana', displayName: 'Dana Levi', slug: 'dana', emailAddress: 'dana@example.com', type: 'NORMAL' };
const BOT: BitbucketDcUser = { id: 9001, name: 'review-bot', displayName: 'Review bot', slug: 'review-bot', type: 'SERVICE' };

const ms = (minute: number): number => Date.parse(at(minute));
/** Bitbucket returns the path as an object. */
const PATH = { components: CART_PATH.split('/'), name: 'cart.service.ts', toString: CART_PATH };
const HASHES = { fromHash: '6df3858eeb9a53a911cd17e66a9174d44ffb02cd', toHash: '04c7c5c931b9418ca7b66f51fe934d0bd9b2ba4b', diffType: 'EFFECTIVE' as const };

const anchor = (fields: BitbucketDcAnchor): BitbucketDcAnchor => ({ ...HASHES, path: PATH, srcPath: PATH, ...fields });
const comment = (fields: Partial<BitbucketDcComment> & Pick<BitbucketDcComment, 'id' | 'text' | 'author' | 'createdDate'>): BitbucketDcComment => ({
    version: 0,
    severity: 'NORMAL',
    state: 'OPEN',
    comments: [],
    ...fields,
});

/** A draft in GitLab's suggestion form: Bitbucket shows the block as code. */
const DRAFT = 'Draft: maybe both.\n\n```suggestion:-1+0\n    remove(id: string): void {\n```';

/** A real-shaped review: nested replies, a draft, an agent's two suggestions, a resolved removed line, an orphaned comment, and five that cannot be read. */
const COMMENTS: BitbucketDcComment[] = [
    comment({
        id: 601,
        anchor: anchor({ line: 19, lineType: 'CONTEXT', fileType: 'TO' }),
        text: 'Should `remove` also clear the discount? @review-bot',
        author: DANA,
        createdDate: ms(1),
        comments: [
            comment({
                id: 602,
                text: 'Yes: a line can carry a discount.',
                author: BOT,
                createdDate: ms(4),
                comments: [comment({ id: 603, text: 'Which one, @"jane.doe@corp.com"?', author: DANA, createdDate: ms(6) })],
            }),
            comment({ id: 604, text: DRAFT, author: DANA, createdDate: ms(9), state: 'PENDING' }),
            comment({
                id: 641,
                text: 'No time.',
                author: DANA,
                createdDate: Number.NaN,
                comments: [comment({ id: 642, text: 'Reply to it.', author: BOT, createdDate: ms(8) })],
            }),
        ],
    }),
    comment({
        id: 610,
        anchor: anchor({ line: 16, lineType: 'CONTEXT', fileType: 'TO', multilineMarker: { startLine: 15, startLineType: 'CONTEXT' } }),
        text: 'Floating-point money. Either:\n\n```suggestion\n' + CART[14] + '\n        sumCents(this.lines()),\n```\n\nor:\n\n```suggestion\n' + CENTS + '\n```',
        author: BOT,
        createdDate: ms(2),
    }),
    comment({ id: 620, anchor: anchor({ line: 6, lineType: 'REMOVED', fileType: 'FROM' }), text: '`qty` is unclear.', author: DANA, createdDate: ms(3), threadResolved: true }),
    comment({ id: 630, anchor: anchor({ line: 13, lineType: 'ADDED', fileType: 'TO', orphaned: true }), text: 'Count lines or items?', author: BOT, createdDate: ms(5) }),
    comment({ id: 640, anchor: anchor({ lineType: 'ADDED', fileType: 'TO' }), text: 'No line.', author: DANA, createdDate: ms(8), comments: [comment({ id: 643, text: 'Which line?', author: BOT, createdDate: ms(9) })] }),
    comment({
        id: 650,
        anchor: anchor({ line: 16, lineType: 'ADDED', fileType: 'TO', multilineMarker: { startLine: 6, startLineType: 'REMOVED' } }),
        text: 'Across both sides.',
        author: DANA,
        createdDate: ms(8),
    }),
    comment({ id: 660, anchor: anchor({ path: 'src/app/other.ts', line: 1, fileType: 'TO' }), text: 'Another file.', author: DANA, createdDate: ms(8) }),
];

describe('Bitbucket Data Center review format', () => {
    it('reads nested replies, ranges, both sides, resolved and orphaned threads, drafts, suggestions and mentions', () => {
        const { threads, skipped } = BITBUCKET_DC_REVIEW_FORMAT.read(COMMENTS, CART_CTX);
        expect(threads.map((t) => [t.id, t.anchor.side, t.anchor.startLine, t.anchor.endLine, t.state, !!t.outdated])).toEqual([
            ['601', 'new', 19, 19, 'open', false],
            ['610', 'new', 15, 16, 'open', false],
            ['620', 'old', 6, 6, 'resolved', false],
            ['630', 'new', 13, 13, 'open', true],
        ]);
        const [talk, money, qty] = threads;
        expect(talk.messages.map((m) => [m.id, m.author.kind, m.replyTo, m.mentions, m.status, m.createdAt])).toEqual([
            ['601', 'person', undefined, ['review-bot'], undefined, '2026-12-11T10:01:00.000Z'],
            ['602', 'agent', '601', undefined, undefined, '2026-12-11T10:04:00.000Z'],
            ['603', 'person', '602', ['jane.doe@corp.com'], undefined, '2026-12-11T10:06:00.000Z'],
            ['604', 'person', '601', undefined, 'pending', '2026-12-11T10:09:00.000Z'],
        ]);
        expect([talk.messages[3].body, talk.messages[3].suggestion]).toEqual([DRAFT, undefined]);
        expect(talk.messages[1].author).toEqual({ id: 'review-bot', name: 'Review bot', kind: 'agent', agent: { product: 'Review bot' } });
        expect(money.anchor.text).toBe(CART.slice(14, 16).join('\n'));
        // Two suggestions in one comment: the last is the suggestion, the first stays in the body.
        expect(money.messages[0].suggestion).toEqual({ text: CENTS, state: 'open' });
        expect(money.messages[0].body).toBe('Floating-point money. Either:\n\n```suggestion\n' + CART[14] + '\n        sumCents(this.lines()),\n```\n\nor:');
        expect(qty.anchor.text).toBe(OLD_CART[5]);
        expect(skipped.map((s) => [(s.item as BitbucketDcComment).id, s.reason])).toEqual([
            [641, 'the comment has no creation time'],
            [642, 'reply to unknown comment 641'],
            [640, 'the comment has no line'],
            [643, 'the comment has no line'],
            [650, 'a range from the old side to the new one fits no single-side anchor'],
        ]);
    });

    it('reads and writes replies nested deeper than the call stack', () => {
        const depth = 20_000;
        let nested = comment({ id: depth, text: 'Deepest.', author: BOT, createdDate: ms(2) });
        for (let id = depth - 1; id > 0; id--) nested = comment({ id, text: 'Up.', author: DANA, createdDate: ms(2), comments: [nested] });
        const root = { ...nested, anchor: anchor({ line: 19, lineType: 'CONTEXT', fileType: 'TO' }) };
        const { threads } = BITBUCKET_DC_REVIEW_FORMAT.read([root], CART_CTX);
        expect(threads.map((t) => [t.messages.length, t.messages.at(-1)?.body, t.messages.at(-1)?.replyTo])).toEqual([[depth, 'Deepest.', String(depth - 1)]]);
        let written: BitbucketDcComment | undefined = BITBUCKET_DC_REVIEW_FORMAT.write!(threads, CART_CTX).data[0];
        let levels = 0;
        for (; written; written = written.comments?.[0]) levels++;
        expect(levels).toBe(depth);
    });

    it('passes the contract checker', () => {
        expect(checkReviewFormat(BITBUCKET_DC_REVIEW_FORMAT, [{ name: 'cart review', data: COMMENTS, ctx: CART_CTX, threads: 4, skipped: 5 }])).toEqual([]);
        expect(BITBUCKET_DC_REVIEW_FORMAT.read([...COMMENTS, null] as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a comment' });
        const [first, ...rest] = COMMENTS;
        const withNullReply = [{ ...first, comments: [null, ...(first.comments ?? [])] }, ...rest];
        expect(BITBUCKET_DC_REVIEW_FORMAT.read(withNullReply as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a comment' });
    });

    it('writes viewer threads nested as Bitbucket nests them, listing what it cannot hold', () => {
        const { data, dropped } = BITBUCKET_DC_REVIEW_FORMAT.write!(VIEWER_THREADS, CART_CTX);
        // Without both file texts nothing could be anchored on re-reading: refused, not reported all dropped.
        expect(() => BITBUCKET_DC_REVIEW_FORMAT.write!(VIEWER_THREADS, { path: CART_PATH, newText: CART_CTX.newText })).toThrow(RangeError);
        expect(byThread(dropped)).toEqual({
            't-total': ['id', 'anchor.columns', 'severity', 'messages.id', 'messages.author', 'messages.suggestion'],
            't-qty': ['id', 'messages.id', 'messages.body'],
            't-count': ['id', 'anchor.text', 'severity', 'messages.id', 'messages.author'],
        });
        const [money, qty, count] = data;
        // Lines 15..16 read the same in both texts: CONTEXT. Line 6 of the old file changed: REMOVED.
        expect(money.anchor).toMatchObject({ line: 16, lineType: 'CONTEXT', fileType: 'TO', multilineMarker: { startLine: 15, startLineType: 'CONTEXT' } });
        // The suggestion replaces a selection; the host replaces whole lines, so it is written as them.
        expect(money.text).toContain('```suggestion\n' + CENTS + '\n```');
        expect(money.comments?.map((reply) => [reply.author.name, reply.comments?.map((nested) => nested.author.name)])).toEqual([['dana', ['review-bot']]]);
        expect(qty).toMatchObject({ threadResolved: true, anchor: { line: 6, lineType: 'REMOVED', fileType: 'FROM' }, text: '`qty` was unclear; thanks for renaming it.\n\n@review-bot' });
        expect(count.anchor).toMatchObject({ orphaned: true });
        // A user name that is an e-mail address is mentioned in quotes, so Bitbucket notifies them.
        const quoted = { ...VIEWER_THREADS[1], messages: VIEWER_THREADS[1].messages.map((m) => ({ ...m, mentions: ['jane.doe@corp.com'] })) };
        const [written] = BITBUCKET_DC_REVIEW_FORMAT.write!([quoted], CART_CTX).data;
        expect(written.text).toBe('`qty` was unclear; thanks for renaming it.\n\n@"jane.doe@corp.com"');
        // A thread with no message has no comment to post: listed as dropped, not thrown on.
        const empty = BITBUCKET_DC_REVIEW_FORMAT.write!([{ ...VIEWER_THREADS[1], messages: [] }], CART_CTX);
        expect([empty.data, empty.dropped.map((drop) => drop.field)]).toEqual([[], [...DIFF_REVIEW_FIELDS]]);
        // A reply naming itself (or a later message) as its parent nests under the first message instead.
        const [first] = VIEWER_THREADS[1].messages;
        const selfReply = { ...VIEWER_THREADS[1], messages: [first, { ...first, id: 'q-2', body: 'Twice.', replyTo: 'q-2' }] };
        const [nested] = BITBUCKET_DC_REVIEW_FORMAT.write!([selfReply], CART_CTX).data;
        expect(nested.comments?.map((reply) => [reply.text, reply.comments])).toEqual([['Twice.\n\n@review-bot', []]]);
    });

    it('keeps an agent and its model when the app says which user is which agent', () => {
        const format = bitbucketDcReviewFormat({ agent: (user) => (user.name === 'review-bot' ? { product: 'Claude Code', model: 'Opus 5.5' } : undefined) });
        expect(format.write!(VIEWER_THREADS, CART_CTX).dropped.filter((drop) => drop.field === 'messages.author')).toEqual([]);
    });
});
