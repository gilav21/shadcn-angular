import { DOCUMENT } from '@angular/common';
import {
  Component,
  ChangeDetectionStrategy,
  input,
  output,
  computed,
  signal,
  ElementRef,
  inject,
  AfterViewInit,
  OnDestroy,
} from '@angular/core';
import { isDragHeld, onPointerDrag, pointOf } from '../../../lib/touch';
import { cn, isRtl } from '../../../lib/utils';
import { createMutationObserver } from '../../../lib/observers';
import { createLocaleSelector, type LocaleInput } from '../../../lib/i18n';
import { RESIZABLE_LOCALES, type ResizableLocale } from '../resizable.locales';
import { ResizablePanelGroupComponent } from '../resizable.component';
import { ResizablePanelComponent } from './resizable-panel.component';

const DEFAULT_MIN_SIZE = 10;
const DEFAULT_MAX_SIZE = 90;
const KEYBOARD_STEP = 5;
const SHIFT_KEYBOARD_STEP = 10;

interface PanelLimits {
  min: number;
  max: number;
}

interface AdjacentPanels {
  beforeEl: HTMLElement;
  afterEl: HTMLElement;
  before?: ResizablePanelComponent;
  after?: ResizablePanelComponent;
  /** How many panels the group holds, to tell a panel swapped for another from one added or removed. */
  panelCount: number;
  /** Whether a further panel follows `afterEl`. */
  moreFollow: boolean;
}

/** Gives `rest` what `swapped` leaves of `total`; where a limit stops it, `swapped` gives way instead. */
function shareOut(total: number, swapped: ResizablePanelComponent, rest: ResizablePanelComponent): void {
  const size = rest.clampSize(total - swapped.clampSize(swapped.size()));
  rest.setSize(size);
  swapped.setSize(total - size);
}

/** The pair's sizes when the panel before the handle is sent to `wanted`: both panels' limits apply. */
function settlePair(before: ResizablePanelComponent, after: ResizablePanelComponent, wanted: number): [number, number] {
  const total = before.size() + after.size();
  const afterSize = after.clampSize(total - before.clampSize(wanted));
  return [total - afterSize, afterSize];
}

