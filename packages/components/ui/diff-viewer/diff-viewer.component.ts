import {
    afterNextRender,
    booleanAttribute,
    ChangeDetectionStrategy,
    Component,
    computed,
    contentChild,
    DestroyRef,
    effect,
    ElementRef,
    forwardRef,
    inject,
    Injector,
    input,
    isDevMode,
    linkedSignal,
    model,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { canonicalLanguage, LANGUAGE_PATTERNS, languagePatternsFor } from '../../lib/code-highlight';
import { createLocaleBindings, interpolate, type LocaleInput } from '../../lib/i18n';
import { computeHunks, computeTextDiff, DEFAULT_MAX_COST, wholeCount, type DiffRow, type TextDiff } from '../../lib/text-diff';
import { cn } from '../../lib/utils';
import { BadgeComponent } from '../badge';
import { ButtonComponent } from '../button';
import { CheckboxComponent } from '../checkbox';
import { IconComponent } from '../icon';
import { ToggleGroupComponent, ToggleGroupItemComponent } from '../toggle-group';
import { TooltipDirective } from '../tooltip';
import { VirtualItemDirective, VirtualScrollComponent } from '../virtual-scroll';
import { DIFF_VIEWER_LOCALES, type DiffViewerLocale } from './diff-viewer.locales';
import {
    DIFF_VIEWER,
    type DiffChangeFocus,
    type DiffGap,
    type DiffViewerHeaderContext,
    type DiffViewerHost,
    type DiffViewerMode,
} from './diff-viewer.types';
import {
    changeStarts,
    collapsedGaps,
    EXPAND_STEP,
    unchangedRuns,
    viewLines,
    type GapExpansion,
    type UnchangedRun,
} from './diff-viewer.utils';
import { DiffViewerHeaderComponent } from './sub/diff-viewer-header.component';
import { DiffViewerRowComponent } from './sub/diff-viewer-row.component';

/** Above this many rendered lines the body is virtualized; below it, a plain list has no measuring jitter. */
const VIRTUALIZE_ABOVE = 1000;

/** Renders a virtualized navigation waits for its target before giving up. */
const FOCUS_ATTEMPTS = 5;

/** How long a copy button shows its "copied" state. */
const COPIED_MS = 2000;

/**
 * The difference between two texts, side by side or unified, with changed words
 * emphasised, unchanged runs collapsed and optional syntax highlighting.
 *
 * ```html
 * <ui-diff-viewer [oldText]="before" [newText]="after" language="json" />
 * ```
 *
 * Project a `<ui-diff-viewer-header>` to replace the header; pass a
 * precomputed `[diff]` (from `computeTextDiff`) to diff on a server or in a worker.
 *
 * Above 1,000 rendered lines the body is virtualized and takes a fixed height,
 * `--diff-viewer-height` (default `min(70vh, 640px)`); set it on the viewer or
 * an ancestor to size a long diff.
 */
@Component({
    selector: 'ui-diff-viewer',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        NgTemplateOutlet,
        BadgeComponent,
        ButtonComponent,
        CheckboxComponent,
        IconComponent,
        ToggleGroupComponent,
        ToggleGroupItemComponent,
        TooltipDirective,
        VirtualScrollComponent,
        VirtualItemDirective,
        DiffViewerHeaderComponent,
        DiffViewerRowComponent,
    ],
    templateUrl: './diff-viewer.component.html',
    styleUrl: './diff-viewer.component.css',
    providers: [{ provide: DIFF_VIEWER, useExisting: forwardRef(() => DiffViewerComponent) }],
    host: { class: 'block', '(keydown)': 'onKeydown($event)' },
})
export class DiffViewerComponent implements DiffViewerHost {
    /** The original text. Ignored when {@link diff} is set. */
    readonly oldText = input('');
    /** The changed text. Ignored when {@link diff} is set. */
    readonly newText = input('');
    /** A precomputed diff from `computeTextDiff()`; wins over the texts. Folding follows {@link context}, so pass the context the diff was computed with. */
    readonly diff = input<TextDiff | undefined>(undefined);
    /** `split` (side by side) or `unified`. Two-way bindable; the header toggle writes it. */
    readonly mode = model<DiffViewerMode>('split');
    /**
     * Highlighting language: any built-in language or fence alias (`ts`, `json`,
     * `yml`…). Unset (or `text`) means prose: no colours, and each line takes
     * its own direction. An unknown language renders plain, never as a guess.
     */
    readonly language = input<string | undefined>(undefined);
    /** Unchanged lines kept visible around each change. */
    readonly context = input(3);
    /** Hide unchanged runs longer than `2 × context` behind an expandable bar. */
    readonly collapseUnchanged = input(true, { transform: booleanAttribute });
    /** Emphasise the changed words inside a modified line. */
    readonly wordDiff = input(true, { transform: booleanAttribute });
    /** Lines differing only in whitespace compare equal (each side still shows its own text). */
    readonly ignoreWhitespace = input(false, { transform: booleanAttribute });
    /** Lines differing only in case compare equal (each side still shows its own text). */
    readonly ignoreCase = input(false, { transform: booleanAttribute });
    /** Show the line-number gutters. */
    readonly lineNumbers = input(true, { transform: booleanAttribute });
    /**
     * Wrap long lines instead of scrolling the body sideways. The header's toggle flips it and
     * emits {@link wrapChange}, so `[(wrap)]` keeps the reader's choice.
     */
    readonly wrap = input(false, { transform: booleanAttribute });
    /** Emitted when the reader flips the header's wrap toggle. */
    readonly wrapChange = output<boolean>();
    /**
     * Start with the body folded away. The header's chevron folds and unfolds the file and emits
     * {@link collapsedChange}, so `[(collapsed)]` keeps the reader's choice (or drives "collapse all").
     */
    readonly collapsed = input(false, { transform: booleanAttribute });
    /** Emitted when the reader folds or unfolds the file with the header's chevron. */
    readonly collapsedChange = output<boolean>();
    /**
     * Show a "Viewed" checkbox in the header, for a page of several files (a pull request).
     * Checking it folds the file and unchecking unfolds it; the chevron still opens a viewed file.
     * Bind {@link reviewed} to count them.
     */
    readonly reviewable = input(false, { transform: booleanAttribute });
    /** The file is marked viewed, which folds it. Two-way bindable; the header checkbox writes it. */
    readonly reviewed = model(false);
    /** Name shown for the original side; defaults to the localized "Original". */
    readonly oldLabel = input<string>();
    /** Name shown for the changed side; defaults to the localized "Modified". */
    readonly newLabel = input<string>();
    /** Below this host width (px) split mode renders as unified. `0` never falls back. */
    readonly autoUnifiedBelow = input(640);
    /** Search steps before the diff degrades to a block replacement (see `computeTextDiff`). */
    readonly maxCost = input(DEFAULT_MAX_COST);
    /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID` when not set. */
    readonly locale = input<LocaleInput<DiffViewerLocale>>();
    /** Extra classes merged onto the viewer's frame. */
    readonly class = input('');

    /**
     * Emitted whenever navigation focuses a change, including a press past the first or
     * last change, which keeps focus (and emits) where it is.
     */
    readonly changeFocus = output<DiffChangeFocus>();

    private readonly i18n = createLocaleBindings(this.locale, DIFF_VIEWER_LOCALES);
    protected readonly t = this.i18n.t;
    protected readonly dir = this.i18n.dir;

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    /** Direct children only, as `<ng-content select>` projects: a nested header is not projected. */
    private readonly customHeader = contentChild(DiffViewerHeaderComponent, { descendants: false });
    private readonly modeToggle = viewChild(ToggleGroupComponent);
    private readonly virtualScroll = viewChild(VirtualScrollComponent);

    /**
     * The diff of the texts, without {@link context}: context only shapes the hunks, so a new
     * context must not re-run the line and word search (up to {@link maxCost} steps).
     */
    private readonly computedDiff = computed<TextDiff>(() =>
        computeTextDiff(this.oldText(), this.newText(), {
            ignoreWhitespace: this.ignoreWhitespace(),
            ignoreCase: this.ignoreCase(),
            wordDiff: this.wordDiff(),
            maxCost: this.maxCost(),
        }),
    );
    /** The diff on screen: {@link diff} when given, else computed from the texts. */
    readonly result = computed<TextDiff>(() => {
        const given = this.diff();
        if (given) return given;
        const diff = this.computedDiff();
        return { ...diff, hunks: computeHunks(diff.rows, this.context()) };
    });
    /** Line totals of the diff on screen. */
    readonly summary = computed(() => this.result().summary);
    /** `true` when the cost cap turned the middle of the diff into one block replacement. */
    readonly degraded = computed(() => this.result().degraded);

    protected readonly hasCustomHeader = computed(() => this.customHeader() !== undefined);
    protected readonly patterns = computed(() => languagePatternsFor(this.language()));
    protected readonly prose = computed(() => {
        const language = this.language();
        return !language || canonicalLanguage(language) === 'text';
    });

    private readonly hostWidth = signal<number | null>(null);
    /** The host is below the breakpoint: only unified can render, so the mode toggle is hidden. */
    protected readonly narrow = computed(() => {
        const width = this.hostWidth();
        return width !== null && width < this.autoUnifiedBelow();
    });
    /** The mode rendered: split falls back to unified on a host narrower than {@link autoUnifiedBelow}. */
    protected readonly effectiveMode = computed<DiffViewerMode>(() => (this.narrow() ? 'unified' : this.mode()));

    private readonly runs = computed(() => {
        const rows = this.result().rows;
        return this.collapseUnchanged() ? unchangedRuns(rows, wholeCount(this.context(), 3)) : [];
    });
    /**
     * What the reader has opened of each unchanged run, keyed by the run's first row. Reset
     * whenever the runs change (a new diff, `context` or `collapseUnchanged`): a precomputed
     * `[diff]` keeps its result when `context` changes, and old keys would open the wrong rows.
     */
    private readonly expansions = linkedSignal<readonly UnchangedRun[], ReadonlyMap<number, GapExpansion>>({
        source: this.runs,
        computation: () => new Map(),
    });
    private readonly gaps = computed(() => collapsedGaps(this.runs(), this.result().rows.length, this.expansions()));
    /** The change index of each change block's first row, keyed by row index. */
    private readonly starts = computed(() => changeStarts(this.result().rows));
    protected readonly lines = computed(() => viewLines(this.result().rows, this.gaps(), this.effectiveMode(), this.starts()));
    protected readonly virtual = computed(() => this.lines().length > VIRTUALIZE_ABOVE);
    protected readonly expandStep = EXPAND_STEP;

    protected readonly changeTotal = computed(() => this.starts().size);
    /** Lines wrap: follows {@link wrap}, and the header toggle overrides it until the input changes. */
    protected readonly wrapped = linkedSignal(() => this.wrap());
    /**
     * The body is folded away. The most recent action decides: a change of {@link collapsed}, a
     * change of {@link reviewed} (checking "Viewed" folds, unchecking unfolds), or the chevron. So a
     * viewed file opens with the chevron, and unchecking unfolds whatever `[collapsed]` still holds.
     */
    protected readonly folded = linkedSignal<FoldInputs, boolean>({
        source: () => ({ collapsed: this.collapsed(), reviewed: this.reviewed() }),
        computation: (now, previous) => foldAfter(now, previous?.source),
    });
    /** A folded body has no change on screen to go to. */
    protected readonly navigable = computed(() => this.changeTotal() > 0 && !this.folded());
    /** The diff's rows: a new [context] reshapes only the hunks, so the reader's place survives it. */
    private readonly rows = computed(() => this.result().rows);
    /** The focused change, 0-based; -1 until the reader navigates, and again after the diff changes. */
    protected readonly changeIndex = linkedSignal<readonly DiffRow[], number>({ source: this.rows, computation: () => -1 });
    /** The live-region text; cleared by a new diff so it never announces a position in the old one. */
    protected readonly status = linkedSignal<readonly DiffRow[], string>({ source: this.rows, computation: () => '' });
    protected readonly copied = signal<'old' | 'new' | null>(null);

    /** Wide enough for the longest line number, so every row's gutter lines up. */
    protected readonly gutterWidth = computed(() => {
        let widest = 0;
        for (const row of this.result().rows) widest = Math.max(widest, row.oldNo ?? 0, row.newNo ?? 0);
        return `${Math.max(2, String(widest).length) + 1}ch`;
    });

    protected readonly summaryText = computed(() => {
        const t = this.t();
        const { added, removed } = this.summary();
        return interpolate(t.summary, {
            added: added === 1 ? t.addedOne : interpolate(t.addedMany, { count: added }),
            removed: removed === 1 ? t.removedOne : interpolate(t.removedMany, { count: removed }),
        });
    });

    /**
     * The longest line in columns (tabs to 8-column stops) when lines do not wrap. Every row's text
     * column is at least this wide, so all rows scroll sideways as one and a split row's divider
     * sits in the same place on every row. Rows are separate grids (a virtualized body renders only
     * a window of them), so no row could learn the widest line from the layout.
     */
    protected readonly lineChars = computed(() => {
        if (this.wrapped()) return null;
        let widest = 0;
        for (const row of this.result().rows) widest = Math.max(widest, columns(row.oldLine), columns(row.newLine));
        return widest;
    });

    /** Unwrapped lines scroll sideways together with the body, never one row on its own. */
    protected readonly bodyClasses = computed(() =>
        cn(
            'diff-viewer-body min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring',
            !this.virtual() && !this.wrapped() && 'overflow-x-auto',
        ),
    );

    protected readonly classes = computed(() =>
        cn('diff-viewer flex min-w-0 max-w-full flex-col overflow-hidden rounded-lg border border-border bg-background', this.class()),
    );

    /** Read by a projected `ui-diff-viewer-header`. */
    readonly headerContext = computed<DiffViewerHeaderContext>(() => ({
        $implicit: this.summary(),
        summary: this.summary(),
        mode: this.effectiveMode(),
        degraded: this.degraded(),
        changeIndex: this.changeIndex(),
        nextChange: () => this.nextChange(),
        previousChange: () => this.previousChange(),
        wrap: this.wrapped(),
        toggleWrap: () => this.toggleWrap(),
        reviewed: this.reviewed(),
        setReviewed: (reviewed) => this.reviewed.set(reviewed),
        collapsed: this.folded(),
        toggleCollapsed: () => this.toggleCollapsed(),
    }));

    private warnedBoth = false;
    private copiedTimer: ReturnType<typeof setTimeout> | undefined;
    /** Bumped by every navigation, so a retry still waiting for an older target gives up. */
    private navigation = 0;

    // The dev-mode notices below use console.error, not the spec's console.warn:
    // the library's lint allows no other console method in shipped code.

    /** Says once, in dev mode, that the texts are ignored when a diff is given. */
    protected readonly warnBothInputs = effect(() => {
        if (this.warnedBoth || !isDevMode() || this.diff() === undefined) return;
        if (this.oldText() || this.newText()) {
            this.warnedBoth = true;
            console.error('[diff-viewer] `diff` was given, so `oldText`/`newText` are ignored.');
        }
    });

    /** Says, in dev mode, that a language is unknown: an unhighlighted diff is otherwise silent. */
    protected readonly warnUnknownLanguage = effect(() => {
        const language = this.language();
        if (!isDevMode() || this.prose() || this.patterns() !== null) return;
        console.error(
            `[diff-viewer] unknown language "${language}", rendering unhighlighted. Known languages: ${Object.keys(LANGUAGE_PATTERNS).join(', ')}.`,
        );
    });

    constructor() {
        const destroyRef = inject(DestroyRef);
        destroyRef.onDestroy(() => clearTimeout(this.copiedTimer));
        afterNextRender(() => {
            // Measured now, not on the first observer callback, so a narrow host never paints a split frame.
            // Both reads are the untransformed border box, so the first frame and the observer agree.
            this.hostWidth.set(this.element.nativeElement.offsetWidth);
            // Render hooks run in jsdom too, which has no ResizeObserver: the first measurement then stands.
            if (typeof ResizeObserver !== 'function') return;
            const observer = new ResizeObserver(([entry]) => this.hostWidth.set(entry.borderBoxSize[0].inlineSize));
            observer.observe(this.element.nativeElement);
            destroyRef.onDestroy(() => observer.disconnect());
        });
    }

    /** Focus and scroll to the next change; stays on the last one. */
    nextChange(): void {
        this.goToChange(Math.min(this.changeIndex() + 1, this.changeTotal() - 1));
    }

    /** Focus and scroll to the previous change; stays on the first one. */
    previousChange(): void {
        this.goToChange(Math.max(this.changeIndex() - 1, 0));
    }

    /** Switch between wrapping long lines and scrolling them sideways, and emit {@link wrapChange}. */
    toggleWrap(): void {
        const wrap = !this.wrapped();
        this.wrapped.set(wrap);
        this.wrapChange.emit(wrap);
    }

    /** Fold or unfold the file's body, and emit {@link collapsedChange}. Leaves "Viewed" as it is. */
    toggleCollapsed(): void {
        const collapsed = !this.folded();
        this.folded.set(collapsed);
        this.collapsedChange.emit(collapsed);
    }

    /** Open every collapsed run. */
    expandAll(): void {
        this.expansions.set(new Map(this.runs().map((run) => [run.start, { top: run.end - run.start, bottom: 0 }])));
    }

    protected gapLabel(gap: DiffGap): string {
        const count = gap.end - gap.start;
        return count === 1 ? this.t().unchangedLine : interpolate(this.t().unchangedLines, { count });
    }

    protected expandLabel(template: string): string {
        return interpolate(template, { count: EXPAND_STEP });
    }

    protected expandGap(gap: DiffGap): void {
        this.openGap(gap, gap.end - gap.start, 0);
    }

    protected expandGapDown(gap: DiffGap): void {
        this.openGap(gap, EXPAND_STEP, 0);
    }

    protected expandGapUp(gap: DiffGap): void {
        this.openGap(gap, 0, EXPAND_STEP);
    }

    protected onModeToggle(value: string | string[] | undefined): void {
        if (value === 'split' || value === 'unified') {
            this.mode.set(value);
        } else {
            // Pressing the selected item would leave the view modeless: keep it pressed.
            this.modeToggle()?.value.set(this.mode());
        }
    }

    protected onKeydown(event: KeyboardEvent): void {
        // Alt+↑/↓ belongs to a form control in a projected header (a native select opens on it).
        // Only the bare Alt chord: Ctrl/Shift/Meta+Alt+arrows belong to the OS and assistive tech.
        if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || ownsArrowKeys(event.target)) return;
        if (event.key === 'ArrowDown') this.nextChange();
        else if (event.key === 'ArrowUp') this.previousChange();
        else return;
        event.preventDefault();
    }

    protected copyOld(): void {
        this.copy('old');
    }

    protected copyNew(): void {
        this.copy('new');
    }

    private copy(side: 'old' | 'new'): void {
        navigator.clipboard?.writeText(this.sideText(side)).then(
            () => {
                clearTimeout(this.copiedTimer);
                this.copied.set(side);
                this.copiedTimer = setTimeout(() => this.copied.set(null), COPIED_MS);
            },
            // A denied clipboard copied nothing, so no button may claim it did.
            () => this.copied.set(null),
        );
    }

    /**
     * One side as the consumer gave it: the input text verbatim (line endings, BOM and final
     * newline kept), or, for a precomputed `diff` that carries only lines, its lines joined.
     */
    private sideText(side: 'old' | 'new'): string {
        if (this.diff() === undefined) return side === 'old' ? this.oldText() : this.newText();
        return this.result()
            .rows.flatMap((row) => {
                const text = side === 'old' ? row.oldLine : row.newLine;
                return text === undefined ? [] : [text];
            })
            .join('\n');
    }

    private openGap(gap: DiffGap, top: number, bottom: number): void {
        const next = new Map(this.expansions());
        const opened = next.get(gap.key) ?? { top: 0, bottom: 0 };
        next.set(gap.key, { top: opened.top + top, bottom: opened.bottom + bottom });
        this.expansions.set(next);
        // The pressed control may be gone (the bar emptied, a step button no longer fits, or the body
        // switched to virtual): keep keyboard focus on what is left of the bar, else on the body.
        afterNextRender(() => this.refocusGap(gap.key), { injector: this.injector });
    }

    private refocusGap(key: number): void {
        const root = this.element.nativeElement;
        if (root.contains(document.activeElement) && document.activeElement !== document.body) return;
        const bar = root.querySelector<HTMLElement>(`[data-gap="${key}"] [data-slot="diff-viewer-expand"] button`);
        const body = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"], [data-slot="diff-viewer-body"][tabindex]');
        (bar ?? body)?.focus();
    }

    private goToChange(index: number): void {
        const total = this.changeTotal();
        if (!this.navigable()) return;
        this.changeIndex.set(index);
        this.status.set(interpolate(this.t().changePosition, { index: index + 1, total }));
        this.changeFocus.emit({ index, total });
        const lineIndex = this.lines().findIndex((line) => line.type !== 'gap' && line.change === index);
        this.focusWhenRendered(++this.navigation, index, lineIndex, FOCUS_ATTEMPTS);
    }

    /**
     * Scroll a virtualized line into the window and focus it once rendered. Each render measures
     * more rows, so an offset estimated over unmeasured rows may miss: scroll again and retry.
     */
    private focusWhenRendered(ticket: number, index: number, lineIndex: number, attempts: number): void {
        // A newer navigation, or a new diff (which resets the position), owns scroll and focus now.
        if (ticket !== this.navigation || this.changeIndex() !== index) return;
        this.virtualScroll()?.scrollToIndex(lineIndex);
        if (this.focusChange(index) || attempts === 0) return;
        afterNextRender(() => this.focusWhenRendered(ticket, index, lineIndex, attempts - 1), { injector: this.injector });
    }

    /** Focus the change's first line and bring it into view; `false` when it is not rendered yet. */
    private focusChange(index: number): boolean {
        const target = this.element.nativeElement.querySelector<HTMLElement>(`[data-change="${index}"]`);
        target?.focus({ preventScroll: true });
        // Centred and back at the line start: a change already on screen still moves to where the
        // eye lands, so every press visibly goes somewhere.
        // Optional call: jsdom, where a consumer's tests run, has no scrollIntoView.
        target?.scrollIntoView?.({ block: 'center', inline: 'start' });
        return target !== null;
    }
}

/** The inputs that fold a file's body. */
interface FoldInputs {
    readonly collapsed: boolean;
    readonly reviewed: boolean;
}

/**
 * The fold after an input changed: the one that changed decides, "Viewed" first when both did.
 * Without an earlier state (the first render) either input folds.
 */
function foldAfter(now: FoldInputs, before: FoldInputs | undefined): boolean {
    if (!before) return now.collapsed || now.reviewed;
    return now.reviewed === before.reviewed ? now.collapsed : now.reviewed;
}

/**
 * Code point ranges a monospace font draws two cells wide: Hangul Jamo, CJK and its punctuation,
 * kana, Hangul syllables, compatibility ideographs, fullwidth forms, and emoji.
 */
const WIDE_RANGES: readonly (readonly [number, number])[] = [
    [0x1100, 0x115f],
    [0x2e80, 0x303e],
    [0x3041, 0x33ff],
    [0x3400, 0x4dbf],
    [0x4e00, 0x9fff],
    [0xa000, 0xa4cf],
    [0xac00, 0xd7a3],
    [0xf900, 0xfaff],
    [0xfe30, 0xfe4f],
    [0xff00, 0xff60],
    [0xffe0, 0xffe6],
    [0x1f300, 0x1f64f],
    [0x1f900, 0x1f9ff],
    [0x20000, 0x3fffd],
];

/** Monospace cells one character takes. */
function cellWidth(char: string): number {
    const code = char.codePointAt(0) ?? 0;
    if (code < WIDE_RANGES[0][0]) return 1;
    return WIDE_RANGES.some(([first, last]) => code >= first && code <= last) ? 2 : 1;
}

/**
 * The monospace columns a line spans unwrapped: a tab advances to the next 8-column stop, as CSS
 * `tab-size` does, and a wide (CJK, fullwidth, emoji) character takes two.
 */
function columns(line: string | undefined): number {
    let width = 0;
    for (const char of line ?? '') width = char === '\t' ? width + 8 - (width % 8) : width + cellWidth(char);
    return width;
}

/** A text field, select or editable element, which handles its own Alt+arrow keys. */
/** Controls that use Alt+arrows themselves: text fields, native selects, and ARIA comboboxes and listboxes (a `ui-select`). */
const OWNS_ARROW_KEYS = 'input, select, textarea, [role="combobox"], [role="listbox"], [role="option"]';

function ownsArrowKeys(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (target.isContentEditable || target.matches(OWNS_ARROW_KEYS));
}
