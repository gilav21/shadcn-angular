import { tokenizeLine, type LanguagePattern } from '../../lib/code-highlight';
import { changeBlocks, isChange, type DiffRow, type DiffWord } from '../../lib/text-diff';
import type { DiffGap, DiffViewLine, DiffViewerMode } from './diff-viewer.types';

/** Rows one "expand up" or "expand down" press reveals. */
export const EXPAND_STEP = 20;

/** How much of an unchanged run the reader has opened, counted from each end. */
export interface GapExpansion {
    readonly top: number;
    readonly bottom: number;
}

/** Rows `[start, end)` of an unchanged run a viewer may hide. */
export interface UnchangedRun {
    readonly start: number;
    readonly end: number;
}

/** One run of a painted line: its text, its syntax token (`null` for plain text) and whether the word changed. */
export interface LinePiece {
    readonly text: string;
    readonly token: string | null;
    readonly changed: boolean;
}

/**
 * The rows a viewer may hide, as `[start, end)` runs (UC-4): every maximal run
 * of unchanged rows LONGER than `2 · context`, less the `context` rows it keeps
 * beside a change on either side. A run of at most `2 · context` stays visible
 * whole, as UC-4 specifies. A run at a file edge keeps context on its inner side
 * only, and an unchanged file is one run with no change beside it.
 */
export function unchangedRuns(rows: readonly DiffRow[], context: number): UnchangedRun[] {
    const runs: UnchangedRun[] = [];
    let start = 0;
    while (start < rows.length) {
        let end = start;
        while (end < rows.length && !isChange(rows[end])) end++;
        if (end - start > 2 * context) {
            runs.push({ start: start > 0 ? start + context : start, end: end < rows.length ? end - context : end });
        }
        start = end + 1;
    }
    return runs;
}

/**
 * The collapse bars: each unchanged run minus what the reader has opened from
 * either end. A run opened completely has no bar.
 */
export function collapsedGaps(
    runs: readonly UnchangedRun[],
    rowCount: number,
    expansions: ReadonlyMap<number, GapExpansion>,
): DiffGap[] {
    const gaps: DiffGap[] = [];
    for (const run of runs) {
        const opened = expansions.get(run.start) ?? { top: 0, bottom: 0 };
        const start = run.start + opened.top;
        const end = run.end - opened.bottom;
        if (end > start) {
            gaps.push({ key: run.start, start, end, afterChange: run.start > 0, beforeChange: run.end < rowCount });
        }
    }
    return gaps;
}

/** The index of the change block each block's first row starts, keyed by row index. */
export function changeStarts(rows: readonly DiffRow[]): ReadonlyMap<number, number> {
    return new Map(changeBlocks(rows).map((block, index) => [block.start, index]));
}

/**
 * The rendered lines: one per row in split mode; in unified mode an unchanged
 * row is one line and a change block lists every old line before every new
 * one, as `git diff` does. Hidden runs become one gap line each. `starts` is
 * {@link changeStarts} of `rows`, which marks the first line of each change.
 */
export function viewLines(
    rows: readonly DiffRow[],
    gaps: readonly DiffGap[],
    mode: DiffViewerMode,
    starts: ReadonlyMap<number, number>,
): DiffViewLine[] {
    const lines: DiffViewLine[] = [];
    let gapIndex = 0;
    let i = 0;
    while (i < rows.length) {
        const gap = gaps.at(gapIndex);
        if (gap?.start === i) {
            lines.push({ type: 'gap', id: `g${gap.key}`, gap });
            gapIndex++;
            i = gap.end;
        } else if (mode === 'split') {
            lines.push({ type: 'split', id: `r${i}`, row: rows[i], change: starts.get(i) });
            i++;
        } else if (isChange(rows[i])) {
            i = pushUnifiedBlock(rows, i, starts.get(i), lines);
        } else {
            lines.push({ type: 'unified', id: `b${i}`, row: rows[i], side: 'both' });
            i++;
        }
    }
    return lines;
}

/** Append the change block starting at row `start` as unified lines, and return the row after it. */
function pushUnifiedBlock(rows: readonly DiffRow[], start: number, change: number | undefined, lines: DiffViewLine[]): number {
    let end = start;
    while (end < rows.length && isChange(rows[end])) end++;
    const sides: ['old' | 'new', number][] = [];
    for (let i = start; i < end; i++) if (rows[i].oldNo !== undefined) sides.push(['old', i]);
    for (let i = start; i < end; i++) if (rows[i].newNo !== undefined) sides.push(['new', i]);
    sides.forEach(([side, i], n) => {
        lines.push({ type: 'unified', id: `${side[0]}${i}`, row: rows[i], side, change: n === 0 ? change : undefined });
    });
    return end;
}

/**
 * A line cut into pieces at every syntax-token boundary AND every word-diff
 * boundary, so a changed word keeps its token colour and a token can be half
 * changed. Without `patterns` the line is one plain token; without `words`
 * nothing is emphasised.
 */
export function paintLine(text: string, patterns: LanguagePattern | null, words: readonly DiffWord[] | null): LinePiece[] {
    if (text.length === 0) return [];
    const tokens = patterns ? tokenizeLine(text, patterns) : [{ type: 'text', text }];
    const runs = words ?? [{ text, changed: false }];
    const pieces: LinePiece[] = [];
    let tokenIndex = 0;
    let runIndex = 0;
    let tokenOffset = 0;
    let runOffset = 0;
    while (tokenIndex < tokens.length && runIndex < runs.length) {
        const token = tokens[tokenIndex];
        const run = runs[runIndex];
        const take = Math.min(token.text.length - tokenOffset, run.text.length - runOffset);
        // Tokens and word runs are never empty and adjacent ones always differ, so every piece is new.
        pieces.push({ text: token.text.slice(tokenOffset, tokenOffset + take), token: token.type === 'text' ? null : token.type, changed: run.changed });
        tokenOffset += take;
        runOffset += take;
        if (tokenOffset === token.text.length) {
            tokenIndex++;
            tokenOffset = 0;
        }
        if (runOffset === run.text.length) {
            runIndex++;
            runOffset = 0;
        }
    }
    return pieces;
}
