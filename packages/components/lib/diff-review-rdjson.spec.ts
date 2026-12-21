import { describe, expect, it } from 'vitest';
import type { DiffThread } from './diff-review';
import { anchoredText, buildAuthor, checkReviewFormat } from './diff-review-format';
import { CART_CTX, CART_LINES, reviewTime } from './diff-review-fixtures';
import { rdjsonFormat, type RdjsonRange, type RdjsonResult } from './diff-review-rdjson';

const FORMAT = rdjsonFormat({ createdAt: reviewTime(30) });
const LABEL_LINE = CART_LINES[19];
/** `sku` at the end of line 20, after `€` (3 bytes, 1 UTF-16 unit) and `🛒` (4 bytes, 2 units). */
const SKU = LABEL_LINE.lastIndexOf('sku');
const SKU_BYTE = SKU + 2 + 2;
const EURO_BYTE = LABEL_LINE.indexOf('€');
const path = CART_CTX.path;

/** A real-shaped `-f=rdjson` result: eslint by default, one cspell diagnostic of its own. */
const RESULT: RdjsonResult = {
    source: { name: 'eslint', url: 'https://eslint.org' },
    severity: 'WARNING',
    diagnostics: [
        {
            message: "'label' is assigned a value but never used.",
            location: { path, range: { start: { line: 20, column: 15 }, end: { line: 20, column: 20 } } },
            severity: 'ERROR',
            code: { value: 'no-unused-vars', url: 'https://eslint.org/docs/latest/rules/no-unused-vars' },
            original_output: 'src/app/cart.service.ts:20:15: error no-unused-vars',
        },
        {
            message: 'Money as floating point.',
            location: { path, range: { start: { line: 15 }, end: { line: 16 } } },
            // As reviewdog's diff parser writes it: the new lines without a final break.
            suggestions: [{ range: { start: { line: 15 }, end: { line: 16 } }, text: '    readonly totalCents = computed(() =>\n        sumCents(this.lines()),' }],
        },
        {
            message: 'Trim the SKU before labelling it.',
            location: { path, range: { start: { line: 20, column: SKU_BYTE + 1 }, end: { line: 20, column: SKU_BYTE + 4 } } },
            source: { name: 'cspell' },
            severity: 3,
            code: { value: 'sku-trim' },
            suggestions: [{ range: { start: { line: 20, column: SKU_BYTE + 4 }, end: { line: 20, column: SKU_BYTE + 4 } }, text: '.trim()' }],
        },
        {
            message: 'Count lines or items?',
            location: { path: '/home/ci/shop/src/app/cart.service.ts', range: { start: { line: 13 } } },
            severity: 'UNKNOWN_SEVERITY',
            suggestions: [{ range: { start: { line: 13 } }, text: '    readonly lineCount = computed(() => this.lines().length);' }, { range: { start: { line: 401 } }, text: '' }],
        },
        { message: 'Inside a character.', location: { path, range: { start: { line: 20, column: EURO_BYTE + 2 } } } },
        { message: 'Another file.', location: { path: 'src/app/product.ts', range: { start: { line: 1 } } } },
        { message: 'Past the end.', location: { path, range: { start: { line: 400 } } } },
        {
            message: 'Rename `lines`.',
            location: { path, range: { start: { line: 11, column: 22 }, end: { line: 11 } } },
            suggestions: [
                { range: { start: { line: 11, column: 22 }, end: { line: 11, column: 27 } }, text: 'items' },
                { range: { start: { line: 11, column: 24 }, end: { line: 11, column: 27 } }, text: 'ems' },
            ],
        },
        { message: 'Add an explicit type.', location: { path, range: { start: { line: 13, column: 19 } } }, code: { value: 'explicit-type' } },
        {
            message: 'Expected a blank line before the closing brace.',
            location: { path, range: { start: { line: 23, column: 1 }, end: { line: 24, column: 1 } } },
            suggestions: [{ range: { start: { line: 23, column: 1 }, end: { line: 24, column: 1 } }, text: '\n}\n' }],
        },
        // As a proto3 JSON writer emits unset fields: 0 and an empty message.
        { message: 'Missing return type.', location: { path, range: { start: { line: 21, column: 0 }, end: { line: 0, column: 0 } } }, severity: 0 },
        { message: 'Name the magic number.', location: { path, range: { start: { line: 21, column: 9 }, end: {} } } },
        {
            message: 'Import inject.',
            location: { path, range: { start: { line: 1 }, end: { line: 1 } } },
            suggestions: [{ range: { start: { line: 1 }, end: { line: 1 } }, text: "import { Injectable, computed, inject, signal } from '@angular/core';\n" }],
        },
        { message: 'Say what the class holds.', location: { path, range: { start: { line: 3 } } }, suggestions: [{ range: { start: { line: 3 } }, text: '// The cart.' }] },
        { message: 'Merge the closing braces.', location: { path, range: { start: { line: 22 }, end: { line: 22 } } }, suggestions: [{ range: { start: { line: 22 }, end: { line: 22 } }, text: '' }] },
        { message: 'No start.', location: { path, range: {} as RdjsonRange } },
    ],
};

