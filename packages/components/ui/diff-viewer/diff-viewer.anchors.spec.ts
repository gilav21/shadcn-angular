import { describe, expect, it } from 'vitest';
import type { DiffThread } from '../../lib/diff-review';
import { computeTextDiff, type DiffRow } from '../../lib/text-diff';
import { anchorRows, lineMarks, markKey, rowIndex, threadRow } from './diff-viewer.anchors';
import { anchorOf } from './diff-viewer.selection';
import { changeStarts, keepLines, viewLines, type DiffRowThreads } from './diff-viewer.utils';

/** A cart service before and after a review round: a line modified, two inserted, one removed. */
const OLD = [
    'export class CartService {',
    '  total(lines: CartLine[]): number {',
    '    let sum = 0;',
    '    for (const line of lines) {',
    '      sum += line.quantity * line.unitPrice;',
    '    }',
    '    return sum;',
    '  }',
    '  legacyTotal() { return 0; }',
    '}',
].join('\n');
const NEW = [
    'export class CartService {',
    '  total(lines: CartLine[]): number {',
    '    let sum = 0;',
    '    for (const line of lines) {',
    '      sum += line.quantity * line.unitPrice * (1 - line.discount);',
    '    }',
    '    return sum;',
    '  }',
    '  clear(cartId: string) {',
    '    return this.http.delete(`/api/carts/${cartId}`);',
    '  }',
    '}',
].join('\n');

const rows = computeTextDiff(OLD, NEW).rows;
const index = rowIndex(rows);

/** The text of a row's side, to say which row an index points at. */
const textAt = (row: number, side: 'old' | 'new'): string | undefined => (side === 'old' ? rows[row].oldLine : rows[row].newLine);

function thread(id: string, anchor: Partial<DiffThread['anchor']>, extra: Partial<DiffThread> = {}): DiffThread {
    return {
        id,
        anchor: { side: 'new', startLine: 1, endLine: 1, text: '', ...anchor },
        state: 'open',
        messages: [],
        ...extra,
    };
}

