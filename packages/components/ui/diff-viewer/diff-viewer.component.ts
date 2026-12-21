import {
    afterEveryRender,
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
    NgZone,
    PLATFORM_ID,
    input,
    isDevMode,
    linkedSignal,
    model,
    output,
    signal,
    type Type,
    untracked,
    viewChild,
} from '@angular/core';
import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { activeSuggestion, anchorThread, applySuggestion, knownSeverity, threadAgents, type DiffAnchor, type DiffAnchorSide, type DiffAuthor, type DiffMessage, type DiffThread, type DiffThreadState } from '../../lib/diff-review';
import { mentionedAgents } from './diff-viewer.mentions';
import { canonicalLanguage, LANGUAGE_PATTERNS, languagePatternsFor } from '../../lib/code-highlight';
import { createLocaleBindings, interpolate, type LocaleInput } from '../../lib/i18n';
import { changeBlocks, computeHunks, computeTextDiff, DEFAULT_MAX_COST, wholeCount, type DiffRow, type TextDiff } from '../../lib/text-diff';
import { cn } from '../../lib/utils';
import { BadgeComponent } from '../badge';
import { ButtonComponent } from '../button';
import { CheckboxComponent } from '../checkbox';
import { IconComponent } from '../icon';
import { NativeSelectComponent } from '../native-select';
import { ToggleGroupComponent, ToggleGroupItemComponent } from '../toggle-group';
import { TooltipDirective } from '../tooltip';
import { VirtualItemDirective, VirtualScrollComponent } from '../virtual-scroll';
import { anchorRows, lineMarks, markKey, rowIndex, threadRow, type DiffLineMark } from './diff-viewer.anchors';
import { cellSide, formatPatch, selectedCode, selectionColumn, sideLines, textPatch } from './diff-viewer.copy';
import { findMatches, NO_MATCHES, type CellMark, type DiffFindMatch, type DiffFindResult } from './diff-viewer.find';
import { DIFF_VIEWER_LOCALES, type DiffViewerLocale } from './diff-viewer.locales';
import {
    DIFF_VIEWER,
    type DiffAnchorRange,
    type DiffChangeFocus,
    type DiffCopyTarget,
    type DiffGap,
    type DiffLineSide,
    type DiffMessageCreateEvent,
    type DiffMessageDeleteEvent,
    type DiffMessageEditEvent,
    type DiffNewMessage,
    type DiffReplyOptions,
    type DiffSuggestionAcceptEvent,
    type DiffSuggestionDeclineEvent,
    type DiffAcceptBlock,
    type DiffAgentReplyRequest,
    type DiffThreadContext,
    type DiffThreadCounts,
    type DiffThreadCreateEvent,
    type DiffThreadFilter,
    type DiffThreadResolveEvent,
    type DiffViewerHeaderContext,
    type DiffViewerHost,
    type DiffViewerMarkdownRenderer,
    type DiffReplyLayout,
    type DiffThreadLayout,
    type DiffThreadLine,
    type DiffViewerMode,
    type DiffCodeLine,
    type DiffViewLine,
} from './diff-viewer.types';
import {
    carryExpansions,
    changeStarts,
    keepLines,
    collapsedGaps,
    EXPAND_STEP,
    unchangedRuns,
    postedBody,
    viewLines,
    type DiffRowThreads,
    type GapExpansion,
    type UnchangedRun,
} from './diff-viewer.utils';
import { anchorOf, closestIn, closestOwn, isOwn, ownElement, ownElements, selectionAnchor } from './diff-viewer.selection';
import { DiffViewerChangeActionsComponent } from './sub/diff-viewer-change-actions.component';
import { DiffViewerComposerComponent, type DiffComposerSubmit } from './sub/diff-viewer-composer.component';
import { DiffViewerFindComponent } from './sub/diff-viewer-find.component';
import { DiffViewerHeaderComponent } from './sub/diff-viewer-header.component';
import { cellCommentAt, DiffViewerRowComponent, type DiffLineAt } from './sub/diff-viewer-row.component';
import { DiffAvatarTemplateDirective } from './sub/diff-viewer-avatar.directive';
import { DiffThreadTemplateDirective } from './sub/diff-viewer-thread.directive';
import { anchorLabel, DiffViewerThreadComponent, severityName, type DiffThreadDraft } from './sub/diff-viewer-thread.component';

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
 * Copying a selection gives the code alone (no signs, numbers or screen-reader prefixes), and in
 * split mode only the column the selection started in. Each change has Copy original / Copy
 * modified; the header copies either whole text or a unified patch. Find (the header's search
 * button, or Ctrl/⌘+F while focus is inside the viewer and not in a text field such as a
 * comment's) searches the diff's rows, so it reaches
 * lines the virtual body has not rendered and lines folded in an unchanged run, which it opens.
 *
 * Project a `<ui-diff-viewer-header>` to replace the header; pass a
 * precomputed `[diff]` (from `computeTextDiff`) to diff on a server or in a worker.
 *
 * Review threads come from `[threads]` and every action emits (the app owns the data). Project
 * `<ng-template uiDiffThread let-thread let-reply="reply" …>` to render each thread your own way
 * with the same actions (`DiffThreadContext`), and `<ng-template uiDiffAvatar let-author>` for
 * avatars.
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
        FormsModule,
        BadgeComponent,
        ButtonComponent,
        CheckboxComponent,
        IconComponent,
        NativeSelectComponent,
        ToggleGroupComponent,
        ToggleGroupItemComponent,
        TooltipDirective,
        VirtualScrollComponent,
        VirtualItemDirective,
        DiffViewerChangeActionsComponent,
        DiffViewerComposerComponent,
        DiffViewerFindComponent,
        DiffViewerHeaderComponent,
        DiffViewerRowComponent,
        DiffViewerThreadComponent,
    ],
    templateUrl: './diff-viewer.component.html',
    styleUrl: './diff-viewer.component.css',
    providers: [{ provide: DIFF_VIEWER, useExisting: forwardRef(() => DiffViewerComponent) }],
    host: {
        class: 'block',
        '(keydown)': 'onKeydown($event)',
    },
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
    /**
     * Where review threads render: `inline` (default) under the lines they point at, or `rail`
     * in a column beside the code, each beside its line, with a numbered marker at the rail's
     * edge level with the line.
     */
    readonly threadLayout = input<DiffThreadLayout>('inline');
    /** How a reply to one message is tied to it: `quote` (default) keeps the order given and quotes the message, `nested` indents the reply under it. */
    readonly replyLayout = input<DiffReplyLayout>('quote');
    /** Below this host width (px) a rail renders inline, as split renders unified. `0` never falls back. */
    readonly autoInlineBelow = input(900);
    /** Search steps before the diff degrades to a block replacement (see `computeTextDiff`). */
    readonly maxCost = input(DEFAULT_MAX_COST);
    /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID` when not set. */
    readonly locale = input<LocaleInput<DiffViewerLocale>>();
    /** Extra classes merged onto the viewer's frame. */
    readonly class = input('');

    /**
     * Review threads to show (D2: the app owns them; the viewer only renders and emits). Each
     * shows under the line its anchor ends on, on its side; the lines it points at stay visible
     * when unchanged runs fold. Re-anchor them with `anchorThreads()` when the texts change, passing
     * the texts before as well.
     */
    readonly threads = input<readonly DiffThread[]>([]);
    /**
     * Which threads show, and which thread navigation visits: `all`, `open`, `resolved`,
     * `outdated`, one severity, or those a person (`people`) or an agent (`agents`) opened. The
     * header's filter sets it; bind `[(threadFilter)]` to keep it.
     */
    readonly threadFilter = model<DiffThreadFilter>('all');
    /**
     * Loads the component that renders message bodies as markdown, e.g. `rich-text-view`, whose
     * sanitizer is the only thing that turns an agent's markdown into HTML (D9). Unset: bodies
     * show as plain text. Fetched once, when the first thread shows.
     */
    readonly markdownRenderer = input<DiffViewerMarkdownRenderer | null>(null);
    /** Let the reader write: start threads, reply, resolve, edit and delete their own messages, accept or decline suggestions. Needs {@link currentUser}. */
    readonly commentable = input(false, { transform: booleanAttribute });
    /** Who is reading: the author of what they post, and whose messages they may edit or delete. */
    readonly currentUser = input<DiffAuthor | undefined>(undefined);
    /** The agents the app offers: the `@` list, and how a mentioned id is known to be an agent (D15). */
    readonly agents = input<readonly DiffAuthor[]>([]);

    /** A new thread was posted. Nothing renders until the app adds it to {@link threads}. */
    readonly threadCreate = output<DiffThreadCreateEvent>();
    /** A reply was posted in a thread. */
    readonly messageCreate = output<DiffMessageCreateEvent>();
    /** The reader rewrote one of their own messages. */
    readonly messageEdit = output<DiffMessageEditEvent>();
    /**
     * The reader deleted one of their own messages. Drop the thread with its last one, or an empty
     * card stays, and give the replies to it its own `replyTo`, or they leave their conversation.
     */
    readonly messageDelete = output<DiffMessageDeleteEvent>();
    /** Resolve or Reopen was pressed. */
    readonly threadResolve = output<DiffThreadResolveEvent>();
    /**
     * Accept was pressed on the actionable suggestion; carries the whole new text with it applied.
     * Set it as `newText` and re-anchor `[threads]` against it, `anchorThreads(threads, { newText:
     * event.text }, { newText: previousNewText })`: the patch moves the lines below it. The accepted
     * thread itself then reads as outdated when the patch rewrote its lines, as on a host: the text
     * it was written against is gone. Needs the texts: with only
     * a precomputed {@link diff} there is no exact text to patch, so Accept is not offered.
     */
    readonly suggestionAccept = output<DiffSuggestionAcceptEvent>();
    /** Decline was pressed on the actionable suggestion. */
    readonly suggestionDecline = output<DiffSuggestionDeclineEvent>();
    /**
     * A person posted where an agent should answer (D12, D15): once per agent in the thread, and
     * per agent mentioned with `@`. Run the agent and add its reply to {@link threads}, as
     * `status: 'streaming'` while it writes.
     */
    readonly agentReplyRequest = output<DiffAgentReplyRequest>();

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
    private readonly findBar = viewChild(DiffViewerFindComponent);
    private readonly bodyRef = viewChild<ElementRef<HTMLElement>>('body');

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

    protected readonly hostWidth = signal<number | null>(null);
    /** The host is below the breakpoint: only unified can render, so the mode toggle is hidden. */
    protected readonly narrow = computed(() => {
        const width = this.hostWidth();
        return width !== null && width < this.autoUnifiedBelow();
    });
    /** The mode rendered: split falls back to unified on a host narrower than {@link autoUnifiedBelow}. */
    protected readonly effectiveMode = computed<DiffViewerMode>(() => (this.narrow() ? 'unified' : this.mode()));
    /** Threads render in the rail: asked for, on a host as wide as {@link autoInlineBelow} (or not measured yet). */
    protected readonly railed = computed(() => {
        const width = this.hostWidth();
        return this.threadLayout() === 'rail' && (width === null || width >= this.autoInlineBelow());
    });

    /** The threads the filter lets through. */
    private readonly shownThreads = computed(() => {
        const filter = this.threadFilter();
        const threads = this.threads();
        return filter === 'all' ? threads : threads.filter((thread) => threadShown(thread, filter));
    });

    /** The diff's rows by line number on each side: the one anchor → rows mapping. */
    private readonly rowsByLine = computed(() => rowIndex(this.result().rows));
    /**
     * The rows threads point at, which unchanged runs never hide. Compared by content, so a
     * streaming reply (new threads, same anchors) neither reshapes the runs nor drops what the
     * reader has expanded.
     */
    private readonly pinnedRows = computed(
        () => {
            const index = this.rowsByLine();
            const pinned = new Set<number>();
            // A thread being started keeps its lines showing too, wherever the app opened it.
            const fresh = this.newThread()?.thread;
            for (const thread of fresh ? [...this.shownThreads(), fresh] : this.shownThreads()) {
                const rows = anchorRows(index, thread.anchor);
                if (rows) for (let row = rows.start; row <= rows.end; row++) pinned.add(row);
            }
            return [...pinned].sort((a, b) => a - b);
        },
        { equal: (a, b) => a.length === b.length && a.every((row, i) => row === b[i]) },
    );
    /** Compared by content, so a thread on a changed line, which pins a row no run holds, changes nothing. */
    private readonly runs = computed(
        () => {
            const rows = this.result().rows;
            return this.collapseUnchanged() ? unchangedRuns(rows, wholeCount(this.context(), 3), new Set(this.pinnedRows())) : [];
        },
        { equal: sameRuns },
    );
    /**
     * What the reader has opened of each unchanged run, keyed by the run's first row. A new diff,
     * `context` or `collapseUnchanged` closes it all (a precomputed `[diff]` keeps its result
     * when `context` changes, and old keys would open the wrong rows). A thread coming or going
     * reshapes the runs too, but the reader is mid-read: every row that was showing stays showing.
     */
    private readonly expansions = linkedSignal<ExpansionSource, ReadonlyMap<number, GapExpansion>>({
        source: () => ({ runs: this.runs(), rows: this.result().rows, layout: `${this.collapseUnchanged()}|${wholeCount(this.context(), 3)}` }),
        computation: (source, previous) =>
            previous?.source.rows === source.rows && previous.source.layout === source.layout
                ? carryExpansions(previous.source.runs, previous.value, source.rows.length, source.runs)
                : new Map(),
    });
    private readonly gaps = computed(() => collapsedGaps(this.runs(), this.result().rows.length, this.expansions()));
    /** The change index of each change block's first row, keyed by row index. */
    private readonly starts = computed(() => changeStarts(this.result().rows));
    /** The threads after each row, on the side a unified view shows them after. */
    private readonly rowThreads = computed<DiffRowThreads>(() => {
        const rows = this.result().rows;
        const index = this.rowsByLine();
        const byRow = new Map<number, DiffThreadLine[]>();
        // A new thread's composer follows the threads already on its line.
        const fresh = this.newThread();
        const threads = fresh ? [...this.shownThreads(), fresh.thread] : this.shownThreads();
        for (const thread of threads) {
            const row = threadRow(index, rows.length, thread.anchor);
            if (row === undefined) continue;
            const { side } = thread.anchor;
            // A fallback row may not hold the anchor's side (an old-side thread on a new file): follow the side it has.
            const holds = side === 'old' ? rows[row].oldNo !== undefined : rows[row].newNo !== undefined;
            const shown = holds ? side : otherSide(side);
            const list = byRow.get(row) ?? [];
            list.push({ type: 'thread', id: thread === fresh?.thread ? NEW_THREAD_LINE : `t:${thread.id}`, thread, side: shown });
            byRow.set(row, list);
        }
        return byRow;
    });
    /**
     * Every line in render order, threads included. A thread change (a streaming reply sends many)
     * rebuilds them, but a line that reads the same keeps its object, so its row is not painted again.
     */
    private readonly allLines = linkedSignal<DiffViewLine[], DiffViewLine[]>({
        source: () => viewLines(this.result().rows, this.gaps(), this.effectiveMode(), this.starts(), this.rowThreads()),
        computation: (next, previous) => (previous ? keepLines(next, previous.value) : next),
    });
    /** The lines the body renders: in the rail layout, without the threads, which the rail renders. */
    protected readonly lines = computed(() => (this.railed() ? this.allLines().filter((line) => line.type !== 'thread') : this.allLines()));
    /** The rail's threads in render order, each with the line it follows and its number; none inline. */
    protected readonly railEntries = computed<readonly RailEntry[]>(() => {
        if (!this.railed()) return [];
        const entries: RailEntry[] = [];
        let row = '';
        let count = 0;
        for (const line of this.allLines()) {
            if (line.type !== 'thread') row = line.id;
            else if (line.id === NEW_THREAD_LINE) entries.push({ line, row, number: null });
            else entries.push({ line, row, number: ++count });
        }
        return entries;
    });
    /** The numbers of the threads each line has in the rail, keyed by line id: "1", or "2 3". */
    private readonly railNumbers = computed(() => {
        const numbers = new Map<string, string>();
        for (const { row, number } of this.railEntries()) {
            if (number === null) continue;
            const before = numbers.get(row);
            numbers.set(row, before === undefined ? String(number) : `${before} ${number}`);
        }
        return numbers;
    });
    /**
     * Where each rail thread sits, by line id: beside the line it follows, pushed down below the
     * one above when they would overlap. A virtual body places a thread while its line is rendered
     * or the thread is on screen; others have no place and do not render.
     */
    private readonly railTops = signal<ReadonlyMap<string, number>>(new Map(), { equal: sameTops });
    /** Where each rendered line with rail threads sits, by line id: its marker's place. */
    private readonly railLineTops = signal<ReadonlyMap<string, number>>(new Map(), { equal: sameTops });
    /** How far down the rail's lowest thread ends; a body that does not scroll grows to hold it. */
    protected readonly railExtent = signal(0);
    /** The rail threads that have a place, with it. */
    protected readonly railShown = computed(() => {
        const tops = this.railTops();
        return this.railEntries().flatMap((entry) => {
            const top = tops.get(entry.line.id);
            return top === undefined ? [] : [{ ...entry, top }];
        });
    });
    /** The rail's markers: level with each rendered line that has threads, their numbers. */
    protected readonly railMarkers = computed(() =>
        [...this.railLineTops()].flatMap(([line, top]) => {
            const numbers = this.railNumbers().get(line);
            return numbers === undefined ? [] : [{ line, top, numbers }];
        }),
    );
    /**
     * Beside a rail, an unwrapped body's lines scroll sideways on their own (a virtual one's
     * scroller already does): the lines, not the body, then take the keyboard's focus.
     */
    protected readonly linesScroll = computed(() => this.railed() && !this.virtual() && !this.wrapped());
    private readonly railTrack = viewChild<ElementRef<HTMLElement>>('railTrack');
    /**
     * After each render the rail measures its lines and threads again: rows wrap, density and
     * replies change heights, and a virtual body renders other rows. A placement that changes
     * renders once more, which measures the threads it placed.
     */
    protected readonly placeRail = afterEveryRender({ write: () => this.shiftRail(), read: () => this.measureRail() });
    /** A virtual body scrolls its rows inside itself: the rail moves with them, in the same frame. */
    protected readonly followRail = effect((onCleanup) => {
        const body = this.bodyRef()?.nativeElement;
        if (!body || !this.railed()) return;
        const follow = (): void => this.shiftRail();
        body.addEventListener('scroll', follow, { capture: true, passive: true });
        // A thread can grow with no render (an image loading in its markdown, a resized field): re-place then too.
        this.railResize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.measureRail()) : null;
        onCleanup(() => {
            body.removeEventListener('scroll', follow, { capture: true });
            this.railResize?.disconnect();
            this.railResize = null;
            this.railObserved = new Set();
            this.railPort?.style.removeProperty('padding-block-end');
            this.railPort = null;
        });
    });
    /** How to give focus back to what `active` is, once the layout has moved it; `null` for nothing of ours. */
    private focusRestorer(active: Element | null): (() => void) | null {
        if (!(active instanceof HTMLElement) || !this.element.nativeElement.contains(active)) return null;
        // A thread moving into the rail is placed a render after it is created: land as navigation does, retrying.
        const land = (line: string, focus: () => boolean) => () => this.landWhenRendered(++this.navigation, this.lineIndexOf(line), FOCUS_ATTEMPTS, focus, () => true);
        const host = this.element.nativeElement;
        if (closestOwn(host, active, '[data-slot="diff-viewer-new-thread"]')) return land(NEW_THREAD_LINE, () => this.focusNewThread());
        const thread = closestOwn(host, active, '[data-slot="diff-viewer-thread"]')?.dataset['thread'];
        if (thread !== undefined) return land(`t:${thread}`, () => this.focusThread(thread));
        return active.matches(SCROLL_REGION) ? () => this.focusBody() : null;
    }
    /** Watches the rail's threads for a size change no render follows. */
    private railResize: ResizeObserver | null = null;
    /** The rail threads {@link railResize} watches. */
    private railObserved = new Set<HTMLElement>();

    /**
     * Watch the threads shown now, and only those: one scrolled away would stay observed (and
     * kept). Each is observed once, since a new observation reports a size, which measures again.
     */
    private observeRail(threads: ReadonlySet<HTMLElement>): void {
        for (const gone of this.railObserved) if (!threads.has(gone)) this.railResize?.unobserve(gone);
        for (const thread of threads) if (!this.railObserved.has(thread)) this.railResize?.observe(thread);
        this.railObserved = new Set(threads);
    }
    /**
     * Focus stays where the reader was when the layout changes: the scroll region moving (the
     * lines beside a rail, or the body) or a thread moving between the rail and its line would
     * otherwise drop focus to the page.
     */
    protected readonly keepLayoutFocus = effect(() => {
        this.linesScroll();
        this.virtual();
        this.railed();
        this.keepFocusThroughRender();
    });
    /** A thread being started that a new diff moves is rendered anew at its lines: the reader typing in it keeps typing. */
    protected readonly keepMovedThreadFocus = effect(() => {
        if (this.newThread() === null || !this.browser) return;
        if (closestOwn(this.element.nativeElement, document.activeElement, '[data-slot="diff-viewer-new-thread"]')) this.keepFocusThroughRender();
    });
    /** Give focus back to what holds it now if the coming render drops it to the page. */
    private keepFocusThroughRender(): void {
        // Server rendering has no document; there is no focus to keep there.
        if (!this.browser) return;
        // A view effect runs before the view renders the change, so what held focus is still there to ask.
        const restore = this.focusRestorer(document.activeElement);
        if (!restore) return;
        afterNextRender(
            () => {
                if (document.activeElement === null || document.activeElement === document.body) restore();
            },
            { injector: this.injector },
        );
    }
    /** The mark of every anchored line, keyed by row and side. */
    protected readonly threadMarks = computed(() => {
        // The lines a new thread is being written on are marked as a thread's are.
        const fresh = this.newThread()?.thread;
        return lineMarks(this.rowsByLine(), fresh ? [...this.shownThreads(), fresh] : this.shownThreads());
    });
    /** The thread marks of each rendered code line, keyed by line id; only lines a thread points at. */
    protected readonly lineThreadMarks = computed(() => {
        const marks = this.threadMarks();
        const byLine = new Map<string, Partial<Record<DiffAnchorSide, DiffLineMark>>>();
        if (marks.size === 0) return byLine;
        const indexOf = new Map(this.result().rows.map((row, i) => [row, i]));
        for (const line of this.lines()) {
            if (line.type !== 'split' && line.type !== 'unified') continue;
            const lineMarks = rowMarks(marks, indexOf.get(line.row) ?? -1);
            if (lineMarks) byLine.set(line.id, lineMarks);
        }
        return byLine;
    });
    /** The open threads per severity, for the header. */
    readonly threadCounts = computed<DiffThreadCounts>(() => countThreads(this.threads()));
    protected readonly threadCountsText = computed(() => {
        const t = this.t();
        const counts = this.threadCounts();
        if (counts.open === 0) return interpolate(t.openThreads, { count: 0 });
        const list = THREAD_COUNT_KEYS.filter((key) => counts[key] > 0)
            .map((key) => interpolate(t.threadCountItem, { severity: severityLabel(t, key), count: counts[key] }))
            .join(', ');
        return interpolate(t.openThreadsBy, { list });
    });
    protected readonly threadCountKeys = THREAD_COUNT_KEYS;

    /** The app's own avatar template, when it projects one. */
    private readonly avatarDirective = contentChild(DiffAvatarTemplateDirective);
    protected readonly avatarTemplate = computed(() => this.avatarDirective()?.template ?? null);
    /** The app's own thread template, when it projects one (custom mode, UC-17). */
    private readonly threadDirective = contentChild(DiffThreadTemplateDirective);
    protected readonly threadTemplateRef = computed(() => this.threadDirective()?.template ?? null);
    /** The component {@link markdownRenderer} resolved to; `null` until it has (bodies show as text). */
    protected readonly markdownComponent = signal<Type<unknown> | null>(null);
    /** The loader {@link markdownComponent} came from, or is being fetched from. */
    private requestedRenderer: DiffViewerMarkdownRenderer | null = null;
    /** The reader may write. */
    protected readonly canWrite = computed(() => this.commentable() && this.currentUser() !== undefined);

    /**
     * Each thread's context: what it shows and its actions, keyed by thread. Rebuilt per thread
     * only when that thread (or what it reads) changes, so an untouched thread keeps its context.
     */
    protected readonly threadContexts = computed(() => {
        const shared: ContextInputs = { known: this.agents(), canWrite: this.canWrite(), currentUser: this.currentUser(), newText: this.newSideText() };
        const last = this.contextInputs;
        if (!last || CONTEXT_KEYS.some((key) => last[key] !== shared[key])) this.contextCache = new WeakMap();
        this.contextInputs = shared;
        const contexts = new Map<DiffThread, DiffThreadContext>();
        for (const thread of this.threads()) {
            let context = this.contextCache.get(thread);
            if (!context) {
                context = this.threadContext(thread, shared);
                this.contextCache.set(thread, context);
            }
            contexts.set(thread, context);
        }
        return contexts;
    });
    /**
     * The new side as the app gave it, which an accepted suggestion patches; `null` with a
     * precomputed {@link diff}, whose rows lose the line endings, final newline and BOM (and a
     * consumer's collapsed rows the lines they hide): patching them would hand back a damaged file.
     */
    private readonly newSideText = computed(() => (this.diff() === undefined ? this.newText() : null));
    /** Contexts by thread, kept while the shared inputs they read stay the same. */
    private contextCache = new WeakMap<DiffThread, DiffThreadContext>();
    private contextInputs: ContextInputs | null = null;
    /** Threads do not count: one coming or going must not swap the body and drop the reader's place. */
    protected readonly virtual = computed(() => this.lines().filter((line) => line.type !== 'thread').length > VIRTUALIZE_ABOVE);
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
    /** The shown threads in the order they render, which is the order navigation visits them; a thread being started is no thread yet. */
    private readonly threadOrder = computed(() => this.allLines().flatMap((line) => (line.type === 'thread' && line.id !== NEW_THREAD_LINE ? [line.thread] : [])));
    protected readonly threadsNavigable = computed(() => this.threadOrder().length > 0 && !this.folded());
    /** The diff's rows: a new [context] reshapes only the hunks, so the reader's place survives it. */
    private readonly rows = computed(() => this.result().rows);
    /**
     * The thread navigation last went to, kept to go on from where it renders once it is hidden or
     * gone; forgotten with a new diff, like {@link changeIndex}.
     */
    protected readonly currentThread = linkedSignal<readonly DiffRow[], HeldThread | null>({ source: this.rows, computation: () => null });
    /** The id of {@link currentThread}, compared per thread in the template. */
    protected readonly currentThreadId = computed(() => this.currentThread()?.thread.id);
    /** The thread holding focus, to land focus after it if it goes; kept for the rows it was on. */
    private focusedThread: FocusedThread | null = null;
    /** The first row of the change block each change row is in. */
    private readonly blockStarts = computed(() => {
        const starts: number[] = [];
        for (const block of changeBlocks(this.result().rows)) for (let row = block.start; row < block.end; row++) starts[row] = block.start;
        return starts;
    });
    /**
     * A thread can leave while it holds focus: the filter hides it once the app answers Resolve
     * under "Open", or the app removes it. Focus would fall to the page: move it to the thread
     * that took its place, and say where the reader is now.
     */
    protected readonly keepThreadFocus = effect(() => {
        const order = this.threadOrder();
        const held = this.focusedThread;
        if (held?.rows !== untracked(this.rows) || order.some((thread) => thread.id === held.thread.id)) return;
        afterNextRender(() => this.refocusThread(held), { injector: this.injector });
    });
    /** The focused change, 0-based; -1 until the reader navigates, and again after the diff changes. */
    protected readonly changeIndex = linkedSignal<readonly DiffRow[], number>({ source: this.rows, computation: () => -1 });
    /** The live-region text; cleared by a new diff so it never announces a position in the old one. */
    protected readonly status = linkedSignal<readonly DiffRow[], string>({ source: this.rows, computation: () => '' });
    /** What a copy button just copied, shown as "Copied" for a moment: a header target, or `<change>:<side>`. */
    protected readonly copied = signal<string | null>(null);

    /** The change blocks as row ranges, indexed like the changes navigation counts. */
    private readonly blocks = computed(() => changeBlocks(this.rows()));
    /** Which sides each change has lines on: a pure insertion has nothing original to copy. */
    protected readonly changeSides = computed(() =>
        this.blocks().map(({ start, end }) => {
            const rows = this.rows().slice(start, end);
            return { old: rows.some((row) => row.oldNo !== undefined), new: rows.some((row) => row.newNo !== undefined) };
        }),
    );

    /** The find bar is open. */
    protected readonly findOpen = signal(false);
    protected readonly findQuery = signal('');
    protected readonly findCase = signal(false);
    protected readonly findWord = signal(false);
    /** Every match in reading order; searched only while the bar is open. */
    protected readonly findResult = computed<DiffFindResult>(() =>
        this.findOpen()
            ? findMatches(this.rows(), this.effectiveMode(), this.findQuery(), { matchCase: this.findCase(), wholeWord: this.findWord() })
            : NO_MATCHES,
    );
    /** The current match, 0-based; the first one after every new search, -1 when there is none. */
    protected readonly findIndex = linkedSignal<DiffFindResult, number>({
        source: this.findResult,
        computation: (result) => (result.matches.length > 0 ? 0 : -1),
    });
    /** "3 of 17", "No results", or nothing before a search. */
    protected readonly findStatus = computed(() => {
        const t = this.t();
        const { matches, capped } = this.findResult();
        if (!this.findQuery()) return '';
        if (matches.length === 0) return t.findNone;
        return interpolate(capped ? t.findPositionMany : t.findPosition, { index: this.findIndex() + 1, total: matches.length });
    });
    /**
     * The marks each rendered line paints, keyed by line id, then by cell side. Built per search,
     * not per step: stepping changes only {@link currentMatch}, so only two rows repaint.
     */
    protected readonly findMarks = computed(() => {
        const marks = new Map<string, Map<DiffLineSide, CellMark[]>>();
        for (const match of this.findResult().matches) {
            const line = marks.get(match.lineId) ?? new Map<DiffLineSide, CellMark[]>();
            marks.set(match.lineId, line);
            const cell = line.get(match.side) ?? [];
            line.set(match.side, cell);
            cell.push({ start: match.start, end: match.end, current: false });
        }
        return marks;
    });
    /** The current match, or `null`. */
    protected readonly currentMatch = computed<DiffFindMatch | null>(() => this.findResult().matches[this.findIndex()] ?? null);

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
    /** The lines' grid: as wide as the longest line, and beside a rail a scroller of its own. */
    protected readonly linesClasses = computed(() => {
        if (this.wrapped()) return 'grid';
        return this.railed()
            ? 'diff-rail-lines grid min-w-0 overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
            : 'grid w-max min-w-full';
    });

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
        copy: (target) => this.copy(target),
        openFind: () => this.openFind(),
        threadFilter: this.threadFilter(),
        threadsNavigable: this.threadsNavigable(),
        threadIndex: this.threadOrder().findIndex((thread) => thread.id === this.currentThread()?.thread.id),
        threadTotal: this.threadOrder().length,
        setThreadFilter: (filter) => this.setThreadFilter(filter),
        nextThread: () => this.nextThread(),
        previousThread: () => this.previousThread(),
    }));

    private warnedBoth = false;
    /** Where focus was when find opened, to give it back on close. */
    private findReturn: HTMLElement | null = null;
    /** The search the last landing was for (text and options), to tell a mode switch from a new search. */
    private landedSearch: string | null = null;
    /** The match navigation last went to, found again after a mode switch reorders the list. */
    private landedMatch: DiffFindMatch | null = null;
    /**
     * The unchanged run find opened to show the current match, what of it was open before, and the
     * expansion find set: moving on to a match elsewhere folds it back, so typing a search does not
     * unfold run after run, unless the reader has changed the run since (`set` no longer current).
     */
    private findOpened: {
        readonly runs: readonly UnchangedRun[];
        readonly key: number;
        readonly before: GapExpansion | undefined;
        readonly set: GapExpansion | undefined;
    } | null = null;
    private copiedTimer: ReturnType<typeof setTimeout> | undefined;
    /** Bumped by every navigation, so a retry still waiting for an older target gives up. */
    private navigation = 0;

    // The dev-mode notices below use console.error, not the spec's console.warn:
    // the library's lint allows no other console method in shipped code.

    /**
     * Goes to the first match whenever the search itself changes (the bar opens, its text or an
     * option changes), and back to the same match when only the mode reorders the list (the
     * toggle, or a resize across {@link autoUnifiedBelow}). New texts only reset the position.
     */
    protected readonly landOnSearch = effect(() => {
        if (!this.findOpen()) return;
        const search = [this.findQuery(), this.findCase(), this.findWord()].join('\u0000');
        this.effectiveMode();
        untracked(() => {
            const same = search === this.landedSearch;
            this.landedSearch = search;
            this.goToMatch(same ? this.indexOfLanded() : 0);
        });
    });

    /** A split column pinned for selection means nothing in unified, where it would block half the lines. */
    protected readonly unpinOutsideSplit = effect(() => {
        const body = this.bodyRef()?.nativeElement;
        if (body && this.effectiveMode() !== 'split') delete body.dataset['selectSide'];
    });

    /**
     * Fetches {@link markdownRenderer} once per loader, and only when a thread shows. A loader
     * that fails leaves bodies as text and is tried again when threads come back after there
     * were none, or when a new loader is set.
     */
    private readonly hasThreads = computed(() => this.threads().length > 0);
    protected readonly markdownRendererLoad = effect(() => {
        const loader = this.markdownRenderer();
        if (!loader) {
            this.requestedRenderer = null;
            this.markdownComponent.set(null);
            return;
        }
        if (!this.hasThreads() || loader === this.requestedRenderer) return;
        this.requestedRenderer = loader;
        this.markdownComponent.set(null);
        // A loader that throws at once is a failed load too, retried like a rejected one.
        Promise.resolve().then(() => untracked(loader)).then(
            (component) => {
                if (this.requestedRenderer === loader) this.markdownComponent.set(component);
            },
            () => {
                // Plain text stays. Forget the loader so threads coming again, or a new loader,
                // try again; a streamed reply's every chunk would otherwise retry a 404.
                if (this.requestedRenderer === loader) this.requestedRenderer = null;
            },
        );
    });

    /** Says, in dev mode, that writing needs a reader: `commentable` without `currentUser` shows no composer. */
    protected readonly warnNoUser = effect(() => {
        // An app that loads its user asynchronously passes none at first: say it once.
        if (isDevMode() && !this.warnedNoUser && this.commentable() && this.currentUser() === undefined) {
            this.warnedNoUser = true;
            console.error('[diff-viewer] writing stays hidden until `currentUser` is set: `commentable` needs the author of what the reader posts.');
        }
    });
    private warnedNoUser = false;

    /** The time messages are dated against, moved on every minute so "2 minutes ago" keeps up. */
    protected readonly now = signal(Date.now());
    private readonly zone = inject(NgZone);
    private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
    /**
     * Ticks only in the browser and only while there are threads, outside the zone: a timer that
     * never stops would keep a zone app from ever becoming stable (SSR, hydration, whenStable).
     */
    protected readonly clock = effect((onCleanup) => {
        if (!this.browser || !this.hasThreads()) return;
        const timer = this.zone.runOutsideAngular(() => setInterval(() => this.now.set(Date.now()), 60_000));
        onCleanup(() => clearInterval(timer));
    });
    /** A thread's open composers, kept here because a virtualized thread is destroyed when it scrolls away. */
    protected readonly drafts = new Map<string, DiffThreadDraft>();

    /** What a thread being started lives on: a new diff, or writing revoked (a post could not succeed), drops it. */
    private readonly newThreadGround = computed<NewThreadGround>(() => ({
        rows: this.rows(),
        write: this.canWrite(),
        texts: this.diff() ? null : { oldText: this.oldText(), newText: this.newText() },
    }));
    /**
     * The thread being started: where it points, and the stand-in that places its composer. A new
     * diff moves it with its lines, as the app moves its threads (accepting a suggestion elsewhere
     * must not lose what the reader is typing); lines it no longer finds, or writing revoked, drop it.
     */
    protected readonly newThread = linkedSignal<NewThreadGround, NewThread | null>({
        source: this.newThreadGround,
        computation: (ground, previous) => (ground.write && previous?.value ? movedNewThread(previous.value, ground, previous.source) : null),
    });
    /**
     * The new thread's text, kept while its composer scrolls out of a virtualized body and back, moves,
     * or is started again on other lines; a thread started when none is open starts empty.
     */
    protected readonly newThreadText = signal('');
    /** A draft is kept by thread id while that thread is shown: one the app removed is forgotten. */
    protected readonly pruneDrafts = effect(() => {
        const shown = new Set(this.threads().map((thread) => thread.id));
        for (const id of this.drafts.keys()) if (!shown.has(id)) this.drafts.delete(id);
    });
    /** Where the new thread points, for its composer's name: "New comment on new lines 8–10". */
    protected readonly newThreadLabel = computed(() => {
        const anchor = this.newThread()?.anchor;
        if (!anchor) return '';
        const t = this.t();
        return interpolate(t.newThreadOn, { lines: anchorLabel(t, anchor) });
    });
    /** The "Comment" button beside a selection: what the selection anchors and where the button sits. */
    protected readonly selectionComment = signal<SelectionComment | null>(null);
    /** The row a tap on a touch screen chose, by line id, so its "+" shows. */
    protected readonly armedLine = linkedSignal<readonly DiffRow[], string | null>({ source: this.rows, computation: () => null });
    private readonly selectionPopover = viewChild<ElementRef<HTMLElement>>('selectionPopover');
    /** The selection's button lives in the top layer, above whatever clips the viewer. */
    protected readonly showSelectionPopover = effect(() => {
        const popover = this.selectionPopover()?.nativeElement;
        // An engine without the Popover API (jsdom, Safari 16, Firefox before 125) throws on ':popover-open'.
        if (typeof popover?.showPopover !== 'function' || !popover.isConnected) return;
        if (!popover.matches(':popover-open')) popover.showPopover();
    });
/**
     * While the reader may write, the document's selection, presses and scrolls decide the
     * selection's button: a scroll moves it with the text, and brings it back with the text.
     * Listened to by hand, not as host listeners, so that a caret moving in another part of the
     * page renders nothing here unless the button changes.
     */
    protected readonly watchSelection = effect((onCleanup) => {
        // Effects run during server rendering too, where there is no document to listen to.
        if (!this.browser || !this.canWrite()) return;
        // A press made before the reader could write was never released here.
        this.pointerHeld = false;
        const check = (): void => this.onSelectionChange();
        const release = (): void => this.onPointerRelease();
        document.addEventListener('selectionchange', check);
        document.addEventListener('scroll', check, { capture: true, passive: true });
        document.addEventListener('pointerup', release);
        document.addEventListener('pointercancel', release);
        onCleanup(() => {
            document.removeEventListener('selectionchange', check);
            document.removeEventListener('scroll', check, { capture: true });
            document.removeEventListener('pointerup', release);
            document.removeEventListener('pointercancel', release);
            this.selectionComment.set(null);
        });
    });

    /**
     * While text is selected, each render checks the button again: a virtual body that recycles
     * the row a selection ends in moves that end without a selectionchange.
     */
    protected readonly recheckSelection = afterEveryRender(() => {
        if (untracked(this.canWrite) && document.getSelection()?.isCollapsed === false) this.onSelectionChange();
    });

    /**
     * Open the composer for a new thread on `range`, below its last line, and focus it. The text
     * comes from the diff. Text typed for an earlier new thread moves with it. Does nothing when
     * the reader may not write or the diff does not hold every line of the range.
     */
    startThread(range: DiffAnchorRange): void {
        const anchor = this.canWrite() ? anchorOf(this.result().rows, range) : null;
        if (!anchor) return;
        const thread: DiffThread = { id: NEW_THREAD_LINE, anchor, state: 'open', messages: [] };
        if (this.folded()) this.toggleCollapsed();
        if (this.newThread() === null) this.newThreadText.set('');
        this.newThread.set({ anchor, thread });
        this.selectionComment.set(null);
        this.armedLine.set(null);
        const ticket = ++this.navigation;
        const lineIndex = this.lineIndexOf(NEW_THREAD_LINE);
        // After the render: a composer that moves to another line loses focus as its element moves.
        afterNextRender(() => this.landWhenRendered(ticket, lineIndex, FOCUS_ATTEMPTS, () => this.focusNewThread(), () => this.newThread()?.thread === thread), {
            injector: this.injector,
        });
    }

    /**
     * The gutter "+" the reader went to last (arrow keys, or a press), by line and cell side, so
     * the tab order comes back to it. Forgotten with a new diff, and when change navigation moves the reader on.
     */
    private readonly gutterFocus = linkedSignal<readonly DiffRow[], GutterStop | null>({ source: this.rows, computation: () => null });
    /**
     * The gutter's one tab stop (a roving tabindex): the "+" the reader went to last, else the current
     * change's first "+", while its line is rendered; else the first "+" on screen. A virtual
     * body renders a window of lines, and a stop outside it would leave the gutter with none.
     * The arrow keys move it.
     */
    protected readonly gutterStop = computed<GutterStop | null>(() => {
        if (!this.canWrite()) return null;
        const lines = this.lines();
        const port = this.virtual() ? this.virtualScroll() : undefined;
        const rendered = port?.renderRange() ?? { start: 0, end: lines.length };
        const shown = (index: number): boolean => index >= rendered.start && index < rendered.end;
        const held = this.heldStop(shown);
        if (held) return held;
        const currentAt = this.currentChangeLine();
        const current = shown(currentAt) ? firstStop(lines, currentAt, currentAt + 1) : null;
        // Read once per scroll: the scans stay inside the rendered window.
        const start = port?.viewportRange().start ?? 0;
        return current ?? firstStop(lines, start, rendered.end) ?? firstStop(lines, rendered.start, start);
    });
    /** The "+" the reader went to last, while its line is `shown` and still has that "+". */
    private heldStop(shown: (index: number) => boolean): GutterStop | null {
        const held = this.gutterFocus();
        if (!held) return null;
        const index = this.gutterLineIndex().get(held.lineId) ?? -1;
        const line = this.lines()[index];
        return shown(index) && isCodeLine(line) && cellCommentAt(line, held.side) ? held : null;
    }
    /** Each line's index by id, for {@link gutterStop}, which a virtual body reads on every scroll. */
    private readonly gutterLineIndex = computed(() => new Map(this.lines().map((line, index) => [line.id, index])));
    /** The index of the current change's first line, or `-1`. */
    private readonly currentChangeLine = computed(() => {
        const change = this.changeIndex();
        return change === -1 ? -1 : this.lines().findIndex((line) => isCodeLine(line) && line.change === change);
    });

    /** The side of `line` whose "+" is the gutter's tab stop, or `null`. */
    protected plusStopOf(line: DiffCodeLine): DiffLineSide | null {
        const stop = this.gutterStop();
        return stop?.lineId === line.id ? stop.side : null;
    }

    /**
     * ↑/↓ on a line's "+" move focus to the "+" of the previous/next line in the same column
     * (split: the same side), Home/End to the first/last; a line not rendered yet is scrolled to.
     * In split, ←/→ move to the other side's "+" of the same line. `false` when the key is not
     * one of those on a "+".
     */
    private onGutterKey(event: KeyboardEvent): boolean {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !(event.target instanceof HTMLElement)) return false;
        const { lineId, side } = plusOf(event.target.closest<HTMLElement>('[data-slot="diff-viewer-add-comment"]'));
        if (!lineId || !isLineSide(side)) return false;
        const lines = this.lines();
        const from = lines.findIndex((line) => line.id === lineId);
        const target = GUTTER_KEYS.has(event.key) ? gutterTarget(lines, from, side, event.key) : this.acrossTarget(lines[from], event.key);
        if (target === undefined) return false;
        if (target) this.moveGutterFocus(target, lines.findIndex((line) => line.id === target.lineId));
        return true;
    }

    /**
     * The "+" ←/→ move to on a split line: the side that way on screen (the old side is on the
     * right in a right-to-left viewer), `null` when that side has none; `undefined` for another
     * key or a unified line, whose arrows scroll the body sideways.
     */
    private acrossTarget(line: DiffViewLine | undefined, key: string): GutterStop | null | undefined {
        if ((key !== 'ArrowLeft' && key !== 'ArrowRight') || line?.type !== 'split') return undefined;
        const side: DiffLineSide = (key === 'ArrowRight') === (this.dir() === 'rtl') ? 'old' : 'new';
        return cellCommentAt(line, side) ? { lineId: line.id, side } : null;
    }

    /** Make `stop` the gutter's tab stop and focus it once rendered, scrolling a virtual body to it first. */
    private moveGutterFocus(stop: GutterStop, lineIndex: number): void {
        this.gutterFocus.set(stop);
        const ticket = ++this.navigation;
        const wanted = (): boolean => this.gutterFocus() === stop;
        // After the render: until then the "+" is not the tab stop, and so hidden and not focusable.
        afterNextRender(
            () => {
                if (ticket !== this.navigation || !wanted() || this.focusPlus(stop)) return;
                this.landWhenRendered(ticket, lineIndex, FOCUS_ATTEMPTS, () => this.focusPlus(stop), wanted);
            },
            { injector: this.injector },
        );
    }

    /** Focus the "+" of `stop` and bring it into view; `false` when it is not rendered yet. */
    private focusPlus(stop: GutterStop): boolean {
        // Matched by dataset, not a selector built from the id: jsdom, where a consumer's tests run, has no CSS.escape.
        const row = ownElements(this.element.nativeElement, '[data-slot="diff-viewer-row"]').find(
            (element) => element.dataset['line'] === stop.lineId,
        );
        const button = row?.querySelector<HTMLElement>(`[data-slot="diff-viewer-cell"][data-side="${stop.side}"] [data-slot="diff-viewer-add-comment"]`);
        if (!button) return false;
        button.focus({ preventScroll: true });
        // Optional call: jsdom, where a consumer's tests run, has no scrollIntoView.
        button.scrollIntoView?.({ block: 'nearest' });
        return true;
    }

    /** The "+" of a line: a new thread on that whole line. */
    protected commentOnLine(at: DiffLineAt): void {
        this.startThread({ side: at.side, startLine: at.line, endLine: at.line });
    }

    /** The selection's "Comment": a new thread on exactly the selected text. */
    protected commentOnSelection(range: DiffAnchorRange): void {
        document.getSelection()?.removeAllRanges();
        this.startThread(range);
    }

    /** Post the new thread: the app adds it to `[threads]`; agents it mentions are asked to answer. */
    protected createThread(submit: DiffComposerSubmit): void {
        const fresh = this.newThread();
        const message = fresh ? this.draftMessage(submit.body, { mentions: submit.mentions }) : null;
        if (!fresh || !message) return;
        this.threadCreate.emit({ anchor: fresh.anchor, message });
        this.requestAgents(undefined, fresh.anchor, message, []);
        this.closeNewThread();
    }

    /** Close the new thread's composer (it held focus: it was posted or cancelled); focus goes back to the body, not the page. */
    protected closeNewThread(): void {
        this.newThread.set(null);
        this.newThreadText.set('');
    }

    /** The composer was open at the last check. */
    private composerOpen = false;
    /**
     * When the composer goes while it holds focus (posted, cancelled, a new diff, writing
     * revoked), focus goes back to the body: the reader keeps their place in the diff.
     */
    protected readonly keepComposerFocus = effect(() => {
        // Server rendering has no document; there is no focus to keep there.
        if (!this.browser) return;
        const open = this.newThread() !== null;
        const closed = this.composerOpen && !open;
        this.composerOpen = open;
        // A view effect runs before the view renders the change, so the composer is still there to ask.
        const held = ownElement(this.element.nativeElement, '[data-slot="diff-viewer-new-thread"]')?.contains(document.activeElement);
        if (!closed || !held) return;
        afterNextRender(
            () => {
                if (document.activeElement === null || document.activeElement === document.body) this.focusBody();
            },
            { injector: this.injector },
        );
    });

    /** Focus the new thread's text field; `false` when it is not rendered yet. */
    private focusNewThread(): boolean {
        const field = ownElement(this.element.nativeElement, '[data-slot="diff-viewer-new-thread"] textarea');
        field?.focus({ preventScroll: true });
        const shown = !field || this.revealInRail(field);
        // Optional call: jsdom, where a consumer's tests run, has no scrollIntoView.
        field?.scrollIntoView?.({ block: 'nearest' });
        return field !== null && shown;
    }

    /**
     * Scroll a virtual body so a rail thread shows: stacking can put it below the lines a
     * navigation scrolled to, and the rail clips, so the page's own scrollIntoView cannot reach it.
     * `false` while it cannot show yet: the room below the last line grows a render later, and
     * the caller tries again then.
     */
    protected revealInRail(element: HTMLElement): boolean {
        const port = this.railPort;
        if (!port || !element.closest('[data-slot="diff-viewer-rail"]')) return true;
        const view = port.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        if (box.bottom > view.bottom) port.scrollTop += Math.min(box.bottom - view.bottom, box.top - view.top);
        else if (box.top < view.top) port.scrollTop -= view.top - box.top;
        this.shiftRail();
        const placed = element.getBoundingClientRect();
        return placed.top >= view.top - 1 && (placed.bottom <= view.bottom + 1 || placed.top <= view.top + 1);
    }

    /** Show the "Comment" button beside a selection of code the reader may comment on, else hide it. */
    private onSelectionChange(): void {
        // Not while a press is held: mid-drag the button would land under the pointer.
        const found = this.pointerHeld ? null : this.selectedRange();
        const current = this.selectionComment();
        // Unchanged (a drag over the same text, or a selection elsewhere on the page): nothing to render.
        if (JSON.stringify(found) === JSON.stringify(current)) return;
        this.selectionComment.set(found);
    }

    /** What the document's selection anchors in this body, and where its end is on screen; `null` when not code here. */
    private selectedRange(): SelectionComment | null {
        const selection = document.getSelection();
        const body = this.bodyRef()?.nativeElement;
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !body) return null;
        const ranges = Array.from({ length: selection.rangeCount }, (...[, i]) => selection.getRangeAt(i));
        if (!ranges.some((range) => range.intersectsNode(body))) return null;
        // A stranded end would silently shrink the anchor to the rows the range still covers.
        if (ranges.some((range) => stranded(body, range.startContainer) || stranded(body, range.endContainer))) return null;
        // An end dragged into the rail, which follows all the code, would take in every line after the start.
        if (ranges.some((range) => inRail(body, range.startContainer) || inRail(body, range.endContainer))) return null;
        const column = this.effectiveMode() === 'split' ? selectionColumn(selection.anchorNode, body.dataset['selectSide']) : null;
        const range = selectionAnchor(ranges, body, column, (side, line) => this.lineText(side, line));
        // Offered only where a thread can start: not over a placeholder, whose lines the diff does not hold.
        if (!range || !anchorOf(this.result().rows, range)) return null;
        const place = buttonPlace(body, ranges);
        return place ? { range, ...place } : null;
    }

    /** The text of line `line` on `side` as the diff holds it. */
    private lineText(side: DiffAnchorSide, line: number): string | undefined {
        const at = this.rowsByLine()[side].at(line);
        const row = at === undefined ? undefined : this.result().rows[at];
        return side === 'old' ? row?.oldLine : row?.newLine;
    }

    /** A press that started in the body is held: a selection may still be growing. */
    private pointerHeld = false;

    /** The press ended: a selection made by dragging is final, so its button may show. */
    private onPointerRelease(): void {
        if (!this.pointerHeld) return;
        this.pointerHeld = false;
        this.onSelectionChange();
    }

    /** On a touch screen a tap chooses a row, so its "+" shows: there is no hover to reveal it. */
    protected onBodyPointerUp(event: PointerEvent): void {
        // On the press, not on focus: Safari does not focus a pressed button.
        this.holdGutterFocus(event.target);
        // A long-press that selected text is a selection, not a tap on the row.
        if (event.pointerType !== 'touch' || !(event.target instanceof Element) || document.getSelection()?.isCollapsed === false) return;
        const body = event.currentTarget as HTMLElement;
        if (closestIn(body, event.target, 'button, a, input, textarea, select, [data-slot="diff-viewer-thread-line"], [data-slot="diff-viewer-rail"]')) return;
        this.armedLine.set(closestIn(body, event.target, '[data-slot="diff-viewer-row"]')?.dataset['line'] ?? null);
    }

    /**
     * The width the body shows lines in: its scroll container's, less a vertical scrollbar. An
     * inline thread is this wide, so its end never slides under the scrollbar.
     */
    protected readonly scrollportWidth = signal<number | null>(null);
    protected readonly watchScrollport = effect((onCleanup) => {
        const body = this.bodyRef()?.nativeElement;
        this.virtualScroll();
        if (!body || typeof ResizeObserver !== 'function') return;
        const port = body.querySelector<HTMLElement>('[data-slot="virtual-scroll"]') ?? body;
        const measure = (): void => this.scrollportWidth.set(port.clientWidth);
        // Measured once the body has laid out, not on the observer's first callback, which comes a frame late.
        const first = afterNextRender(measure, { injector: this.injector });
        const observer = new ResizeObserver(measure);
        observer.observe(port);
        onCleanup(() => {
            first.destroy();
            observer.disconnect();
        });
    });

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

    /**
     * Focus and announce the next shown thread; stays on the last one. From a thread since hidden
     * by the filter or removed by the app, it goes on from where that thread rendered.
     */
    nextThread(): void {
        this.goToThread(this.threadStep(1));
    }

    /** Focus and announce the previous shown thread; stays on the first one. */
    previousThread(): void {
        this.goToThread(this.threadStep(-1));
    }

    /** Record which shown thread holds focus, for {@link keepThreadFocus}. */
    protected onBodyFocusIn(event: FocusEvent): void {
        this.holdGutterFocus(event.target);
        const target = closestOwn(this.element.nativeElement, event.target, '[data-slot="diff-viewer-thread"]');
        const thread = this.threadOrder().find((shown) => shown.id === target?.dataset['thread']);
        this.focusedThread = thread ? { ...this.hold(thread), rows: this.rows() } : null;
    }

    /**
     * A "+" took focus or a press: it is the gutter's tab stop from now on, so a scroll that
     * changes the fallback stop never takes the stop off the "+" that has focus. Both, since
     * Safari does not focus a pressed button.
     */
    private holdGutterFocus(target: EventTarget | null): void {
        if (!(target instanceof HTMLElement) || target.dataset['slot'] !== 'diff-viewer-add-comment' || !isOwn(this.element.nativeElement, target)) return;
        const { lineId, side } = plusOf(target);
        const held = this.gutterFocus();
        if (lineId && isLineSide(side) && (held?.lineId !== lineId || held.side !== side)) this.gutterFocus.set({ lineId, side });
    }

    /**
     * Forget the focus record after a loss to nowhere, unless the window only lost focus (the
     * control still has it). A thread leaving needs no record by now: {@link keepThreadFocus} took
     * it when the thread left the order, before its DOM went.
     */
    private forgetFocusUnlessWindowBlur(from: Element, held: FocusedThread | null): void {
        // A record made since (focus landed on another thread) is not this loss's to clear.
        if (held && this.focusedThread === held && document.activeElement !== from) this.focusedThread = null;
    }

    /** Focus left the body: no thread holds it; see {@link forgetFocusUnlessWindowBlur} for focus lost to nowhere. */
    protected onBodyFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        const body = event.currentTarget;
        if (next instanceof Node && body instanceof Node && !body.contains(next)) {
            this.focusedThread = null;
            return;
        }
        const from = event.target;
        if (next === null && from instanceof Element) {
            const held = this.focusedThread;
            queueMicrotask(() => this.forgetFocusUnlessWindowBlur(from, held));
        }
    }

    /** Show other threads, and say how many now show. */
    setThreadFilter(filter: DiffThreadFilter): void {
        this.threadFilter.set(filter);
        const count = this.shownThreads().length;
        const t = this.t();
        if (count === 0) this.status.set(t.threadsNone);
        else this.status.set(count === 1 ? t.threadsShownOne : interpolate(t.threadsShown, { count }));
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

    /**
     * Put the original text, the modified text, or a unified patch of the two on the clipboard.
     * A side is the input text verbatim; the patch compares the texts exactly (the ignore options
     * shape only what is shown) and names the sides by {@link oldLabel} and {@link newLabel}. A
     * precomputed {@link diff} is written as it was computed, ignore options included. Texts
     * without a difference put nothing on the clipboard and announce "No changes".
     */
    copy(target: DiffCopyTarget): void {
        const text = target === 'patch' ? this.patchText() : this.sideText(target);
        if (target === 'patch' && text === '') {
            this.copied.set(null);
            this.status.set(this.t().noChanges);
            return;
        }
        this.writeClipboard(text, target);
    }

    /** Open the find bar (or return to it) with its text selected. */
    openFind(): void {
        if (!this.findOpen()) {
            const root = this.element.nativeElement;
            const active = document.activeElement;
            this.findReturn = active instanceof HTMLElement && root.contains(active) ? active : null;
        }
        this.findOpen.set(true);
        afterNextRender(() => this.findBar()?.focus(), { injector: this.injector });
    }

    /**
     * Close the find bar and give focus back to where find was opened from (else the search
     * button, else the body). The run showing the last match stays open: the reader is on it.
     */
    closeFind(): void {
        this.findOpen.set(false);
        this.findOpened = null;
        this.landedSearch = null;
        const back = this.findReturn;
        this.findReturn = null;
        afterNextRender(
            () => {
                const root = this.element.nativeElement;
                const toggle = ownElement(root, '[data-slot="diff-viewer-find-toggle"] button');
                const body = ownElement(root, SCROLL_REGION);
                const opener = back?.isConnected && root.contains(back) ? back : null;
                (opener ?? toggle ?? body)?.focus();
            },
            { injector: this.injector },
        );
    }

    /** Go to the next find match, wrapping round after the last. */
    nextMatch(): void {
        this.goToMatch(this.findIndex() + 1);
    }

    /** Go to the previous find match, wrapping round before the first. */
    previousMatch(): void {
        this.goToMatch(this.findIndex() - 1);
    }

    protected interpolateCount(template: string, count: number): string {
        return interpolate(template, { count });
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
        // The keys of a viewer an app shows in a thread are that viewer's.
        if (!isOwn(this.element.nativeElement, event.target)) return;
        if (isFindShortcut(event) && !foreignField(event.target)) {
            event.preventDefault();
            this.openFind();
            return;
        }
        if (this.onGutterKey(event)) {
            event.preventDefault();
            return;
        }
        // Alt+↑/↓ belongs to a form control in a projected header (a native select opens on it).
        // Only the bare Alt chord: Ctrl/Shift/Meta+Alt+arrows belong to the OS and assistive tech.
        if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || ownsArrowKeys(event.target)) return;
        if (event.key === 'ArrowDown') this.nextChange();
        else if (event.key === 'ArrowUp') this.previousChange();
        else return;
        event.preventDefault();
    }

    protected copyChange(index: number, side: 'old' | 'new'): void {
        const block = this.blocks()[index];
        this.writeClipboard(sideLines(this.rows(), block.start, block.end, side), `${index}:${side}`);
    }

    /** The side of change `index` that was just copied, for its "Copied" state. */
    protected changeCopied(index: number): 'old' | 'new' | null {
        const copied = this.copied();
        if (copied === `${index}:old`) return 'old';
        return copied === `${index}:new` ? 'new' : null;
    }

    /**
     * Pin a split selection to the column the press went down in (a cell or its line number);
     * a press elsewhere (a collapse bar) leaves both columns selectable. Written straight to the
     * body, not through a binding: without zone.js a binding lands after the mousedown that starts
     * the selection, which would still meet the other column's user-select: none.
     */
    protected onPointerDown(event: PointerEvent): void {
        this.pointerHeld = true;
        if (this.effectiveMode() !== 'split') return;
        const body = event.currentTarget as HTMLElement;
        // A press on a bar spanning both columns (a change's copy bar, a collapse bar) pins the
        // column under the pointer, so what is highlighted is what is copied.
        const own = isOwn(this.element.nativeElement, event.target);
        const side = (own ? cellSide(event.target as Node | null) : undefined) ?? columnAt(body, event.clientX);
        if (side) body.dataset['selectSide'] = side;
        else delete body.dataset['selectSide'];
    }

    /** A selection inside the body copies as code: no signs, numbers or prefixes, one split column. */
    protected onCopy(event: ClipboardEvent): void {
        const selection = document.getSelection();
        const body = event.currentTarget as HTMLElement;
        if (!selection || selection.rangeCount === 0 || !event.clipboardData) return;
        const ranges = Array.from({ length: selection.rangeCount }, (...[, i]) => selection.getRangeAt(i));
        // A selection reaching outside the body is the page's, and one inside a thread is prose:
        // copy either as the browser would.
        if (!ranges.every((range) => body.contains(range.commonAncestorContainer))) return;
        if (ranges.some((range) => inThread(body, range.commonAncestorContainer))) return;
        // One end in the rail spans all the code after the other: copy what the browser shows selected.
        if (ranges.some((range) => inRail(body, range.startContainer) || inRail(body, range.endContainer))) return;
        const column = this.effectiveMode() === 'split' ? selectionColumn(selection.anchorNode, body.dataset['selectSide']) : null;
        const text = selectedCode(ranges, body, column);
        if (text === null) return;
        event.clipboardData.setData('text/plain', text);
        event.preventDefault();
    }

    /** What a thread shows and its actions. Every action only emits (D2). */
    private threadContext(thread: DiffThread, shared: ContextInputs): DiffThreadContext {
        const suggestion = activeSuggestion(thread);
        const agents = threadAgents(thread, shared.known);
        let patched: { text: string | undefined } | null = null;
        let blocked: { value: DiffAcceptBlock | null } | null = null;
        // Applied on first read only: a thread without its Accept button on screen never patches the file.
        const suggestedText = (): string | undefined => {
            patched ??= { text: suggestion && shared.newText !== null ? applySuggestion(shared.newText, thread) : undefined };
            return patched.text;
        };
        return {
            $implicit: thread,
            thread,
            agents,
            suggestion,
            get suggestedText() {
                return suggestedText();
            },
            get acceptBlock() {
                blocked ??= { value: acceptBlock(thread, suggestion, shared.newText, suggestedText) };
                return blocked.value;
            },
            canWrite: shared.canWrite,
            currentUser: shared.currentUser,
            mentionable: shared.canWrite ? shared.known : [],
            reply: (body, options) => this.postReply(thread, agents, body, options),
            resolve: () => this.setThreadState(thread, 'resolved'),
            reopen: () => this.setThreadState(thread, 'open'),
            edit: (message, body, options) => {
                const text = postedBody(body);
                if (!this.ownMessage(message) || text === '') return;
                const mentions = this.mentionsOf(text, options?.mentions);
                this.messageEdit.emit({ thread, message, body: text, mentions });
                this.requestNewlyMentioned(thread, agents, { ...message, body: text, mentions });
            },
            remove: (message) => {
                if (this.ownMessage(message)) this.messageDelete.emit({ thread, message });
            },
            accept: () => {
                const text = suggestedText();
                if (shared.canWrite && suggestion && text !== undefined) this.suggestionAccept.emit({ thread, message: suggestion, text });
            },
            decline: () => {
                if (shared.canWrite && suggestion) this.suggestionDecline.emit({ thread, message: suggestion });
            },
        };
    }

    /** A message the reader is about to post, or `null` when they may not write. */
    private draftMessage(body: string, options: DiffReplyOptions = {}): DiffNewMessage | null {
        const author = this.currentUser();
        const text = postedBody(body);
        if (!this.canWrite() || !author || text === '') return null;
        const named = this.mentionsOf(text, options.mentions);
        const mentions = named.length ? { mentions: named } : {};
        const replyTo = options.replyTo === undefined ? {} : { replyTo: options.replyTo };
        return { author, body: text, createdAt: new Date().toISOString(), ...replyTo, ...mentions };
    }

    private postReply(thread: DiffThread, agents: readonly DiffAuthor[], body: string, options?: DiffReplyOptions): void {
        const message = this.draftMessage(body, options);
        if (!message) return;
        this.messageCreate.emit({ thread, message });
        this.requestAgents(thread, thread.anchor, message, agents);
    }

    /**
     * Ask each agent of the thread, and each agent the message mentions, to answer, once each
     * (D12, D15). Only a person's message asks: an agent's own message never calls agents.
     */
    private requestAgents(thread: DiffThread | undefined, anchor: DiffThread['anchor'], message: DiffNewMessage, inThread: readonly DiffAuthor[]): void {
        if (message.author.kind !== 'person') return;
        const known = new Map(this.agents().map((agent) => [agent.id, agent]));
        const asked = new Map(inThread.map((agent) => [agent.id, agent]));
        for (const id of message.mentions ?? []) {
            const agent = known.get(id);
            if (agent?.kind === 'agent' && !asked.has(id)) asked.set(id, agent);
        }
        for (const agent of asked.values()) this.agentReplyRequest.emit({ thread, anchor, message, agent });
    }

    /**
     * The agents a message names: the composer's, which knows the reader's picks, or read from
     * the body when a custom template posts without them, so no caller loses or invents one.
     */
    private mentionsOf(body: string, given: readonly string[] | undefined): string[] {
        return given ? [...given] : mentionedAgents(body, this.agents());
    }

    /**
     * An edit asks only the agents its new body brings into the thread (D15). The thread's agents,
     * an agent mentioned before among them, were already asked when the message was posted.
     */
    private requestNewlyMentioned(thread: DiffThread, inThread: readonly DiffAuthor[], message: DiffMessage): void {
        if (message.author.kind !== 'person') return;
        const known = new Map(this.agents().map((agent) => [agent.id, agent]));
        const asked = new Set(inThread.map((agent) => agent.id));
        for (const id of new Set(message.mentions)) {
            const agent = known.get(id);
            if (agent?.kind === 'agent' && !asked.has(id)) this.agentReplyRequest.emit({ thread, anchor: thread.anchor, message, agent });
        }
    }

    private setThreadState(thread: DiffThread, state: DiffThreadState): void {
        if (this.canWrite() && thread.state !== state) this.threadResolve.emit({ thread, state });
    }

    /** The reader wrote `message`, so they may edit or delete it. */
    private ownMessage(message: DiffMessage): boolean {
        const user = this.currentUser();
        return this.canWrite() && message.author.id === user?.id;
    }

    /** Every copy either says it copied or says it could not: a silent miss would be pasted as if it had. */
    private writeClipboard(text: string, key: string): void {
        const failed = (): void => {
            this.copied.set(null);
            this.status.set(this.t().copyFailed);
        };
        // No clipboard API off a secure origin (plain http): nothing can be copied.
        if (!navigator.clipboard) {
            failed();
            return;
        }
        navigator.clipboard.writeText(text).then(() => {
            clearTimeout(this.copiedTimer);
            this.copied.set(key);
            this.copiedTimer = setTimeout(() => this.copied.set(null), COPIED_MS);
        }, failed);
    }

    /**
     * One side as the consumer gave it: the input text verbatim (line endings, BOM and final
     * newline kept), or, for a precomputed `diff` that carries only lines, its lines joined. A
     * `collapsed` placeholder holds a label, not a line of the file, so it adds nothing.
     */
    private sideText(side: 'old' | 'new'): string {
        if (this.diff() === undefined) return side === 'old' ? this.oldText() : this.newText();
        return this.result()
            .rows.flatMap((row) => {
                const text = side === 'old' ? row.oldLine : row.newLine;
                return text === undefined || row.kind === 'collapsed' ? [] : [text];
            })
            .join('\n');
    }

    /**
     * The texts as a unified patch. Given texts are compared again exactly, so whitespace or case
     * the view ignores still reaches the patch; a precomputed `diff` is written as it is.
     */
    private patchText(): string {
        const given = this.diff();
        const oldName = this.oldLabel() ?? 'a';
        const newName = this.newLabel() ?? 'b';
        if (given) return formatPatch(given.rows, given.hunks, { oldName, newName });
        return textPatch(this.oldText(), this.newText(), { oldName, newName, context: this.context(), maxCost: this.maxCost() });
    }

    /**
     * Make match `index` current (wrapping round either end), open the file and the unchanged run
     * it sits in, and scroll it into view the way change navigation does. Focus stays in the find
     * field, so Enter keeps going.
     */
    private goToMatch(index: number): void {
        const { matches } = this.findResult();
        if (matches.length === 0) return;
        const wrapped = (index + matches.length) % matches.length;
        const match = matches[wrapped];
        this.findIndex.set(wrapped);
        this.landedMatch = match;
        if (this.folded()) this.toggleCollapsed();
        this.foldBackFindRun(match.row);
        const gap = this.gaps().find((g) => match.row >= g.start && match.row < g.end);
        if (gap) {
            const before = this.expansions().get(gap.key);
            this.openGap(gap, gap.end - gap.start, 0);
            this.findOpened = { runs: this.runs(), key: gap.key, before, set: this.expansions().get(gap.key) };
        }
        const lineIndex = this.lines().findIndex((line) => line.id === match.lineId);
        const ticket = ++this.navigation;
        // Wait one render: the mark of the new match is painted then, not before.
        afterNextRender(
            () => this.landWhenRendered(ticket, lineIndex, FOCUS_ATTEMPTS, () => this.showMatch(match.lineId), () => this.findIndex() === wrapped),
            { injector: this.injector },
        );
    }

    /**
     * Where the last match landed on sits in the current list: the same cell, else the same row and
     * column, else the first match from its row on (unified reads an unchanged row's new text only),
     * else 0.
     */
    private indexOfLanded(): number {
        const landed = this.landedMatch;
        if (!landed) return 0;
        const matches = this.findResult().matches;
        const same = matches.findIndex((m) => m.row === landed.row && m.start === landed.start && m.side === landed.side);
        if (same >= 0) return same;
        const sameRow = matches.findIndex((m) => m.row === landed.row && m.start === landed.start);
        if (sameRow >= 0) return sameRow;
        return Math.max(0, matches.findIndex((m) => m.row >= landed.row));
    }

    /** Fold back the run find opened for the last match, unless row `row` is in it or the reader has changed it since. */
    private foldBackFindRun(row: number): void {
        const opened = this.findOpened;
        // A new diff (new runs) dropped every opening already.
        if (opened?.runs !== this.runs()) return;
        const run = opened.runs.find((r) => r.start === opened.key);
        if (run && row >= run.start && row < run.end) return;
        this.findOpened = null;
        if (this.expansions().get(opened.key) !== opened.set) return;
        const next = new Map(this.expansions());
        if (opened.before) next.set(opened.key, opened.before);
        else next.delete(opened.key);
        this.expansions.set(next);
    }

    /** Bring the current match on line `lineId` into view; `false` when it is not rendered yet. */
    private showMatch(lineId: string): boolean {
        const mark = ownElement(this.element.nativeElement, `[data-line="${lineId}"] [data-match="current"]`);
        // Optional call: jsdom, where a consumer's tests run, has no scrollIntoView.
        mark?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
        return mark !== null;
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
        const bar = ownElement(root, `[data-gap="${key}"] [data-slot="diff-viewer-expand"] button`);
        const body = ownElement(root, SCROLL_REGION);
        (bar ?? body)?.focus();
    }

    private goToThread(index: number): void {
        const order = this.threadOrder();
        const thread = order.at(index);
        if (!thread || !this.threadsNavigable()) return;
        this.currentThread.set(this.hold(thread));
        this.status.set(threadAnnouncement(this.t(), thread, index, order.length));
        const lineIndex = this.lineIndexOf(`t:${thread.id}`);
        this.landWhenRendered(++this.navigation, lineIndex, FOCUS_ATTEMPTS, () => this.focusThread(thread.id), () => this.currentThread()?.thread.id === thread.id);
    }

    /** The shown thread one step from the current one, staying at either end; from one no longer shown, the nearest past its place. */
    private threadStep(step: 1 | -1): number {
        const order = this.threadOrder();
        const current = this.currentThread();
        if (!current) return 0;
        const at = order.findIndex((thread) => thread.id === current.thread.id);
        if (at !== -1) return Math.min(Math.max(at + step, 0), order.length - 1);
        return this.nearPlace(this.placeOf(current), step);
    }

    /** The index of the shown thread nearest after (`1`) or before (`-1`) `place`, else the end that way. */
    private nearPlace(place: ThreadPlace, step: 1 | -1): number {
        const order = this.threadOrder();
        const after = order.findIndex((thread) => comparePlaces(this.placeOf(this.hold(thread)), place) > 0);
        if (step === 1) return after === -1 ? order.length - 1 : after;
        return Math.max((after === -1 ? order.length : after) - 1, 0);
    }

    /** A thread and its position in {@link threads}, to place it even after the app removes it. */
    private hold(thread: DiffThread): HeldThread {
        return { thread, input: this.threads().indexOf(thread) };
    }

    /**
     * Where a thread renders now, in this mode and these rows, as a key that sorts the way
     * {@link viewLines} lays threads out: a split row holds both sides; in unified a change block
     * lists its old lines before its new ones; threads after one line keep their input order. A
     * thread the app removed sits just before the one that took its input position.
     */
    private placeOf({ thread, input: was }: HeldThread): ThreadPlace {
        const rows = this.result().rows;
        const row = threadRow(this.rowsByLine(), rows.length, thread.anchor) ?? -1;
        const now = this.threads().indexOf(thread);
        const input = now === -1 ? was - 0.5 : now;
        const block = this.blockStarts().at(row);
        if (this.effectiveMode() === 'split' || block === undefined || row < 0) return [row, 0, row, input];
        const { side } = thread.anchor;
        const holds = side === 'old' ? rows[row].oldNo !== undefined : rows[row].newNo !== undefined;
        const shown = holds ? side : otherSide(side);
        return [block, shown === 'old' ? 0 : 1, row, input];
    }

    /** Land focus on the thread that now follows `held` (or the last), else on the body, and announce it. */
    private refocusThread(held: HeldThread): void {
        const active = document.activeElement;
        if (active !== null && active !== document.body) return;
        this.focusedThread = null;
        const order = this.threadOrder();
        if (order.length === 0) {
            this.status.set(this.t().threadsNone);
            this.focusBody();
            return;
        }
        this.goToThread(this.nearPlace(this.placeOf(held), 1));
    }

    /** Where a thread's line renders in {@link lines}: its own line inline, the line it follows in the rail. */
    private lineIndexOf(threadLine: string): number {
        const target = this.railEntries().find((entry) => entry.line.id === threadLine)?.row ?? threadLine;
        return this.lines().findIndex((line) => line.id === target);
    }

    /**
     * Place the rail's threads top to bottom, none overlapping the one above. A thread's line is
     * measured while rendered; a virtual body remembers where it was, so a thread still on screen
     * stays, and the threads below it stay pushed down, after its line scrolls out of the window.
     */
    private measureRail(): void {
        const track = this.railTrack()?.nativeElement;
        const code = this.railCode();
        const entries = untracked(this.railEntries);
        if (!track || !code || entries.length === 0) {
            this.railTops.set(new Map());
            this.railLineTops.set(new Map());
            this.railExtent.set(0);
            return;
        }
        const seen = this.railMemory();
        const origin = track.getBoundingClientRect().top;
        // Within the code only: a thread's markdown may hold rows of a diff of its own.
        const lines = elementsBy(code, '[data-slot="diff-viewer-row"], [data-slot="diff-viewer-collapsed"]', 'line');
        const threads = elementsBy(track, '[data-slot="diff-viewer-rail-thread"]', 'railLine');
        this.observeRail(new Set(threads.values()));
        this.followRailAnchor(lines, origin, seen);
        const measured = entries.map((entry): RailMeasure => {
            const line = lines.get(entry.row);
            const known = seen.get(entry.line.id);
            const want = line ? line.getBoundingClientRect().top - origin : known?.want;
            const height = threads.get(entry.line.id)?.offsetHeight ?? known?.height ?? 0;
            if (want !== undefined) seen.set(entry.line.id, { want, height });
            return { entry, rendered: line !== undefined, want, height };
        });
        const { tops, lineTops, floor } = stackRail(measured, this.railView());
        this.railTops.set(tops);
        this.railLineTops.set(lineTops);
        // Whole pixels: a fractional height the body grows to can come back a fraction off, and re-place forever.
        this.railExtent.set(Math.ceil(floor));
        this.railRoom = this.railPort?.firstElementChild instanceof HTMLElement ? this.railPort.firstElementChild.offsetHeight : 0;
    }

    /**
     * Keep remembered places true when a virtual body moves its rendered lines: re-measuring rows
     * above them (estimated until rendered) shifts those lines, and everything below them, alike.
     * Remembered places below the first line seen last time move with it; those above stay.
     */
    private followRailAnchor(lines: ReadonlyMap<string, HTMLElement>, origin: number, seen: Map<string, { want: number; height: number }>): void {
        const before = this.railAnchor;
        const [first] = lines;
        this.railAnchor = first ? { id: first[0], want: first[1].getBoundingClientRect().top - origin } : null;
        const now = before ? lines.get(before.id) : undefined;
        if (!before || !now) return;
        const shift = now.getBoundingClientRect().top - origin - before.want;
        if (Math.abs(shift) < 0.5) return;
        for (const [id, place] of seen) if (place.want > before.want) seen.set(id, { ...place, want: place.want + shift });
    }
    /** The first rendered line at the last measure, and where it was. */
    private railAnchor: { readonly id: string; readonly want: number } | null = null;

    /** The element holding the body's lines: the virtual scroller, or the lines' grid; never anything inside the rail. */
    private railCode(): HTMLElement | null {
        return this.bodyRef()?.nativeElement.querySelector<HTMLElement>(':scope > [data-slot="diff-viewer-lines"], :scope > * > [data-slot="virtual-scroll"]') ?? null;
    }

    /** A virtual body's scroll window, with a screen's margin either way, in the rail's coordinates. */
    private railView(): { readonly from: number; readonly to: number } | null {
        const port = this.railPort;
        return port ? { from: port.scrollTop - port.clientHeight, to: port.scrollTop + 2 * port.clientHeight } : null;
    }

    /** The rail's last measured places, kept for as long as the lines they were measured on. */
    private railMemory(): Map<string, { want: number; height: number }> {
        const key = [this.result().rows, this.gaps(), this.effectiveMode(), this.wrapped(), this.hostWidth()];
        if (key.some((part, i) => part !== this.railSeenKey[i])) {
            this.railSeen = new Map();
            this.railSeenKey = key;
        }
        return this.railSeen;
    }
    private railSeen = new Map<string, { want: number; height: number }>();
    private railSeenKey: readonly unknown[] = [];
    /** The virtual body's scroller, which the rail follows; `null` for a body that does not scroll. */
    private railPort: HTMLElement | null = null;
    /** The height of the virtual body's lines, last measured. */
    private railRoom = 0;

    /**
     * Move the rail by the virtual body's scroll, so its threads stay beside their lines, and give
     * the scroll room below the last line for threads stacked past it.
     */
    private shiftRail(): void {
        const track = this.railTrack()?.nativeElement;
        if (!track) return;
        const code = this.railCode();
        this.railPort = code?.dataset['slot'] === 'virtual-scroll' ? code : null;
        track.style.translate = this.railPort ? `0 ${-this.railPort.scrollTop}px` : '';
        // The scroller belongs to ui-virtual-scroll: its end padding is ours only while the rail is, and the rail's cleanup removes it.
        this.railPort?.style.setProperty('padding-block-end', `${Math.max(0, untracked(this.railExtent) - this.railRoom)}px`);
    }

    /** Focus the body's scroll region, where the keyboard reads the diff from. */
    private focusBody(): void {
        ownElement(this.element.nativeElement, SCROLL_REGION)?.focus({ preventScroll: true });
    }

    /** Focus a thread's region and bring it into view; `false` when it is not rendered yet. */
    private focusThread(id: string): boolean {
        // Matched by dataset, not a selector built from the id: jsdom, where a consumer's tests run, has no CSS.escape.
        const thread = ownElements(this.element.nativeElement, '[data-slot="diff-viewer-thread"]').find(
            (element) => element.dataset['thread'] === id,
        );
        const frame = thread?.querySelector<HTMLElement>('[data-slot="diff-viewer-thread-frame"]') ?? null;
        frame?.focus({ preventScroll: true });
        const shown = !thread || this.revealInRail(thread);
        frame?.scrollIntoView?.({ block: 'center', inline: 'start' });
        return frame !== null && shown;
    }

    private goToChange(index: number): void {
        const total = this.changeTotal();
        if (!this.navigable()) return;
        this.changeIndex.set(index);
        // The reader moved on: the tab stop follows to the change's "+".
        this.gutterFocus.set(null);
        this.status.set(interpolate(this.t().changePosition, { index: index + 1, total }));
        this.changeFocus.emit({ index, total });
        const lineIndex = this.lines().findIndex((line) => (line.type === 'split' || line.type === 'unified') && line.change === index);
        this.landWhenRendered(++this.navigation, lineIndex, FOCUS_ATTEMPTS, () => this.focusChange(index), () => this.changeIndex() === index);
    }

    /**
     * Scroll a virtualized line into the window and `land` on it once rendered. Each render
     * measures more rows, so an offset estimated over unmeasured rows may miss: scroll again and
     * retry. `wanted` says the target is still the one asked for.
     */
    private landWhenRendered(ticket: number, lineIndex: number, attempts: number, land: () => boolean, wanted: () => boolean): void {
        // A newer navigation, or a new diff (which resets the position), owns scroll and focus now.
        if (ticket !== this.navigation || !wanted()) return;
        this.virtualScroll()?.scrollToIndex(lineIndex);
        if (land() || attempts === 0) return;
        afterNextRender(() => this.landWhenRendered(ticket, lineIndex, attempts - 1, land, wanted), { injector: this.injector });
    }

    /** Focus the change's first line and bring it into view; `false` when it is not rendered yet. */
    private focusChange(index: number): boolean {
        const target = ownElement(this.element.nativeElement, `[data-change="${index}"]`);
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

/** What {@link DiffViewerComponent.expansions} follows: the runs, the rows they index, and the settings that shape them. */
interface ExpansionSource {
    readonly runs: readonly UnchangedRun[];
    readonly rows: readonly DiffRow[];
    readonly layout: string;
}

/** Unchanged runs with the same bounds, in order. */
function sameRuns(a: readonly UnchangedRun[], b: readonly UnchangedRun[]): boolean {
    return a.length === b.length && a.every((run, i) => run.start === b[i].start && run.end === b[i].end);
}

/** What every thread context reads besides its thread. */
interface ContextInputs {
    readonly known: readonly DiffAuthor[];
    readonly canWrite: boolean;
    readonly currentUser: DiffAuthor | undefined;
    readonly newText: string | null;
}

const CONTEXT_KEYS: readonly (keyof ContextInputs)[] = ['known', 'canWrite', 'currentUser', 'newText'];

/** The header's open-thread count keys, most urgent first. */
type ThreadCountKey = 'error' | 'warning' | 'info' | 'none';
const THREAD_COUNT_KEYS: readonly ThreadCountKey[] = ['error', 'warning', 'info', 'none'];

/** Count the threads, and the open ones per severity. */
function countThreads(threads: readonly DiffThread[]): DiffThreadCounts {
    const counts = { total: threads.length, open: 0, error: 0, warning: 0, info: 0, none: 0 };
    for (const thread of threads) {
        if (thread.state === 'resolved') continue;
        counts.open++;
        counts[knownSeverity(thread.severity) ?? 'none']++;
    }
    return counts;
}

function severityLabel(t: DiffViewerLocale, key: ThreadCountKey): string {
    if (key === 'none') return t.noSeverity;
    return severityName(t, key);
}

/** Why a suggestion cannot be accepted, or `null` when it can (or there is none). */
function acceptBlock(
    thread: DiffThread,
    suggestion: DiffMessage | undefined,
    newText: string | null,
    patched: () => string | undefined,
): DiffAcceptBlock | null {
    if (!suggestion) return null;
    if (newText === null) return 'no-text';
    if (thread.anchor.side === 'old') return 'old-side';
    return patched() === undefined ? 'stale' : null;
}

/** Room kept between the selection's button and the viewport's edge, in px. */
const SELECTION_BUTTON_ROOM = 104;

/** The line id of the new thread's composer, and the id of the thread standing in for it. */
const NEW_THREAD_LINE = 'new-thread';
/** The space between two rail threads, in px. */
const RAIL_GAP = 8;

/** A thread in the rail: its line, the line it follows, and its number (none for a thread being started). */
interface RailEntry {
    readonly line: DiffThreadLine;
    readonly row: string;
    readonly number: number | null;
}

/** A rail thread as measured: whether its line is rendered, where that line is (or was), and its height. */
interface RailMeasure {
    readonly entry: RailEntry;
    readonly rendered: boolean;
    readonly want: number | undefined;
    readonly height: number;
}

/**
 * Stack the rail's threads in render order: each level with its line, or below the one above
 * when they would overlap. A thread whose line is not rendered still pushes the ones below it,
 * and is placed only while it is in `view`.
 */
function stackRail(
    measured: readonly RailMeasure[],
    view: { readonly from: number; readonly to: number } | null,
): { tops: Map<string, number>; lineTops: Map<string, number>; floor: number } {
    const tops = new Map<string, number>();
    const lineTops = new Map<string, number>();
    let floor = 0;
    for (const { entry, rendered, want, height } of measured) {
        if (want === undefined) continue;
        const top = Math.max(want, floor);
        floor = top + height + RAIL_GAP;
        if (rendered) lineTops.set(entry.row, want);
        if (rendered || (view && top < view.to && top + height > view.from)) tops.set(entry.line.id, top);
    }
    return { tops, lineTops, floor };
}

/** The body's keyboard scroll region: the virtual scroller, the lines beside a rail, or the body. */
const SCROLL_REGION = '[data-slot="virtual-scroll"], [data-slot="diff-viewer-lines"][tabindex], [data-slot="diff-viewer-body"][tabindex]';

/** The elements under `root` matching `selector`, keyed by a data attribute. */
function elementsBy(root: HTMLElement, selector: string, key: string): Map<string, HTMLElement> {
    const found = new Map<string, HTMLElement>();
    for (const element of ownElements(root, selector)) found.set(element.dataset[key] ?? '', element);
    return found;
}

function sameTops(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
    return a.size === b.size && [...a].every(([id, top]) => Math.abs((b.get(id) ?? Number.NaN) - top) < 0.5);
}

/** The thread being started, and the stand-in thread that places its composer among the lines. */
interface NewThread {
    readonly anchor: DiffAnchor;
    readonly thread: DiffThread;
}

/** What a thread being started lives on: the diff's rows and texts, and whether the reader may write. */
interface NewThreadGround {
    readonly rows: readonly DiffRow[];
    readonly write: boolean;
    /** The texts the rows were diffed from; null for a precomputed diff, which carries only its rows. */
    readonly texts: { readonly oldText: string; readonly newText: string } | null;
}

/**
 * The thread being started, moved from the diff it was started on to `ground` as `anchorThread`
 * moves a thread: null when its lines are rewritten or no longer found in one place, or the rows do not
 * show them. A precomputed diff carries no texts to follow lines through, so there the thread
 * stays only where its lines still read the same.
 */
function movedNewThread(open: NewThread, ground: NewThreadGround, before: NewThreadGround): NewThread | null {
    const side = open.anchor.side === 'old' ? 'oldText' : 'newText';
    const moved = ground.texts && before.texts ? anchorThread(open.thread, ground.texts[side], before.texts[side]) : open.thread;
    // Its own lines rewritten or not found in one place: a copy elsewhere is never taken for them.
    if (moved.outdated) return null;
    const anchor = anchorOf(ground.rows, moved.anchor);
    return anchor?.text === open.anchor.text ? { anchor, thread: { ...open.thread, anchor } } : null;
}

/** The "Comment" button beside a selection: what it anchors, and the viewport point at the selection's end. */
interface SelectionComment {
    readonly range: DiffAnchorRange;
    readonly top: number;
    readonly left: number;
    /** The body reads right to left: the button sits to the left of that point. */
    readonly rtl: boolean;
}

/**
 * Where the selection's button goes: just below the end of the selection, kept on screen. `null`
 * when that end is out of the body's view or off the screen, or the browser cannot
 * measure a range (jsdom, where a consumer's tests run).
 */
function buttonPlace(body: HTMLElement, ranges: readonly Range[]): Pick<SelectionComment, 'top' | 'left' | 'rtl'> | null {
    const rects = ranges.at(-1)?.getClientRects?.();
    const rect = rects?.item(rects.length - 1);
    if (!rect) return null;
    const view = (body.querySelector('[data-slot="virtual-scroll"]') ?? body).getBoundingClientRect();
    if (rect.bottom < Math.max(view.top, 0) || rect.top > Math.min(view.bottom, globalThis.innerHeight)) return null;
    const rtl = getComputedStyle(body).direction === 'rtl';
    // The button is about 6rem wide and 2.75rem tall, and sits after the selection's end.
    const left = rtl ? Math.max(rect.left, SELECTION_BUTTON_ROOM) : Math.min(rect.right, globalThis.innerWidth - SELECTION_BUTTON_ROOM);
    return { top: Math.min(rect.bottom + 4, globalThis.innerHeight - 48), left, rtl };
}

/** Where a thread renders, as a key that sorts in render order (see `DiffViewerComponent.placeOf`). */
type ThreadPlace = readonly number[];

/** The thread holding focus, and the rows it was on. */
type FocusedThread = HeldThread & { readonly rows: readonly DiffRow[] };

/** A thread navigation or focus left, and its index in `threads` then. */
interface HeldThread {
    readonly thread: DiffThread;
    readonly input: number;
}

function comparePlaces(a: ThreadPlace, b: ThreadPlace): number {
    for (const [i, value] of a.entries()) {
        const other = b.at(i) ?? 0;
        if (value !== other) return value - other;
    }
    return 0;
}

/** The thread passes `filter` (other than `all`). People and agents go by who opened the thread. */
function threadShown(thread: DiffThread, filter: Exclude<DiffThreadFilter, 'all'>): boolean {
    switch (filter) {
        case 'open':
        case 'resolved':
            return thread.state === filter;
        case 'outdated':
            return thread.outdated === true;
        // A thread with no message yet has no opener to filter by: both show it.
        case 'people':
            return thread.messages[0]?.author.kind !== 'agent';
        case 'agents':
            return thread.messages[0]?.author.kind !== 'person';
        default:
            return thread.severity === filter;
    }
}

/** "Thread 2 of 5, Error, Resolved, by Review bot": what navigating to a thread says. */
function threadAnnouncement(t: DiffViewerLocale, thread: DiffThread, index: number, total: number): string {
    const author = thread.messages[0]?.author;
    const severity = knownSeverity(thread.severity);
    return [
        interpolate(t.threadPosition, { index: index + 1, total }),
        severity ? severityName(t, severity) : '',
        thread.state === 'resolved' ? t.resolved : '',
        thread.outdated ? t.outdated : '',
        author ? interpolate(t.threadBy, { name: author.name }) : '',
    ]
        .filter(Boolean)
        .join(', ');
}

const otherSide = (side: DiffAnchorSide): DiffAnchorSide => (side === 'old' ? 'new' : 'old');

/** The marks of a row's two sides, or `null` when no thread points at it. */
function rowMarks(marks: ReadonlyMap<string, DiffLineMark>, row: number): Partial<Record<DiffAnchorSide, DiffLineMark>> | null {
    const old = marks.get(markKey(row, 'old'));
    const next = marks.get(markKey(row, 'new'));
    if (old === undefined && next === undefined) return null;
    return { old, new: next };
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

/** Apple platforms, where find is ⌘F and Ctrl+F moves the caret in a text field. */
const APPLE = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

/**
 * Ctrl+F (⌘F on Apple platforms): the browser's find, taken over while focus is inside the
 * viewer. On a layout without Latin letters (Hebrew, Arabic) the key reads as that layout's
 * letter, so the physical F key counts there, as it does for the browser's own shortcut.
 */
function isFindShortcut(event: KeyboardEvent): boolean {
    const modifier = APPLE ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!modifier || event.altKey || event.shiftKey || typeof event.key !== 'string') return false;
    return event.key.toLowerCase() === 'f' || (event.code === 'KeyF' && !/^[a-z]$/i.test(event.key));
}

/** Inputs that hold no text, so Ctrl+F there means find (the default header's Viewed checkbox, say). */
const NON_TEXT_INPUTS: ReadonlySet<string> = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']);

/** A text field of the consumer's (in a projected header, say): its keys stay its own. The find field is the viewer's. */
function foreignField(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const textInput = target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
    const editable = target.isContentEditable || textInput || target instanceof HTMLTextAreaElement;
    return editable && target.closest('[data-slot="diff-viewer-find"]') === null;
}

/**
 * The split column under horizontal position `x`: the old one where an old line number or cell
 * is drawn (left in LTR, right in RTL), else the new one. `undefined` when no row is rendered.
 */
function columnAt(body: HTMLElement, x: number): 'old' | 'new' | undefined {
    const row = body.querySelector('[data-slot="diff-viewer-row"]');
    const parts = row ? Array.from(row.querySelectorAll('[data-side="old"]'), (part) => part.getBoundingClientRect()) : [];
    if (parts.length === 0) return undefined;
    const left = Math.min(...parts.map((rect) => rect.left));
    const right = Math.max(...parts.map((rect) => rect.right));
    return x >= left && x <= right ? 'old' : 'new';
}

/**
 * A selection end a virtual body stranded: inside its scroll but in no rendered item. When the
 * row holding an end is recycled, the browser moves the end to the list around it.
 */
function stranded(body: Element, node: Node): boolean {
    return closestIn(body, node, '[data-slot="virtual-scroll"]') !== null && closestIn(body, node, '.virtual-item') === null;
}

/** A node inside the rail beside the code of `body`. */
function inRail(body: Element, node: Node): boolean {
    return closestIn(body, node, '[data-slot="diff-viewer-rail"]') !== null;
}

/** A node inside a review thread of `body`, whose text is a conversation, not code. */
function inThread(body: Element, node: Node): boolean {
    return closestIn(body, node, '[data-slot="diff-viewer-thread"]') !== null;
}

/** Controls that use Alt+arrows themselves: text fields, native selects, and ARIA comboboxes and listboxes (a `ui-select`). */
const OWNS_ARROW_KEYS = 'input, select, textarea, [role="combobox"], [role="listbox"], [role="option"]';

function ownsArrowKeys(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (target.isContentEditable || target.matches(OWNS_ARROW_KEYS));
}

/** One gutter "+": its line and the side of the cell it sits in. */
interface GutterStop {
    readonly lineId: string;
    readonly side: DiffLineSide;
}

/** The keys that move focus between the gutter's "+" buttons. */
const GUTTER_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'Home', 'End']);

function isCodeLine(line: DiffViewLine | undefined): line is DiffCodeLine {
    return line?.type === 'split' || line?.type === 'unified';
}

function isLineSide(side: string | undefined): side is DiffLineSide {
    return side === 'old' || side === 'new' || side === 'both';
}

/** The line and cell side of a "+" button, read from its row and cell. */
function plusOf(button: HTMLElement | null): { lineId: string | undefined; side: string | undefined } {
    return {
        lineId: button?.closest<HTMLElement>('[data-slot="diff-viewer-row"]')?.dataset['line'],
        side: button?.closest<HTMLElement>('[data-slot="diff-viewer-cell"]')?.dataset['side'],
    };
}

/** The first "+" in `lines[from..to)`, in reading order (split: the old side first). */
function firstStop(lines: readonly DiffViewLine[], from: number, to: number): GutterStop | null {
    for (let index = from; index < to; index++) {
        const line = lines[index];
        if (!isCodeLine(line)) continue;
        const sides: readonly DiffLineSide[] = line.type === 'unified' ? [line.side] : ['old', 'new'];
        const side = sides.find((candidate) => cellCommentAt(line, candidate) !== null);
        if (side) return { lineId: line.id, side };
    }
    return null;
}

/**
 * The "+" that `key` moves to from the one on line `from`'s `side`: the previous or next line's
 * (or the first or last) in the same column, or `null` at the end. Unified has one column, so its
 * lines' own sides; split keeps to `side`.
 */
function gutterTarget(lines: readonly DiffViewLine[], from: number, side: DiffLineSide, key: string): GutterStop | null {
    const backward = key === 'ArrowUp' || key === 'End';
    const step = backward ? -1 : 1;
    let index: number;
    if (key === 'Home') index = 0;
    else if (key === 'End') index = lines.length - 1;
    else index = from + step;
    for (; index >= 0 && index < lines.length && index !== from; index += step) {
        const line = lines[index];
        const at = isCodeLine(line) ? plusInColumn(line, side) : null;
        if (at) return { lineId: line.id, side: at };
    }
    return null;
}

/** The side of `line` whose "+" sits in `side`'s column, or `null` when that column has none on it. */
function plusInColumn(line: DiffCodeLine, side: DiffLineSide): DiffLineSide | null {
    const column = line.type === 'unified' ? line.side : side;
    return cellCommentAt(line, column) ? column : null;
}
