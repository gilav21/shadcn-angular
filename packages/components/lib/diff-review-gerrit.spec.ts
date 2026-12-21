import { describe, expect, it } from 'vitest';
import type { DiffThread } from './diff-review';
import { buildAuthor, checkReviewFormat, DIFF_REVIEW_FIELDS } from './diff-review-format';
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
        comment('e1', DANA, 'Signals are fine here.', 7, {
            line: 11,
            range: range(11, 60, 12, 0),
            fix_suggestions: [{ description: 'Make it readonly', replacements: [{ path: PATH, range: range(11, 4, 11, 11), replacement: 'readonly' }] }],
        }),
        comment('x1', BOT, 'Past the end of the file.', 8, { line: 400 }),
        comment('x1r', DANA, 'It was there before the rebase.', 9, { line: 400, in_reply_to: 'x1' }),
        comment('x2', DANA, 'Whole file: add a header.', 8, {}),
        comment('x3', DANA, 'Answering a deleted comment.', 8, { line: 19, in_reply_to: 'gone' }),
        // Whole lines whose last one is empty: lines 1..3.
        comment('f1', DANA, 'Group the imports.', 9, { line: 3, range: range(1, 0, 4, 0) }),
        // On the first patch set.
        comment('g1', BOT, 'Close the class on its own line.', 1, {
            line: 23,
            patch_set: 1,
            fix_suggestions: [{ description: 'Add a semicolon', replacements: [{ path: PATH, range: range(23, 0, 23, 1), replacement: '};' }] }],
        }),
    ],
    'src/app/other.ts': [comment('o1', DANA, 'Another file.', 8, { path: 'src/app/other.ts', line: 1 })],
    '/PATCHSET_LEVEL': [comment('p1', DANA, 'Looks good overall.', 10, { path: '/PATCHSET_LEVEL' })],
};

const read = () => FORMAT.read(REVIEW, CART_CTX);
const thread = (id: string): DiffThread | undefined => read().threads.find((found) => found.id === id);

