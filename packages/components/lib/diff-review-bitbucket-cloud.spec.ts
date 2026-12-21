import { describe, expect, it } from 'vitest';
import {
    BITBUCKET_CLOUD_REVIEW_FORMAT,
    bitbucketCloudReviewFormat,
    type BitbucketCloudAccount,
    type BitbucketCloudComment,
    type BitbucketCloudInline,
} from './diff-review-bitbucket-cloud';
import { checkReviewFormat } from './diff-review-format';
import { CART, CART_CTX, CART_PATH, CENTS, OLD_CART, VIEWER_THREADS, at, byThread } from './diff-review-host-fixtures';

const DANA: BitbucketCloudAccount = {
    type: 'user',
    display_name: 'Dana Levi',
    nickname: 'dana',
    uuid: '{5c1e1a5e-7f0f-4c3e-9a51-0d4c2d6e1b11}',
    account_id: '557058:3f2c8a8e-1b5d-4c2e-9d4f-0a1b2c3d4e5f',
    links: { avatar: { href: 'https://avatar-management.services.atlassian.com/557058/dana/128' } },
};
const BOT: BitbucketCloudAccount = { type: 'app_user', display_name: 'Review bot', uuid: '{9e8d7c6b-5a49-4382-a1b0-c9d8e7f6a5b4}', account_id: '712020:review-bot' };

const right = (to: number, startTo?: number): BitbucketCloudInline => ({ path: CART_PATH, from: null, to, start_from: null, start_to: startTo ?? null });

const comment = (fields: Partial<BitbucketCloudComment> & Pick<BitbucketCloudComment, 'id' | 'content' | 'user' | 'created_on'>): BitbucketCloudComment => ({
    type: 'pullrequest_comment',
    deleted: false,
    pending: false,
    ...fields,
});
const raw = (text: string) => ({ raw: text, markup: 'markdown' as const });

/** A draft in GitLab's suggestion form: Bitbucket shows the block as code. */
const DRAFT = 'Draft: maybe both.\n\n```suggestion:-1+0\n    remove(id: string): void {\n```';

/** A real-shaped review: a nested conversation, an agent's suggestion, a resolved old-side comment, an old-side range, a draft, deleted comments, and four that cannot be read. */
const COMMENTS: BitbucketCloudComment[] = [
    comment({ id: 401, inline: right(19), content: raw('Should `remove` also clear the discount? @{712020:review-bot} and @{{5c1e1a5e-7f0f-4c3e-9a51-0d4c2d6e1b11}}'), user: DANA, created_on: at(1) }),
    comment({ id: 402, inline: right(16, 15), content: raw('Floating-point money.\n\n```suggestion\n' + CENTS + '\n```'), user: BOT, created_on: at(2) }),
    comment({ id: 403, parent: { id: 401 }, inline: right(19), content: raw('Yes: a line can carry a discount.'), user: BOT, created_on: at(4) }),
    // A reply Bitbucket returns without its place takes its thread's.
    comment({ id: 404, parent: { id: 403 }, content: raw('Which discount, @{712020:review-bot}?'), user: DANA, created_on: at(6) }),
    comment({ id: 405, parent: { id: 401 }, inline: right(19), content: raw(DRAFT), user: DANA, created_on: at(9), pending: true }),
    comment({
        id: 406,
        inline: { path: CART_PATH, from: 6, to: null },
        content: raw('`qty` is unclear.'),
        user: DANA,
        created_on: at(3),
        resolution: { type: 'comment_resolution', user: DANA, created_on: at(10) },
    }),
    comment({ id: 407, parent: { id: 999 }, inline: right(13), content: raw('Reply to a deleted comment.'), user: DANA, created_on: at(8) }),
    comment({ id: 408, inline: right(400), content: raw('Past the end.'), user: BOT, created_on: at(8) }),
    comment({ id: 416, parent: { id: 408 }, inline: right(400), content: raw('Still past it.'), user: DANA, created_on: at(9) }),
    comment({ id: 409, content: raw('Looks good overall.'), user: DANA, created_on: at(8) }),
    comment({ id: 410, inline: { path: CART_PATH, from: null, to: 16, start_from: 14, start_to: null }, content: raw('From the old lines to the new.'), user: DANA, created_on: at(8) }),
    // An unchanged line carries both numbers: from removed line 6 down to it is the old side.
    comment({ id: 411, inline: { path: CART_PATH, from: 7, to: 7, start_from: 6, start_to: null }, content: raw('And the closing brace.'), user: DANA, created_on: at(5) }),
    // Deleted comments come back emptied: one with a reply keeps its place, one without says nothing.
    comment({ id: 412, parent: { id: 404 }, inline: right(19), content: raw(''), user: DANA, created_on: at(7), deleted: true }),
    comment({ id: 413, parent: { id: 412 }, inline: right(19), content: raw('Never mind the coupon.'), user: BOT, created_on: at(8) }),
    comment({ id: 414, parent: { id: 402 }, inline: right(16, 15), content: raw(''), user: DANA, created_on: at(7), deleted: true }),
];

