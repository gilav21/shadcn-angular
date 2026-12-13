import { InjectionToken, type Signal } from '@angular/core';
import type { DiffRow, DiffSummary } from '../../lib/text-diff';

export type {
    DiffHunk,
    DiffRow,
    DiffRowKind,
    DiffRowWords,
    DiffSummary,
    DiffWord,
    TextDiff,
    TextDiffOptions,
} from '../../lib/text-diff';

/** `split` shows old and new side by side; `unified` shows one column, removed lines above their replacements. */
export type DiffViewerMode = 'split' | 'unified';

/** Which text a unified line comes from: the old one, the new one, or both (an unchanged line). */
export type DiffLineSide = 'old' | 'new' | 'both';

/** What the header's copy buttons put on the clipboard: one side's whole text, or a unified patch of the two. */
export type DiffCopyTarget = 'old' | 'new' | 'patch';

/** Payload of `(changeFocus)`: the 0-based change now focused, and how many there are. */
export interface DiffChangeFocus {
    readonly index: number;
    readonly total: number;
}

/**
 * A run of unchanged rows hidden behind a collapse bar. `start`/`end` are row
 * indices (end exclusive) of what is still hidden; `key` is the run's first row
 * before any expansion, so the run keeps its identity while it shrinks.
 */
export interface DiffGap {
    readonly key: number;
    readonly start: number;
    readonly end: number;
    /** A change sits above the run, so revealing its top lines ("expand down") reads on from it. */
    readonly afterChange: boolean;
    /** A change sits below the run, so revealing its bottom lines ("expand up") leads into it. */
    readonly beforeChange: boolean;
}

/** One rendered row of the viewer. */
export type DiffViewLine =
    | {
          readonly type: 'split';
          readonly id: string;
          readonly row: DiffRow;
          /** Set on the first line of a change block: the block's 0-based index. */
          readonly change?: number;
      }
    | {
          readonly type: 'unified';
          readonly id: string;
          readonly row: DiffRow;
          readonly side: DiffLineSide;
          readonly change?: number;
      }
    | { readonly type: 'gap'; readonly id: string; readonly gap: DiffGap };

/**
 * Context of the `<ng-template>` inside a projected `<ui-diff-viewer-header>`:
 * `let-summary` reads the line totals, the rest by name.
 */
export interface DiffViewerHeaderContext {
    readonly $implicit: DiffSummary;
    readonly summary: DiffSummary;
    /** The mode actually rendered (split falls back to unified on narrow hosts). */
    readonly mode: DiffViewerMode;
    readonly degraded: boolean;
    /** The focused change, 0-based, or -1 before any navigation. */
    readonly changeIndex: number;
    readonly nextChange: () => void;
    readonly previousChange: () => void;
    /** Long lines wrap (`true`) or the body scrolls them sideways (`false`). */
    readonly wrap: boolean;
    /** Switch between wrapping and sideways scrolling, as the default header's toggle does. */
    readonly toggleWrap: () => void;
    /** The file is marked viewed. */
    readonly reviewed: boolean;
    /** Mark the file viewed (which folds it) or not (which unfolds it), as the default header's checkbox does. */
    readonly setReviewed: (reviewed: boolean) => void;
    /** The body is folded away. */
    readonly collapsed: boolean;
    /** Fold or unfold the body, as the default header's chevron does; "Viewed" is left as it is. */
    readonly toggleCollapsed: () => void;
    /** Copy the original text, the modified text, or a unified patch, as the default header's buttons do. */
    readonly copy: (target: DiffCopyTarget) => void;
    /** Open the find bar, as the default header's search button and Ctrl/⌘+F do. */
    readonly openFind: () => void;
}

/** What a projected header reads from its viewer. */
export interface DiffViewerHost {
    readonly headerContext: Signal<DiffViewerHeaderContext>;
}

/** Provided by `ui-diff-viewer` to its projected header. */
export const DIFF_VIEWER = new InjectionToken<DiffViewerHost>('DIFF_VIEWER');
