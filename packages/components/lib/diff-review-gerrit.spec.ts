import { describe, expect, it } from 'vitest';
import type { DiffThread } from './diff-review';
import { buildAuthor, checkReviewFormat } from './diff-review-format';
import { CART_CTX, CART_LINES, reviewTime } from './diff-review-fixtures';
import { gerritFormat, type GerritAccount, type GerritComment, type GerritComments, type GerritFixReplacement } from './diff-review-gerrit';

const PATH = CART_CTX.path;
const DANA: GerritAccount = { _account_id: 1000096, name: 'Dana Levi', email: 'dana@example.com', username: 'dana', avatars: [{ url: 'https://gerrit.example.com/avatar/dana', height: 26 }] };
const BOT: GerritAccount = { _account_id: 1000201, name: 'review-bot', display_name: 'Claude Code', tags: ['SERVICE_USER'] };
const FORMAT = gerritFormat();

/** A Gerrit timestamp, minutes after 10:00 on the review day. */
const at = (minute: number, nanos = '000000000'): string => reviewTime(minute).replace('T', ' ').replace('Z', '.' + nanos);
const comment = (id: string, author: GerritAccount, message: string, minute: number | string, extra: Partial<GerritComment>): GerritComment => ({
    id,
    path: PATH,
    message,
    updated: typeof minute === 'string' ? minute : at(minute),
    author,
    patch_set: 2,
    commit_id: '5cf7c3a1e0b9a1d2c3e4f5a6b7c8d9e0f1a2b3c4',
    unresolved: true,
    ...extra,
});
const PRICE = CART_LINES[15].indexOf('price');
const range = (start_line: number, start_character: number, end_line: number, end_character: number) => ({ start_line, start_character, end_line, end_character });

/** A real-shaped `GET /changes/{id}/comments` body for the cart change. */
const REVIEW: GerritComments = {
    [PATH]: [
        comment('a1', DANA, 'Should `remove` also clear the discount?', 1, { line: 19 }),
        comment('a2', BOT, 'Yes: a line can carry a discount.', at(4, '986000000'), { line: 19, in_reply_to: 'a1' }),
        comment('a3', DANA, 'Agreed, adding it. Done.', 9, { line: 19, in_reply_to: 'a2', unresolved: false }),
        comment('b1', BOT, 'Floating-point money.', 2, {
            line: 16,
            range: range(15, 13, 16, PRICE + 5),
            fix_suggestions: [
                { fix_id: 'f-other', description: 'Also rename the model', replacements: [{ path: 'src/app/product.ts', range: range(3, 4, 3, 9), replacement: 'priceCents' }] },
                { fix_id: 'f-broken', description: 'No range', replacements: [{ path: PATH, replacement: 'totalCents' } as unknown as GerritFixReplacement] },
                {
                    fix_id: 'f1',
                    description: 'Use cents',
                    replacements: [
                        { path: PATH, range: range(15, 13, 15, 18), replacement: 'totalCents' },
                        { path: PATH, range: range(16, PRICE, 16, PRICE + 5), replacement: 'priceCents' },
                    ],
                },
                { fix_id: 'f2', description: 'Use a Money type', replacements: [{ path: PATH, range: range(16, PRICE, 16, PRICE + 5), replacement: 'money' }] },
            ],
        }),
        comment('b2', DANA, 'Why not a Decimal type?', 5, { line: 16, in_reply_to: 'b1' }),
        comment('c1', DANA, '`qty` is unclear.', 3, { side: 'PARENT', line: 6, unresolved: false }),
        comment('d1', BOT, 'Count lines or items?', 6, { line: 13, range: range(13, 0, 13, CART_LINES[12].length) }),
        comment('e1', DANA, 'Signals are fine here.', 7, { line: 11, range: range(11, 60, 12, 0) }),
        comment('x1', BOT, 'Past the end of the file.', 8, { line: 400 }),
        comment('x2', DANA, 'Whole file: add a header.', 8, {}),
        comment('x3', DANA, 'Answering a deleted comment.', 8, { line: 19, in_reply_to: 'gone' }),
    ],
    'src/app/other.ts': [comment('o1', DANA, 'Another file.', 8, { path: 'src/app/other.ts', line: 1 })],
    '/PATCHSET_LEVEL': [comment('p1', DANA, 'Looks good overall.', 10, { path: '/PATCHSET_LEVEL' })],
};

const read = () => FORMAT.read(REVIEW, CART_CTX);
const thread = (id: string): DiffThread | undefined => read().threads.find((found) => found.id === id);

