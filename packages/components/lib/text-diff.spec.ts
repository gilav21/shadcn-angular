import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    computeHunks,
    computeTextDiff,
    diffWords,
    splitLines,
    type DiffRow,
    type DiffWord,
    type TextDiff,
} from './text-diff';

/** A real-shaped 120-line TypeScript service: imports, an interface, a class with methods. */
const ORDER_SERVICE = [
    '/**',
    ' * Order access for the storefront admin.',
    ' *',
    ' * Every request goes through the v2 API; totals are computed client-side',
    ' * so a draft can be priced before it is placed.',
    ' */',
    "import { Injectable, inject } from '@angular/core';",
    "import { HttpClient, HttpParams } from '@angular/common/http';",
    "import { Logger } from './logger';",
    "import { Observable, map, catchError, of } from 'rxjs';",
    "import type { Customer } from './customer';",
    '',
    'export interface OrderLine {',
    '    sku: string;',
    '    quantity: number;',
    '    unitPrice: number;',
    '    discount: number;',
    '}',
    '',
    'export interface Order {',
    '    id: string;',
    '    customer: Customer;',
    '    lines: OrderLine[];',
    "    status: 'draft' | 'placed' | 'shipped' | 'cancelled';",
    '    placedAt?: string;',
    '}',
    '',
    'export interface OrderQuery {',
    '    status?: Order[\'status\'];',
    '    customerId?: string;',
    '    page: number;',
    '    pageSize: number;',
    '}',
    '',
    "const API_ROOT = '/api/v2/orders';",
    'const MAX_PAGE_SIZE = 100;',
    '',
    "@Injectable({ providedIn: 'root' })",
    'export class OrderService {',
    '    private readonly http = inject(HttpClient);',
    '',
    '    /** Loads one page of orders matching the query. */',
    '    list(query: OrderQuery): Observable<Order[]> {',
    '        const pageSize = Math.min(query.pageSize, MAX_PAGE_SIZE);',
    '        let params = new HttpParams()',
    "            .set('page', String(query.page))",
    "            .set('pageSize', String(pageSize));",
    '        if (query.status) {',
    "            params = params.set('status', query.status);",
    '        }',
    '        if (query.customerId) {',
    "            params = params.set('customer', query.customerId);",
    '        }',
    '        return this.http.get<Order[]>(API_ROOT, { params }).pipe(',
    '            catchError(() => of([])),',
    '        );',
    '    }',
    '',
    '    /** Loads a single order, or `null` when it does not exist. */',
    '    get(id: string): Observable<Order | null> {',
    '        return this.http.get<Order>(`${API_ROOT}/${id}`).pipe(',
    '            catchError(() => of(null)),',
    '        );',
    '    }',
    '',
    '    /** The order total after line discounts. */',
    '    total(order: Order): number {',
    '        let sum = 0;',
    '        for (const line of order.lines) {',
    '            sum += line.quantity * line.unitPrice * (1 - line.discount);',
    '        }',
    '        return Math.round(sum * 100) / 100;',
    '    }',
    '',
    '    /** Places a draft order. */',
    '    place(order: Order): Observable<Order> {',
    "        if (order.status !== 'draft') {",
    "            throw new Error(`Order ${order.id} is not a draft`);",
    '        }',
    '        return this.http.post<Order>(`${API_ROOT}/${order.id}/place`, {});',
    '    }',
    '',
    '    /** Cancels an order that has not shipped yet. */',
    '    cancel(order: Order): Observable<Order> {',
    "        if (order.status === 'shipped') {",
    "            throw new Error(`Order ${order.id} has already shipped`);",
    '        }',
    '        return this.http.post<Order>(`${API_ROOT}/${order.id}/cancel`, {});',
    '    }',
    '',
    '    /** Number of units across every line. */',
    '    unitCount(order: Order): number {',
    '        return order.lines.reduce((count, line) => count + line.quantity, 0);',
    '    }',
    '',
    '    /** The distinct SKUs in an order, in first-seen order. */',
    '    skus(order: Order): string[] {',
    '        const seen = new Set<string>();',
    '        for (const line of order.lines) {',
    '            seen.add(line.sku);',
    '        }',
    '        return [...seen];',
    '    }',
    '',
    '    /** Orders placed by one customer, newest first. */',
    '    forCustomer(customerId: string): Observable<Order[]> {',
    '        return this.list({ customerId, page: 0, pageSize: MAX_PAGE_SIZE }).pipe(',
    '            map((orders) =>',
    '                [...orders].sort((a, b) => (b.placedAt ?? \'\').localeCompare(a.placedAt ?? \'\')),',
    '            ),',
    '        );',
    '    }',
    '',
    '    /** Whether every line has a positive quantity. */',
    '    isValid(order: Order): boolean {',
    '        return order.lines.every((line) => line.quantity > 0);',
    '    }',
    '}',
    '',
    'export const ORDER_STATUSES = [\'draft\', \'placed\', \'shipped\', \'cancelled\'] as const;',
];

