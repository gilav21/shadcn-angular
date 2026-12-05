import {
    Component,
    ChangeDetectionStrategy,
    input,
    output,
    computed,
    signal,
    viewChild,
    ElementRef,
    DestroyRef,
    inject,
} from '@angular/core';
import { cn } from '../../lib/utils';
import { pointerToSvg, type ClientPoint } from '../../lib/chart-interaction';
import { isDragHeld, onPointerDrag, pointOf } from '../../lib/touch';
import { createLocaleSelector, type LocaleInput } from '../../lib/i18n';
import { CHART_BRUSH_LOCALES, type ChartBrushLocale } from './chart-brush.locales';

export interface BrushSelection {
    start: number;
    end: number;
}

type BrushMode = 'idle' | 'create' | 'move' | 'resize-start' | 'resize-end';

/** A press of any mouse button but the primary one, which starts no brush. */
function isOtherButton(evt: MouseEvent | TouchEvent): boolean {
    return 'button' in evt && evt.button !== 0;
}

/**
 * Controlled zoom/pan/brush overlay for dense cartesian charts. Works in
 * pixel space along the x-axis; the host chart maps pixels↔domain via a scale.
 * Selection logic is unit-tested directly; DOM handlers (mouse + touch) just
 * translate events to a local x and delegate to those methods.
 */
@Component({
    selector: 'ui-chart-brush',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './chart-brush.component.html',
    host: {
        class: 'block',
    },
})
export class ChartBrushComponent {
    /**
     * Width of the SVG user-space coordinate system, in px, and simultaneously
     * the clamp ceiling for every selection coordinate (`0…width`). Set it to
     * the *plot* width of the chart being brushed so a `start`/`end` can be fed
     * straight into that chart's x-scale `invert()` with no rescaling. The SVG
     * itself is `w-full` with `preserveAspectRatio="none"`, so it stretches to
     * the container regardless — this value is the domain, not the render size.
     */
    readonly width = input(400);
    /**
     * Rendered height of the brush strip, in px, used for both the `height`
     * attribute and the viewBox, so it is a literal size and does not scale
     * with the container. It also fixes the hit height of the track and of the
     * two drag handles.
     */
    readonly height = input(40);
    /**
     * Initial/controlled selection in the same pixel space as {@link width};
     * `null` means nothing brushed. It seeds {@link current} only until the
     * first interaction — once the user drags, the component's internal state
     * takes over and later changes to this input no longer move the brush.
     * Call {@link reset} to hand control back.
     */
    readonly selection = input<BrushSelection | null>(null);
    /** Extra classes merged onto the SVG, which already carries `block w-full select-none`. */
    readonly class = input('');
    /** Locale dictionary or registry key for the brush and reset-button labels. Falls back to `UI_LOCALE_ID` when not set. */
    readonly locale = input<LocaleInput<ChartBrushLocale>>();
    protected readonly t = createLocaleSelector(this.locale, CHART_BRUSH_LOCALES);

    /**
     * Fires on every pointer move during a drag (live filtering of the host
     * chart), again on release, and with `null` when the Reset button calls
     * {@link reset}. The payload is always normalized so `start <= end`, even
     * while dragging leftwards.
     */
    readonly selectionChange = output<BrushSelection | null>();