describe('gerritFormat', () => {
    it('passes the format contract on a real review', () => {
        expect(checkReviewFormat(FORMAT, [{ name: 'cart change', data: REVIEW, ctx: CART_CTX, threads: 7, skipped: 8 }])).toEqual([]);
        expect(FORMAT.read(null as never, CART_CTX)).toEqual({ threads: [], skipped: [{ item: null, reason: 'not a Gerrit comments map' }] });
        expect(FORMAT.read({ [PATH]: 'none' } as never, CART_CTX).skipped.map((skip) => skip.reason)).toEqual([`comments of ${PATH} are not a list`]);
        expect(FORMAT.read(REVIEW, { ...CART_CTX, path: 'constructor' })).toEqual({ threads: [], skipped: [] });
        expect(FORMAT.read({ [PATH]: [...REVIEW[PATH], null] } as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a comment' });
        const { message, ...silent } = REVIEW[PATH][0];
        expect(message).not.toBe('');
        expect(FORMAT.read({ [PATH]: [silent] }, CART_CTX).threads[0]?.messages[0]?.body).toBe('');
        expect(FORMAT.read({ [PATH]: [{ ...silent, message: 42 }] } as never, CART_CTX).threads[0]?.messages[0]?.body).toBe('');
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

    it('marks the threads of another patch set outdated, their fixes not shown', () => {
        const onSecond = gerritFormat({ patchSet: 2 }).read(REVIEW, CART_CTX);
        const g1 = onSecond.threads.find((found) => found.id === 'g1');
        expect(g1).toMatchObject({ outdated: true, anchor: { startLine: 23, text: '}' } });
        expect(g1?.messages[0].suggestion).toBeUndefined();
        expect(onSecond.threads.find((found) => found.id === 'a1')?.outdated).toBeUndefined();
        expect(onSecond.skipped.map((skip) => skip.reason)).toContain('fix on outdated comment g1 not shown');
        expect(thread('g1')?.messages[0].suggestion).toEqual({ state: 'open', text: '};' });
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
        expect(thread('e1')?.messages[0].suggestion).toBeUndefined();
        expect(thread('f1')?.anchor).toEqual({ side: 'new', startLine: 1, endLine: 3, text: CART_LINES.slice(0, 3).join('\n') });
        expect(read().skipped.map((skip) => skip.reason)).toEqual([
            'reply to unknown comment gone',
            'fix changes another file',
            'fix has a replacement without a range',
            'alternative fix for b1 not shown',
            'fix on outdated comment e1 not shown',
            'lines 400..400 are not in src/app/cart.service.ts',
            'lines 400..400 are not in src/app/cart.service.ts',
            'file comment has no line',
        ]);
    });

    it('writes a review whose threads all start with the same id, each comment under an id of its own', () => {
        const thread: DiffThread = {
            id: 't',
            anchor: { side: 'new', startLine: 13, endLine: 13, text: CART_LINES[12] },
            state: 'open',
            messages: [{ id: '1', author: buildAuthor({ id: '1000096', name: 'Dana Levi' }), body: 'Done.', createdAt: reviewTime(1) }],
        };
        const written = FORMAT.write?.(Array.from({ length: 30_000 }, () => thread), CART_CTX).data[PATH] ?? [];
        expect(written.slice(0, 3).map((comment) => comment.id)).toEqual(['1', '1-2', '1-3']);
        expect(new Set(written.map((comment) => comment.id)).size).toBe(30_000);
    });

    it('writes comments as Gerrit holds them, and lists what it cannot', () => {
        const lines: DiffThread = {
            id: 't-total',
            anchor: { side: 'new', startLine: 15, endLine: 16, text: CART_LINES.slice(14, 16).join('\n') },
            severity: 'warning',
            state: 'open',
            messages: [
                { id: 'm1', author: buildAuthor({ id: 'gemini', name: 'Gemini', agent: { product: 'Gemini' } }), body: 'Use cents. @dana', createdAt: reviewTime(1), mentions: ['1000096'], suggestion: { text: '', state: 'open' } },
                { id: 'm2', author: buildAuthor({ id: '1000096', name: 'Dana Levi' }), body: 'Done.', createdAt: 'yesterday' },
            ],
        };
        // Gerrit holds no code: without both texts nothing could be read back to measure the drops.
        expect(() => FORMAT.write?.([lines], { path: PATH, newText: CART_CTX.newText })).toThrow(RangeError);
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
                updated: '1970-01-01 00:00:00.000000000',
                author: { _account_id: 1000096, display_name: 'Dana Levi' },
                unresolved: true,
            },
        ]);
        expect(dropped.map((drop) => drop.field)).toEqual(['id', 'severity', 'messages.author', 'messages.createdAt', 'messages.replyTo', 'messages.mentions']);
        // A numeric id that reads back as other text (`007` → `7`) is an author not kept; `1000096` is kept.
        const person = (id: string): DiffThread => ({ ...lines, severity: undefined, messages: [{ ...lines.messages[1], author: buildAuthor({ id, name: 'Dana Levi' }), createdAt: reviewTime(2) }] });
        expect(FORMAT.write?.([person('007')], CART_CTX).dropped.map((drop) => drop.field)).toContain('messages.author');
        expect(FORMAT.write?.([person('1000096')], CART_CTX).dropped.map((drop) => drop.field)).not.toContain('messages.author');
        // Whole lines ending on an empty one: the range ends at the next line's start, and `line` is the range's end line.
        const imports: DiffThread = { ...lines, anchor: { side: 'new', startLine: 1, endLine: 3, text: CART_LINES.slice(0, 3).join('\n') } };
        expect(FORMAT.write?.([imports], CART_CTX).data[PATH][0]).toMatchObject({ line: 4, range: range(1, 0, 4, 0) });
        // A selection ending at the start of a later line reads back ending on the line before.
        const toLineStart: DiffThread = { ...lines, anchor: { ...lines.anchor, startColumn: 4, endColumn: 0 } };
        expect(FORMAT.write?.([toLineStart], CART_CTX).dropped.map((drop) => drop.field)).toEqual(
            expect.arrayContaining(['anchor.lines', 'anchor.columns', 'anchor.text']),
        );
        // Gerrit keeps no anchored code: a thread written against older code reads back with today's
        // text, and one past the end of the file does not read back at all.
        const stale: DiffThread = { ...lines, anchor: { side: 'new', startLine: 3, endLine: 3, text: 'const total = a + b;' } };
        expect(FORMAT.write?.([stale], CART_CTX).dropped.map((drop) => drop.field)).toContain('anchor.text');
        const gone: DiffThread = { ...lines, anchor: { side: 'new', startLine: 120, endLine: 120, text: 'return total;' } };
        expect(FORMAT.write?.([gone], CART_CTX).dropped.map((drop) => drop.field)).toEqual([...DIFF_REVIEW_FIELDS]);

        // A review's message ids are unique per thread, Gerrit's comment ids per file: a second
        // thread's `m2`/`m1` are written under ids no other comment has (a third thread holds
        // `m1-2`), its reply follows the new id, and nothing is lost on reading it back. Its id
        // was its first message's, so it reads back as another thread id.
        const conversation = (id: string, line: number, ids: readonly string[]): DiffThread => ({
            id,
            anchor: { side: 'new', startLine: line, endLine: line, text: CART_LINES[line - 1] },
            state: 'open',
            messages: ids.map((messageId, i) => ({
                id: messageId,
                author: buildAuthor({ id: '1000096', name: 'Dana Levi' }),
                body: `Note ${i + 1} on line ${line}.`,
                createdAt: reviewTime(line + i),
                ...(i > 0 ? { replyTo: ids[i - 1] } : {}),
            })),
        });
        const shared = [conversation('m1', 16, ['m1', 'm2']), conversation('m2', 19, ['m2', 'm1']), conversation('m1-2', 11, ['m1-2'])];
        const written = FORMAT.write?.(shared, CART_CTX) ?? { data: {}, dropped: [] };
        expect(written.data[PATH].map((note) => [note.id, note.in_reply_to])).toEqual([
            ['m1', undefined],
            ['m2', 'm1'],
            ['m2-2', undefined],
            ['m1-3', 'm2-2'],
            ['m1-2', undefined],
        ]);
        expect(FORMAT.read(written.data, CART_CTX).threads.map((back) => [back.anchor.startLine, back.messages.map((note) => note.body)])).toEqual([
            [16, ['Note 1 on line 16.', 'Note 2 on line 16.']],
            [19, ['Note 1 on line 19.', 'Note 2 on line 19.']],
            [11, ['Note 1 on line 11.']],
        ]);
        expect(written.dropped).toEqual([
            { threadId: 'm2', field: 'id' },
            { threadId: 'm2', field: 'messages.id' },
        ]);
        expect(checkReviewFormat(FORMAT, [{ name: 'shared message ids', data: written.data, ctx: CART_CTX, threads: 3, skipped: 0 }])).toEqual([]);
    });
});
