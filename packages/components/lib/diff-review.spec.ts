import { describe, expect, it } from 'vitest';
import {
    activeSuggestion,
    anchorThread,
    anchorThreads,
    applySuggestion,
    threadAgents,
    type DiffAnchor,
    type DiffAuthor,
    type DiffMessage,
    type DiffThread,
} from './diff-review';

/** A real-shaped Angular service, the file the review is about. */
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
    '    add(product: Product): void {',
    '        this.lines.update((lines) => [...lines, { product, quantity: 1 }]);',
    '    }',
    '',
    '    remove(sku: string): void {',
    '        this.lines.update((lines) => lines.filter((line) => line.product.sku !== sku));',
    '    }',
    '}',
];

const text = (lines: readonly string[]): string => lines.join('\n') + '\n';

const DANA: DiffAuthor = { id: 'u-dana', name: 'Dana Levi', kind: 'person', avatarUrl: 'https://example.com/dana.png' };
const BOT: DiffAuthor = {
    id: 'a-claude',
    name: 'Review bot',
    kind: 'agent',
    agent: { product: 'Claude Code', model: 'Opus 5.5' },
};
const GEMINI: DiffAuthor = { id: 'a-gemini', name: 'Gemini', kind: 'agent', agent: { product: 'Gemini Carbon' } };

let minute = 10;
function message(id: string, author: DiffAuthor, body: string, extra: Partial<DiffMessage> = {}): DiffMessage {
    minute++;
    return { id, author, body, createdAt: `2026-12-11T10:${minute}:00Z`, ...extra };
}

/** A thread on `CART` lines `start..end` of the new side, its text taken from the file. */
function threadOn(start: number, end: number, extra: Partial<DiffThread> = {}, anchor: Partial<DiffAnchor> = {}): DiffThread {
    return {
        id: `t-${start}`,
        anchor: { side: 'new', startLine: start, endLine: end, text: CART.slice(start - 1, end).join('\n'), ...anchor },
        state: 'open',
        severity: 'warning',
        messages: [message('m1', BOT, 'Floating-point money: use integer cents.')],
        ...extra,
    };
}

/** Lines 15-17: the `total` computed, three lines with a column selection inside. */
const TOTAL = threadOn(15, 17, {}, { startColumn: 21, endColumn: 6 });
/** Lines 21-23: from the closing brace of `add` (a line that occurs often) to the `remove` signature. */
const BRACE = threadOn(21, 23, { id: 't-brace', severity: 'info' });
/** Line 23: the `remove` signature, a line that occurs once. */
const REMOVE = threadOn(23, 23, { state: 'resolved' });