describe('gerritFormat', () => {
    it('passes the format contract on a real review', () => {
        expect(checkReviewFormat(FORMAT, [{ name: 'cart change', data: REVIEW, ctx: CART_CTX, threads: 5, skipped: 6 }])).toEqual([]);
    });

    it('reads a conversation, its state from its last comment', () => {
        expect(thread('a1')).toMatchObject({ anchor: { side: 'new', startLine: 19, endLine: 19, text: CART_LINES[18] }, state: 'resolved' });
        expect(thread('a1')?.messages.map((message) => [message.id, message.replyTo, message.createdAt])).toEqual([
            ['a1', undefined, '2026-12-11T10:01:00.000Z'],
            ['a2', 'a1', '2026-12-11T10:04:00.986Z'],
            ['a3', 'a2', '2026-12-11T10:09:00.000Z'],
        ]);
        expect(thread('a1')?.messages[0].author).toEqual(buildAuthor({ id: 1000096, name: 'Dana Levi', avatarUrl: 'https://gerrit.example.com/avatar/dana' }));
        expect(thread('a1')?.messages[1].author).toEqual(buildAuthor({ id: 1000201, name: 'Claude Code', agent: { product: 'Claude Code' } }));
        expect(thread('b1')?.state).toBe('open');
    });

    it('reads a range as columns, and its fix as the suggestion', () => {
        expect(thread('b1')?.anchor).toEqual({ side: 'new', startLine: 15, endLine: 16, startColumn: 13, endColumn: PRICE + 5, text: CART_LINES.slice(14, 16).join('\n') });
        expect(thread('b1')?.messages[0].suggestion).toEqual({ state: 'open', text: 'totalCents = computed(() =>\n        this.lines().reduce((sum, line) => sum + line.product.priceCents' });
    });

    it('reads the parent side, a whole-line range and characters past their line', () => {
        expect(thread('c1')).toMatchObject({ anchor: { side: 'old', startLine: 6, text: '    qty: number;' }, state: 'resolved' });
        expect(thread('d1')?.anchor).toEqual({ side: 'new', startLine: 13, endLine: 13, text: CART_LINES[12] });
        expect(thread('e1')).toMatchObject({ anchor: { startLine: 11, endLine: 11, text: CART_LINES[10] }, outdated: true });
        expect(thread('e1')?.anchor.startColumn).toBeUndefined();
        expect(read().skipped.map((skip) => skip.reason)).toEqual([
            'reply to unknown comment gone',
            'fix changes another file',
            'fix has a replacement without a range',
            'alternative fix for b1 not shown',
            'lines 400..400 are not in src/app/cart.service.ts',
            'file comment has no line',
        ]);
    });

    it('writes comments as Gerrit holds them, and lists what it cannot', () => {
        const lines: DiffThread = {
            id: 't-total',
            anchor: { side: 'new', startLine: 15, endLine: 16, text: CART_LINES.slice(14, 16).join('\n') },
            severity: 'warning',
            state: 'open',
            messages: [
                { id: 'm1', author: buildAuthor({ id: 'gemini', name: 'Gemini', agent: { product: 'Gemini' } }), body: 'Use cents. @dana', createdAt: reviewTime(1), mentions: ['1000096'], suggestion: { text: '', state: 'open' } },
                { id: 'm2', author: buildAuthor({ id: '1000096', name: 'Dana Levi' }), body: 'Done.', createdAt: reviewTime(2) },
            ],
        };
        const { data, dropped } = FORMAT.write?.([lines], CART_CTX) ?? { data: {}, dropped: [] };
        expect(data[PATH]).toEqual([
            {
                id: 'm1',
                path: PATH,
                line: 16,
                range: range(15, 0, 16, CART_LINES[15].length),
                message: 'Use cents. @dana',
                updated: '2026-12-11 10:01:00.000000000',
                author: { _account_id: 0, display_name: 'Gemini', tags: ['SERVICE_USER'] },
                unresolved: true,
                fix_suggestions: [{ description: 'Suggested change', replacements: [{ path: PATH, range: range(15, 0, 17, 0), replacement: '' }] }],
            },
            {
                id: 'm2',
                path: PATH,
                line: 16,
                range: range(15, 0, 16, CART_LINES[15].length),
                in_reply_to: 'm1',
                message: 'Done.',
                updated: '2026-12-11 10:02:00.000000000',
                author: { _account_id: 1000096, display_name: 'Dana Levi' },
                unresolved: true,
            },
        ]);
        expect(dropped.map((drop) => drop.field)).toEqual(['id', 'severity', 'messages.author', 'messages.replyTo', 'messages.mentions']);
    });
});