@Component({
  selector: 'ui-resizable-handle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!disabled()) {
      <div
        #handleEl
        [class]="classes()"
        [style]="handleStyles()"
        [attr.data-slot]="'resizable-handle'"
        (mousedown)="onMouseDown($event)"
        (touchstart)="onTouchStart($event)"
        (keydown)="onKeydown($event)"
        tabindex="0"
        role="separator"
        [attr.aria-orientation]="ariaOrientation()"
        [attr.aria-valuenow]="ariaValueNow()"
        [attr.aria-valuemin]="ariaValueMin()"
        [attr.aria-valuemax]="ariaValueMax()"
        [attr.aria-label]="ariaLabel() ?? t().resizeHandle"
      >
        @if (withHandle()) {
          <div [class]="gripClasses()">
            <svg
              [class]="svgClasses()"
              viewBox="0 0 6 10"
              fill="currentColor"
            >
              <circle cx="1" cy="2" r="0.8"/>
              <circle cx="1" cy="5" r="0.8"/>
              <circle cx="1" cy="8" r="0.8"/>
              <circle cx="5" cy="2" r="0.8"/>
              <circle cx="5" cy="5" r="0.8"/>
              <circle cx="5" cy="8" r="0.8"/>
            </svg>
          </div>
        }
      </div>
    }
  `,
  host: {
    class: 'contents',
  },
})
export class ResizableHandleComponent implements AfterViewInit, OnDestroy {
  private readonly el = inject(ElementRef);
  // The document it was given: teardown also runs on the server, which has no global `document`.
  private readonly document = inject(DOCUMENT);
  private readonly group = inject(ResizablePanelGroupComponent, { optional: true });

  /** Extra classes merged onto the divider. Its width/height comes from {@link handleSize} as an inline style, so use that rather than a `w-*` utility. */
  class = input('');
  /** Draws the dotted grip pill in the middle of the divider. Off by default: the bare divider is a 4px line, which is easy to miss — turn this on wherever discoverability matters. */
  withHandle = input(false);
  /** Thickness of the divider in px, along the group's axis. Doubles as the hit area, so anything under ~24 is hard to grab on touch; the grip pill does not enlarge it. */
  handleSize = input(4);
  /** Removes the divider entirely (it is `@if`-ed out, not just inert), freezing the panels at their current sizes and collapsing the gap between them. */
  disabled = input(false);
  /** Accessible name for the `separator`. Give each handle a distinct one in a multi-panel group — it is what a screen-reader user hears before the arrow keys resize the pair. Unset, it is the locale's `resizeHandle`. */
  readonly ariaLabel = input<string>();
  /** Locale dictionary or registry key for the default name. Falls back to `UI_LOCALE_ID` when not set. */
  readonly locale = input<LocaleInput<ResizableLocale>>();
  protected readonly t = createLocaleSelector(this.locale, RESIZABLE_LOCALES);

  /**
   * Fires continuously during a drag, and once per arrow-key press, with the two
   * adjacent panels' new percentages. `delta` is the pixel offset from where the
   * drag started, and is `0` for a keyboard resize. The handle has **already**
   * applied those sizes through the panels' own `setSize()`, so this is a
   * notification, not a request — the panels' `size` signals and their
   * `sizeChange` outputs are equally up to date. Nothing is persisted.
   */
  resized = output<{ delta: number; sizes: number[] }>();


  private readonly isDragging = signal(false);
  /**
   * The enclosing group's current axis — a computed over its `direction` input,
   * so styles, ARIA, the arrow-key axis and the grip all follow a direction
   * change after init. Horizontal when the handle sits outside any group.
   */
  private readonly direction = computed(() => this.group?.direction() ?? 'horizontal');
  private readonly adjacent = signal<AdjacentPanels | null>(null);

  private dragCleanup: (() => void) | null = null;
  private neighbourWatch: MutationObserver | null = null;

  ngOnDestroy(): void {
    this.cleanupListeners();
    this.neighbourWatch?.disconnect();
  }

  private cleanupListeners(): void {
    this.dragCleanup?.();
    this.dragCleanup = null;
    this.isDragging.set(false);
    this.document.body.style.cursor = '';
    this.document.body.style.userSelect = '';
  }

  ngAfterViewInit(): void {
    this.adjacent.set(this.resolveAdjacentPanels());
    this.watchNeighbours();
  }

  /**
   * An `@if` or `@for` around a panel replaces a neighbour: the separator's values must follow the new one, and
   * the pair has to keep the room it had.
   */
  private watchNeighbours(): void {
    const groupEl = (this.el.nativeElement as HTMLElement).closest('[data-slot="resizable-panel-group"]');
    if (!groupEl) return;
    this.neighbourWatch = createMutationObserver(() => {
      const previous = this.adjacent();
      const next = this.resolveAdjacentPanels();
      this.adjacent.set(next);
      if (previous && next) this.takeUpSwap(previous, next);
    });
    this.neighbourWatch?.observe(groupEl, { childList: true });
  }

  /**
   * A panel swapped in starts at its own `defaultSize` while its neighbour keeps what it had, and the two need not
   * fill the room the old pair did. The new panel keeps its size and the neighbour takes up the difference. A panel
   * with a neighbour on each side is settled by the handle after it alone, or both sides would move.
   */
  private takeUpSwap(previous: AdjacentPanels, next: AdjacentPanels): void {
    const { before, after } = next;
    if (!previous.before || !previous.after || !before || !after) return;
    if (previous.panelCount !== next.panelCount) return;

    const total = previous.before.size() + previous.after.size();
    if (before !== previous.before && !previous.beforeEl.isConnected) {
      shareOut(total, before, after);
    } else if (after !== previous.after && !previous.afterEl.isConnected && !next.moreFollow) {
      shareOut(total, after, before);
    }
  }

  handleStyles = computed(() => {
    const isHorizontal = this.direction() === 'horizontal';
    const size = this.handleSize();
    if (isHorizontal) {
      return `width: ${size}px; min-width: ${size}px; touch-action: none;`;
    }
    return `height: ${size}px; min-height: ${size}px; touch-action: none;`;
  });

  /** `'vertical'` for a divider in a horizontal group and vice versa — the separator's own orientation, which is the axis it moves along inverted. */
  readonly ariaOrientation = computed(() =>
    this.direction() === 'horizontal' ? 'vertical' : 'horizontal');

  /** The panel-before-the-handle's current size in percent, rounded — kept in step with drags and arrow keys because it reads the panel's `size` signal. */
  readonly ariaValueNow = computed(() =>
    Math.round(this.adjacent()?.before?.size() ?? 50));

  /** The smallest size the panel before the handle can be moved to: both panels' limits count. 10 when the panels cannot be resolved. */
  readonly ariaValueMin = computed(() =>
    this.reachableSize(Number.NEGATIVE_INFINITY) ?? DEFAULT_MIN_SIZE);

  /** The largest size the panel before the handle can be moved to. 90 when the panels cannot be resolved. */
  readonly ariaValueMax = computed(() =>
    this.reachableSize(Number.POSITIVE_INFINITY) ?? DEFAULT_MAX_SIZE);

  private reachableSize(wanted: number): number | undefined {
    const { before, after } = this.adjacent() ?? {};
    return before && after ? Math.round(settlePair(before, after, wanted)[0]) : undefined;
  }

  classes = computed(() => {
    const isHorizontal = this.direction() === 'horizontal';
    return cn(
      'relative flex items-center justify-center select-none shrink-0',
      'focus-visible:ring-ring focus-visible:ring-1 focus-visible:ring-offset-1 focus-visible:outline-none',
      'bg-border hover:bg-primary/30 active:bg-primary/50',
      isHorizontal ? 'cursor-col-resize' : 'cursor-row-resize',
      this.isDragging() && 'bg-primary/50',
      this.class()
    );
  });

  gripClasses = computed(() => {
    const isHorizontal = this.direction() === 'horizontal';
    return cn(
      'bg-border z-10 flex items-center justify-center rounded-sm border',
      isHorizontal ? 'h-4 w-3' : 'h-3 w-4'
    );
  });

  svgClasses = computed(() => {
    const isHorizontal = this.direction() === 'horizontal';
    return cn(
      'h-2.5 w-2.5 text-muted-foreground',
      !isHorizontal && 'rotate-90'
    );
  });

  /**
   * Begins a resize from one finger on the handle, cancelling the default so the page does not
   * scroll under the drag. Fingers resting elsewhere do not matter; two landing together on the bar
   * are a pinch and start nothing, and while a finger drags any handle of the group a second is ignored.
   */
  onTouchStart(event: TouchEvent): void {
    if (event.targetTouches.length !== 1) return;
    event.preventDefault();
    if (isDragHeld(this.group?.heldDrag, event)) return;
    this.startDrag(event);
  }

  /**
   * Begins a mouse resize of the nearest panel on each side, which need not be
   * immediate siblings. Each panel is clamped to its own `minSize`/`maxSize`
   * (10–90% by default): a drag past a limit settles the pair on it. The axis is the group's
   * current `direction`, and the delta is mirrored in RTL. Listeners are on
   * `window`, so the drag survives the pointer leaving the handle and ends on
   * mouseup anywhere.
   */
  onMouseDown(event: MouseEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    this.startDrag(event);
  }

  /**
   * Resizes the pair from the keyboard: the arrow keys along the group's axis
   * move the divider 5% per press (10% with Shift), mirrored in RTL exactly as
   * the drag is, and Home / End take the panel before the handle to its smallest
   * and largest size. Both panels are clamped to their own `minSize`/`maxSize`,
   * so a press at the limit settles on the limit rather than being ignored.
   * Every other key, and any Ctrl, Alt or Meta chord, is left alone so the
   * divider stays a normal tab stop.
   */
  onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const step = this.keyboardStepFor(event.key, event.shiftKey ? SHIFT_KEYBOARD_STEP : KEYBOARD_STEP);
    if (step === 0) return;
    event.preventDefault();
    this.nudge(step);
  }

  /** How far a key moves the divider, in percent. Home and End are unbounded: the panels' limits stop them. */
  private keyboardStepFor(key: string, size: number): number {
    if (key === 'Home') return Number.NEGATIVE_INFINITY;
    if (key === 'End') return Number.POSITIVE_INFINITY;
    if (this.direction() === 'vertical') {
      if (key === 'ArrowUp') return -size;
      if (key === 'ArrowDown') return size;
      return 0;
    }
    const sign = this.isOwnDirectionRtl() ? -1 : 1;
    if (key === 'ArrowLeft') return -size * sign;
    if (key === 'ArrowRight') return size * sign;
    return 0;
  }

  private nudge(step: number): void {
    const panels = this.adjacent() ?? this.resolveAdjacentPanels();
    this.adjacent.set(panels);
    const before = panels?.before;
    const after = panels?.after;
    if (!before || !after) return;

    const [beforeSize, afterSize] = settlePair(before, after, before.size() + step);

    before.setSize(beforeSize);
    after.setSize(afterSize);
    this.resized.emit({ delta: 0, sizes: [Math.round(beforeSize), Math.round(afterSize)] });
  }

  /** The handle's own resolved direction — a local `dir="rtl"` container mirrors it even on an LTR page. */
  private isOwnDirectionRtl(): boolean {
    return isRtl(this.el.nativeElement);
  }

  private findAdjacentPanels(
    children: Element[],
    handleIndex: number
  ): { before: HTMLElement | null; after: HTMLElement | null } {
    let before: HTMLElement | null = null;
    let after: HTMLElement | null = null;
    for (let i = handleIndex - 1; i >= 0; i--) {
      if ((children[i] as HTMLElement).dataset['slot'] === 'resizable-panel') {
        before = children[i] as HTMLElement;
        break;
      }
    }
    for (let i = handleIndex + 1; i < children.length; i++) {
      if ((children[i] as HTMLElement).dataset['slot'] === 'resizable-panel') {
        after = children[i] as HTMLElement;
        break;
      }
    }
    return { before, after };
  }

  private resolveAdjacentPanels(): AdjacentPanels | null {
    const handleEl = this.el.nativeElement as HTMLElement;
    const groupEl = handleEl.closest<HTMLElement>('[data-slot="resizable-panel-group"]');
    if (!groupEl) return null;

    const children = Array.from(groupEl.children);
    // This handle's own child of the group: another handle, or a panel holding a nested group, has handles too.
    const handleIndex = children.findIndex(el => el.contains(handleEl));

    const { before, after } = this.findAdjacentPanels(children, handleIndex);
    if (!before || !after) return null;

    const panelElements = children.filter(el => (el as HTMLElement).dataset['slot'] === 'resizable-panel');
    return {
      beforeEl: before,
      afterEl: after,
      before: ResizablePanelComponent.forElement(before),
      after: ResizablePanelComponent.forElement(after),
      panelCount: panelElements.length,
      moreFollow: panelElements.at(-1) !== after,
    };
  }

  private limitsOf(el: HTMLElement): PanelLimits {
    const panel = ResizablePanelComponent.forElement(el);
    return {
      min: panel?.minSize() ?? DEFAULT_MIN_SIZE,
      max: panel?.maxSize() ?? DEFAULT_MAX_SIZE,
    };
  }

  private writeSize(el: HTMLElement, size: number): void {
    const panel = ResizablePanelComponent.forElement(el);
    if (panel) {
      panel.setSize(size);
      return;
    }
    el.style.flexBasis = `${size}%`;
  }

  private buildMoveHandler(
    ctx: { isHorizontal: boolean; rtl: boolean; containerSize: number; startX: number; startY: number },
    beforeEl: HTMLElement, afterEl: HTMLElement,
    startSizeBefore: number, startSizeAfter: number
  ): (clientX: number, clientY: number) => void {
    const { isHorizontal, rtl, containerSize, startX, startY } = ctx;
    const beforeLimits = this.limitsOf(beforeEl);
    const afterLimits = this.limitsOf(afterEl);
    const total = ((startSizeBefore + startSizeAfter) / containerSize) * 100;
    let lastBefore = Number.NaN;
    return (clientX: number, clientY: number): void => {
      let delta = isHorizontal ? clientX - startX : clientY - startY;
      if (isHorizontal && rtl) delta = -delta;
      const wantedBefore = ((startSizeBefore + delta) / containerSize) * 100;
      // A pointer sample past a limit settles the pair on it, as the arrow keys do. Dropping the
      // sample instead leaves the divider short of the limit whenever the pointer moves fast.
      const clampedBefore = Math.min(Math.max(wantedBefore, beforeLimits.min), beforeLimits.max);
      const newPercentAfter = Math.min(Math.max(total - clampedBefore, afterLimits.min), afterLimits.max);
      const newPercentBefore = total - newPercentAfter;
      // Pinned at a limit the pair does not move, so there is nothing to write or announce.
      if (newPercentBefore === lastBefore) return;
      lastBefore = newPercentBefore;
      this.writeSize(beforeEl, newPercentBefore);
      this.writeSize(afterEl, newPercentAfter);
      this.resized.emit({ delta, sizes: [Math.round(newPercentBefore), Math.round(newPercentAfter)] });
    };
  }

  private attachListeners(start: MouseEvent | TouchEvent, isHorizontal: boolean, onMove: (x: number, y: number) => void): void {
    const doc = this.document;
    doc.body.style.cursor = isHorizontal ? 'col-resize' : 'row-resize';
    doc.body.style.userSelect = 'none';
    this.dragCleanup = onPointerDrag(
      (clientX, clientY, event) => {
        if ('touches' in event) event.preventDefault();
        onMove(clientX, clientY);
      },
      () => this.cleanupListeners(),
      start,
    );
    // A mouse drag on another handle must not make the group forget the finger it holds.
    if (this.group && 'touches' in start) this.group.heldDrag = this.dragCleanup;
  }

  private startDrag(start: MouseEvent | TouchEvent): void {
    const { x: startX, y: startY } = pointOf(start);
    this.cleanupListeners();
    this.isDragging.set(true);
    const handleEl = this.el.nativeElement as HTMLElement;
    const groupEl = handleEl.closest<HTMLElement>('[data-slot="resizable-panel-group"]');
    if (!groupEl) return;

    const isHorizontal = this.direction() === 'horizontal';
    const containerSize = isHorizontal ? groupEl.offsetWidth : groupEl.offsetHeight;

    const panels = this.resolveAdjacentPanels();
    if (!panels) return;
    this.adjacent.set(panels);

    const { beforeEl, afterEl } = panels;
    const startSizeBefore = isHorizontal ? beforeEl.offsetWidth : beforeEl.offsetHeight;
    const startSizeAfter = isHorizontal ? afterEl.offsetWidth : afterEl.offsetHeight;
    const onMove = this.buildMoveHandler(
      { isHorizontal, rtl: this.isOwnDirectionRtl(), containerSize, startX, startY },
      beforeEl, afterEl, startSizeBefore, startSizeAfter);
    this.attachListeners(start, isHorizontal, onMove);
  }
}
