import { describe, expect, it } from 'vitest';
import { checkReviewFormat } from './diff-review-format';
import { FORGEJO_REVIEW_FORMAT, GITEA_REVIEW_FORMAT, giteaReviewFormat, type GiteaReviewComment, type GiteaUser } from './diff-review-gitea';
import { CART, CART_CTX, CART_PATH, CENTS, OLD_CART, VIEWER_THREADS, at, byThread } from './diff-review-host-fixtures';

const DANA: GiteaUser = { id: 7, login: 'dana', full_name: 'Dana Levi', avatar_url: 'https://gitea.example.com/avatars/7' };
const BOT: GiteaUser = { id: 31, login: 'review-bot', full_name: '', avatar_url: 'https://gitea.example.com/avatars/31' };

const comment = (fields: Partial<GiteaReviewComment> & Pick<GiteaReviewComment, 'id' | 'body' | 'user' | 'created_at'>): GiteaReviewComment => ({
    resolver: null,
    pull_request_review_id: 12,
    path: CART_PATH,
    commit_id: '4803c71e6b1833ca72b8b26ef2ecd5adc8a38031',
    original_commit_id: '4803c71e6b1833ca72b8b26ef2ecd5adc8a38031',
    diff_hunk: '@@ -10,7 +10,9 @@ export class CartService {',
    position: 0,
    original_position: 0,
    ...fields,
});

/** A reply in GitLab's suggestion form, which Gitea shows as code. */
const AGREED = 'Agreed, adding it:\n\n```suggestion:-0+1\n    remove(id: string): void {\n```';

/**
 * A real-shaped review as Forgejo returns it (Gitea's JSON plus
 * `extra_lines_count`): a conversation across two reviews, an agent's range
 * suggestion, a resolved comment on a removed line, and three that cannot be read.
 */
const COMMENTS: GiteaReviewComment[] = [
    comment({ id: 501, position: 19, body: 'Should `remove` also clear the discount? @review-bot', user: DANA, created_at: at(1) }),
    comment({ id: 502, position: 15, extra_lines_count: 1, body: 'Floating-point money.\n\n```suggestion\n' + CENTS + '\n```', user: BOT, created_at: at(2) }),
    comment({ id: 503, original_position: 6, body: '`qty` is unclear.', user: DANA, created_at: at(3), resolver: DANA }),
    comment({ id: 511, pull_request_review_id: 13, position: 19, body: AGREED, user: DANA, created_at: at(9) }),
    comment({ id: 510, pull_request_review_id: 13, position: 19, body: 'Yes: a line can carry a discount.', user: BOT, created_at: at(4) }),
    comment({ id: 520, body: 'No line.', user: DANA, created_at: at(8) }),
    comment({ id: 521, position: 400, body: 'Past the end.', user: BOT, created_at: at(8) }),
    comment({ id: 510, position: 13, body: 'A repeated id.', user: BOT, created_at: at(8) }),
    comment({ id: 530, path: 'src/app/other.ts', position: 1, body: 'Another file.', user: DANA, created_at: at(8) }),
];