describe('anchorThread', () => {
    const inserted = [...CART.slice(0, 2), "import { Logger } from './logger';", '', ...CART.slice(2)];
    const moved = [...CART.slice(0, 14), ...CART.slice(18, 22), ...CART.slice(14, 18), ...CART.slice(22)];
    const edited = CART.map((line, i) => (i === 15 ? line.replace('price', 'priceCents') : line));
    const duplicated = [...inserted, '', 'export class WishlistService {', ...CART.slice(10, 17), '}'];
    const bomCrlf = '\uFEFF' + inserted.join('\r\n') + '\r\n';

    it.each([
        { name: 'unchanged text keeps the thread', current: text(CART), thread: TOTAL, start: 15, outdated: undefined },
        { name: 'lines inserted above move it', current: text(inserted), thread: TOTAL, start: 17, outdated: undefined },
        { name: 'CRLF and a byte-order mark read as plain lines', current: bomCrlf, thread: threadOn(1, 2), start: 1, outdated: undefined },
        { name: 'an anchor starting on a common line moves', current: text(inserted), thread: BRACE, start: 23, outdated: undefined },
        { name: 'a moved block is followed', current: text(moved), thread: TOTAL, start: 19, outdated: undefined },
        { name: 'edited text marks it outdated', current: text(edited), thread: TOTAL, start: 15, outdated: true },
        { name: 'two exact copies are not guessed', current: text(duplicated), thread: TOTAL, start: 15, outdated: true },
        { name: 'a range longer than its text is outdated', current: text(CART), thread: threadOn(15, 17, {}, { text: CART.slice(14, 16).join('\n') }), start: 15, outdated: true },
        { name: 'deleted text marks it outdated', current: text(CART.slice(0, 22)), thread: REMOVE, start: 23, outdated: true },
    ])('$name', ({ current, thread, start, outdated }) => {
        const result = anchorThread(thread, current);
        const length = thread.anchor.endLine - thread.anchor.startLine;
        expect(result.anchor).toEqual({ ...thread.anchor, startLine: start, endLine: start + length });
        expect(result.outdated).toBe(outdated);
        expect(result.state).toBe(thread.state);
        expect(result.messages).toBe(thread.messages);
        if (start === thread.anchor.startLine && !outdated) expect(result).toBe(thread);
    });

    /** Given the text before (Accept's patch), a thread follows its own lines through the change, never their text. */
    it('follows its own lines through the change, never a copy that was already elsewhere', () => {
        // Two services compute the same total: one thread on the cart's (lines 17-19), one on the wishlist's.
        const wishlistStart = duplicated.lastIndexOf(CART[14]) + 1;
        const onCart = { ...TOTAL, anchor: { ...TOTAL.anchor, startLine: 17, endLine: 19 } };
        const onWishlist = { ...TOTAL, id: 't-wishlist', anchor: { ...TOTAL.anchor, startLine: wishlistStart, endLine: wishlistStart + 2 } };
        // The cart's suggestion is accepted: its sum, in integer cents, now takes two lines; the first and last stay.
        const patched = [
            ...duplicated.slice(0, 17),
            '        this.lines().reduce(',
            '            (sum, line) => sum + line.product.priceCents * line.quantity, 0),',
            ...duplicated.slice(18),
        ];
        const [cart, wishlist] = anchorThreads([onCart, onWishlist], { newText: text(patched) }, { newText: text(duplicated) });
        expect(cart).toEqual({ ...onCart, outdated: true });
        expect(wishlist).toEqual({ ...onWishlist, anchor: { ...onWishlist.anchor, startLine: wishlistStart + 1, endLine: wishlistStart + 3 } });
        // A block the change moved is written anew where it went, and followed there.
        expect(anchorThread(TOTAL, text(moved), text(CART)).anchor.startLine).toBe(19);
        // A thread the text before does not hold where it points is anchored by its text alone.
        expect(anchorThread(TOTAL, text(inserted), text(inserted)).anchor.startLine).toBe(17);
        // A reformat too large for the diff to finish says nothing of where lines went: the text decides.
        const table = Array.from({ length: 3000 }, (...[, i]) => (i % 10 === 9 ? '}' : `    rate${i}: ${i},`));
        const reformatted = table.map((line, i) => (i % 2 === 0 && line !== '}' ? line.replace(': ', ' = ') : line));
        const onBrace = threadOn(1500, 1500, { id: 't-brace-1500' }, { text: '}' });
        expect(anchorThread(onBrace, text(reformatted), text(table))).toBe(onBrace);
    });

    it('keeps an outdated thread where it was written, even when its text reappears elsewhere', () => {
        const stale = { ...REMOVE, outdated: true, anchor: { ...REMOVE.anchor, startLine: 3, endLine: 3 } };
        expect(anchorThread(stale, text(CART))).toBe(stale);
    });
});

describe('anchorThreads', () => {
    it('anchors each side against its own text and leaves a side without text untouched', () => {
        const oldSide = threadOn(13, 13, { id: 'old' }, { side: 'old' });
        const shifted = text(['// cart', ...CART]);
        const [onNew, onOld] = anchorThreads([TOTAL, oldSide], { newText: shifted });
        expect(onNew.anchor.startLine).toBe(16);
        expect(onOld).toBe(oldSide);

        const both = anchorThreads([TOTAL, oldSide], { oldText: shifted, newText: text(CART) });
        expect(both.map((t) => t.anchor.startLine)).toEqual([15, 14]);
    });
});

