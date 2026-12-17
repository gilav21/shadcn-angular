import {
    Component,
    ChangeDetectionStrategy,
    Directive,
    effect,
    input,
    model,
    output,
    signal,
    computed,
    contentChild,
    inject,
    DestroyRef,
    ElementRef,
    TemplateRef,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { cn, isRtl } from '../../lib/utils';
import { motionScale, prefersReducedMotion } from '../../lib/media';
import { onPointerDrag, pointOf, isDragHeld } from '../../lib/touch';
import { createFlip, type FlipHandle } from '../../lib/flip';
import { startAutoScroll, type AutoScrollController } from '../../lib/auto-scroll';
import { acquireAriaLive, type AriaLiveHandle } from '../../lib/sortable-aria-live';
import { SORTABLE_LOCALES, type SortableLocale } from './sortable.locales';
import { createLocaleBindings, type LocaleInput } from '../../lib/i18n';
import {
    entryDepth,
    peersInGroup,
    registerSortable,
    type AcceptResult,
    type ForeignDropContext,
    type SortableRegistryEntry,
} from '../../lib/sortable-registry';
import { SortableItemComponent } from './sub/sortable-item.component';
import { SortableGhostTemplateDirective } from './sub/sortable-ghost.directive';
import { SortablePlaceholderTemplateDirective } from './sub/sortable-placeholder.directive';
import type {
    SortableAccepts,
    SortableContext,
    SortableDropRejectedEvent,
    SortableForeignHoverEvent,
    SortableLandEffectFn,
    SortableNestedPath,
    SortableOrientation,
    SortablePositionClassFn,
    SortableReorderEvent,
    SortableTrackByFn,
} from './sortable.types';

export { SortableItemComponent };
export type { SortableLocation } from './sortable.types';
export type {
    SortableAccepts,
    SortableContext,
    SortableDropRejectedEvent,
    SortableForeignHoverEvent,
    SortableLandEffectFn,
    SortableNestedPath,
    SortableOrientation,
    SortablePositionClassFn,
    SortableReorderEvent,
    SortableTrackByFn,
};

/**
 * Pre-made land-effect names that consumers can plug into the
 * `[landEffect]` input (added in T4.2). Each one plays a one-shot Web
 * Animations effect whose duration is scaled by `--motion`, and none plays
 * at `--motion: 0` (which the OS reduced-motion setting implies).
 *
 * Consumers may use these names directly OR pass their own class.
 *
 * @example
 *   // In your component:
 *   protected readonly flash = (): string => SORTABLE_LAND_EFFECTS.flash;
 *
 *   <ui-sortable [(items)]="rows" [landEffect]="flash">
 */
export const SORTABLE_LAND_EFFECTS = {
    flash: 'ui-sortable-land-flash',
    pulse: 'ui-sortable-land-pulse',
    shake: 'ui-sortable-land-shake',
    glow:  'ui-sortable-land-glow',
} as const;

/**
 * Name of a built-in land effect, or any custom CSS class string.
 * The `string & {}` intersection keeps the literal-union autocomplete
 * intact while still accepting arbitrary strings.
 */
export type SortableLandEffect =
    | (typeof SORTABLE_LAND_EFFECTS)[keyof typeof SORTABLE_LAND_EFFECTS]
    | (string & {});

/** Marker directive placed on the <ng-template> inside ui-sortable. */
@Directive({
    selector: '[uiSortableItem]',
    standalone: true,
})
export class SortableItemTemplateDirective {
    static ngTemplateContextGuard<T>(
        _dir: SortableItemTemplateDirective,
        _ctx: unknown,
    ): _ctx is SortableContext<T> {
        return true;
    }
}

/** Marks the drag handle inside a row (used when handleOnly is true). */
@Directive({
    selector: '[uiSortableHandle]',
    standalone: true,
    host: {
        class: 'touch-none',
        '(mousedown)': 'onMouseDown($event)',
        '(touchstart)': 'onTouchStart($event)',
    },
})
export class SortableHandleDirective {
    private readonly parent = inject(SortableComponent, { optional: true }) as SortableComponent<unknown> | null;
    private readonly item = inject(SortableItemComponent, { optional: true });

    /**
     * Host `mousedown` handler — begins a pointer drag of the enclosing row.
     * Stops propagation so the row's own `mousedown` doesn't also start a
     * drag, which is what makes `[handleOnly]` restrict dragging to the
     * handle. No-ops outside a `ui-sortable` / `ui-sortable-item` pair.
     */
    onMouseDown(event: MouseEvent): void {
        if (!this.parent || !this.item || event.button !== 0) return;
        event.stopPropagation();
        this.parent.startDrag(this.item.index(), event.clientX, event.clientY, event);
    }

    /**
     * Host `touchstart` counterpart to {@link onMouseDown} — the handle is
     * fully usable on touch-only devices. Calls `preventDefault()` (paired
     * with the host's `touch-none` class) so the gesture drags the row
     * instead of scrolling the page; follows the finger on the handle only.
     */
    onTouchStart(event: TouchEvent): void {
        if (!this.parent || !this.item || event.touches.length === 0) return;
        event.stopPropagation();
        event.preventDefault();
        const { x, y } = pointOf(event);
        this.parent.startDrag(this.item.index(), x, y, event);
    }
}

function containsPoint(el: HTMLElement, x: number, y: number): boolean {
    const r = el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** Moves an item from index `from` to index `to` in a copy of `arr`. */
function moveItem<T>(arr: readonly T[], from: number, to: number): T[] {
    const copy = [...arr];
    const [item] = copy.splice(from, 1);
    copy.splice(to, 0, item);
    return copy;
}

interface Pointer {
    readonly x: number;
    readonly y: number;
}

/** A visual row of a horizontal list: the items `first..last` and the band they cover. */
interface ItemRow {
    first: number;
    last: number;
    top: number;
    bottom: number;
}

/** A horizontal list wraps: items in document order start a new row when one no longer overlaps the row's band. */
function rowsOf(rects: DOMRect[]): ItemRow[] {
    const rows: ItemRow[] = [];
    for (const [index, rect] of rects.entries()) {
        const row = rows.at(-1);
        if (row !== undefined && rect.top < row.bottom && rect.bottom > row.top) {
            row.last = index;
            row.top = Math.min(row.top, rect.top);
            row.bottom = Math.max(row.bottom, rect.bottom);
        } else {
            rows.push({ first: index, last: index, top: rect.top, bottom: rect.bottom });
        }
    }
    return rows;
}

/** The row the pointer is level with, or the closest one. */
function nearestRow(rows: ItemRow[], y: number): ItemRow | undefined {
    const distance = (row: ItemRow): number => Math.max(row.top - y, y - row.bottom, 0);
    return rows.reduce<ItemRow | undefined>(
        (best, row) => (best === undefined || distance(row) < distance(best) ? row : best),
        undefined,
    );
}

/**
 * Computes the drop gap from pointer position against item midpoints.
 * Returns a gap index in `0..rects.length` — `0` means before the first
 * item, `rects.length` means after the last. A horizontal list is matched
 * row by row, right to left when the layout runs that way.
 */
function computeTargetIndex(
    rects: DOMRect[],
    pointer: Pointer,
    orientation: SortableOrientation,
    sourceIndex: number,
    rtl: boolean,
): number {
    const vertical = orientation === 'vertical';
    const row = vertical ? { first: 0, last: rects.length - 1 } : nearestRow(rowsOf(rects), pointer.y);
    if (row === undefined) return 0;
    for (let i = row.first; i <= row.last; i++) {
        if (i === sourceIndex) continue;
        const rect = rects[i];
        if (vertical) {
            if (pointer.y < rect.top + rect.height / 2) return i;
        } else if (rtl ? pointer.x > rect.left + rect.width / 2 : pointer.x < rect.left + rect.width / 2) {
            return i;
        }
    }
    return row.last + 1;
}

interface BuiltInLandEffect {
    readonly keyframes: Keyframe[];
    readonly duration: number;
    readonly easing: string;
}

/**
 * Built-in land effects play via the Web Animations API with
 * `composite: 'add'` so transform-based effects (pulse, shake) overlay
 * the FLIP "zip" translate instead of being suppressed by it.
 * `flash` / `glow` use `color-mix` so they work with any `--primary`
 * format (the theme uses `oklch(...)`, which is incompatible with the
 * legacy `hsl(var(--primary) / α)` syntax).
 */
const BUILT_IN_LAND_EFFECTS: Record<string, BuiltInLandEffect> = {
    'ui-sortable-land-flash': {
        // Tinted inset shadow layered OVER the item's existing background so
        // the flash is visible regardless of the item's own bg color. Using
        // backgroundColor for the flash didn't work — `composite: 'add'`
        // doesn't apply additively to colors, and replacing the bg briefly
        // erased the visible card colour rather than tinting it.
        keyframes: [
            { boxShadow: 'inset 0 0 0 0 color-mix(in srgb, var(--primary) 0%, transparent)' },
            { boxShadow: 'inset 0 0 0 100px color-mix(in srgb, var(--primary) 45%, transparent)', offset: 0.3 },
            { boxShadow: 'inset 0 0 0 0 color-mix(in srgb, var(--primary) 0%, transparent)' },
        ],
        duration: 550,
        easing: 'ease-out',
    },
    'ui-sortable-land-pulse': {
        keyframes: [
            { transform: 'scale(1)' },
            { transform: 'scale(1.06)', offset: 0.5 },
            { transform: 'scale(1)' },
        ],
        duration: 400,
        easing: 'ease-out',
    },
    'ui-sortable-land-shake': {
        keyframes: [
            { transform: 'translateX(0)' },
            { transform: 'translateX(-4px)', offset: 0.2 },
            { transform: 'translateX(4px)',  offset: 0.4 },
            { transform: 'translateX(-3px)', offset: 0.6 },
            { transform: 'translateX(3px)',  offset: 0.8 },
            { transform: 'translateX(0)' },
        ],
        duration: 450,
        easing: 'ease-out',
    },
    'ui-sortable-land-glow': {
        keyframes: [
            { boxShadow: '0 0 0 0 color-mix(in srgb, var(--primary) 60%, transparent)' },
            { boxShadow: '0 0 0 10px color-mix(in srgb, var(--primary) 0%, transparent)' },
        ],
        duration: 650,
        easing: 'ease-out',
    },
};

function playBuiltInLandEffect(el: HTMLElement, effect: BuiltInLandEffect): void {
    const scale = motionScale();
    if (scale === 0) return;
    el.animate(effect.keyframes, {
        duration: effect.duration * scale,
        easing: effect.easing,
        composite: 'add',
        fill: 'none',
    });
}

/** Generic drag-to-reorder list. */
@Component({
    selector: 'ui-sortable',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet],
    templateUrl: './sortable.component.html',
    styles: [`
        @keyframes ui-sortable-ghost-fade-in {
            from { transform: scaleY(0.4); opacity: 0; }
            to   { transform: scaleY(1);   opacity: 1; }
        }
        .ui-sortable-ghost-fade {
            animation: ui-sortable-ghost-fade-in calc(110ms * var(--motion, 1)) ease-out;
            transform-origin: top;
        }
        @media (prefers-reduced-motion: reduce) {
            .ui-sortable-ghost-fade { animation: none; }
        }
    `],
    host: { class: 'contents' },
})
export class SortableComponent<T> {
    /**
     * The list being ordered. Required, and a two-way `model` — the component
     * applies every reorder itself by writing a NEW array back through
     * `[(items)]`; it never mutates the array you passed in, so bind with
     * `[(items)]` (or handle `(itemsChange)`) rather than expecting your
     * original array to change. Cross-list drops write to both lists: the
     * source removes the item, the receiver splices it in.
     *
     * Replacing the array length mid-drag aborts the drag and emits
     * {@link dropRejected} with reason `'list-changed'`.
     */
    readonly items = model.required<T[]>();
    /**
     * Axis the items flow along. `'vertical'` stacks them (`flex-col`) and
     * uses ArrowUp/ArrowDown plus the pointer's Y position to pick the drop
     * gap; `'horizontal'` wraps them in a row and switches to
     * ArrowLeft/ArrowRight and the X position.
     */
    readonly orientation = input<SortableOrientation>('vertical');
    /**
     * When true, only an element carrying `uiSortableHandle` starts a drag —
     * pressing the row body does nothing (and the row loses its `cursor-grab`
     * affordance). Keyboard reordering is unaffected. Defaults to false, i.e.
     * the whole row is draggable.
     */
    readonly handleOnly = input<boolean>(false);
    /**
     * Blocks all reordering: pointer drags, keyboard lift, and incoming
     * foreign drops (which are rejected with reason `'disabled'`). Items lose
     * their tabindex and the container gets `aria-disabled="true"`. Setting it
     * during a drag aborts that drag and emits {@link dropRejected}.
     */
    readonly disabled = input<boolean>(false);
    /** Extra classes merged onto the list container, after the flex/orientation defaults. */
    readonly class = input('');
    /**
     * Stable id for this list, reported in {@link reorder} / {@link dropRejected}
     * payloads and announced when an item crosses lists. Blank (the default)
     * falls back to an auto-generated `sortable-N` id — see {@link resolvedListId}.
     * Set it explicitly whenever you use {@link group}, so payloads identify
     * which list is which.
     */
    readonly listId = input<string>('');
    /**
     * Opting into cross-list dragging: lists sharing a non-empty group name
     * can exchange items with each other. Blank (the default) keeps the list
     * isolated and skips registry registration entirely. Receivers gate the
     * drop through {@link accepts} and fire {@link itemEnter} / {@link itemLeave}.
     */
    readonly group = input<string>('');
    /**
     * Scrolls the nearest scrollable ancestor while the pointer is dragged
     * near its edge. Defaults to true; set false when the surrounding page
     * drives its own scrolling. Keyboard reordering never auto-scrolls.
     */
    readonly autoScroll = input<boolean>(true);
    /**
     * Gate for items arriving from a peer list in the same {@link group} —
     * evaluated on THIS (the receiving) list. Accepts a plain boolean or a
     * predicate; returning `{ ok: false, reason }` surfaces the reason as a
     * `data-reject` attribute on the container while hovering, and in the
     * {@link dropRejected} payload. A disabled list rejects regardless.
     */
    readonly accepts = input<SortableAccepts<T>>(true);
    /**
     * Language for the screen-reader announcements (picked up, moved, dropped,
     * rejected, cancelled). Accepts a locale code or a full
     * {@link SortableLocale} object; unset falls back to the app-wide locale
     * then English. RTL locales also flip the container's `dir` attribute.
     */
    readonly locale = input<LocaleInput<SortableLocale>>();
    /**
     * Human-readable name for the list. Note it is not currently rendered onto
     * the container — per-item announcements come from {@link ariaItemLabel},
     * and cross-list announcements name the peer by its {@link listId}.
     */
    readonly ariaLabel = input<string>();
    /**
     * Builds the spoken name of an item for the "picked up" announcement —
     * override it to say something meaningful (e.g. `(task) => task.title`)
     * instead of the default `item 1`, `item 2`, … in the active {@link locale}.
     */
    readonly ariaItemLabel = input<(item: T, index: number) => string>((...[, i]) => this.currentLocale().item(i + 1));
    /**
     * Per-position class recomputed whenever {@link items} changes and merged
     * into each row's wrapper — for styling that depends on where an item sits
     * (first/last, rank, capacity). Receives the item, its index, the list
     * length and {@link resolvedListId}. You supply the CSS.
     */
    readonly positionClass = input<SortablePositionClassFn<T>>(() => '');
    /**
     * Chooses a one-shot "landed" animation per successful reorder. Return a
     * key of {@link SORTABLE_LAND_EFFECTS} to play a built-in Web Animations
     * effect, any other class name to have that class added and removed ~700ms
     * later (scaled by `--motion`, but the full 700ms at `0`), or `null`
     * (the default) for no effect. Built-ins are scaled by `--motion` and
     * skipped at `0`, which the OS reduced-motion setting implies. Not fired
     * for a keyboard Escape revert.
     */
    readonly landEffect = input<SortableLandEffectFn<T>>(() => null);
    /**
     * Track key for the `@for` over {@link items}; defaults to the item
     * reference itself. Supply an id accessor when items are recreated on each
     * change-detection pass — otherwise rows are destroyed and the FLIP
     * reorder animation is lost.
     */
    readonly trackBy = input<SortableTrackByFn<T>>((item) => item);
    /**
     * Fires AFTER the move has been applied to {@link items} — for pointer
     * drops, keyboard moves, and Tab hand-offs to a peer, but not for an
     * Escape revert. The payload's `from`/`to` carry both list id and index,
     * which differ for a cross-list move. Use it to persist the new order, not
     * to apply it.
     */
    readonly reorder = output<SortableReorderEvent<T>>();
    /**
     * Fires on the SOURCE list when a drop did not happen: {@link accepts}
     * refused it, or the drag was aborted because the list became
     * {@link disabled} (`reason: 'disabled'`) or {@link items} changed length
     * mid-drag (`reason: 'list-changed'`). No reorder is applied.
     */
    readonly dropRejected = output<SortableDropRejectedEvent<T>>();
    /**
     * Fires on the RECEIVING list when an item from a peer starts hovering it,
     * before any drop is committed — hook for highlighting the drop zone.
     * Always balanced by {@link itemLeave}, including on a rejected drop.
     */
    readonly itemEnter = output<SortableForeignHoverEvent<T>>();
    /** Fires on the receiving list when the hovering foreign item leaves or is dropped — the teardown half of {@link itemEnter}. */
    readonly itemLeave = output<SortableForeignHoverEvent<T>>();

    private static sortableIdCounter = 0;
    private readonly autoListId = `sortable-${++SortableComponent.sortableIdCounter}`;
    /** The list's resolved id — the `listId` input, or an auto-generated value when blank. */
    readonly resolvedListId = computed((): string => this.listId() || this.autoListId);

    /**
     * The enclosing sortable, when this list is rendered inside another list's
     * item template — the whole of what makes nesting work. Resolved through
     * Angular's injector rather than the DOM, so it is correct even when the
     * two containers are not directly nested elements.
     */
    private readonly parentSortable = inject(SortableComponent, { optional: true, skipSelf: true }) as SortableComponent<unknown> | null;

    /**
     * This list's ancestry, outermost first and ending with its own
     * {@link resolvedListId}. A top-level list reports a single-element path;
     * a list two levels deep reports three ids.
     *
     * It is reported on both endpoints of {@link reorder}, which is what makes a
     * tree reorder addressable — `to.index` alone is ambiguous when a dozen
     * nested lists all have a position 2.
     */
    readonly path = computed((): SortableNestedPath => {
        const parent = this.parentSortable;
        const own = this.resolvedListId();
        return parent === null ? [own] : [...parent.path(), own];
    });

    /** How deep this list sits, counting from 1 for a top-level list. */
    readonly depth = computed((): number => this.path().length);
    private readonly i18n = createLocaleBindings(this.locale, SORTABLE_LOCALES);
    /** The active locale strings (resolves the `locale()` input with global / English fallback). */
    readonly currentLocale = this.i18n.t;
    /** `'rtl'` when the active locale is RTL, otherwise `null` — bind to `[attr.dir]`. */
    protected readonly dir = this.i18n.dir;

    private itemLabel(index: number): string {
        const item = this.items()[index];
        if (item === undefined) return this.currentLocale().item(index + 1);
        return this.ariaItemLabel()(item, index);
    }

    private readonly destroyRef = inject(DestroyRef);

    private static readonly DEFAULT_ANIMATE_MS = 200;
    /** Removal delay for land-effect classes — must cover the longest built-in keyframe (~600ms). */
    private static readonly LAND_EFFECT_MS = 700;
    private readonly flip: FlipHandle;
    private flipPlayHandle: ReturnType<typeof setTimeout> | null = null;
    private readonly registryEntry: SortableRegistryEntry;
    private registryUnsub: (() => void) | null = null;
    private autoScroller: AutoScrollController | null = null;
    private dragStartLength: number | null = null;
    private readonly ariaLive: AriaLiveHandle = acquireAriaLive();

    private readonly _dragSource = signal<number | null>(null);
    private readonly _dragTarget = signal<number | null>(null);
    private readonly _dragDelta = signal<{ x: number; y: number }>({ x: 0, y: 0 });
    private readonly _liftedIndex = signal<number | null>(null);
    private readonly _liftOrigin = signal<number | null>(null);
    private readonly _placeholderRect = signal<DOMRect | null>(null);
    private readonly _hoverPeer = signal<SortableRegistryEntry | null>(null);
    private readonly _hoverPeerTarget = signal<number | null>(null);
    private readonly _rejectReason = signal<string | null>(null);
    private readonly _dragReducedMotion = signal(false);
    private readonly _foreignHover = signal<{ readonly item: T; readonly fromListId: string } | null>(null);

    readonly dragSource = this._dragSource.asReadonly();
    readonly dragTarget = this._dragTarget.asReadonly();
    readonly dragDelta = this._dragDelta.asReadonly();
    readonly liftedIndex = this._liftedIndex.asReadonly();
    readonly placeholderRect = this._placeholderRect.asReadonly();
    readonly hoverPeer = this._hoverPeer.asReadonly();
    readonly hoverPeerTarget = this._hoverPeerTarget.asReadonly();
    readonly rejectReason = this._rejectReason.asReadonly();
    readonly foreignHover = this._foreignHover.asReadonly();
    /**
     * Whether motion is suppressed for the current drag. Read once in
     * {@link startDrag}: the dragged row restyles on every pointer move, and
     * the reduced-motion read is a computed-style lookup.
     */
    readonly dragReducedMotion = this._dragReducedMotion.asReadonly();

    private dragCleanup: (() => void) | null = null;
    private draggedEl: HTMLElement | null = null;
    private rects: DOMRect[] = [];

    readonly containerRef = viewChild.required<ElementRef<HTMLDivElement>>('container');
    readonly itemTemplate = contentChild(SortableItemTemplateDirective, { read: TemplateRef<SortableContext<T>> });
    readonly ghostTemplate = contentChild(SortableGhostTemplateDirective, { read: TemplateRef<SortableContext<T>> });
    readonly placeholderTemplate = contentChild(SortablePlaceholderTemplateDirective, { read: TemplateRef<SortableContext<T>> });

    readonly classes = computed(() =>
        cn(
            'flex',
            this.orientation() === 'vertical' ? 'flex-col' : 'flex-row flex-wrap',
            this.class(),
        )
    );

    /** The item currently being dragged (or null when no drag is active). */
    readonly draggedItem = computed((): T | null => {
        const source = this._dragSource();
        if (source === null) return null;
        return this.items()[source] ?? null;
    });

    /**
     * Cursor delta adjusted to compensate for ghost-driven flow shifts.
     *
     * When the projected drop target sits BEFORE the source's flow slot,
     * inserting the ghost in flow pushes the source's flow slot forward
     * by the ghost's height (vertical) or width (horizontal). The source
     * still has a CSS `transform: translate(...)` driven by raw cursor
     * delta — without this compensation, the rendered source visually
     * jumps away from the cursor by the shift amount.
     *
     * Subtracting the source's height/width from the relevant axis of
     * the delta cancels out the flow shift so the dragged element stays
     * glued to the cursor regardless of ghost position.
     */
    readonly effectiveDragDelta = computed((): { x: number; y: number } => {
        const delta = this._dragDelta();
        const source = this._dragSource();
        const target = this._dragTarget();
        const placeholder = this._placeholderRect();
        if (source === null || target === null || placeholder === null) return delta;
        const noOp = target === source || target === source + 1;
        if (noOp || target >= source) return delta;
        if (this.orientation() === 'vertical') return { x: delta.x, y: delta.y - placeholder.height };
        // The placeholder pushes the source on in reading order, so the compensation points the other way.
        return { x: delta.x + (this.isRtlLayout() ? placeholder.width : -placeholder.width), y: delta.y };
    });

    /** Template context for the ghost outlet at gap `index`. */
    ghostContext(index: number): { $implicit: T | null; index: number } {
        return { $implicit: this.draggedItem(), index };
    }

    constructor() {
        this.flip = createFlip(() => this.collectItemElements());
        this.registryEntry = this.buildRegistryEntry();

        effect(() => {
            const g = this.group();
            if (this.registryUnsub) {
                this.registryUnsub();
                this.registryUnsub = null;
            }
            if (g !== '') {
                this.registryUnsub = registerSortable(this.registryEntry);
            }
        });

        effect(() => {
            if (this._dragSource() === null) return;
            if (this.disabled()) {
                this.cancelDragDueTo('disabled');
                return;
            }
            const startLen = this.dragStartLength;
            if (startLen !== null && this.items().length !== startLen) {
                this.cancelDragDueTo('list-changed');
            }
        });

        this.destroyRef.onDestroy(() => {
            this.dragCleanup?.();
            this.dragCleanup = null;
            if (this.flipPlayHandle !== null) {
                clearTimeout(this.flipPlayHandle);
                this.flipPlayHandle = null;
            }
            this.registryUnsub?.();
            this.registryUnsub = null;
            this.ariaLive.release();
        });
    }

    /**
     * This list's OWN item wrappers, in DOM order.
     *
     * `querySelectorAll` is unscoped, so two kinds of impostor get matched and
     * both have to go:
     *
     * - **Nested lists' items.** A `<ui-sortable>` rendered inside an item
     *   template puts its own `sortable-item`s inside this container, so a
     *   three-row outline whose rows each host a child list reports seven
     *   elements for three items. Every index derived from this array is then
     *   off, which corrupts drop-index maths and item identity alike.
     * - **The ghost.** While dragging, the ghost renders the item template a
     *   second time, so the live copy of the dragged row appears twice.
     *
     * Keeping only elements whose nearest enclosing `[data-slot="sortable"]` is
     * THIS container drops the first; excluding anything inside a ghost host
     * drops the second. For a flat list with no drag in progress both filters
     * are no-ops, so the pre-nesting behaviour is unchanged.
     */
    private collectItemElements(): HTMLElement[] {
        const root = this.containerRef().nativeElement;
        return Array.from(root.querySelectorAll<HTMLElement>('[data-slot="sortable-item"]'))
            .filter(el => el.closest('[data-slot="sortable"]') === root)
            .filter(el => el.closest('[data-slot="sortable-ghost"],[data-slot="sortable-ghost-host"]') === null);
    }

    private getCurrentItemRects(): DOMRect[] {
        return this.collectItemElements().map(el => el.getBoundingClientRect());
    }

    /** Stable proxy that adapts this component to the `SortableRegistryEntry` contract. */
    private buildRegistryEntry(): SortableRegistryEntry {
        const self = this as SortableComponent<T>;
        return {
            get listId(): string { return self.resolvedListId(); },
            get group(): string { return self.group(); },
            get path(): readonly string[] { return self.path(); },
            get element(): HTMLElement { return self.containerRef().nativeElement; },
            get orientation(): SortableOrientation { return self.orientation(); },
            getItemRects: (): DOMRect[] => self.getCurrentItemRects(),
            isRtl: (): boolean => self.isRtlLayout(),
            canAccept: (item: unknown, ctx: ForeignDropContext): AcceptResult => self.evaluateAccepts(item as T, ctx),
            onForeignEnter: (item: unknown, fromListId: string): void => self.handleForeignEnter(item as T, fromListId),
            onForeignLeave: (): void => self.handleForeignLeave(),
            setRejectReason: (reason: string | null): void => self._rejectReason.set(reason),
            receiveItem: (item: unknown, atIndex: number): void => self.handleReceiveItem(item as T, atIndex),
            removeItem: (item: unknown): void => self.handleRemoveItem(item as T),
        };
    }

    private schedulePlay(): void {
        if (this.flipPlayHandle !== null) clearTimeout(this.flipPlayHandle);
        this.flipPlayHandle = setTimeout(() => {
            this.flipPlayHandle = null;
            void this.flip.play(SortableComponent.DEFAULT_ANIMATE_MS);
        }, 0);
    }

    private applyReorder(
        from: number,
        to: number,
        options: { readonly clearDrag: boolean; readonly emit: boolean },
    ): void {
        if (from === to) {
            if (options.clearDrag) {
                // No-op pointer drop: animate the source back to its origin
                // slot via FLIP so it matches the "zip" feel of a real reorder.
                this.flip.measure();
                this.clearDragState();
                this.schedulePlay();
            }
            return;
        }
        this.flip.measure();
        const item = this.items()[from];
        const next = moveItem(this.items(), from, to);
        this.items.set(next);
        if (options.clearDrag) this.clearDragState();
        if (options.emit) this.emitReorder(from, to, item);
        this.schedulePlay();
        if (options.emit) this.scheduleLandEffect(from, to, item);
    }

    /** Receiver-side handler invoked when a foreign item starts hovering this list. */
    private handleForeignEnter(item: T, fromListId: string): void {
        this._foreignHover.set({ item, fromListId });
        this.itemEnter.emit({ item, fromListId });
    }

    /** Receiver-side handler invoked when the hovering foreign item leaves this list. */
    private handleForeignLeave(): void {
        const current = this._foreignHover();
        this._foreignHover.set(null);
        this._rejectReason.set(null);
        if (current !== null) {
            this.itemLeave.emit(current);
        }
    }

    /** Receiver-side handler: insert a foreign item at `atIndex` (caller validated canAccept). */
    private handleReceiveItem(item: T, atIndex: number): void {
        this.flip.measure();
        const next = [...this.items()];
        next.splice(atIndex, 0, item);
        this.items.set(next);
        this.schedulePlay();
    }

    /** Source-side handler: remove `item` from this list by reference. */
    private handleRemoveItem(item: T): void {
        const idx = this.items().indexOf(item);
        if (idx === -1) return;
        this.flip.measure();
        const next = [...this.items()];
        next.splice(idx, 1);
        this.items.set(next);
        this.schedulePlay();
    }

    /** Normalize an AcceptResult to a uniform `{ ok, reason }` shape. */
    private normalizeAccept(result: AcceptResult): { ok: boolean; reason: string | null } {
        if (typeof result === 'boolean') return { ok: result, reason: null };
        return { ok: result.ok, reason: result.reason ?? null };
    }

    /** Cancel an in-flight drag because the parent disabled the list or mutated items() under us. */
    private cancelDragDueTo(reason: string): void {
        const src = this._dragSource();
        if (src === null) return;
        const item = this.items()[src] ?? null;
        this.dragCleanup?.();
        this.dragCleanup = null;
        const peer = this._hoverPeer();
        if (peer !== null) peer.onForeignLeave();
        this.clearDragState();
        if (item !== null) {
            this.dropRejected.emit({
                item,
                fromListId: this.resolvedListId(),
                toListId: peer?.listId ?? this.resolvedListId(),
                toIndex: this._hoverPeerTarget() ?? -1,
                reason,
            });
        }
    }

    /** Evaluate the accepts predicate for a foreign item drop. Disabled lists always reject. */
    evaluateAccepts(item: T, ctx: ForeignDropContext): AcceptResult {
        if (this.disabled()) return { ok: false, reason: 'disabled' };
        const acceptsInput = this.accepts();
        if (typeof acceptsInput === 'boolean') return acceptsInput;
        const ctxFull = { ...ctx, toListId: this.resolvedListId() };
        return acceptsInput(item, ctxFull);
    }

    private emitReorder(fromIndex: number, toIndex: number, item: T): void {
        const lid = this.resolvedListId();
        const path = this.path();
        this.reorder.emit({
            from: { listId: lid, index: fromIndex, path },
            to: { listId: lid, index: toIndex, path },
            item,
        });
    }

    trackByItem = (index: number, item: T): unknown => this.trackBy()(item, index);

    /** Schedule the land-effect class on the just-landed item at `toIndex`. */
    private scheduleLandEffect(fromIndex: number, toIndex: number, item: T): void {
        const lid = this.resolvedListId();
        const path = this.path();
        const cls = this.landEffect()(
            item,
            { listId: lid, index: fromIndex, path },
            { listId: lid, index: toIndex, path },
        );
        if (cls === null || cls === '') return;
        setTimeout(() => {
            const el = this.collectItemElements()[toIndex];
            if (!el) return;
            const builtIn: BuiltInLandEffect | undefined = BUILT_IN_LAND_EFFECTS[cls];
            if (builtIn === undefined) {
                el.classList.add(cls);
                // Scaled like the class's own animation, so --motion 1.5 does not cut it short.
                // At 0 a class whose reduced-motion fallback is a static highlight still
                // needs its whole window to be seen; removing it at once would hide it.
                const scale = motionScale();
                const removeAfterMs = SortableComponent.LAND_EFFECT_MS * (scale === 0 ? 1 : scale);
                setTimeout(() => el.classList.remove(cls), removeAfterMs);
            } else {
                playBuiltInLandEffect(el, builtIn);
            }
        }, 0);
    }

    /**
     * Template hook: true when the drop ghost belongs in the gap immediately
     * before the item at `index`. Returns false while no drag is active and
     * for the two gaps that would leave the item where it already is, so a
     * no-op hover shows no indicator.
     */
    shouldShowIndicatorBefore(index: number): boolean {
        const target = this._dragTarget();
        const source = this._dragSource();
        if (target === null || source === null || this.isNoOpGap(target, source)) return false;
        return index === target;
    }

    /** Companion to {@link shouldShowIndicatorBefore} for the trailing gap after the last item, which has no item to sit before. */
    shouldShowIndicatorAfterLast(): boolean {
        const target = this._dragTarget();
        const source = this._dragSource();
        if (target === null || source === null || this.isNoOpGap(target, source)) return false;
        return target === this.items().length;
    }

    private isNoOpGap(gap: number, source: number): boolean {
        return gap === source || gap === source + 1;
    }

    /**
     * Begins a pointer drag of the item at `fromIndex` from the pointer's
     * current viewport coordinates. Called by {@link SortableItemComponent}
     * and {@link SortableHandleDirective}; call it directly only to drive a
     * drag from a custom pointer source. Subsequent move/end tracking is
     * bound at the window level for BOTH mouse and touch, so the caller only
     * needs to supply the initial press. No-ops while {@link disabled}.
     *
     * @param startX Pointer clientX at press time — deltas are measured from it.
     * @param startY Pointer clientY at press time.
     * @param start The press itself: the drag then follows that mouse or finger
     * alone. Without it, any pointer moves the item and the first release drops it.
     */
    startDrag(fromIndex: number, startX: number, startY: number, start?: MouseEvent | TouchEvent): void {
        if (this.disabled() || (start && isDragHeld(this.dragCleanup, start))) return;
        this.dragCleanup?.();
        // A replaced drag never ends: let go of the list it was hovering and stop its auto-scroll.
        this._hoverPeer()?.onForeignLeave();
        this.clearDragState();
        this.captureRects();
        this.draggedEl = this.collectItemElements()[fromIndex] ?? null;
        this._dragReducedMotion.set(prefersReducedMotion());
        this._dragSource.set(fromIndex);
        this._dragTarget.set(fromIndex);
        this._dragDelta.set({ x: 0, y: 0 });
        this._placeholderRect.set(this.rects[fromIndex] ?? null);
        this.dragStartLength = this.items().length;
        this.autoScroller = this.autoScroll() ? startAutoScroll() : null;

        this.dragCleanup = onPointerDrag(
            (clientX, clientY) => this.onDragMove(fromIndex, startX, startY, clientX, clientY),
            (event) => {
                if (event.type === 'touchcancel') this.abandonDrag();
                else this.onDragEnd();
            },
            start,
        );
    }

    /** A cancelled touch changes nothing: the item animates back and nothing is emitted. */
    private abandonDrag(): void {
        this.dragCleanup = null;
        this._hoverPeer()?.onForeignLeave();
        this.flip.measure();
        this.clearDragState();
        this.schedulePlay();
    }

    private captureRects(): void {
        this.rects = this.getCurrentItemRects();
    }

    private onDragMove(
        fromIndex: number,
        startX: number,
        startY: number,
        clientX: number,
        clientY: number,
    ): void {
        this._dragDelta.set({ x: clientX - startX, y: clientY - startY });
        this.autoScroller?.update(clientX, clientY);

        const peer = this.findHoverPeer(clientX, clientY);
        if (peer === null) {
            this.updateLocalTarget(fromIndex, clientX, clientY);
        } else {
            this.updatePeerTarget(peer, clientX, clientY);
        }
    }

    /**
     * The peer under the pointer, or `null` to keep the drag local.
     *
     * With nesting the answer is no longer unique: a child list's rect lies
     * entirely inside its parent's, so a pointer over the child is over the
     * parent too, and returning the first match would make the winner depend on
     * registration order. The DEEPEST containing peer wins instead, which is
     * what "drop it into the sub-list I am pointing at" means. Equal-depth
     * peers keep the old first-match winner, so a flat cross-list drag behaves
     * exactly as it did before nesting existed.
     *
     * A list nested INSIDE the item being dragged is excluded — see
     * {@link isInsideDraggedItem}. Dropping an item into its own subtree would
     * detach that subtree from the tree along with it.
     */
    private findHoverPeer(clientX: number, clientY: number): SortableRegistryEntry | null {
        const groupName = this.group();
        if (groupName === '') return null;

        const draggedEl = this.draggedItemElement();
        // A child list's rect lies inside its parent's, so while the pointer is
        // over the dragging list itself only an equally deep or deeper peer may
        // take the drop; otherwise the enclosing list always wins and the list
        // can never reorder locally.
        const minDepth = containsPoint(this.registryEntry.element, clientX, clientY)
            ? entryDepth(this.registryEntry)
            : 0;
        let best: SortableRegistryEntry | null = null;
        let bestDepth = -1;
        for (const peer of peersInGroup(groupName, this.registryEntry)) {
            if (!containsPoint(peer.element, clientX, clientY)) continue;
            if (entryDepth(peer) < minDepth) continue;
            if (this.isInsideDraggedItem(peer, draggedEl)) continue;
            const depth = entryDepth(peer);
            if (depth > bestDepth) {
                best = peer;
                bestDepth = depth;
            }
        }
        return best;
    }

    /**
     * The DOM wrapper of the item currently being dragged, or `null` when no
     * drag is active. Captured once at {@link startDrag} rather than looked up
     * per frame: by the time the pointer is moving, the ghost has rendered a
     * second copy of the row, and re-deriving identity from a live query while
     * the DOM is mutating is exactly how the off-by-N crept in.
     */
    private draggedItemElement(): HTMLElement | null {
        return this.draggedEl;
    }

    /**
     * Whether `peer` is a list rendered inside the item being dragged.
     *
     * An outline item hosts its own child list, and that child registers in the
     * same group as everything else — so without this guard the pointer sitting
     * over a dragged row's own sub-list makes it the deepest hit, and the drop
     * removes the item from its parent and re-inserts it into a list it itself
     * owns. The item then holds its own ancestor: the subtree is detached from
     * the tree and, on the next render, the child list is inside an item that no
     * longer exists anywhere above it.
     *
     * `contains()` is the honest test rather than comparing paths, because the
     * child list's `path` is derived from the injector and stays valid right up
     * until the move commits.
     */
    private isInsideDraggedItem(peer: SortableRegistryEntry, draggedEl: HTMLElement | null): boolean {
        if (draggedEl === null) return false;
        return draggedEl.contains(peer.element);
    }

    private updateLocalTarget(
        fromIndex: number,
        clientX: number,
        clientY: number,
    ): void {
        const previousPeer = this._hoverPeer();
        if (previousPeer !== null) {
            previousPeer.onForeignLeave();
        }
        this._hoverPeer.set(null);
        this._hoverPeerTarget.set(null);
        const pointer = { x: clientX, y: clientY };
        this._dragTarget.set(computeTargetIndex(this.rects, pointer, this.orientation(), fromIndex, this.isRtlLayout()));
    }

    private updatePeerTarget(peer: SortableRegistryEntry, clientX: number, clientY: number): void {
        const previousPeer = this._hoverPeer();
        if (previousPeer !== null && previousPeer !== peer) {
            previousPeer.onForeignLeave();
        }
        if (previousPeer !== peer) {
            const item = this.draggedItem();
            if (item !== null) {
                peer.onForeignEnter(item, this.resolvedListId());
            }
        }
        this._hoverPeer.set(peer);
        const pointer = { x: clientX, y: clientY };
        const target = computeTargetIndex(peer.getItemRects(), pointer, peer.orientation, -1, peer.isRtl());
        this._hoverPeerTarget.set(target);
        this.updatePeerRejectVisual(peer, target);
    }

    /** Push the receiving peer's `data-reject` attribute based on a live evaluation of accepts. */
    private updatePeerRejectVisual(peer: SortableRegistryEntry, toIndex: number): void {
        const item = this.draggedItem();
        if (item === null) return;
        const result = peer.canAccept(item, { fromListId: this.resolvedListId(), toIndex });
        const norm = this.normalizeAccept(result);
        peer.setRejectReason(norm.ok ? null : (norm.reason ?? 'rejected'));
    }

    private onDragEnd(): void {
        const from = this._dragSource();
        this.dragCleanup = null;

        if (from === null) {
            this.clearDragState();
            return;
        }

        const peer = this._hoverPeer();
        if (peer !== null) {
            this.commitCrossListDrop(from, peer);
            return;
        }

        const gap = this._dragTarget();
        if (gap === null) {
            // No gap ever computed (release before any move) — still animate
            // the source back from its translated position via FLIP.
            this.flip.measure();
            this.clearDragState();
            this.schedulePlay();
            return;
        }
        const to = gap > from ? gap - 1 : gap;
        this.applyReorder(from, to, { clearDrag: true, emit: true });
    }

    private commitCrossListDrop(from: number, peer: SortableRegistryEntry): void {
        const item = this.items()[from];
        const targetIndex = this._hoverPeerTarget() ?? 0;
        const ctx: ForeignDropContext = { fromListId: this.resolvedListId(), toIndex: targetIndex };
        const norm = this.normalizeAccept(peer.canAccept(item, ctx));

        if (!norm.ok) {
            peer.onForeignLeave();
            this.clearDragState();
            this.dropRejected.emit({
                item,
                fromListId: this.resolvedListId(),
                toListId: peer.listId,
                toIndex: targetIndex,
                reason: norm.reason,
            });
            return;
        }

        peer.onForeignLeave();
        this.flip.measure();
        this.clearDragState();
        const next = [...this.items()];
        next.splice(from, 1);
        this.items.set(next);
        peer.receiveItem(item, targetIndex);
        this.reorder.emit({
            from: { listId: this.resolvedListId(), index: from, path: this.path() },
            to: { listId: peer.listId, index: targetIndex, path: peer.path ?? [peer.listId] },
            item,
        });
        this.schedulePlay();
    }

    private clearDragState(): void {
        this._dragSource.set(null);
        this._dragTarget.set(null);
        this._dragDelta.set({ x: 0, y: 0 });
        this._placeholderRect.set(null);
        this._hoverPeer.set(null);
        this._hoverPeerTarget.set(null);
        this.dragStartLength = null;
        this.draggedEl = null;
        this.autoScroller?.stop();
        this.autoScroller = null;
    }

    /**
     * Keyboard reordering for the focused row at `index`, forwarded by
     * {@link SortableItemComponent}. Space/Enter lifts the item and, once
     * lifted, drops it; Escape cancels and reverts it to where it was lifted
     * from (no {@link reorder} emitted). The remaining keys only act while
     * THIS row is the lifted one: Arrow keys move it one slot along
     * {@link orientation}, Home/End send it to either end, and Tab /
     * Shift+Tab hand it to the next / previous peer in the {@link group}.
     * Every handled key calls `preventDefault()`, and each move is announced
     * through the shared aria-live region.
     */
    handleItemKeyDown(index: number, event: KeyboardEvent): void {
        if (this.disabled()) return;

        const lifted = this._liftedIndex();

        if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault();
            this.handleKeyLiftOrDrop(index, lifted);
            return;
        }

        if (event.key === 'Escape') {
            event.preventDefault();
            this.cancelKeyboardDrag();
            return;
        }

        if (lifted === null || lifted !== index) return;

        if (event.key === 'Home') {
            event.preventDefault();
            this.keyboardMoveToIndex(index, 0);
            return;
        }
        if (event.key === 'End') {
            event.preventDefault();
            this.keyboardMoveToIndex(index, this.items().length - 1);
            return;
        }
        if (event.key === 'Tab') {
            event.preventDefault();
            this.keyboardCrossList(index, event.shiftKey ? -1 : 1);
            return;
        }

        const delta = this.arrowDelta(event.key);
        if (delta === 0) return;
        event.preventDefault();

        const newIndex = Math.max(0, Math.min(this.items().length - 1, index + delta));
        this.keyboardMoveToIndex(index, newIndex);
    }

    private keyboardMoveToIndex(fromIndex: number, toIndex: number): void {
        if (toIndex === fromIndex) return;
        this.applyReorder(fromIndex, toIndex, { clearDrag: false, emit: true });
        this._liftedIndex.set(toIndex);
        this.ariaLive.announce(this.currentLocale().moved(toIndex + 1, this.items().length));
    }

    /**
     * Hand the lifted item off to the next or previous peer in the same group.
     *
     * Lists nested inside the lifted item are skipped for the same reason the
     * pointer route skips them (see {@link isInsideDraggedItem}): handing an
     * item to a list it owns would detach its own subtree.
     */
    private keyboardCrossList(fromIndex: number, direction: 1 | -1): void {
        const groupName = this.group();
        if (groupName === '') return;
        const draggedEl = this.collectItemElements()[fromIndex] ?? null;
        const allPeers = peersInGroup(groupName)
            .filter(p => p === this.registryEntry || !this.isInsideDraggedItem(p, draggedEl));
        const selfIdx = allPeers.indexOf(this.registryEntry);
        if (selfIdx === -1 || allPeers.length < 2) return;
        const peerIdx = (selfIdx + direction + allPeers.length) % allPeers.length;
        if (peerIdx === selfIdx) return;
        const peer = allPeers[peerIdx];

        const item = this.items()[fromIndex];
        const peerExistingCount = peer.getItemRects().length;
        const targetIndex = peerExistingCount;

        const norm = this.normalizeAccept(peer.canAccept(item, { fromListId: this.resolvedListId(), toIndex: targetIndex }));
        if (!norm.ok) {
            this.ariaLive.announce(this.currentLocale().rejected(norm.reason));
            this.dropRejected.emit({
                item,
                fromListId: this.resolvedListId(),
                toListId: peer.listId,
                toIndex: targetIndex,
                reason: norm.reason,
            });
            return;
        }

        this.flip.measure();
        const next = [...this.items()];
        next.splice(fromIndex, 1);
        this.items.set(next);
        peer.receiveItem(item, targetIndex);
        this._liftedIndex.set(null);
        this._liftOrigin.set(null);
        this.reorder.emit({
            from: { listId: this.resolvedListId(), index: fromIndex, path: this.path() },
            to: { listId: peer.listId, index: targetIndex, path: peer.path ?? [peer.listId] },
            item,
        });
        const peerNewTotal = peerExistingCount + 1;
        this.ariaLive.announce(this.currentLocale().movedToList(peer.listId, targetIndex + 1, peerNewTotal));
        this.schedulePlay();
    }

    private handleKeyLiftOrDrop(index: number, lifted: number | null): void {
        if (lifted === null) {
            this._liftedIndex.set(index);
            this._liftOrigin.set(index);
            const total = this.items().length;
            this.ariaLive.announce(this.currentLocale().pickedUp(this.itemLabel(index), index + 1, total));
        } else {
            this._liftedIndex.set(null);
            this._liftOrigin.set(null);
            this.ariaLive.announce(this.currentLocale().dropped(lifted + 1));
        }
    }

    private cancelKeyboardDrag(): void {
        const origin = this._liftOrigin();
        const lifted = this._liftedIndex();
        if (origin !== null && lifted !== null && origin !== lifted) {
            this.applyReorder(lifted, origin, { clearDrag: false, emit: false });
        }
        this._liftedIndex.set(null);
        this._liftOrigin.set(null);
        this.ariaLive.announce(this.currentLocale().cancelled);
    }

    private arrowDelta(key: string): number {
        const isVertical = this.orientation() === 'vertical';
        if (isVertical && key === 'ArrowDown') return 1;
        if (isVertical && key === 'ArrowUp') return -1;
        if (isVertical || (key !== 'ArrowRight' && key !== 'ArrowLeft')) return 0;
        // The arrow moves the item the way it points, which in a right-to-left list is towards the start.
        return (key === 'ArrowRight') === this.isRtlLayout() ? -1 : 1;
    }

    private isRtlLayout(): boolean {
        return isRtl(this.containerRef().nativeElement);
    }
}
