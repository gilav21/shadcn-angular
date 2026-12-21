import { describe, expect, it } from 'vitest';
import { checkReviewFormat } from './diff-review-format';
import { GITHUB_REVIEW_FORMAT, githubReviewFormat, type GitHubReview, type GitHubReviewComment, type GitHubUser } from './diff-review-github';
import { CART, CART_CTX, CART_PATH, CENTS, OLD_CART, VIEWER_THREADS, at, byThread } from './diff-review-host-fixtures';

const DANA: GitHubUser = { login: 'dana', id: 5821, name: 'Dana Levi', avatar_url: 'https://avatars.githubusercontent.com/u/5821', type: 'User' };
const BOT: GitHubUser = { login: 'review-bot[bot]', id: 90210, name: null, avatar_url: 'https://avatars.githubusercontent.com/in/90210', type: 'Bot' };

/** A REST review comment on the cart change, with GitHub's own fields. */
function comment(fields: Partial<GitHubReviewComment> & Pick<GitHubReviewComment, 'id' | 'body' | 'user' | 'created_at'>): GitHubReviewComment {
    return {
        path: CART_PATH,
        side: 'RIGHT',
        start_line: null,
        original_start_line: null,
        start_side: null,
        subject_type: 'line',
        diff_hunk: '@@ -10,7 +10,9 @@ export class CartService {',
        ...fields,
    };
}

const on = (line: number, start?: number) => ({
    line,
    original_line: line,
    ...(start ? { start_line: start, original_start_line: start, start_side: 'RIGHT' as const } : {}),
});

/** A reply quoting GitLab's suggestion form: on GitHub the block is code, not a suggestion. */
const GITLAB_FORM = 'Why not a Decimal type, @review-bot[bot]? GitLab would read this:\n\n```suggestion:-1+0\nreadonly total = 0;\n```';

/** A real-shaped review: a conversation, an agent's revised suggestion, a resolved thread on the old side, an outdated one, and three comments that cannot be read (a file comment with its reply among them). */
const REVIEW: GitHubReview = {
    comments: [
        comment({ id: 101, ...on(19), body: 'Should `remove` also clear the discount? @review-bot[bot] what do you think? cc @mona_acme', user: DANA, created_at: at(1) }),
        comment({
            id: 201,
            ...on(16, 15),
            copilot_code_review_severity: 'medium',
            body: 'Floating-point money.\n\n```suggestion\n' + CENTS + '\n```',
            user: BOT,
            created_at: at(2),
        }),
        comment({ id: 102, in_reply_to_id: 101, ...on(19), body: 'Yes: a line can carry a discount. `@Injectable` services own it.', user: BOT, created_at: at(4) }),
        comment({ id: 202, in_reply_to_id: 201, ...on(16, 15), body: GITLAB_FORM, user: DANA, created_at: at(5) }),
        comment({
            id: 203,
            in_reply_to_id: 201,
            ...on(16, 15),
            body: 'A dependency for one sum. Revised:\n\n```suggestion\n' + CART[14] + '\n        sumCents(this.lines()),\n```',
            user: BOT,
            created_at: at(7),
        }),
        comment({ id: 301, side: 'LEFT', line: 6, original_line: 6, body: '`qty` is unclear.', user: DANA, created_at: at(3) }),
        comment({
            id: 401,
            line: null,
            original_line: 13,
            original_start_line: 12,
            start_side: 'RIGHT',
            diff_hunk: '@@ -10,4 +10,4 @@ export class CartService {\n     private readonly lines = signal<CartLine[]>([]);\n \n-    readonly n = computed(() => this.lines().length);\n+    readonly size = computed(() => this.lines().length);',
            body: 'Count lines or items?',
            user: BOT,
            created_at: at(6),
        }),
        comment({ id: 502, in_reply_to_id: 999, ...on(13), body: 'And a later one.', user: BOT, created_at: at(9) }),
        comment({ id: 501, in_reply_to_id: 999, ...on(13), body: 'Reply to a deleted comment.', user: DANA, created_at: at(8) }),
        comment({ id: 601, line: null, original_line: null, subject_type: 'file', body: 'Split this file?', user: null, created_at: at(8) }),
        comment({ id: 602, in_reply_to_id: 601, line: null, original_line: null, subject_type: 'file', body: 'Not yet.', user: DANA, created_at: at(9) }),
        comment({ id: 701, path: 'src/app/other.ts', ...on(1), body: 'Another file.', user: DANA, created_at: at(8) }),
    ],
    threads: [
        { isResolved: true, isOutdated: false, comments: { nodes: [{ databaseId: 301 }] } },
        { isResolved: false, isOutdated: true, comments: { nodes: [{ databaseId: 401 }] } },
    ],
};

