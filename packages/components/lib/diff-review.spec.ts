import { describe, expect, it } from 'vitest';
import {
    anchorThread,
    anchorThreads,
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
    const crlf = inserted.join('\r\n') + '\r\n';

    it.each([
        { name: 'unchanged text keeps the thread', current: text(CART), thread: TOTAL, start: 15, outdated: undefined },
        { name: 'lines inserted above move it', current: text(inserted), thread: TOTAL, start: 17, outdated: undefined },
        { name: 'CRLF text numbers lines the same', current: crlf, thread: TOTAL, start: 17, outdated: undefined },
        { name: 'an anchor starting on a common line moves', current: text(inserted), thread: BRACE, start: 23, outdated: undefined },
        { name: 'a moved block is followed', current: text(moved), thread: TOTAL, start: 19, outdated: undefined },
        { name: 'edited text marks it outdated', current: text(edited), thread: TOTAL, start: 15, outdated: true },
        { name: 'two exact copies are not guessed', current: text(duplicated), thread: TOTAL, start: 15, outdated: true },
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
