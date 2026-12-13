import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { DiffAnchorSide } from '../../../lib/diff-review';
import { NgTemplateOutlet } from '@angular/common';
import type { LanguagePattern } from '../../../lib/code-highlight';
import { interpolate } from '../../../lib/i18n';
import { cn } from '../../../lib/utils';
import type { DiffViewerLocale } from '../diff-viewer.locales';
import type { DiffCodeLine, DiffLineSide, DiffRowKind } from '../diff-viewer.types';
import { markPieces, type CellMark, type DiffFindMatch, type MarkedPiece } from '../diff-viewer.find';
import { paintLine } from '../diff-viewer.utils';
import { urgentMark, type DiffLineMark } from '../diff-viewer.anchors';

const SIGNS: Record<DiffLineSide, string> = { old: '−', new: '+', both: '' };

/** How a cell is tinted: added, removed, unchanged, or the empty half of a one-sided split row. */
type CellKind = 'add' | 'remove' | 'equal' | 'empty';

/** One side of a row, ready to render. */
interface RowCell {
    readonly side: DiffLineSide;
    readonly kind: CellKind;
    readonly number: number | undefined;
    readonly pieces: readonly MarkedPiece[] | null;
    /** The localized screen-reader prefix of a changed line, or `''`. */
    readonly prefix: string;
    /** The unified sign column: − for an old line, + for a new one, nothing for an unchanged one. */
    readonly sign: string;
    /** The line numbers the cell shows on each side: a unified unchanged line shows both. */
    readonly oldLine: number | undefined;
    readonly newLine: number | undefined;
    /** Where the gutter "+" starts a thread: the side and line, or `null` for an empty half. */
    readonly commentAt: DiffLineAt | null;
}

/** A line on one side, where a new thread starts. */
export interface DiffLineAt {
    readonly side: DiffAnchorSide;
    readonly line: number;
}

/** A rail thread on this row: the side of the line it follows, and its number in the rail. */
export interface DiffRailMark {
    readonly side: DiffAnchorSide;
    readonly number: number;
}

/**
 * One rendered line of `ui-diff-viewer`, in either layout. The host is the row:
 * a grid whose columns the viewer sizes, so every row's gutters line up.
 */
@Component({
    selector: 'ui-diff-viewer-row',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet],
    templateUrl: './diff-viewer-row.component.html',
    styleUrl: './diff-viewer-row.component.css',
    host: {
        '[class]': 'classes()',
        '[attr.data-slot]': '"diff-viewer-row"',
        '[attr.data-kind]': 'line().row.kind',
        '[attr.data-side]': 'unifiedSide()',
        '[attr.data-change]': 'line().change ?? null',
        '[attr.data-line]': 'line().id',
        '[attr.tabindex]': 'line().change === undefined ? null : -1',
        '[attr.data-current]': 'current() ? "" : null',
        '[attr.data-armed]': 'armed() ? "" : null',
    },
})
export class DiffViewerRowComponent {
    /** The line to render. */
    readonly line = input.required<DiffCodeLine>();
    /** Highlighting rules, or `null` to render plain text. */
    readonly patterns = input<LanguagePattern | null>(null);
    /** Prose lines take their own direction (`dir="auto"`); code is always left-to-right. */
    readonly prose = input(false);
    /** Emphasise the changed words of a modified line. */
    readonly wordDiff = input(true);
    /** Show the line-number gutters. */
    readonly lineNumbers = input(true);
    /** Wrap long lines instead of scrolling them sideways. */
    readonly wrap = input(false);
    /**
     * The first line of the change navigation last went to. Marked whatever has focus: a tap on a
     * touch screen moves focus without a focus ring, and the reader still needs to see where it landed.
     */
    readonly current = input(false);
    /** Find matches on this line, per cell side, sorted; empty when nothing matches. */
    readonly marks = input<ReadonlyMap<DiffLineSide, readonly CellMark[]> | null>(null);
    /** The current find match, when it is on this line. */
    readonly currentMark = input<Pick<DiffFindMatch, 'side' | 'start'> | null>(null);
    /** How review threads mark this row's lines, per side; `null` when no thread points at it. */
    readonly threadMarks = input<Partial<Record<DiffAnchorSide, DiffLineMark>> | null>(null);
    /** The rail threads that follow this row, numbered as the rail numbers them. */
    readonly railMarks = input<readonly DiffRailMark[] | null>(null);
    /** The reader may start a thread: each line gets a "+" that does. */
    readonly commentable = input(false);
    /** A tap on a touch screen chose this row: its "+" shows, sized for a finger. */
    readonly armed = input(false);
    /** The resolved locale dictionary of the viewer. */
    readonly t = input.required<DiffViewerLocale>();
    /** Extra classes merged onto the row. */
    readonly class = input('');

