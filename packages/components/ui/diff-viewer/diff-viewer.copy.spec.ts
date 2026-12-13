import { describe, expect, it } from 'vitest';
import { computeHunks, computeTextDiff } from '../../lib/text-diff';
import { formatPatch, textPatch } from './diff-viewer.copy';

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

    /** Line breaks and a byte-order mark are bytes of the file: a patch that drops them does not apply. */
    it('keeps each line break and a byte-order mark, so line-ending and final-newline changes are changes', () => {
        const patch = (...lines: string[]) => ['--- a/x', '+++ b/x', ...lines, ''].join('\n');
        expect(patchOf('a\nb\n', 'a\nb', 'a/x', 'b/x')).toBe(
            patch('@@ -1,2 +1,2 @@', ' a', '-b', '+b', String.raw`\ No newline at end of file`),
        );
        // A Windows file with a real edit: context and changed lines keep their CR.
        expect(patchOf('a\r\nb\r\nc\r\n', 'a\r\nB\r\nc\r\n', 'a/x', 'b/x')).toBe(patch('@@ -1,3 +1,3 @@', ' a\r', '-b\r', '+B\r', ' c\r'));
        // Converted to LF and nothing else: every line changes, as git shows it.
        expect(patchOf('a\r\nb\r\n', 'a\nb\n', 'a/x', 'b/x')).toBe(patch('@@ -1,2 +1,2 @@', '-a\r', '-b\r', '+a', '+b'));
        const bom = String.fromCodePoint(0xfeff);
        expect(patchOf('x\n', `${bom}x\n`, 'a/x', 'b/x')).toBe(patch('@@ -1 +1 @@', '-x', `+${bom}x`));
        // A noncharacter of the text's own is written as it is, not read as a mark.
        const nonchar = String.fromCodePoint(0xfdd0);
        expect(patchOf(`a${nonchar}\n`, 'b\n', 'a/x', 'b/x')).toBe(patch('@@ -1 +1 @@', `-a${nonchar}`, '+b'));
        // With no context, the unchanged last line whose break comes or goes is still written (git diff -U0).
        const noContext = (oldText: string, newText: string) => textPatch(oldText, newText, { oldName: 'a/x', newName: 'b/x', context: 0 });
        const note = String.raw`\ No newline at end of file`;
        expect(noContext('x\ny', 'x\ny\nz')).toBe(patch('@@ -2 +2,2 @@', '-y', note, '+y', '+z', note));
        expect(noContext('x\ny\nz', 'x\ny')).toBe(patch('@@ -2,2 +2 @@', '-y', '-z', note, '+y', note));
    });

    /** A server may send a precomputed diff with its own `collapsed` placeholders: they hold no lines to write. */
    it('cuts a hunk around a collapsed placeholder and counts each part from the rows it writes', () => {
        const lines = Array.from({ length: 20 }, (...[, i]) => `line ${i + 1}`);
        const edited = lines.map((line, i) => (i === 2 || i === 15 ? `${line} edited` : line));
        const full = computeTextDiff(lines.join('\n'), edited.join('\n')).rows;
        const rows = [...full.slice(0, 6), { kind: 'collapsed' as const, oldNo: 7, newNo: 7, count: 6 }, ...full.slice(12)];
        expect(formatPatch(rows, computeHunks(rows, 10), { oldName: 'a/x', newName: 'b/x' })).toBe(
            [
                '--- a/x',
                '+++ b/x',
                '@@ -1,6 +1,6 @@',
                ' line 1',
                ' line 2',
                '-line 3',
                '+line 3 edited',
                ' line 4',
                ' line 5',
                ' line 6',
                '@@ -13,8 +13,8 @@',
                ' line 13',
                ' line 14',
                ' line 15',
                '-line 16',
                '+line 16 edited',
                ' line 17',
                ' line 18',
                ' line 19',
                ' line 20',
                '',
            ].join('\n'),
        );

        // A pure insertion right below a placeholder starts after the last line the placeholder hides.
        const inserted = [...lines.slice(0, 12), 'inserted', ...lines.slice(12)];
        const insertRows = computeTextDiff(lines.join('\n'), inserted.join('\n')).rows;
        const folded = [...insertRows.slice(0, 3), { kind: 'collapsed' as const, oldNo: 4, newNo: 4, count: 9 }, ...insertRows.slice(12)];
        expect(formatPatch(folded, computeHunks(folded, 0), { oldName: 'a/x', newName: 'b/x' })).toBe('--- a/x\n+++ b/x\n@@ -12,0 +13 @@\n+inserted\n');
    });
});
