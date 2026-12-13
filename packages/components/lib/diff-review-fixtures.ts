/**
 * Test fixtures for the review-format converters: one real-shaped file,
 * `cart.service.ts`, before and after a change, that every converter's spec
 * reviews. Line 20 holds a euro sign and an emoji, so column units (UTF-16,
 * code points, UTF-8 bytes) differ on it.
 */

import type { DiffReviewContext } from './diff-review-format';

export const CART_LINES: readonly string[] = [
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
    "        const label = '€ 🛒 ' + sku;",
    '        this.lines.update((lines) => lines.filter((line) => line.product.sku !== sku));',
    '    }',
    '}',
];

/** The same file before the change: `quantity` was `qty`. */
export const OLD_CART_LINES: readonly string[] = CART_LINES.map((line) => line.replace('quantity: number', 'qty: number'));

export const CART_CTX: DiffReviewContext = {
    path: 'src/app/cart.service.ts',
    oldText: OLD_CART_LINES.join('\n') + '\n',
    newText: CART_LINES.join('\n') + '\n',
};

/** A message time, minutes after 10:00 on the review day. */
export const reviewTime = (minute: number): string => `2026-12-11T10:${String(minute).padStart(2, '0')}:00Z`;
