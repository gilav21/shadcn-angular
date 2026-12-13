import { describe, expect, it } from 'vitest';
import { computeTextDiff } from '../../lib/text-diff';
import { findMatches, markPieces, MAX_FIND_MATCHES } from './diff-viewer.find';
import { paintLine } from './diff-viewer.utils';

/** A rename of `getUser` to `fetchUser` in one place, with `getUserName` (not a whole-word hit) left as it was. */
const OLD = `const user = getUser(id);
const name = getUserName(user);
log('GetUser done');
`;
const NEW = `const user = fetchUser(id);
const name = getUserName(user);
log('GetUser done');
`;

const where = (result: ReturnType<typeof findMatches>) => result.matches.map((m) => `${m.lineId}:${m.side}:${m.start}`);

describe('findMatches', () => {
    const rows = computeTextDiff(OLD, NEW).rows;

    /** T-F1: the model, not the DOM — reading order per mode, and the case and whole-word options. */
    it('lists matches in reading order for each mode, with the case and whole-word options', () => {
        // Split: row by row, the old column before the new one.
        expect(where(findMatches(rows, 'split', 'user'))).toEqual([
            'r0:old:6', 'r0:old:16', 'r0:new:6', 'r0:new:18',
            'r1:old:16', 'r1:old:25', 'r1:new:16', 'r1:new:25',
            'r2:old:8', 'r2:new:8',
        ]);
        // Unified: the removed line before the added one, an unchanged line once.
        expect(where(findMatches(rows, 'unified', 'getUser'))).toEqual(['o0:old:13', 'b1:both:13', 'b2:both:5']);
        expect(where(findMatches(rows, 'unified', 'getUser', { matchCase: true }))).toEqual(['o0:old:13', 'b1:both:13']);
        expect(where(findMatches(rows, 'unified', 'getuser', { wholeWord: true }))).toEqual(['o0:old:13', 'b2:both:5']);
        expect(where(findMatches(rows, 'unified', 'user', { wholeWord: true }))).toEqual(['o0:old:6', 'n0:new:6', 'b1:both:25']);
        // A combining mark is part of the word: "कम" is not a whole word inside "कमा" (vowel sign U+093E).
        const hindi = computeTextDiff('label = "कमा";\n', 'label = "कम";\n').rows;
        expect(where(findMatches(hindi, 'split', 'कम', { wholeWord: true }))).toEqual(['r0:new:9']);
        // Regex characters are literal.
        expect(where(findMatches(rows, 'unified', '(user)'))).toEqual(['b1:both:24']);
        expect(findMatches(rows, 'split', '').matches).toEqual([]);

        // Under ignoreCase an unchanged row may be spelled two ways: unified shows, and searches, the new one.
        const recased = computeTextDiff('await Retry(job);\n', 'await retry(job);\n', { ignoreCase: true }).rows;
        expect(where(findMatches(recased, 'unified', 'retry', { matchCase: true }))).toEqual(['b0:both:6']);
        expect(where(findMatches(recased, 'split', 'retry', { matchCase: true }))).toEqual(['r0:new:6']);
    });

    it('finds rows of a long unchanged run and stops counting at the cap', () => {
        const lines = Array.from({ length: 6000 }, (...[, i]) => `export const flag${i} = true;`);
        const edited = lines.map((line, i) => (i === 3 ? line.replace('true', 'false') : line));
        const long = computeTextDiff(lines.join('\n'), edited.join('\n')).rows;
        expect(where(findMatches(long, 'unified', 'flag5999 '))).toEqual(['b5999:both:13']);
        const all = findMatches(long, 'split', 'flag');
        expect([all.matches.length, all.capped]).toEqual([MAX_FIND_MATCHES, true]);
        // Exactly the cap is every match, not a cut list.
        const exact = findMatches(computeTextDiff(lines.slice(0, MAX_FIND_MATCHES).join('\n'), 'x').rows, 'split', 'flag');
        expect([exact.matches.length, exact.capped]).toEqual([MAX_FIND_MATCHES, false]);
    });
});

describe('markPieces', () => {
    it('cuts syntax and word-diff pieces at match edges and marks the current match apart', () => {
        const pieces = paintLine('return items.length;', null, [
            { text: 'return ', changed: false },
            { text: 'items', changed: true },
            { text: '.length;', changed: false },
        ]);
        const marked = markPieces(pieces, [
            { start: 2, end: 9, current: false },
            { start: 13, end: 16, current: true },
        ]);
        expect(marked.map((p) => [p.text, p.changed, p.match])).toEqual([
            ['re', false, null],
            ['turn ', false, 'hit'],
            ['it', true, 'hit'],
            ['ems', true, null],
            ['.', false, null],
            ['len', false, 'current'],
            ['gth;', false, null],
        ]);
        expect(markPieces(pieces, []).map((p) => p.text).join('')).toBe('return items.length;');
    });
});