const read = () => FORMAT.read(RESULT, CART_CTX);
const thread = (id: string): DiffThread | undefined => read().threads.find((found) => found.id === id);

describe('rdjsonFormat', () => {
    it('passes the format contract on a real result', () => {
        expect(checkReviewFormat(FORMAT, [{ name: 'eslint + cspell', data: RESULT, ctx: CART_CTX, threads: 12, skipped: 5 }])).toEqual([]);
        expect(FORMAT.read(null as never, CART_CTX)).toEqual({ threads: [], skipped: [{ item: null, reason: 'not an rdjson result or rdjsonl diagnostics' }] });
        expect(FORMAT.read({ ...RESULT, diagnostics: [...RESULT.diagnostics, null] } as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a diagnostic' });
    });

    it('reads a diagnostic as an agent thread with its source, severity and rule', () => {
        expect(thread('eslint#1')).toEqual({
            id: 'eslint#1',
            anchor: { side: 'new', startLine: 20, endLine: 20, startColumn: 14, endColumn: 19, text: LABEL_LINE },
            severity: 'error',
            state: 'open',
            messages: [
                {
                    id: 'eslint#1',
                    author: buildAuthor({ id: 'eslint', name: 'eslint', agent: { product: 'eslint' } }),
                    body: "'label' is assigned a value but never used.\n\nRule: [`no-unused-vars`](https://eslint.org/docs/latest/rules/no-unused-vars)",
                    createdAt: reviewTime(30),
                },
            ],
        });
        expect(thread('eslint#2')?.severity).toBe('warning');
        // A type is not a tag; markdown, and code in it, is as the tool wrote it.
        const typed = { ...RESULT.diagnostics[0], code: undefined, message: "Type 'Promise<void>' is **not** `Array<string>`, see <https://x.dev>.\n```ts\nMap<string, T>\n```\nUse Set<T>, Map\\<K>, <!DOCTYPE html>." };
        expect(FORMAT.read([typed], CART_CTX).threads[0].messages[0].body).toBe("Type 'Promise\\<void>' is **not** `Array<string>`, see <https://x.dev>.\n```ts\nMap<string, T>\n```\nUse Set\\<T>, Map\\<K>, \\<!DOCTYPE html>.");
        // A message cut off inside a fence does not take the rule into it.
        const cut = { ...RESULT.diagnostics[0], message: 'Use:\n```ts\nfoo()' };
        expect(FORMAT.read([cut], CART_CTX).threads[0].messages[0].body).toBe('Use:\n```ts\nfoo()\n```\n\nRule: [`no-unused-vars`](https://eslint.org/docs/latest/rules/no-unused-vars)');
        expect(thread('cspell#3')).toMatchObject({ severity: 'info', messages: [{ author: { id: 'cspell' }, body: 'Trim the SKU before labelling it.\n\nRule: `sku-trim`' }] });
        expect(thread('eslint#4')).toMatchObject({ anchor: { startLine: 13, endLine: 13, text: CART_LINES[12] } });
        // UNKNOWN_SEVERITY is proto3's unset value: the result's severity applies.
        expect(thread('eslint#4')?.severity).toBe('warning');
        // An absolute path is the review's file only under the root given.
        const ids = (root: string) => rdjsonFormat({ root }).read(RESULT, CART_CTX).threads.map((found) => found.id);
        expect(ids('/home/ci/shop')).toContain('eslint#4');
        expect(ids('/home/ci/shop/packages/admin')).not.toContain('eslint#4');
    });

    it('reads UTF-8 byte columns, line-wise ranges and suggestions', () => {
        expect(thread('cspell#3')).toMatchObject({
            anchor: { startLine: 20, startColumn: SKU, endColumn: SKU + 3 },
            messages: [{ suggestion: { state: 'open', text: 'sku.trim()' } }],
        });
        expect(thread('eslint#2')).toMatchObject({
            anchor: { startLine: 15, endLine: 16, text: CART_LINES.slice(14, 16).join('\n') },
            messages: [{ suggestion: { state: 'open', text: '    readonly totalCents = computed(() =>\n        sumCents(this.lines()),' } }],
        });
        expect(thread('eslint#2')?.anchor.startColumn).toBeUndefined();
        expect(thread('eslint#8')?.anchor).toMatchObject({ startColumn: 21, endColumn: CART_LINES[10].length });
        expect(thread('eslint#9')?.anchor).toMatchObject({ startLine: 13, startColumn: 18, endColumn: 18 });
        expect(thread('eslint#10')).toMatchObject({ anchor: { startLine: 23, endLine: 23, text: '}' }, messages: [{ suggestion: { text: '\n}' } }] });
        expect(thread('eslint#11')).toMatchObject({ anchor: { startLine: 21, endLine: 21, text: CART_LINES[20] }, severity: 'warning' });
        expect(thread('eslint#11')?.anchor.startColumn).toBeUndefined();
        expect(thread('eslint#13')?.messages[0].suggestion?.text).toBe("import { Injectable, computed, inject, signal } from '@angular/core';");
        expect(thread('eslint#14')?.messages[0].suggestion?.text).toBe('// The cart.');
        expect(thread('eslint#15')?.messages[0].suggestion?.text).toBe('');
        expect(thread('eslint#12')?.anchor).toMatchObject({ startLine: 21, endLine: 21, startColumn: 8, endColumn: 8 });
        expect(read().skipped.map((skip) => skip.reason)).toEqual([
            'suggestion range is not in the file',
            'diagnostic range is not in the file',
            'diagnostic range is not in the file',
            'fix for eslint#8 cannot be shown as a suggestion on its lines',
            'diagnostic range is not in the file',
        ]);
        expect(read().skipped[1].item).toBe(RESULT.diagnostics[4]);
        expect(thread('eslint#4')?.messages[0].suggestion).toBeUndefined();
    });

    it('reads an rdjsonl stream, its sources from each diagnostic or the default', () => {
        const stream = rdjsonFormat({ createdAt: reviewTime(30) }).read(RESULT.diagnostics, { ...CART_CTX, path: './' + path });
        expect(stream.threads.map((found) => [found.id, found.severity])).toEqual([
            ['reviewdog#1', 'error'],
            ['reviewdog#2', undefined],
            ['cspell#3', 'info'],
            ['reviewdog#4', undefined],
            ['reviewdog#8', undefined],
            ['reviewdog#9', undefined],
            ['reviewdog#10', undefined],
            ['reviewdog#11', undefined],
            ['reviewdog#12', undefined],
            ['reviewdog#13', undefined],
            ['reviewdog#14', undefined],
            ['reviewdog#15', undefined],
        ]);
    });

    it('reads tens of thousands of diagnostics on one long file, and skips as many', () => {
        const count = 150_000;
        const long = Array.from({ length: 20_000 }, (...[, i]) => `export const value${i} = ${i};`);
        const at = (line: number) => ({ message: 'Unused export.', location: { path, range: { start: { line } } } });
        const { threads, skipped } = FORMAT.read(
            [...long.map((...[, i]) => at(i + 1)), ...Array.from({ length: count }, () => at(long.length + 1))],
            { path, newText: long.join('\n') },
        );
        expect([threads.length, skipped.length]).toEqual([long.length, count]);
        expect(threads.at(-1)?.anchor.text).toBe(long.at(-1));

        // Each on the whole file, with a fix: together they would copy it until the memory is full.
        const whole = { start: { line: 1 }, end: { line: long.length } };
        const fixed = { message: 'Too long.', location: { path, range: whole }, suggestions: [{ range: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } }, text: '// ' }] };
        const read = FORMAT.read(Array.from({ length: 3_000 }, () => fixed), { path, newText: long.join('\n') });
        const copied = read.threads.reduce((sum, found) => sum + found.anchor.text.length + (found.messages[0].suggestion?.text.length ?? 0), 0);
        expect(copied).toBeGreaterThan(10_000_000);
        expect(copied).toBeLessThan(60_000_000);
        expect(read.skipped.at(-1)?.reason).toContain('what came after is left out');
        // A minified file is one long line, walked for every column in it: past the limit it is not.
        const line = 'x'.repeat(1_000_000);
        const start = { line: 1, column: 1_000_000 };
        const minified = FORMAT.read(Array.from({ length: 20_000 }, () => ({ message: 'Minified.', location: { path, range: { start } } })), { path, newText: line });
        expect([minified.threads.length > 5, minified.threads.length < 60]).toEqual([true, true]);
        expect(new Set(minified.skipped.map((skip) => skip.reason)).size).toBe(1);
        // The limit is that read's alone.
        expect(anchoredText(long[0], 1, 1)).toBe(long[0]);
        expect(FORMAT.read([fixed], { path, newText: long.join('\n') }).skipped).toEqual([]);
    });
});