describe('anchor → rows', () => {
    it('maps a range on either side to the rows showing it, and cuts an end past the file', () => {
        const modified = anchorRows(index, { side: 'new', startLine: 5, endLine: 5 });
        expect(textAt(modified?.start ?? -1, 'new')).toContain('(1 - line.discount)');
        const removed = anchorRows(index, { side: 'old', startLine: 9, endLine: 10 });
        expect(textAt(removed?.start ?? -1, 'old')).toBe('  legacyTotal() { return 0; }');
        expect(textAt(removed?.end ?? -1, 'old')).toBe('}');
        // Old line 10 and new line 12 are the same closing brace: one row.
        expect(removed?.end).toBe(anchorRows(index, { side: 'new', startLine: 12, endLine: 12 })?.start);
        const inserted = anchorRows(index, { side: 'new', startLine: 9, endLine: 40 });
        expect(textAt(inserted?.end ?? -1, 'new')).toBe('}');
        expect(anchorRows(index, { side: 'old', startLine: 11, endLine: 11 })).toBeUndefined();
        // Not a line at all: no row, rather than a row counted from the end.
        expect(anchorRows(index, { side: 'new', startLine: -1, endLine: -1 })).toBeUndefined();
        expect(anchorRows(index, { side: 'new', startLine: 2.5, endLine: 3 })).toBeUndefined();
        // A consumer's precomputed diff hides lines 3–7 behind one bar: a line inside it maps to the bar.
        const folded: DiffRow[] = [
            { kind: 'equal', oldNo: 1, newNo: 1, oldLine: 'a', newLine: 'a' },
            { kind: 'equal', oldNo: 2, newNo: 2, oldLine: 'b', newLine: 'b' },
            { kind: 'collapsed', oldNo: 3, newNo: 3, count: 5 },
            { kind: 'modify', oldNo: 8, newNo: 8, oldLine: 'h', newLine: 'H' },
        ];
        expect(anchorRows(rowIndex(folded), { side: 'new', startLine: 5, endLine: 8 })).toEqual({ start: 2, end: 3 });
        // The bar's own text stands for the hidden lines: a thread never anchors on it.
        const labelled = folded.map((row) => (row.kind === 'collapsed' ? { ...row, oldLine: '⋯ 5 lines', newLine: '⋯ 5 lines' } : row));
        expect(anchorOf(labelled, { side: 'new', startLine: 3, endLine: 3 })).toBeNull();
        expect(anchorOf(labelled, { side: 'new', startLine: 2, endLine: 2 })).toEqual({ side: 'new', startLine: 2, endLine: 2, text: 'b' });
    });

    it('places a thread whose lines are gone after its side\'s last line, and one on an empty side after the last row', () => {
        expect(threadRow(index, rows.length, thread('a', { side: 'new', startLine: 9, endLine: 10 }).anchor)).toBe(
            anchorRows(index, { side: 'new', startLine: 10, endLine: 10 })?.start,
        );
        expect(textAt(threadRow(index, rows.length, thread('b', { side: 'old', startLine: 30, endLine: 31 }).anchor) ?? -1, 'old')).toBe('}');
        // The old side ends before rows added after it: the thread follows the old side's last line, not the last row.
        const appended = computeTextDiff('one\ntwo', 'one\ntwo\nthree\nfour').rows;
        expect(threadRow(rowIndex(appended), appended.length, thread('e', { side: 'old', startLine: 5, endLine: 5 }).anchor)).toBe(1);
        const added = computeTextDiff('', 'one\ntwo').rows;
        expect(threadRow(rowIndex(added), added.length, thread('c', { side: 'old', startLine: 1, endLine: 1 }).anchor)).toBe(1);
        expect(threadRow(rowIndex([]), 0, thread('d', {}).anchor)).toBeUndefined();
    });

    it('marks each anchored line with its most urgent open thread, resolved only when all are, and nothing for an outdated thread', () => {
        const marks = lineMarks(index, [
            thread('info', { side: 'new', startLine: 4, endLine: 5 }, { severity: 'info' }),
            thread('error', { side: 'new', startLine: 5, endLine: 5 }, { severity: 'error' }),
            thread('done', { side: 'new', startLine: 5, endLine: 6 }, { severity: 'error', state: 'resolved' }),
            thread('plain', { side: 'old', startLine: 9, endLine: 9 }),
            thread('gone', { side: 'new', startLine: 1, endLine: 1 }, { severity: 'error', outdated: true }),
        ]);
        const at = (side: 'old' | 'new', line: number): string | undefined => marks.get(markKey(index[side][line], side));
        expect([at('new', 4), at('new', 5), at('new', 6), at('old', 9), at('new', 1)]).toEqual(['info', 'error', 'resolved', 'none', undefined]);
        // A thread over two new lines never marks the removed row between them, which holds only the old side.
        const removal = computeTextDiff('const a = 1;\nconst legacy = 0;\nconst b = 2;', 'const a = 1;\nconst b = 2;').rows;
        const spanning = lineMarks(rowIndex(removal), [thread('span', { side: 'new', startLine: 1, endLine: 2 })]);
        expect([...spanning.keys()]).toEqual([markKey(0, 'new'), markKey(2, 'new')]);
    });
});

describe('view lines across a thread change', () => {
    it('keeps every line that reads the same, and replaces the thread that changed', () => {
        const starts = changeStarts(rows);
        const modified = anchorRows(index, { side: 'new', startLine: 5, endLine: 5 })?.start ?? -1;
        const streaming = thread('bot', { side: 'new', startLine: 5, endLine: 5 }, { messages: [] });
        const placed = (t: DiffThread): DiffRowThreads => new Map([[modified, [{ type: 'thread', id: `t:${t.id}`, thread: t, side: 'new' }]]]);
        const before = viewLines(rows, [], 'unified', starts, placed(streaming));
        // The next chunk of the reply: a new thread object.
        const chunk = { ...streaming, state: 'open' as const };
        const after = keepLines(viewLines(rows, [], 'unified', starts, placed(chunk)), before);
        const code = (lines: typeof before): typeof before => lines.filter((line) => line.type !== 'thread');
        expect(code(after)).toHaveLength(code(before).length);
        code(after).forEach((line, i) => expect(line).toBe(code(before)[i]));
        const threadLine = after.find((line) => line.type === 'thread');
        expect(threadLine?.type === 'thread' && threadLine.thread).toBe(chunk);
    });
});
