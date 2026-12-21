import { describe, expect, it } from 'vitest';
import type { DiffThread } from './diff-review';
import {
    azureDevOpsFormat,
    type AzureDevOpsComment,
    type AzureDevOpsIdentity,
    type AzureDevOpsThread,
} from './diff-review-azure-devops';
import { buildAuthor, checkReviewFormat, DIFF_REVIEW_FIELDS } from './diff-review-format';
import { CART_CTX, CART_LINES, OLD_CART_LINES, reviewTime } from './diff-review-fixtures';

const DANA: AzureDevOpsIdentity = { id: 'd7a1c3e0-0000-4000-8000-00000000dana', displayName: 'Dana Levi', uniqueName: 'dana@contoso.com', imageUrl: 'https://dev.azure.com/_apis/GraphProfile/dana' };
const BOT: AzureDevOpsIdentity = { id: 'b07b07b0-0000-4000-8000-0000000000b0', displayName: 'Review bot' };
const FORMAT = azureDevOpsFormat({ agentOf: (identity) => (identity.id === BOT.id ? { product: 'Claude Code', model: 'Opus 5.5' } : undefined) });

const comment = (id: number, author: AzureDevOpsIdentity, content: string, minute: number, parentCommentId = 0): AzureDevOpsComment => ({
    id,
    parentCommentId,
    author,
    content,
    publishedDate: reviewTime(minute),
    lastUpdatedDate: reviewTime(minute),
    commentType: 'text',
});
const right = (line: number, offset: number, endLine = line, endOffset = (CART_LINES[endLine - 1]?.length ?? 0) + 1) => ({
    filePath: '/src/app/cart.service.ts',
    rightFileStart: { line, offset },
    rightFileEnd: { line: endLine, offset: endOffset },
    leftFileStart: null,
    leftFileEnd: null,
});
const PRICE = CART_LINES[15].indexOf('line.product.price');

/** A real-shaped `GET …/threads` body: a conversation, an agent suggestion on a selection, old-side and resolved threads, tool-posted and changed positions, and what is not this file's. */
/** GitLab's offset form, which only GitLab reads as a suggestion. */
const GITLAB_FORM = 'Why not a Decimal type? GitLab would read this:\n\n```suggestion:-1+0\nreadonly total = 0;\n```';

const REVIEW = {
    count: 10,
    value: [
        {
            id: 11,
            status: 'active',
            threadContext: right(19, 1),
            comments: [
                comment(1, DANA, 'Should `remove` also clear the discount?', 1),
                comment(2, BOT, 'Yes: a line can carry a discount.', 4, 1),
                comment(3, DANA, 'Agreed, adding it.', 9, 2),
                { ...comment(4, BOT, '', 10, 2), isDeleted: true },
                comment(5, DANA, 'Added.', 11, 4),
            ],
        },
        {
            id: 12,
            status: 'pending',
            threadContext: right(15, 14, 16, PRICE + 'line.product.price'.length + 1),
            comments: [
                comment(1, BOT, 'Floating-point money.\n\n```suggestion\n    readonly totalCents = computed(() =>\n        this.lines().reduce((sum, line) => sum + line.product.priceCents\n```', 2),
                { ...comment(2, BOT, '', 4, 1), isDeleted: true },
                comment(3, DANA, GITLAB_FORM, 5, 2),
            ],
        },
        {
            id: 13,
            status: 2,
            threadContext: { filePath: '/src/app/cart.service.ts', leftFileStart: { line: 6, offset: 1 }, leftFileEnd: { line: 6, offset: OLD_CART_LINES[5].length + 1 } },
            comments: [comment(1, DANA, '`qty` is unclear.', 3)],
        },
        {
            id: 14,
            status: 'wontFix',
            threadContext: right(20, 1, 20, 1),
            comments: [
                comment(1, BOT, 'Unused `label`.', 6),
                { ...comment(2, DANA, 'Policy changed by Dana', 7), commentType: 'system' },
                { ...comment(3, DANA, '', 8, 98), isDeleted: true },
                comment(4, BOT, 'Noted.', 9, 2),
            ],
        },
        { id: 15, status: 'active', threadContext: right(13, 80, 14, 1), comments: [comment(1, DANA, 'Count lines or items?', 6)] },
        { id: 16, status: 'active', threadContext: right(400, 1), comments: [comment(1, BOT, 'Past the end of the file.', 8)] },
        { id: 17, status: 'active', threadContext: right(11, 1), comments: [comment(1, DANA, 'Signals here are fine.', 8), comment(2, BOT, 'Answering a deleted comment.', 9, 99)] },
        { id: 18, status: 'active', threadContext: null, comments: [comment(1, DANA, 'Looks good overall.', 10)] },
        { id: 19, status: 'active', threadContext: { ...right(1, 1), filePath: '/src/app/other.ts' }, comments: [comment(1, DANA, 'Another file.', 10)] },
        // Offset 1 at both ends over several lines, the last one empty: lines 1..3 whole.
        { id: 23, status: 'active', threadContext: right(1, 1, 3, 1), comments: [comment(1, DANA, 'Group the imports.', 10)] },
        { id: 20, isDeleted: true, status: 'active', threadContext: right(1, 1), comments: [comment(1, DANA, 'Deleted thread.', 10)] },
        ...([
            { id: 21, status: 'active', threadContext: right(2, 1) },
            { id: 22, status: 'active', threadContext: right(2, 1), comments: [{ id: 1, content: 'No author.', publishedDate: reviewTime(11) }] },
        ] as unknown as AzureDevOpsThread[]),
    ] satisfies AzureDevOpsThread[],
};