    private readonly _svg = viewChild<ElementRef<SVGSVGElement>>('brushSvg');
    private readonly _internal = signal<BrushSelection | null | undefined>(undefined);
    private mode: BrushMode = 'idle';
    private moveAnchor = 0;
    private moveOrigin: BrushSelection = { start: 0, end: 0 };
    private createAnchor = 0;
    private dragCleanup: (() => void) | null = null;
    /** Whether the running gesture has reported a selection, which a cancel then has to take back. */
    private reported = false;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stopWindowTracking());
    }

    readonly classes = computed(() => cn('block w-full select-none', this.class()));
    readonly viewBox = computed(() => `0 0 ${this.width()} ${this.height()}`);

    readonly current = computed<BrushSelection | null>(() => {
        const internal = this._internal();
        return internal === undefined ? this.selection() ?? null : internal;
    });

    readonly rect = computed(() => {
        const sel = this.current();
        if (!sel) return null;
        const x = Math.min(sel.start, sel.end);
        return { x, width: Math.abs(sel.end - sel.start) };
    });

    private clamp(x: number): number {
        return Math.max(0, Math.min(this.width(), x));
    }

    private normalize(sel: BrushSelection): BrushSelection {
        return { start: Math.min(sel.start, sel.end), end: Math.max(sel.start, sel.end) };
    }

    private emitNormalized(): void {
        const sel = this._internal();
        this.selectionChange.emit(sel ? this.normalize(sel) : null);
    }

    /**
     * Starts a fresh selection, discarding any existing one: it collapses the
     * brush to a zero-width range anchored at `x` (clamped to `0…`
     * {@link width}) and enters create mode, so the following
     * {@link pointerMoveTo} calls sweep the other edge out from that anchor.
     * `x` is in SVG user space — {@link onCreateDown} is the DOM adapter that
     * converts a mouse/touch event for you.
     */
    beginCreate(x: number, start?: MouseEvent | TouchEvent): void {
        this.mode = 'create';
        this.startWindowTracking(start);
        this.createAnchor = this.clamp(x);
        this._internal.set({ start: this.createAnchor, end: this.createAnchor });
    }

    /**
     * Begins panning the whole selection, remembering `x` as the grab anchor so
     * the range slides by the pointer delta and keeps its width. No-op when
     * nothing is selected. Both edges are clamped to `0…`{@link width}, so
     * dragging into a wall squashes the range rather than pushing it off.
     */
    beginMove(x: number, start?: MouseEvent | TouchEvent): void {
        const sel = this.current();
        if (!sel) return;
        this.mode = 'move';
        this.startWindowTracking(start);
        this.moveAnchor = x;
        this.moveOrigin = { ...sel };
        this._internal.set({ ...sel });
    }

    /**
     * Begins dragging one edge of the selection, pinning the other. The named
     * edge jumps to `x` immediately (clamped to `0…`{@link width}) rather than
     * waiting for the first move. Dragging an edge past its partner is allowed
     * — the range is only re-sorted on emit, see {@link selectionChange}.
     * No-op when nothing is selected.
     */
    beginResize(edge: 'start' | 'end', x: number, start?: MouseEvent | TouchEvent): void {
        const sel = this.current();
        if (!sel) return;
        this.mode = edge === 'start' ? 'resize-start' : 'resize-end';
        this.startWindowTracking(start);
        const seeded = edge === 'start'
            ? { start: this.clamp(x), end: sel.end }
            : { start: sel.start, end: this.clamp(x) };
        this._internal.set(seeded);
    }

    /**
     * Advances the in-progress gesture to `x` (SVG user space), applying
     * whichever of create/move/resize was started, and emits the updated range
     * on {@link selectionChange}. Silently ignored when no gesture is active,
     * which is what makes it safe to wire to a window-level move listener.
     */
    pointerMoveTo(x: number): void {
        if (this.mode === 'idle') return;
        const sel = this._internal() ?? { start: 0, end: 0 };
        this._internal.set(this.applyMode(sel, x));
        this.reported = true;
        this.emitNormalized();
    }

    private applyMode(sel: BrushSelection, x: number): BrushSelection {
        if (this.mode === 'create') {
            return { start: this.createAnchor, end: this.clamp(x) };
        }
        if (this.mode === 'move') {
            const delta = x - this.moveAnchor;
            return {
                start: this.clamp(this.moveOrigin.start + delta),
                end: this.clamp(this.moveOrigin.end + delta),
            };
        }
        if (this.mode === 'resize-start') {
            return { start: this.clamp(x), end: sel.end };
        }
        return { start: sel.start, end: this.clamp(x) };
    }

    /**
     * Ends the gesture: sorts the stored range so `start <= end` (undoing an
     * edge that was dragged past its partner) and emits a final
     * {@link selectionChange}. Idempotent — a no-op when no gesture is active.
     */
    end(): void {
        if (this.mode === 'idle') return;
        const sel = this._internal();
        if (sel) this._internal.set(this.normalize(sel));
        this.mode = 'idle';
        this.stopWindowTracking();
        this.emitNormalized();
    }

    /**
     * Clears the brush and emits `null` on {@link selectionChange} so the host
     * chart can drop back to its full range. Bound to the "Reset zoom" button
     * that appears while a selection exists. This clears the *internal* state
     * to an explicit empty value, so the {@link selection} input still does not
     * regain control.
     */
    reset(): void {
        this.mode = 'idle';
        this.stopWindowTracking();
        this._internal.set(null);
        this.selectionChange.emit(null);
    }

    /**
     * Window-level pointer listeners exist only while a gesture is in progress.
     * A host `(window:…)` binding would live as long as the component and mark
     * its view dirty on every pointer event anywhere on the page, so an idle
     * brush would cost a change-detection pass per mouse move. `touchmove` is
     * registered non-passive, which a host binding cannot do (Chromium makes
     * those passive), so its `preventDefault()` can stop the page scrolling
     * mid-drag — and a permanent non-passive listener would make every touch
     * scroll on the page wait on the main thread.
     *
     * `start` is the press that began the gesture: the drag follows that mouse
     * or finger alone. Call before changing the selection, which is snapshotted
     * here for a cancelled touch to restore.
     */
    private startWindowTracking(start?: MouseEvent | TouchEvent): void {
        this.stopWindowTracking();
        this.reported = false;
        const internal = this._internal();
        const shown = this.current();
        this.dragCleanup = onPointerDrag(
            (clientX, clientY, move) => {
                if ('touches' in move) move.preventDefault();
                this.pointerMoveTo(this.localX({ clientX, clientY }));
            },
            (end) => {
                if (end.type === 'touchcancel') this.cancel(internal, shown);
                else this.end();
            },
            start,
        );
    }

    private stopWindowTracking(): void {
        this.dragCleanup?.();
        this.dragCleanup = null;
    }

    /** Moves are reported live, so after any the selection as it was is reported again. */
    private cancel(internal: BrushSelection | null | undefined, shown: BrushSelection | null): void {
        this.mode = 'idle';
        this.stopWindowTracking();
        this._internal.set(internal);
        if (this.reported) this.selectionChange.emit(shown ? this.normalize(shown) : null);
    }

    private localX(point: ClientPoint): number {
        const svg = this._svg()?.nativeElement;
        return svg ? pointerToSvg(point, svg).x : 0;
    }

    /** Where the press landed; a second finger while one is dragging is not a press. */
    private pressX(evt: MouseEvent | TouchEvent): number | null {
        if (isDragHeld(this.dragCleanup, evt)) return null;
        const { x, y } = pointOf(evt);
        return this.localX({ clientX: x, clientY: y });
    }

    /**
     * `mousedown`/`touchstart` handler on the background track: converts the
     * event to SVG user space and calls {@link beginCreate}. Prevents the
     * default so a touch-drag scrolls the brush, not the page (the track also
     * sets `touch-action: none`).
     */
    onCreateDown(evt: MouseEvent | TouchEvent): void {
        if (isOtherButton(evt)) return;
        evt.preventDefault();
        const x = this.pressX(evt);
        if (x !== null) this.beginCreate(x, evt);
    }

    /**
     * `mousedown`/`touchstart` handler on the selected band, delegating to
     * {@link beginMove}. Stops propagation so the press does not also reach the
     * track underneath and start a new selection via {@link onCreateDown}.
     */
    onMoveDown(evt: MouseEvent | TouchEvent): void {
        if (isOtherButton(evt)) return;
        evt.preventDefault();
        evt.stopPropagation();
        const x = this.pressX(evt);
        if (x !== null) this.beginMove(x, evt);
    }

    /**
     * `mousedown`/`touchstart` handler on one of the 6px edge handles,
     * delegating to {@link beginResize}. Stops propagation so the press is not
     * also read as a band move or a new selection.
     */
    onResizeDown(evt: MouseEvent | TouchEvent, edge: 'start' | 'end'): void {
        if (isOtherButton(evt)) return;
        evt.preventDefault();
        evt.stopPropagation();
        const x = this.pressX(evt);
        if (x !== null) this.beginResize(edge, x, evt);
    }
}