describe('applySuggestion', () => {
    const withSuggestion = (thread: DiffThread, suggestion: string): DiffThread => ({
        ...thread,
        messages: [...thread.messages, message('s1', BOT, 'Suggested change:', { suggestion: { text: suggestion, state: 'open' } })],
    });
    const centsTotal = [
        '    readonly total = computed(() =>',
        '        this.lines().reduce((sum, { product, quantity }) => sum + product.priceCents * quantity, 0),',
        '    );',
    ];
    const LAST = threadOn(26, 26, { id: 't-last' });
    const BOM = '\uFEFF';
    const LOGGER = "import { Logger } from './logger';";

    it.each([
        {
            name: 'LF: lines replaced by more lines',
            text: text(CART),
            thread: withSuggestion(threadOn(16, 16), centsTotal[1] + '\n    // integer cents\n'),
            expected: text([...CART.slice(0, 15), centsTotal[1], '    // integer cents', ...CART.slice(16)]),
        },
        {
            name: 'CRLF and a byte-order mark kept, the suggestion written with CRLF',
            text: BOM + CART.join('\r\n') + '\r\n',
            thread: withSuggestion(threadOn(1, 1), [CART[0], LOGGER].join('\n')),
            expected: BOM + [CART[0], LOGGER, ...CART.slice(1)].join('\r\n') + '\r\n',
        },
        {
            name: 'a file without a final newline stays without one',
            text: CART.join('\n'),
            thread: withSuggestion(LAST, '} // CartService'),
            expected: [...CART.slice(0, 25), '} // CartService'].join('\n'),
        },
        {
            name: 'an empty suggestion deletes the lines with their break',
            text: text(CART),
            thread: withSuggestion(threadOn(12, 13), ''),
            expected: text([...CART.slice(0, 11), ...CART.slice(13)]),
        },
        {
            name: 'deleting the last line of a file without a final newline takes the break before it',
            text: CART.join('\n'),
            thread: withSuggestion(LAST, ''),
            expected: CART.slice(0, 25).join('\n'),
        },
        {
            name: 'a column range replaces only the selected text',
            text: text(CART),
            thread: withSuggestion(threadOn(16, 16, {}, { startColumn: 49, endColumn: 83 }), 'line.product.priceCents * line.quantity'),
            expected: text(CART.map((line, i) => (i === 15 ? line.replace('price', 'priceCents') : line))),
        },
        {
            name: 'a column range across lines keeps the text around it',
            text: text(CART),
            thread: withSuggestion(threadOn(23, 24, {}, { startColumn: 4, endColumn: 87 }), 'delete(sku: string): void {\n        this.drop(sku);'),
            expected: text([...CART.slice(0, 22), '    delete(sku: string): void {', '        this.drop(sku);', ...CART.slice(24)]),
        },
    ])('$name', ({ text: before, thread, expected }) => {
        expect(applySuggestion(before, thread)).toBe(expected);
    });

    it('applies only the newest delivered suggestion, and nothing once it is settled', () => {
        const first = message('s1', BOT, 'Use cents.', { suggestion: { text: '    // v1', state: 'open' } });
        const revised = message('s2', BOT, 'Revised.', { suggestion: { text: '    // v2', state: 'open' } });
        const streaming = message('s3', BOT, 'Revising ag', { status: 'streaming', suggestion: { text: '    // v', state: 'open' } });
        const thread = threadOn(12, 12, { messages: [first, message('r1', DANA, 'Why?'), revised, streaming] });
        expect(applySuggestion(text(CART), thread)?.split('\n')[11]).toBe('    // v2');
        expect(activeSuggestion(thread)).toBe(revised);

        const declined = { ...thread, messages: [first, { ...revised, suggestion: { text: '    // v2', state: 'declined' as const } }] };
        expect(applySuggestion(text(CART), declined)).toBeUndefined();
    });

    it('refuses when the anchor no longer holds', () => {
        const thread = withSuggestion(TOTAL, centsTotal.join('\n'));
        const edited = text(CART.map((line, i) => (i === 15 ? line.replace('price', 'cost') : line)));
        expect(applySuggestion(edited, thread)).toBeUndefined();
        expect(applySuggestion(text(['// cart', ...CART]), thread)).toBeUndefined();
        expect(applySuggestion(text(CART), { ...thread, outdated: true })).toBeUndefined();
        expect(applySuggestion(text(CART), { ...thread, anchor: { ...thread.anchor, side: 'old' } })).toBeUndefined();
        const pastLine = withSuggestion(threadOn(13, 13, {}, { startColumn: 4, endColumn: 99 }), 'x');
        expect(applySuggestion(text(CART), pastLine)).toBeUndefined();
        for (const [startColumn, endColumn] of [[Number.NaN, 10], [-3, 10], [4, 10.5]]) {
            expect(applySuggestion(text(CART), withSuggestion(threadOn(13, 13, {}, { startColumn, endColumn }), 'x'))).toBeUndefined();
        }
        const fromTheEnd = withSuggestion(threadOn(1, 2, {}, { startLine: -2, endLine: -1, text: CART.slice(23, 25).join('\n') }), '');
        expect(applySuggestion(text(CART), fromTheEnd)).toBeUndefined();
        const pastEnd = withSuggestion(threadOn(27, 27, {}, { text: '' }), '// end');
        expect(applySuggestion(text(CART), pastEnd)).toBeUndefined();
    });
});

describe('threadAgents', () => {
    it('lists each agent once, in the order it joined by writing or by being mentioned', () => {
        const thread = threadOn(23, 23, {
            messages: [
                message('m1', DANA, 'Should this also clear the discount?'),
                message('m2', BOT, 'Yes, if the line carried one.', { replyTo: 'm1' }),
                message('m3', DANA, '@Gemini do you agree? cc @Dana', { mentions: ['a-gemini', 'u-dana', 'a-gone'] }),
                message('m4', BOT, 'Pushed a fix.'),
            ],
        });
        expect(threadAgents(thread, [GEMINI, DANA, BOT])).toEqual([BOT, GEMINI]);
        expect(threadAgents(thread)).toEqual([BOT]);
    });
});