const read = () => FORMAT.read(REVIEW, CART_CTX);
const thread = (id: string): DiffThread | undefined => read().threads.find((found) => found.id === id);

describe('azureDevOpsFormat', () => {
    it('passes the format contract on a real review', () => {
        expect(checkReviewFormat(FORMAT, [{ name: 'cart review', data: REVIEW, ctx: CART_CTX, threads: 7, skipped: 5 }])).toEqual([]);
        expect(FORMAT.read(null as never, CART_CTX)).toEqual({ threads: [], skipped: [{ item: null, reason: 'not an Azure DevOps threads list' }] });
        expect(FORMAT.read({ ...REVIEW, value: [...REVIEW.value, null] } as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a thread' });
        const [first, ...rest] = REVIEW.value;
        const withText = { ...REVIEW, value: [{ ...first, comments: ['text', ...first.comments] }, ...rest] };
        expect(FORMAT.read(withText as never, CART_CTX).skipped).toContainEqual({ item: 'text', reason: 'not a comment' });
    });

    it('reads a conversation in reply order, naming the comment answered unless it is the first', () => {
        expect(thread('11')).toMatchObject({ anchor: { side: 'new', startLine: 19, endLine: 19, text: CART_LINES[18] }, state: 'open' });
        expect(thread('11')?.messages.map((message) => [message.id, message.replyTo, message.author.kind])).toEqual([
            ['1', undefined, 'person'],
            // Azure's reply box names the first comment, whoever the reply is for.
            ['2', undefined, 'agent'],
            ['3', '2', 'person'],
            // It answers a deleted comment, which answered comment 2.
            ['5', '2', 'person'],
        ]);
        expect(thread('12')?.messages.map((message) => [message.id, message.replyTo])).toEqual([
            ['1', undefined],
            ['3', undefined],
        ]);
    });

    it('reads 1-based offsets as columns, the end after the last character', () => {
        expect(thread('12')?.anchor).toEqual({
            side: 'new',
            startLine: 15,
            endLine: 16,
            startColumn: 13,
            endColumn: PRICE + 'line.product.price'.length,
            text: CART_LINES.slice(14, 16).join('\n'),
        });
        expect(thread('12')?.messages[0]).toMatchObject({
            author: buildAuthor({ id: BOT.id, name: 'Review bot', agent: { product: 'Claude Code', model: 'Opus 5.5' } }),
            body: 'Floating-point money.',
            suggestion: { state: 'open', text: '    readonly totalCents = computed(() =>\n        this.lines().reduce((sum, line) => sum + line.product.priceCents' },
        });
        // Azure has no `suggestion:-N+M` form: GitLab's block is text, never a patch of other lines.
        expect(thread('12')?.messages[1]).toMatchObject({ body: GITLAB_FORM });
        expect(thread('12')?.messages[1].suggestion).toBeUndefined();
    });

    it('reads the old side, resolved statuses, a tool-posted whole line and moved offsets', () => {
        expect(thread('13')).toMatchObject({ anchor: { side: 'old', startLine: 6, text: '    qty: number;' }, state: 'resolved' });
        expect(thread('13')?.anchor.startColumn).toBeUndefined();
        expect(thread('14')?.state).toBe('resolved');
        expect(thread('14')?.anchor).toEqual({ side: 'new', startLine: 20, endLine: 20, text: CART_LINES[19] });
        expect(thread('14')?.messages.map((message) => [message.body, message.replyTo])).toEqual([
            ['Unused `label`.', undefined],
            ['Noted.', undefined],
        ]);
        expect(thread('23')?.anchor).toEqual({ side: 'new', startLine: 1, endLine: 3, text: CART_LINES.slice(0, 3).join('\n') });
        expect(thread('15')).toMatchObject({ anchor: { startLine: 13, endLine: 13, text: CART_LINES[12] }, outdated: true, state: 'open' });
        expect(read().skipped.map((skip) => skip.reason)).toEqual([
            'lines 400..400 are not in src/app/cart.service.ts',
            'reply to unknown comment 99',
            'thread has no comment',
            'comment has no author',
            'thread has no comment',
        ]);
    });

    it('writes threads as Azure DevOps holds them, and lists what it cannot', () => {
        const selection: DiffThread = {
            id: 't-total',
            anchor: { side: 'new', startLine: 16, endLine: 16, startColumn: 8, endColumn: CART_LINES[15].length, text: CART_LINES[15] },
            severity: 'warning',
            state: 'resolved',
            outdated: true,
            messages: [
                { id: 'm1', author: buildAuthor({ id: 'gemini', name: 'Gemini', agent: { product: 'Gemini Carbon' } }), body: 'Use cents. @dana?', createdAt: reviewTime(1), mentions: ['dana'], suggestion: { text: 'x', state: 'declined' } },
                // In reply to nobody named: written as Azure's reply box does. Reads back as a short body and an open suggestion: the body is not kept.
                { id: 'm2', author: buildAuthor({ id: DANA.id, name: 'Dana Levi' }), body: 'Done:\n\n```suggestion\nx\n```', createdAt: reviewTime(2) },
            ],
        };
        // A thread keeping Azure's id 1: the others are numbered after it, not over it, a repeated id too.
        const kept: DiffThread = {
            id: '1',
            anchor: { side: 'new', startLine: 3, endLine: 3, text: CART_LINES[2] },
            state: 'open',
            messages: [{ id: '1', author: buildAuthor({ id: DANA.id, name: 'Dana Levi' }), body: 'Kept.', createdAt: reviewTime(3) }],
        };
        // Azure holds no code: without both texts nothing could be read back to measure the drops.
        expect(() => FORMAT.write?.([selection], { path: CART_CTX.path, newText: CART_CTX.newText })).toThrow(RangeError);
        const { data, dropped } = FORMAT.write?.([selection, kept, { ...kept, id: '1' }], CART_CTX) ?? { data: [], dropped: [] };
        expect(data).toEqual({
            count: 3,
            value: [
                {
                    id: 2,
                    status: 'fixed',
                    threadContext: { filePath: '/src/app/cart.service.ts', rightFileStart: { line: 16, offset: 9 }, rightFileEnd: { line: 16, offset: CART_LINES[15].length + 1 } },
                    comments: [
                        { id: 1, parentCommentId: 0, author: { id: 'gemini', displayName: 'Gemini' }, content: 'Use cents. @dana?', publishedDate: reviewTime(1), commentType: 'text' },
                        { id: 2, parentCommentId: 1, author: { id: DANA.id, displayName: 'Dana Levi' }, content: 'Done:\n\n```suggestion\nx\n```', publishedDate: reviewTime(2), commentType: 'text' },
                    ],
                },
                expect.objectContaining({ id: 1 }),
                expect.objectContaining({ id: 3 }),
            ],
        });
        // Numbers past 2^53 round to each other: such ids are numbered anew, never merged.
        const huge: DiffThread = { ...kept, messages: ['9007199254740992', '9007199254740993'].map((id) => ({ ...kept.messages[0], id })) };
        expect(FORMAT.write?.([huge], CART_CTX).data).toMatchObject({ value: [{ comments: [{ id: 1 }, { id: 2 }] }] });
        expect(dropped.map((drop) => drop.field)).toEqual(['id', 'severity', 'outdated', 'messages.id', 'messages.author', 'messages.body', 'messages.mentions', 'messages.suggestion', 'id']);
        // Azure keeps a selection but applies a suggestion to whole lines: a selection's suggestion is
        // written as its whole lines, and the thread on them.
        const rename: DiffThread = {
            ...kept,
            anchor: { side: 'new', startLine: 2, endLine: 2, startColumn: 14, endColumn: 21, text: CART_LINES[1] },
            messages: [{ ...kept.messages[0], body: 'Both:', suggestion: { text: 'Price, Product', state: 'open' } }],
        };
        expect(FORMAT.write?.([rename], CART_CTX).data).toMatchObject({
            value: [{
                threadContext: { rightFileStart: { line: 2, offset: 1 }, rightFileEnd: { line: 2, offset: CART_LINES[1].length + 1 } },
                comments: [{ content: "Both:\n\n```suggestion\nimport type { Price, Product } from './product';\n```" }],
            }],
        });
        // A body that only gains a suggestion on the way back loses that suggestion's absence.
        const gains: DiffThread = { ...kept, messages: [{ ...kept.messages[0], body: 'See:\n\n```suggestion\nx\n```' }] };
        expect(FORMAT.write?.([gains], CART_CTX).dropped.map((drop) => drop.field)).toEqual(['messages.body', 'messages.suggestion']);
        // A body cut off inside a code fence keeps its suggestion: the fence is closed first.
        const cut: DiffThread = { ...kept, messages: [{ ...kept.messages[0], body: 'See:\n```ts\nfoo()', suggestion: { text: 'x', state: 'open' } }] };
        expect(FORMAT.write?.([cut], CART_CTX).dropped.map((drop) => drop.field)).toEqual(['messages.body']);
        // Azure keeps no anchored code: a thread written against older code reads back with today's
        // text, and one past the end of the file does not read back at all.
        const stale: DiffThread = { ...kept, anchor: { side: 'new', startLine: 3, endLine: 3, text: 'const total = a + b;' } };
        expect(FORMAT.write?.([stale], CART_CTX).dropped.map((drop) => drop.field)).toContain('anchor.text');
        const gone: DiffThread = { ...kept, anchor: { side: 'new', startLine: 120, endLine: 120, text: 'return total;' } };
        expect(FORMAT.write?.([gone], CART_CTX).dropped.map((drop) => drop.field)).toEqual([...DIFF_REVIEW_FIELDS]);
        // Anchors Azure's offsets read back differently: a point at column 0 (offset 1 at both ends is
        // whole lines), and a selection ending at the start of a later line (it ends on the line before).
        const point: DiffThread = { ...kept, anchor: { side: 'new', startLine: 16, endLine: 16, startColumn: 0, endColumn: 0, text: CART_LINES[15] } };
        const toLineStart: DiffThread = { ...kept, anchor: { side: 'new', startLine: 15, endLine: 16, startColumn: 4, endColumn: 0, text: CART_LINES.slice(14, 16).join('\n') } };
        expect(FORMAT.write?.([point], CART_CTX).dropped.map((drop) => drop.field)).toEqual(['anchor.columns']);
        expect(FORMAT.write?.([toLineStart], CART_CTX).dropped.map((drop) => drop.field)).toEqual(['anchor.lines', 'anchor.columns', 'anchor.text']);
        // Without a start column it is written from offset 1: whole lines, its lines and text kept.
        const fromLineStart: DiffThread = { ...toLineStart, anchor: { side: 'new', startLine: 15, endLine: 16, endColumn: 0, text: CART_LINES.slice(14, 16).join('\n') } };
        expect(FORMAT.write?.([fromLineStart], CART_CTX).dropped.map((drop) => drop.field)).toEqual(['anchor.columns']);
    });
});