describe('GitHub review format', () => {
    it('reads conversations, ranges, both sides, resolved and outdated threads, suggestions and mentions', () => {
        const { threads, skipped } = GITHUB_REVIEW_FORMAT.read(REVIEW, CART_CTX);
        expect(threads.map((t) => [t.id, t.anchor.side, t.anchor.startLine, t.anchor.endLine, t.state, !!t.outdated, t.severity])).toEqual([
            ['101', 'new', 19, 19, 'open', false, undefined],
            ['201', 'new', 15, 16, 'open', false, 'warning'],
            ['301', 'old', 6, 6, 'resolved', false, undefined],
            ['401', 'new', 12, 13, 'open', true, undefined],
            ['501', 'new', 13, 13, 'open', false, undefined],
        ]);
        // A level the host does not define is no severity, one named after an inherited member too.
        const inherited = { comments: [comment({ id: 501, ...on(19), copilot_code_review_severity: 'constructor' as never, body: 'Hm.', user: BOT, created_at: at(9) })] };
        expect(GITHUB_REVIEW_FORMAT.read(inherited, CART_CTX).threads.map((t) => t.severity)).toEqual([undefined]);
        const [talk, money, qty, count, headless] = threads;
        // Its first comment was deleted: the oldest reply left stands first, as GitHub shows the conversation.
        expect(headless.messages.map((m) => [m.id, m.replyTo])).toEqual([['501', undefined], ['502', undefined]]);
        expect(talk.messages.map((m) => [m.id, m.author.kind, m.replyTo, m.mentions])).toEqual([
            ['101', 'person', undefined, ['review-bot[bot]', 'mona_acme']],
            ['102', 'agent', undefined, undefined],
        ]);
        expect(talk.messages[1].author).toEqual({
            id: 'review-bot[bot]',
            name: 'review-bot[bot]',
            kind: 'agent',
            agent: { product: 'review-bot[bot]' },
            avatarUrl: BOT.avatar_url,
        });
        expect(money.anchor.text).toBe(CART.slice(14, 16).join('\n'));
        expect(money.messages.map((m) => [m.id, m.replyTo, m.body, m.suggestion?.text])).toEqual([
            ['201', undefined, 'Floating-point money.', CENTS],
            ['202', undefined, GITLAB_FORM, undefined],
            ['203', undefined, 'A dependency for one sum. Revised:', CART[14] + '\n        sumCents(this.lines()),'],
        ]);
        expect(qty.anchor.text).toBe(OLD_CART[5]);
        // The code the outdated comment was written against: its hunk's new-side lines, not today's 12..13.
        expect(count.anchor.text).toBe('\n    readonly size = computed(() => this.lines().length);');
        expect(skipped.map((s) => [(s.item as GitHubReviewComment).id, s.reason])).toEqual([
            [601, 'a comment on the whole file has no line to anchor'],
            [602, 'a comment on the whole file has no line to anchor'],
        ]);
    });

    it('marks a comment outdated from its null line when no GraphQL threads were fetched', () => {
        const { threads } = GITHUB_REVIEW_FORMAT.read({ comments: REVIEW.comments }, CART_CTX);
        expect(threads.map((t) => [t.id, t.state, !!t.outdated])).toEqual([
            ['101', 'open', false],
            ['201', 'open', false],
            ['301', 'open', false],
            ['401', 'open', true],
            ['501', 'open', false],
        ]);
    });

    it('skips a range that starts on the old side and ends on the new one', () => {
        const crossing = comment({ id: 801, line: 16, start_line: 6, start_side: 'LEFT', body: 'Both sides.', user: DANA, created_at: at(9) });
        expect(GITHUB_REVIEW_FORMAT.read({ comments: [crossing] }, CART_CTX).skipped.map((s) => s.reason)).toEqual([
            'a range from the old side to the new one fits no single-side anchor',
        ]);
    });

    it('passes the contract checker', () => {
        expect(checkReviewFormat(GITHUB_REVIEW_FORMAT, [{ name: 'cart review', data: REVIEW, ctx: CART_CTX, threads: 5, skipped: 2 }])).toEqual([]);
        const notAReview = (data: unknown) => [{ item: data, reason: 'not a GitHub review { comments, threads }' }];
        expect(GITHUB_REVIEW_FORMAT.read(REVIEW.comments as never, CART_CTX)).toEqual({ threads: [], skipped: notAReview(REVIEW.comments) });
        expect(GITHUB_REVIEW_FORMAT.read({ comments: {} } as never, CART_CTX).skipped).toEqual(notAReview({ comments: {} }));
        expect(GITHUB_REVIEW_FORMAT.read({ ...REVIEW, threads: {} } as never, CART_CTX).skipped).toEqual(notAReview({ ...REVIEW, threads: {} }));
        expect(GITHUB_REVIEW_FORMAT.read({ ...REVIEW, comments: [...(REVIEW.comments ?? []), null] } as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a review comment' });
    });

    it('writes viewer threads, listing what GitHub cannot hold', () => {
        const { data, dropped } = GITHUB_REVIEW_FORMAT.write!(VIEWER_THREADS, CART_CTX);
        expect(byThread(dropped)).toEqual({
            't-total': ['id', 'anchor.columns', 'severity', 'messages.id', 'messages.author', 'messages.replyTo', 'messages.suggestion'],
            't-qty': ['id', 'messages.id', 'messages.body'],
            't-count': ['id', 'severity', 'messages.id', 'messages.author'],
        });
        const [first, , , qty, count] = data.comments;
        expect(first).toMatchObject({ line: 16, start_line: 15, side: 'RIGHT', start_side: 'RIGHT', user: { login: 'review-bot', type: 'Bot' } });
        expect(first.body).toBe('Floating-point money. @dana, integer cents?\n\n```suggestion\n' + CENTS + '\n```');
        // A mention the body did not spell is written as GitHub's @text, so GitHub notifies them.
        expect(qty).toMatchObject({ side: 'LEFT', line: 6, body: '`qty` was unclear; thanks for renaming it.\n\n@review-bot' });
        expect(count).toMatchObject({ line: null, original_line: 13 });
        expect(data.threads?.map((t) => [t.isResolved, t.isOutdated])).toEqual([
            [false, false],
            [true, false],
            [false, true],
        ]);
        const reread = GITHUB_REVIEW_FORMAT.read(data, CART_CTX).threads;
        expect(reread[1].messages[0].mentions).toEqual(['review-bot']);
    });

    it('keeps an agent and its model when the app says which account is which agent', () => {
        const format = githubReviewFormat({
            agent: (user) => (user.login === 'review-bot' ? { product: 'Claude Code', model: 'Opus 5.5' } : undefined),
        });
        const fields = format.write!(VIEWER_THREADS, CART_CTX).dropped.filter((drop) => drop.field === 'messages.author');
        expect(fields).toEqual([]);
    });
});