const INSERTED_METHOD = [
    '    /** Duplicates an order as a new draft. */',
    '    duplicate(order: Order): Observable<Order> {',
    '        return this.http.post<Order>(`${API_ROOT}/${order.id}/duplicate`, {});',
    '    }',
    '',
];

const textOf = (lines: readonly string[]): string => (lines.length === 0 ? '' : `${lines.join('\n')}\n`);

/** Every non-equal row, in the shape a reviewer would read it. */
const changes = (rows: readonly DiffRow[]) =>
    rows.filter((row) => row.kind !== 'equal').map(({ kind, oldNo, newNo, oldLine, newLine }) => ({ kind, oldNo, newNo, oldLine, newLine }));

/** The texts the rows describe: the old side and the new side, read back. */
const sidesOf = (rows: readonly DiffRow[]) => ({
    old: rows.filter((row) => row.oldLine !== undefined).map((row) => row.oldLine),
    new: rows.filter((row) => row.newLine !== undefined).map((row) => row.newLine),
});

/** Line edits the rows spend: a modify row is one removal plus one addition. */
const editCount = (rows: readonly DiffRow[]): number =>
    rows.reduce((sum, row) => sum + (row.kind === 'modify' ? 2 : Number(row.kind !== 'equal')), 0);

/** Reference LCS length by the textbook O(n·m) table — only for small inputs. */
function lcsLength(a: readonly string[], b: readonly string[]): number {
    let previous = new Array<number>(b.length + 1).fill(0);
    for (const item of a) {
        const current = new Array<number>(b.length + 1).fill(0);
        for (let j = 1; j <= b.length; j++) {
            current[j] = item === b[j - 1] ? previous[j - 1] + 1 : Math.max(previous[j], current[j - 1]);
        }
        previous = current;
    }
    return previous[b.length];
}

/** mulberry32: a small seeded generator, so a failing seed can be replayed. */
function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Random insertions, deletions and replacements over `lines`, drawing new lines from `vocabulary`. */
function randomEdit(lines: readonly string[], vocabulary: readonly string[], edits: number, random: () => number): string[] {
    const out = [...lines];
    for (let i = 0; i < edits; i++) {
        const at = Math.floor(random() * (out.length + 1));
        const pick = vocabulary[Math.floor(random() * vocabulary.length)];
        const action = random();
        if (action < 0.34 || out.length === 0) out.splice(at, 0, pick);
        else if (action < 0.67) out.splice(Math.min(at, out.length - 1), 1);
        else out.splice(Math.min(at, out.length - 1), 1, pick);
    }
    return out;
}

const changedText = (words: readonly DiffWord[]): string[] => words.filter((word) => word.changed).map((word) => word.text);

