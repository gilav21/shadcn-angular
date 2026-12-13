import { describe, expect, it } from 'vitest';
import { textPatch } from './diff-viewer.copy';

/** A service gaining a line in one method and changing another; the new file lost its final newline. */
const CART_OLD = `import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class CartService {
    private readonly items: CartItem[] = [];

    add(item: CartItem): void {
        this.items.push(item);
    }

    remove(id: string): void {
        const index = this.items.findIndex((item) => item.id === id);
        if (index >= 0) this.items.splice(index, 1);
    }

    total(): number {
        return this.items.reduce((sum, item) => sum + item.price, 0);
    }
}
`;
const CART_NEW = CART_OLD.replace('item.price, 0', 'item.price * item.quantity, 0')
    .replace('this.items.push(item);\n', 'this.items.push(item);\n        this.changed.next(this.items);\n')
    .trimEnd();

/** `git diff --no-index` of the two files, without the optional section names after `@@`. */
const CART_PATCH = [
    '--- a/cart.service.ts',
    '+++ b/cart.service.ts',
    '@@ -6,6 +6,7 @@',
    ' ',
    '     add(item: CartItem): void {',
    '         this.items.push(item);',
    '+        this.changed.next(this.items);',
    '     }',
    ' ',
    '     remove(id: string): void {',
    '@@ -14,6 +15,6 @@',
    '     }',
    ' ',
    '     total(): number {',
    '-        return this.items.reduce((sum, item) => sum + item.price, 0);',
    '+        return this.items.reduce((sum, item) => sum + item.price * item.quantity, 0);',
    '     }',
    '-}',
    '+}',
    String.raw`\ No newline at end of file`,
    '',
].join('\n');

const patchOf = (oldText: string, newText: string, oldName = 'a/cart.service.ts', newName = 'b/cart.service.ts') =>
    textPatch(oldText, newText, { oldName, newName, context: 3 });

describe('textPatch / formatPatch', () => {
    /** T-F6, Copy as patch: the text git prints, hunk by hunk, including the final-newline note. */
    it('writes what git diff writes: separate hunks, removed before added, and the missing final newline', () => {
        expect(patchOf(CART_OLD, CART_NEW)).toBe(CART_PATCH);
    });

    it('writes a new file from line 0, a one-line count without ",1", and nothing for identical texts', () => {
        expect(patchOf('', 'a\nb\n', '/dev/null', 'b/notes.txt')).toBe('--- /dev/null\n+++ b/notes.txt\n@@ -0,0 +1,2 @@\n+a\n+b\n');
        expect(patchOf('v1\n', 'v2\n', 'a/VERSION', 'b/VERSION')).toBe('--- a/VERSION\n+++ b/VERSION\n@@ -1 +1 @@\n-v1\n+v2\n');
        expect(patchOf(CART_OLD, CART_OLD)).toBe('');
    });

    it('writes a hunk for a text that differs only in its final line break, as git does', () => {
        expect(patchOf('a\nb\n', 'a\nb', 'a/x', 'b/x')).toBe(
            ['--- a/x', '+++ b/x', '@@ -1,2 +1,2 @@', ' a', '-b', '+b', String.raw`\ No newline at end of file`, ''].join('\n'),
        );
    });
});