describe('Gitea / Forgejo review format', () => {
    it('reads conversations by line, ranges, both sides, resolved state and suggestions', () => {
        const { threads, skipped } = FORGEJO_REVIEW_FORMAT.read(COMMENTS, CART_CTX);
        expect(threads.map((t) => [t.id, t.anchor.side, t.anchor.startLine, t.anchor.endLine, t.state])).toEqual([
            ['501', 'new', 19, 19, 'open'],
            ['502', 'new', 15, 16, 'open'],
            ['503', 'old', 6, 6, 'resolved'],
        ]);
        const [talk, money, qty] = threads;
        expect(talk.messages.map((m) => [m.id, m.author.name, m.replyTo, m.mentions])).toEqual([
            ['501', 'Dana Levi', undefined, ['review-bot']],
            ['510', 'review-bot', undefined, undefined],
            ['511', 'Dana Levi', undefined, undefined],
        ]);
        expect([talk.messages[2].body, talk.messages[2].suggestion]).toEqual([AGREED, undefined]);
        expect(money.anchor.text).toBe(CART.slice(14, 16).join('\n'));
        expect(money.messages[0]).toMatchObject({ body: 'Floating-point money.', suggestion: { text: CENTS, state: 'open' } });
        expect(qty.anchor.text).toBe(OLD_CART[5]);
        expect(skipped.map((s) => [(s.item as GiteaReviewComment).id, s.reason])).toEqual([
            [520, 'the comment has no line'],
            [510, 'comment id 510 is missing or repeated'],
            [521, 'lines 400..400 are not in src/app/cart.service.ts'],
        ]);
    });

    it('passes the contract checker, as Gitea and as Forgejo', () => {
        const samples = [{ name: 'cart review', data: COMMENTS, ctx: CART_CTX, threads: 3, skipped: 3 }];
        expect([...checkReviewFormat(GITEA_REVIEW_FORMAT, samples), ...checkReviewFormat(FORGEJO_REVIEW_FORMAT, samples)]).toEqual([]);
        expect(GITEA_REVIEW_FORMAT.read([...COMMENTS, null] as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a review comment' });
    });

    it('writes viewer threads, listing what each host cannot hold: Gitea one line per comment, Forgejo a range', () => {
        const forgejo = FORGEJO_REVIEW_FORMAT.write!(VIEWER_THREADS, CART_CTX);
        const total = ['id', 'anchor.columns', 'severity', 'messages.id', 'messages.author', 'messages.replyTo', 'messages.suggestion'];
        expect(byThread(forgejo.dropped)).toEqual({
            't-total': total,
            't-qty': ['id', 'messages.id', 'messages.body'],
            't-count': ['id', 'anchor.text', 'severity', 'outdated', 'messages.id', 'messages.author'],
        });
        expect(forgejo.data[0]).toMatchObject({ position: 15, original_position: 0, extra_lines_count: 1, user: { login: 'review-bot', full_name: 'Review bot' } });
        // The suggestion replaces a selection; the host replaces whole lines, so it is written as them.
        expect(forgejo.data[0].body).toBe('Floating-point money. @dana, integer cents?\n\n```suggestion\n' + CENTS + '\n```');
        expect(forgejo.data[3]).toMatchObject({ position: 0, original_position: 6, resolver: { login: 'Ghost' }, body: '`qty` was unclear; thanks for renaming it.\n\n@review-bot' });

        const gitea = GITEA_REVIEW_FORMAT.write!(VIEWER_THREADS, CART_CTX);
        // Without both file texts nothing could be anchored on re-reading: refused, not reported all dropped.
        expect(() => GITEA_REVIEW_FORMAT.write!(VIEWER_THREADS, { path: CART_PATH, newText: CART_CTX.newText })).toThrow(RangeError);
        expect(byThread(gitea.dropped)['t-total']).toEqual(['id', 'anchor.lines', 'anchor.columns', 'anchor.text', ...total.slice(2)]);
        // Gitea keeps the last line only: a two-line suggestion there would replace one line with two.
        expect(gitea.data[0]).toMatchObject({ position: 16, body: 'Floating-point money. @dana, integer cents?' });
        expect(gitea.data[0].extra_lines_count).toBeUndefined();
    });

    it('marks agents only when the app says which accounts are agents', () => {
        const format = giteaReviewFormat({ ranges: true, agent: (user) => (user.login === 'review-bot' ? { product: 'Claude Code', model: 'Opus 5.5' } : undefined) });
        expect(format.read(COMMENTS, CART_CTX).threads[0].messages[1].author).toMatchObject({ kind: 'agent', agent: { product: 'Claude Code', model: 'Opus 5.5' } });
        // Gitea's account has a login and a full name only: the agent's display name comes back as its full name.
        expect(format.write!(VIEWER_THREADS, CART_CTX).dropped.filter((drop) => drop.field === 'messages.author')).toEqual([]);
    });
});
