/**
 * Test fixtures shared by the host converters' specs: the `cart.service.ts`
 * change every review in them is about, and threads written in the viewer,
 * the input each host's `write` is checked on.
 */

import type { DiffAuthor, DiffThread } from './diff-review';
import type { DiffReviewContext, DiffReviewDrop } from './diff-review-format';

export const CART = [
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

/** The file before the change: `quantity` was `qty`. */
export const OLD_CART = CART.map((line) => line.replace('quantity: number', 'qty: number'));

export const CART_PATH = 'src/app/cart.service.ts';

export const CART_CTX: DiffReviewContext = {
    path: CART_PATH,
    oldText: OLD_CART.join('\n') + '\n',
    newText: CART.join('\n') + '\n',
};

/** A time on the review's morning, minute by minute. */
export const at = (minute: number): string => `2026-12-11T10:${String(minute).padStart(2, '0')}:00Z`;

/** The agent's suggestion for lines 15..16: integer cents instead of floating-point money. */
export const CENTS = [
    '    readonly totalCents = computed(() =>',
    '        this.lines().reduce((sum, line) => sum + line.product.priceCents * line.quantity, 0),',
].join('\n');

export const DANA: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person' };
export const BOT: DiffAuthor = { id: 'review-bot', name: 'Review bot', kind: 'agent', agent: { product: 'Claude Code', model: 'Opus 5.5' } };

/** Where the viewer's selection on lines 15..16 starts: after `    readonly `, through the end of line 16. */
const SELECTION_START = 13;

/**
 * Threads as the viewer writes them, with everything a host may not hold: a
 * column selection, severities, an agent with its model, a reply to a reply,
 * a declined suggestion, a mention the body does not spell, a resolved thread
 * on the old side and an outdated one.
 */
export const VIEWER_THREADS: readonly DiffThread[] = [
    {
        id: 't-total',
        anchor: { side: 'new', startLine: 15, endLine: 16, startColumn: SELECTION_START, endColumn: CART[15].length, text: CART.slice(14, 16).join('\n') },
        severity: 'warning',
        state: 'open',
        messages: [
            {
                id: 'm-1',
                author: BOT,
                body: 'Floating-point money. @dana, integer cents?',
                createdAt: at(1),
                mentions: ['dana'],
                // A suggestion on a selection replaces only the selection; hosts get the whole lines, CENTS.
                suggestion: { text: CENTS.slice(SELECTION_START), state: 'open' },
            },
            { id: 'm-2', author: DANA, body: 'Agreed, but keep `total` for the template.', createdAt: at(2), replyTo: 'm-1' },
            {
                id: 'm-3',
                author: BOT,
                body: 'Then only the reducer changes.',
                createdAt: at(3),
                replyTo: 'm-2',
                suggestion: { text: CART[14].slice(SELECTION_START) + '\n        sumCents(this.lines()),', state: 'declined' },
            },
        ],
    },
    {
        id: 't-qty',
        anchor: { side: 'old', startLine: 6, endLine: 6, text: OLD_CART[5] },
        state: 'resolved',
        messages: [{ id: 'm-4', author: DANA, body: '`qty` was unclear; thanks for renaming it.', createdAt: at(4), mentions: ['review-bot'] }],
    },
    {
        id: 't-count',
        anchor: { side: 'new', startLine: 13, endLine: 13, text: '    readonly size = computed(() => this.lines().length);' },
        severity: 'error',
        state: 'open',
        outdated: true,
        messages: [{ id: 'm-5', author: BOT, body: 'Count lines or items?', createdAt: at(5) }],
    },
];

/** A write's `dropped`, as each thread's list of fields. */
export function byThread(dropped: readonly DiffReviewDrop[]): Record<string, string[]> {
    const fields: Record<string, string[]> = {};
    for (const { threadId, field } of dropped) {
        fields[threadId] = [...(fields[threadId] ?? []), field];
    }
    return fields;
}