describe('computeTextDiff', () => {
    /** T-1 */
    it('returns the minimal edit script for real source edits', () => {
        const edited = [...ORDER_SERVICE];
        edited.splice(104, 0, ...INSERTED_METHOD);
        edited[69] = '            sum += line.quantity * line.unitPrice * (1 - line.discount) + line.shipping;';
        edited.splice(8, 1);

        const diff = computeTextDiff(textOf(ORDER_SERVICE), textOf(edited));

        expect(changes(diff.rows)).toEqual([
            { kind: 'remove', oldNo: 9, newNo: undefined, oldLine: "import { Logger } from './logger';", newLine: undefined },
            {
                kind: 'modify',
                oldNo: 70,
                newNo: 69,
                oldLine: '            sum += line.quantity * line.unitPrice * (1 - line.discount);',
                newLine: '            sum += line.quantity * line.unitPrice * (1 - line.discount) + line.shipping;',
            },
            ...INSERTED_METHOD.map((line, i) => ({ kind: 'add', oldNo: undefined, newNo: 104 + i, oldLine: undefined, newLine: line })),
        ]);
        expect(sidesOf(diff.rows)).toEqual({ old: ORDER_SERVICE, new: edited });
        expect(diff.summary).toEqual({ added: 6, removed: 2, changes: 3 });
        expect(diff.degraded).toBe(false);

        // The same edit read backwards: the deleted method is slid down past its blank line just the same.
        const reverse = computeTextDiff(textOf(edited), textOf(ORDER_SERVICE));
        expect(changes(reverse.rows).filter((row) => row.kind === 'remove').map((row) => row.oldNo)).toEqual([104, 105, 106, 107, 108]);
        expect(sidesOf(reverse.rows)).toEqual({ old: edited, new: ORDER_SERVICE });
    });

    /** T-1, property half: a fresh seed every run, named in every failure message so a failure can be replayed. */
    it('reads back both texts and spends exactly the LCS edit distance, over 200 seeded random edits', () => {
        const seed = Date.now();
        const random = seededRandom(seed);
        // A small vocabulary repeats lines, which is where alignment choices are made.
        const vocabulary = ['{', '}', '', 'return x;', '    i++;', 'const a = 1;', '// note'];
        for (let run = 0; run < 200; run++) {
            const original = randomEdit([], vocabulary, 5 + Math.floor(random() * 30), random);
            const edited = randomEdit(original, vocabulary, 1 + Math.floor(random() * 10), random);

            const diff = computeTextDiff(textOf(original), textOf(edited));

            expect(sidesOf(diff.rows), `seed ${seed} run ${run}`).toEqual({ old: original, new: edited });
            const distance = original.length + edited.length - 2 * lcsLength(original, edited);
            expect(editCount(diff.rows), `seed ${seed} run ${run}`).toBe(distance);
            // An equal row pairs two copies of one line, never two different lines.
            const mispaired = diff.rows.filter((row) => row.kind === 'equal' && row.oldLine !== row.newLine);
            expect(mispaired, `seed ${seed} run ${run}`).toEqual([]);
            // Each side's line numbers count its own lines in order, whatever the row kinds.
            const numbers = (side: 'oldNo' | 'newNo'): number[] => diff.rows.flatMap((row) => (row[side] === undefined ? [] : [row[side]]));
            expect(numbers('oldNo'), `seed ${seed} run ${run}`).toEqual(original.map((...[, i]) => i + 1));
            expect(numbers('newNo'), `seed ${seed} run ${run}`).toEqual(edited.map((...[, i]) => i + 1));
        }
    });

    /**
     * T-1, lopsided boxes: one side far longer than the other sends search paths
     * off the box edge, which a random small edit rarely does.
     */
    it('stays minimal when one side is much longer than the other', () => {
        const short = ['{', 'return x;', '}'];
        const long = ['// note', '{', '    i++;', 'const a = 1;', '    i++;', 'return x;', '    i++;', '// note', '}', '', 'const a = 1;', '{', '}'];
        for (const [original, edited] of [[short, long], [long, short], [long, [...long].reverse()]]) {
            const diff = computeTextDiff(textOf(original), textOf(edited));
            expect(sidesOf(diff.rows)).toEqual({ old: original, new: edited });
            expect(editCount(diff.rows)).toBe(original.length + edited.length - 2 * lcsLength(original, edited));
        }
    });

    /** T-2, compaction: sliding a pure block down never lands it on the next change, which would mispair lines. */
    it('slides a pure block only while an unchanged line still separates it from the next change', () => {
        const old = ['load();', '', '', 'render(a);', '}', 'render(a);', ''];
        const edited = ['load(cache);', '', 'load();', '', 'render(a, b);', '}', ''];
        const diff = computeTextDiff(textOf(old), textOf(edited));

        const modified = diff.rows.filter((row) => row.kind === 'modify').map((row) => [row.oldLine, row.newLine]);
        expect(modified).toEqual([['render(a);', 'render(a, b);']]);
        expect(sidesOf(diff.rows)).toEqual({ old, new: edited });
    });

    /** T-2 */
    it('pairs a removed and an added line as one modify row and diffs their words', () => {
        const diff = computeTextDiff(
            '.alert {\n  color: red;\n  margin: 0;\n}\n',
            '.alert {\n  color: blue;\n  padding: 4px;\n  margin: 0;\n}\n',
        );

        const modify = diff.rows.filter((row) => row.kind === 'modify');
        expect(modify).toHaveLength(1);
        expect(modify[0]).toMatchObject({ oldLine: '  color: red;', newLine: '  color: blue;', oldNo: 2, newNo: 2 });
        expect(changedText(modify[0].words!.old)).toEqual(['red']);
        expect(changedText(modify[0].words!.new)).toEqual(['blue']);
        expect(modify[0].words!.new.map((word) => word.text).join('')).toBe('  color: blue;');
        // The surplus added line stays an add row, after the pair.
        expect(changes(diff.rows).map((row) => row.kind)).toEqual(['modify', 'add']);
        expect(diff.rows.find((row) => row.kind === 'add')?.newLine).toBe('  padding: 4px;');
    });

    /** T-2, the option off. */
    it('leaves modify rows without word segments when wordDiff is false', () => {
        const diff = computeTextDiff('color: red\n', 'color: blue\n', { wordDiff: false });
        expect(diff.rows).toEqual([{ kind: 'modify', oldLine: 'color: red', newLine: 'color: blue', oldNo: 1, newNo: 1 }]);
    });

    /** T-5 */
    it('ignoreWhitespace and ignoreCase equate lines but render the original text', () => {
        const old = 'function load() {\n\treturn fetchAll( );\n}\nconst Mode = "Fast";\n';
        const edited = 'function load() {\n    return fetchAll();   \n}\nconst mode = "fast";\n';

        expect(changes(computeTextDiff(old, edited).rows).map((row) => row.kind)).toEqual(['modify', 'modify']);
        // Trailing whitespace alone is a change by default, and only the trailing run is emphasised.
        const trailing = computeTextDiff('return total;\n', 'return total;  \n').rows[0];
        expect(trailing.kind).toBe('modify');
        expect(changedText(trailing.words!.old)).toEqual([]);
        expect(changedText(trailing.words!.new)).toEqual(['  ']);
        expect(computeTextDiff('return total;\n', 'return total;  \n', { ignoreWhitespace: true }).rows[0].kind).toBe('equal');

        const loose = computeTextDiff(old, edited, { ignoreWhitespace: true, ignoreCase: true });
        expect(loose.rows.every((row) => row.kind === 'equal')).toBe(true);
        expect(loose.rows[1]).toEqual({ kind: 'equal', oldLine: '\treturn fetchAll( );', newLine: '    return fetchAll();   ', oldNo: 2, newNo: 2 });
        expect(loose.rows[3]).toMatchObject({ oldLine: 'const Mode = "Fast";', newLine: 'const mode = "fast";' });

        // Each option alone equates only its own class of difference.
        const whitespaceOnly = computeTextDiff(old, edited, { ignoreWhitespace: true });
        expect(changes(whitespaceOnly.rows).map((row) => row.oldLine)).toEqual(['const Mode = "Fast";']);
        const caseOnly = computeTextDiff(old, edited, { ignoreCase: true });
        expect(changes(caseOnly.rows).map((row) => row.oldLine)).toEqual(['\treturn fetchAll( );']);

        // Under ignoreWhitespace a whitespace-only difference inside a changed line is not emphasised either.
        const pair = computeTextDiff('return fetchAll( );\n', 'return fetchAll(1);\n', { ignoreWhitespace: true }).rows[0];
        expect(pair.kind).toBe('modify');
        expect(changedText(pair.words!.old)).toEqual([]);
        expect(changedText(pair.words!.new)).toEqual(['1']);
    });

    /** T-6 */
    it('CRLF, lone CR, missing final newline and BOM do not produce phantom changes', () => {
        const lines = ['{', '  "name": "app",', '  "private": true', '}'];
        const spellings = [
            lines.join('\n'),
            `${lines.join('\r\n')}\r\n`,
            lines.join('\r'),
            `\uFEFF${lines.join('\n')}\n`,
        ];
        for (const spelling of spellings) {
            const diff = computeTextDiff(`${lines.join('\n')}\n`, spelling);
            expect(diff.summary, JSON.stringify(spelling)).toEqual({ added: 0, removed: 0, changes: 0 });
            expect(diff.rows.map((row) => row.newLine)).toEqual(lines);
        }
        expect(splitLines('a\r\n\r\nb')).toEqual(['a', '', 'b']);
        // Only the final break ends a line: a blank last line, or a lone break, is still a line.
        expect(splitLines('a\n\n')).toEqual(['a', '']);
        expect(computeTextDiff('', '\n').rows).toEqual([{ kind: 'add', newLine: '', newNo: 1 }]);
    });

    /** T-7 */
    it('beyond maxCost the result is a block replacement flagged degraded, and returns within budget', () => {
        const header = Array.from({ length: 5000 }, (...[, i]) => `// header line ${i}`);
        const oldBody = Array.from({ length: 20000 }, (...[, i]) => `old ${i * 7919}`);
        const newBody = Array.from({ length: 20000 }, (...[, i]) => `new ${i * 104729}`);

        const started = performance.now();
        const diff = computeTextDiff(textOf([...header, ...oldBody, 'end']), textOf([...header, ...newBody, 'end']));
        const elapsed = performance.now() - started;

        expect(diff.degraded).toBe(true);
        expect(elapsed).toBeLessThan(400);
        // The common prefix and suffix stay equal; only the middle is replaced, pair by pair.
        expect(diff.rows.slice(0, 5000).every((row) => row.kind === 'equal')).toBe(true);
        expect(diff.rows.at(-1)).toMatchObject({ kind: 'equal', oldLine: 'end' });
        expect(diff.rows.slice(5000, -1).every((row) => row.kind === 'modify' && row.words === undefined)).toBe(true);
        expect(diff.summary).toEqual({ added: 20000, removed: 20000, changes: 1 });
        expect(sidesOf(diff.rows)).toEqual({ old: [...header, ...oldBody, 'end'], new: [...header, ...newBody, 'end'] });
    });

    /** T-7, the cap is the caller's: a tiny budget degrades a diff the default would solve. */
    it('honours a caller maxCost', () => {
        const old = textOf(ORDER_SERVICE);
        const edited = textOf(ORDER_SERVICE.map((line, i) => (i % 10 === 0 ? `${line} // touched` : line)));
        expect(computeTextDiff(old, edited).degraded).toBe(false);
        const capped = computeTextDiff(old, edited, { maxCost: 50 });
        expect(capped.degraded).toBe(true);
        expect(sidesOf(capped.rows)).toEqual({ old: ORDER_SERVICE, new: ORDER_SERVICE.map((line, i) => (i % 10 === 0 ? `${line} // touched` : line)) });
    });

    /** T-7, the cap bounds the whole call: word diffs spend what the line search left, then pairs go whole. */
    it('word diffs share the maxCost budget and fall back to whole-line emphasis once it is spent', () => {
        const sentence = 'the quick brown fox jumps over the lazy dog while the cat sleeps on a warm mat near the door';
        const old = Array.from({ length: 40 }, (...[, i]) => `Paragraph ${i}: ${sentence}`);
        const edited = old.map((line, i) => line.replace('lazy', `sleepy${i}`).replace('cat', 'bird'));
        const emphasis = (diff: TextDiff): string[][] =>
            diff.rows.map((row) => row.words!.new.filter((word) => word.changed).map((word) => word.text));

        // The default budget emphasises only the two replaced words of every pair.
        expect(emphasis(computeTextDiff(textOf(old), textOf(edited)))).toEqual(edited.map((...[, i]) => [`sleepy${i}`, 'bird']));

        // This budget finishes the 40-line search, then runs out part way through the word diffs:
        // F = word by word, M = the pair that ran it out (its common prefix and suffix kept, the
        // middle emphasised whole), W = whole line, once nothing is left.
        const tight = computeTextDiff(textOf(old), textOf(edited), { maxCost: 2000 });
        expect(tight.degraded).toBe(false);
        const shapes = emphasis(tight).map((changed, i) => {
            if (changed.length === 2) return 'F';
            if (changed[0] === `sleepy${i} dog while the bird`) return 'M';
            return changed[0] === edited[i] ? 'W' : '?';
        });
        expect(shapes.join('')).toMatch(/^F+MW+$/);
        expect(sidesOf(tight.rows)).toEqual({ old, new: edited });
    });

    /** T-7, snakes are paid for: a long run of matching lines inside the changed box still spends the cap. */
    it('charges followed matching lines against maxCost', () => {
        const old = ['import { a } from "a";', ...Array.from({ length: 200 }, () => '    pad();'), 'export const end = 1;'];
        const edited = ['import { b } from "b";', ...Array.from({ length: 200 }, () => '    pad();'), 'export const end = 2;'];
        expect(computeTextDiff(textOf(old), textOf(edited)).degraded).toBe(false);
        expect(computeTextDiff(textOf(old), textOf(edited), { maxCost: 300 }).degraded).toBe(true);
    });

    /** T-7, caller values that would void the bound or the hunks are coerced. */
    it('treats a non-finite maxCost as the default and a negative context as 0', () => {
        const unrelatedOld = textOf(Array.from({ length: 3000 }, (...[, i]) => `old ${i * 7919}`));
        const unrelatedNew = textOf(Array.from({ length: 3000 }, (...[, i]) => `new ${i * 104729}`));
        for (const maxCost of [Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(computeTextDiff(unrelatedOld, unrelatedNew, { maxCost }).degraded, String(maxCost)).toBe(true);
        }
        const edited = textOf(ORDER_SERVICE.map((line, i) => (i === 60 ? `${line} // touched` : line)));
        // A negative cap is no budget at all: the one changed line already needs a search step.
        expect(computeTextDiff(textOf(ORDER_SERVICE), edited, { maxCost: -5 }).degraded).toBe(true);

        const hunks = (context: number) => computeTextDiff(textOf(ORDER_SERVICE), edited, { context }).hunks;
        expect(hunks(-2)).toEqual(hunks(0));
        expect(hunks(Number.NaN)).toEqual(hunks(3));
        expect(hunks(2.7)).toEqual(hunks(2));
    });

    /** T-8 */
    it('identical inputs and empty-vs-text inputs', () => {
        const identical = computeTextDiff(textOf(ORDER_SERVICE), textOf(ORDER_SERVICE));
        expect(identical.rows).toHaveLength(ORDER_SERVICE.length);
        expect(identical.rows.every((row) => row.kind === 'equal')).toBe(true);
        expect(identical.hunks).toEqual([]);
        expect(identical.summary).toEqual({ added: 0, removed: 0, changes: 0 });

        expect(computeTextDiff('', '').rows).toEqual([]);

        const created = computeTextDiff('', 'a\nb\n');
        expect(created.rows).toEqual([
            { kind: 'add', newLine: 'a', newNo: 1 },
            { kind: 'add', newLine: 'b', newNo: 2 },
        ]);
        expect(created.summary).toEqual({ added: 2, removed: 0, changes: 1 });

        const deleted = computeTextDiff('only line', '');
        expect(deleted.rows).toEqual([{ kind: 'remove', oldLine: 'only line', oldNo: 1 }]);

        const everyLine = computeTextDiff('a\nb\nc', 'x\ny\nz');
        expect(everyLine.rows.map((row) => row.kind)).toEqual(['modify', 'modify', 'modify']);
        expect(everyLine.hunks).toEqual([{ rowStart: 0, rowEnd: 3, oldStart: 1, oldLines: 3, newStart: 1, newLines: 3 }]);
    });

    /** T-4 through the public entry: the context option shapes the hunks, three lines by default. */
    it('builds hunks with the caller context, three lines by default', () => {
        const before = Array.from({ length: 20 }, (...[, i]) => `line ${i + 1}`);
        const after = before.map((line, i) => (i === 10 ? `${line} edited` : line));
        expect(computeTextDiff(textOf(before), textOf(after)).hunks).toEqual([
            { rowStart: 7, rowEnd: 14, oldStart: 8, oldLines: 7, newStart: 8, newLines: 7 },
        ]);
        expect(computeTextDiff(textOf(before), textOf(after), { context: 1 }).hunks).toEqual([
            { rowStart: 9, rowEnd: 12, oldStart: 10, oldLines: 3, newStart: 10, newLines: 3 },
        ]);
    });
});

describe('diffWords', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    /** T-3 */
    it('splits on Intl.Segmenter word boundaries for Hebrew, CJK and emoji text', () => {
        const hebrew = diffWords('השינוי נשמר בהצלחה במערכת', 'השינוי נשמר חלקית במערכת');
        expect(changedText(hebrew.old)).toEqual(['בהצלחה']);
        expect(changedText(hebrew.new)).toEqual(['חלקית']);

        const chinese = diffWords('我喜欢吃苹果', '我喜欢吃香蕉');
        expect(changedText(chinese.old)).toEqual(['苹果']);
        expect(changedText(chinese.new)).toEqual(['香蕉']);

        // A ZWJ family is one grapheme: it changes whole, never half a family.
        const emoji = diffWords('Team 👨‍👩‍👧 ready ✅', 'Team 👨‍👩‍👦 ready ✅');
        expect(changedText(emoji.old)).toEqual(['👨‍👩‍👧']);
        expect(changedText(emoji.new)).toEqual(['👨‍👩‍👦']);
        expect(emoji.new.map((word) => word.text).join('')).toBe('Team 👨‍👩‍👦 ready ✅');
    });

    /** T-3, without Intl.Segmenter (old Safari): the regex fallback still splits on words. */
    it('falls back to a letter/number/space tokenizer when Intl.Segmenter is missing', () => {
        // Intl members are not enumerable, so inherit them rather than spread them.
        vi.stubGlobal('Intl', Object.assign(Object.create(Intl), { Segmenter: undefined }));
        const words = diffWords('padding: 12px 4px; // שלום עולם', 'padding: 16px 4px; // שלום חבר');
        expect(changedText(words.old)).toEqual(['12', 'עולם']);
        expect(changedText(words.new)).toEqual(['16', 'חבר']);
    });

    /** §2.2: a one-character change in a 2,000-character minified line must not blow up. */
    it('emphasises the whole line once either side exceeds 500 tokens', () => {
        // 250 words, each followed by a space: exactly 500 tokens, still diffed word by word.
        const atCap = Array.from({ length: 250 }, (...[, i]) => `w${i} `).join('');
        const editedAtCap = atCap.replace('w125 ', 'x125 ');
        const atCapWords = diffWords(atCap, editedAtCap);
        expect(changedText(atCapWords.old)).toEqual(['w125']);
        expect(changedText(atCapWords.new)).toEqual(['x125']);

        // One token more, on either side alone, emphasises both lines whole.
        const overCap = `${atCap}w250`;
        expect(diffWords(overCap, editedAtCap)).toEqual({
            old: [{ text: overCap, changed: true }],
            new: [{ text: editedAtCap, changed: true }],
        });
        expect(diffWords(editedAtCap, overCap).new).toEqual([{ text: overCap, changed: true }]);

        const minified = Array.from({ length: 300 }, (...[, i]) => `a${i}:${i}`).join(',');
        expect(minified.length).toBeGreaterThan(2000);
        expect(diffWords(minified, minified.replace('a150:150', 'a150:151')).old).toEqual([{ text: minified, changed: true }]);
    });

    it('equates whitespace runs and case under the ignore options', () => {
        const words = diffWords('Total:\t42 Items', 'total:  43 items', { ignoreWhitespace: true, ignoreCase: true });
        expect(changedText(words.old)).toEqual(['42']);
        expect(changedText(words.new)).toEqual(['43']);
    });
});

