import type { DiffRow } from '../../lib/text-diff';
import type { DiffLineSide, DiffViewerMode } from './diff-viewer.types';
import { viewLines, type LinePiece } from './diff-viewer.utils';

/** How the find box compares: case-sensitive or not, whole words or anywhere. */
export interface DiffFindOptions {
    readonly matchCase?: boolean;
    readonly wholeWord?: boolean;
}

/** One occurrence of the search text, `[start, end)` in UTF-16 units of one cell's line. */
export interface DiffFindMatch {
    /** The id of the view line it is on, as `viewLines` gives it with nothing collapsed. */
    readonly lineId: string;
    /** The index of its row in the diff. */
    readonly row: number;
    /** The cell it is in: a split column (`old`/`new`), or a unified line's side. */
    readonly side: DiffLineSide;
    readonly start: number;
    readonly end: number;
}

/** The matches of a search, in reading order, and whether the cap cut the list short. */
export interface DiffFindResult {
    readonly matches: readonly DiffFindMatch[];
    readonly capped: boolean;
}

/** A painted piece, and whether it is part of a match (`hit`) or of the current one. */
export interface MarkedPiece extends LinePiece {
    readonly match: 'hit' | 'current' | null;
}

/** One match inside one cell, as the row paints it. */
export interface CellMark {
    readonly start: number;
    readonly end: number;
    readonly current: boolean;
}

/**
 * A search stops listing after this many matches: a one-letter query over a large file would
 * otherwise build a huge list per keystroke. The count then reads "N of 5000+", and matches past
 * the cap are reached by narrowing the query.
 */
export const MAX_FIND_MATCHES = 5000;

export const NO_MATCHES: DiffFindResult = { matches: [], capped: false };

/** A letter, combining mark, digit or underscore: what a whole-word match may not touch on either side. */
const WORD_CHAR = String.raw`[\p{L}\p{M}\p{N}_]`;

/** The pattern for `query`, matched literally; `null` for an empty query. */
export function findPattern(query: string, options: DiffFindOptions = {}): RegExp | null {
    if (query.length === 0) return null;
    const literal = query.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
    const body = options.wholeWord ? `(?<!${WORD_CHAR})${literal}(?!${WORD_CHAR})` : literal;
    return new RegExp(body, options.matchCase ? 'gu' : 'giu');
}

/**
 * Every match of `query` in the diff, in the order the reader meets them in `mode`: row by row,
 * the old column before the new one in split; in unified, a change's removed lines before its
 * added ones, and an unchanged line once (its new text, as the view shows it). Rows hidden in a
 * collapsed run are searched too: the search reads the rows, not the rendered view.
 */
export function findMatches(rows: readonly DiffRow[], mode: DiffViewerMode, query: string, options: DiffFindOptions = {}): DiffFindResult {
    const pattern = findPattern(query, options);
    if (!pattern) return NO_MATCHES;
    const rowIndex = new Map(rows.map((row, i) => [row, i]));
    const matches: DiffFindMatch[] = [];
    for (const line of viewLines(rows, [], mode, new Map())) {
        if ((line.type !== 'split' && line.type !== 'unified') || line.row.kind === 'collapsed') continue;
        const cells: [DiffLineSide, string | undefined][] =
            line.type === 'split' ? [['old', line.row.oldLine], ['new', line.row.newLine]] : [[line.side, cellText(line.row, line.side)]];
        for (const [side, text] of cells) {
            if (text && collect(pattern, text, { lineId: line.id, row: rowIndex.get(line.row) ?? -1, side }, matches)) {
                return { matches, capped: true };
            }
        }
    }
    return { matches, capped: false };
}

function cellText(row: DiffRow, side: DiffLineSide): string | undefined {
    return side === 'old' ? row.oldLine : row.newLine;
}

/** Append the matches in `text`; `true` once one more than the cap is found (and dropped). */
function collect(pattern: RegExp, text: string, at: Pick<DiffFindMatch, 'lineId' | 'row' | 'side'>, matches: DiffFindMatch[]): boolean {
    pattern.lastIndex = 0;
    for (let found = pattern.exec(text); found !== null; found = pattern.exec(text)) {
        if (matches.length === MAX_FIND_MATCHES) return true;
        matches.push({ ...at, start: found.index, end: found.index + found[0].length });
    }
    return false;
}

/**
 * `pieces` cut again at every mark boundary, each piece saying whether it is inside a mark.
 * `marks` are sorted and do not overlap (one search's matches never do).
 */
export function markPieces(pieces: readonly LinePiece[], marks: readonly CellMark[]): MarkedPiece[] {
    if (marks.length === 0) return pieces.map((piece) => ({ ...piece, match: null }));
    const out: MarkedPiece[] = [];
    let offset = 0;
    let next = 0;
    for (const piece of pieces) {
        let at = 0;
        while (at < piece.text.length) {
            const position = offset + at;
            while (next < marks.length && marks[next].end <= position) next++;
            const mark = marks.at(next);
            const inside = mark !== undefined && mark.start <= position;
            const boundary = inside ? mark.end : (mark?.start ?? Infinity);
            const take = Math.min(piece.text.length - at, boundary - position);
            out.push({ ...piece, text: piece.text.slice(at, at + take), match: markKind(inside, mark) });
            at += take;
        }
        offset += piece.text.length;
    }
    return out;
}

function markKind(inside: boolean, mark: CellMark | undefined): MarkedPiece['match'] {
    if (!inside) return null;
    return mark?.current ? 'current' : 'hit';
}