describe('Bitbucket Cloud review format', () => {
    it('reads nested replies, ranges, both sides, resolved state, drafts, suggestions and mentions', () => {
        const { threads, skipped } = BITBUCKET_CLOUD_REVIEW_FORMAT.read(COMMENTS, CART_CTX);
        expect(threads.map((t) => [t.id, t.anchor.side, t.anchor.startLine, t.anchor.endLine, t.state])).toEqual([
            ['401', 'new', 19, 19, 'open'],
            ['402', 'new', 15, 16, 'open'],
            ['406', 'old', 6, 6, 'resolved'],
            ['411', 'old', 6, 7, 'open'],
        ]);
        const [talk, money, qty] = threads;
        expect(talk.messages.map((m) => [m.id, m.author.kind, m.replyTo, m.mentions, m.status])).toEqual([
            ['401', 'person', undefined, ['712020:review-bot', '{5c1e1a5e-7f0f-4c3e-9a51-0d4c2d6e1b11}'], undefined],
            ['403', 'agent', '401', undefined, undefined],
            ['404', 'person', '403', ['712020:review-bot'], undefined],
            ['412', 'person', '404', undefined, undefined],
            ['413', 'agent', '412', undefined, undefined],
            ['405', 'person', '401', undefined, 'pending'],
        ]);
        expect(talk.messages[3].body).toBe('');
        expect([talk.messages[5].body, talk.messages[5].suggestion]).toEqual([DRAFT, undefined]);
        expect(talk.messages[0].author).toEqual({ id: DANA.account_id, name: 'Dana Levi', kind: 'person', avatarUrl: DANA.links?.avatar?.href });
        expect(money.anchor.text).toBe(CART.slice(14, 16).join('\n'));
        // The deleted reply 414 is not a message.
        expect(money.messages).toMatchObject([{ id: '402', body: 'Floating-point money.', suggestion: { text: CENTS, state: 'open' } }]);
        expect(qty.anchor.text).toBe(OLD_CART[5]);
        expect(skipped.map((s) => [(s.item as BitbucketCloudComment).id, s.reason])).toEqual([
            [414, 'the comment was deleted'],
            [407, 'reply to unknown comment 999'],
            [408, 'lines 400..400 are not in src/app/cart.service.ts'],
            [416, 'lines 400..400 are not in src/app/cart.service.ts'],
            [410, 'a range from the old side to the new one fits no single-side anchor'],
        ]);
    });

    it('keeps every deleted comment a remaining one answers, and drops a chain of them nobody does, however long', () => {
        const count = 5_000;
        const chain = (first: number): BitbucketCloudComment[] =>
            Array.from({ length: count }, (...[, i]) =>
                comment({ id: first + i, ...(i === 0 ? { inline: right(19) } : { parent: { id: first + i - 1 } }), content: raw(''), user: DANA, created_on: at(1), deleted: true }),
            );
        const answered = [...chain(1), comment({ id: count + 1, parent: { id: count }, content: raw('Still here.'), user: BOT, created_on: at(2) })];
        const { threads, skipped } = BITBUCKET_CLOUD_REVIEW_FORMAT.read([...answered, ...chain(100_000)], CART_CTX);
        expect(threads.map((t) => [t.id, t.messages.length, t.messages.at(-1)?.body])).toEqual([['1', count + 1, 'Still here.']]);
        expect([skipped.length, new Set(skipped.map((s) => s.reason))]).toEqual([count, new Set(['the comment was deleted'])]);
    });

    it('passes the contract checker', () => {
        expect(checkReviewFormat(BITBUCKET_CLOUD_REVIEW_FORMAT, [{ name: 'cart review', data: COMMENTS, ctx: CART_CTX, threads: 4, skipped: 5 }])).toEqual([]);
        expect(BITBUCKET_CLOUD_REVIEW_FORMAT.read([...COMMENTS, null] as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a comment' });
    });

    it('writes viewer threads, listing what Bitbucket Cloud cannot hold', () => {
        const { data, dropped } = BITBUCKET_CLOUD_REVIEW_FORMAT.write!(VIEWER_THREADS, CART_CTX);
        // Without both file texts nothing could be anchored on re-reading: refused, not reported all dropped.
        expect(() => BITBUCKET_CLOUD_REVIEW_FORMAT.write!(VIEWER_THREADS, { path: CART_PATH, newText: CART_CTX.newText })).toThrow(RangeError);
        expect(byThread(dropped)).toEqual({
            't-total': ['id', 'anchor.columns', 'severity', 'messages.id', 'messages.author', 'messages.body', 'messages.suggestion'],
            't-qty': ['id', 'messages.id', 'messages.body'],
            't-count': ['id', 'anchor.text', 'severity', 'outdated', 'messages.id', 'messages.author'],
        });
        // The suggestion replaces a selection; the host replaces whole lines, so it is written as them.
        expect(data[0].content.raw).toContain('```suggestion\n' + CENTS + '\n```');
        expect(data[2]).toMatchObject({ parent: { id: 2 }, inline: { to: 16, start_to: 15 } });
        expect(data[3]).toMatchObject({
            inline: { from: 6, to: null },
            resolution: { type: 'comment_resolution' },
            content: { raw: '`qty` was unclear; thanks for renaming it.\n\n@{review-bot}' },
        });
    });

    it('keeps an agent and its model when the app says which account is which agent', () => {
        const format = bitbucketCloudReviewFormat({ agent: (account) => (account.account_id === 'review-bot' ? { product: 'Claude Code', model: 'Opus 5.5' } : undefined) });
        expect(format.write!(VIEWER_THREADS, CART_CTX).dropped.filter((drop) => drop.field === 'messages.author')).toEqual([]);
    });
});