describe('computeHunks', () => {
    const rowsFor = (changed: readonly number[], length: number): readonly DiffRow[] => {
        const before = Array.from({ length }, (...[, i]) => `line ${i + 1}`);
        const after = before.map((line, i) => (changed.includes(i) ? `${line} edited` : line));
        return computeTextDiff(textOf(before), textOf(after), { wordDiff: false }).rows;
    };

    /** T-4 */
    it('keeps `context` lines and merges hunks whose gap is at most 2·context', () => {
        // Change at the first line: context only below it.
        expect(computeHunks(rowsFor([0], 20), 3)).toEqual([{ rowStart: 0, rowEnd: 4, oldStart: 1, oldLines: 4, newStart: 1, newLines: 4 }]);
        // Change at the last line: context only above it.
        expect(computeHunks(rowsFor([19], 20), 3)).toEqual([{ rowStart: 16, rowEnd: 20, oldStart: 17, oldLines: 4, newStart: 17, newLines: 4 }]);
        // Six (2·3) unchanged lines between two changes: one hunk, nothing hidden.
        expect(computeHunks(rowsFor([5, 12], 30), 3)).toEqual([{ rowStart: 2, rowEnd: 16, oldStart: 3, oldLines: 14, newStart: 3, newLines: 14 }]);
        // Seven (2·3+1): two hunks with one hidden line between them.
        expect(computeHunks(rowsFor([5, 13], 30), 3)).toEqual([
            { rowStart: 2, rowEnd: 9, oldStart: 3, oldLines: 7, newStart: 3, newLines: 7 },
            { rowStart: 10, rowEnd: 17, oldStart: 11, oldLines: 7, newStart: 11, newLines: 7 },
        ]);
    });

    it('numbers a hunk with no line on one side from the line before it', () => {
        const rows = computeTextDiff('a\nb\nc\nd\ne\nf\ng\nh\n', 'a\nb\nc\nd\nnew\ne\nf\ng\nh\n').rows;
        expect(computeHunks(rows, 0)).toEqual([{ rowStart: 4, rowEnd: 5, oldStart: 4, oldLines: 0, newStart: 5, newLines: 1 }]);
    });
});