    /** The "+" of a line was pressed: start a thread there. */
    readonly commentLine = output<DiffLineAt>();

    protected readonly unifiedSide = computed(() => {
        const line = this.line();
        return line.type === 'unified' ? line.side : null;
    });

    protected readonly cells = computed<readonly RowCell[]>(() => {
        const line = this.line();
        if (line.type === 'unified') return [this.cell(line.side)];
        return [this.cell('old'), this.cell('new')];
    });

    protected readonly classes = computed(() =>
        cn(
            'grid font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            this.line().type === 'unified' ? 'diff-row-unified' : 'diff-row-split',
            !this.lineNumbers() && 'diff-row-bare',
            !this.wrap() && 'diff-row-unwrapped',
            this.class(),
        ),
    );

    protected readonly lineClasses = computed(() =>
        cn('diff-line block min-w-0', this.wrap() ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'),
    );

    protected readonly direction = computed(() => (this.prose() ? 'auto' : 'ltr'));

    private cell(side: DiffLineSide): RowCell {
        const row = this.line().row;
        const kind = cellKind(row.kind, side);
        // A unified unchanged line shows the new text: under ignoreWhitespace/ignoreCase the
        // two sides may be spelled differently, and the current version is the one being read.
        const text = side === 'old' ? row.oldLine : row.newLine;
        const words = this.wordDiff() ? row.words : undefined;
        const oldLine = side === 'new' ? undefined : row.oldNo;
        const newLine = side === 'old' ? undefined : row.newNo;
        const sideWords = side === 'new' ? words?.new : words?.old;
        return {
            side,
            kind,
            number: side === 'new' ? row.newNo : row.oldNo,
            pieces: text === undefined ? null : markPieces(paintLine(text, this.patterns(), sideWords ?? null), this.cellMarks(side)),
            prefix: this.prefixFor(kind, side === 'new' ? row.newNo : row.oldNo),
            sign: SIGNS[side],
            oldLine,
            newLine,
            commentAt: text === undefined ? null : commentAt(oldLine, newLine),
        };
    }

    /**
     * How a review thread marks a cell's line, or `null` when none points at it. Read apart from
     * {@link cells}, so a thread change does not paint the line again. An unchanged unified line
     * shows both sides' numbers, so a thread on either marks it.
     */
    protected threadMark(side: DiffLineSide): DiffLineMark | null {
        const marks = this.threadMarks();
        if (!marks) return null;
        return (side === 'both' ? urgentMark(marks.old, marks.new) : marks[side]) ?? null;
    }

    /** The rail numbers a cell's line shows: the threads on its side, or on either when it shows both. */
    protected railNumbers(side: DiffLineSide): string {
        const marks = this.railMarks() ?? [];
        return marks
            .filter((mark) => side === 'both' || mark.side === side)
            .map((mark) => mark.number)
            .join(' ');
    }

    /** This cell's find marks, the current match flagged. */
    private cellMarks(side: DiffLineSide): readonly CellMark[] {
        const marks = this.marks()?.get(side) ?? [];
        const current = this.currentMark();
        if (current?.side !== side) return marks;
        return marks.map((mark) => (mark.start === current.start ? { ...mark, current: true } : mark));
    }

    /** The accessible name of a line's "+": which line, and on a changed old line, that it is the original. */
    protected commentLabel(at: DiffLineAt): string {
        const t = this.t();
        return interpolate(at.side === 'old' ? t.commentOnOldLine : t.commentOnNewLine, { n: String(at.line) });
    }

    private prefixFor(kind: CellKind, number: number | undefined): string {
        if (kind === 'add') return interpolate(this.t().addedLine, { n: String(number) });
        if (kind === 'remove') return interpolate(this.t().removedLine, { n: String(number) });
        return '';
    }
}

/** Where a cell's "+" starts a thread: an unchanged line on the current version's side, as hosts do. */
function commentAt(oldLine: number | undefined, newLine: number | undefined): DiffLineAt | null {
    if (newLine !== undefined) return { side: 'new', line: newLine };
    return oldLine === undefined ? null : { side: 'old', line: oldLine };
}

/**
 * The tint of one side of a row: a modified row is removed on the old side and added on the new.
 * A `collapsed` row (a consumer's own placeholder in a precomputed diff) is unchanged text.
 */
function cellKind(kind: DiffRowKind, side: DiffLineSide): CellKind {
    if (kind === 'equal' || kind === 'collapsed' || side === 'both') return 'equal';
    if (kind === 'modify') return side === 'old' ? 'remove' : 'add';
    if (kind === 'add') return side === 'new' ? 'add' : 'empty';
    return side === 'old' ? 'remove' : 'empty';
}
