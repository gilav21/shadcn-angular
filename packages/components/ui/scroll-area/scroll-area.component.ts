import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  ElementRef,
  AfterViewInit,
  OnDestroy,
  ViewChild,
  signal,
  inject,
  ChangeDetectorRef,
} from '@angular/core';
import { cn } from '../../lib/utils';
import { onPointerDrag } from '../../lib/touch';

/** The axis a scrollbar thumb drags along. */
export type ScrollAxis = 'vertical' | 'horizontal';

@Component({
  selector: 'ui-scroll-area',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scroll-area.component.html',
  host: { class: 'contents' },
})
export class ScrollAreaComponent implements AfterViewInit, OnDestroy {
  /**
   * Extra classes merged onto the `relative overflow-hidden` root. Because the
   * viewport is `size-full`, the root is what must be given a bounded height
   * (or `max-h-*`) — without one there is nothing to scroll.
   */
  class = input('');
  /**
   * Which custom scrollbars may appear. The native scrollbars are always hidden
   * and the viewport always scrolls in both axes; this only gates the styled
   * thumbs, and each is shown only when its content actually overflows.
   */
  orientation = input<'vertical' | 'horizontal' | 'both'>('vertical');

  @ViewChild('viewport') viewportRef?: ElementRef<HTMLElement>;
  @ViewChild('scrollRoot') scrollRootRef?: ElementRef<HTMLElement>;

  private readonly scrollTop = signal(0);
  private readonly scrollLeft = signal(0);
  private readonly scrollHeight = signal(0);
  private readonly scrollWidth = signal(0);
  private readonly clientHeight = signal(0);
  private readonly clientWidth = signal(0);

  private readonly cdr = inject(ChangeDetectorRef);
  private resizeObserver?: ResizeObserver;
  private dragCleanup?: () => void;
  /** The identifier of the finger dragging a thumb; undefined when no touch drag is registered. */
  private dragTouchId?: number;

  rootClasses = computed(() => cn('relative overflow-hidden', this.class()));

  viewportClasses = computed(() =>
    cn(
      'size-full rounded-[inherit] overflow-auto scrollbar-none',
      'focus-visible:ring-ring/50 transition-[color,box-shadow] outline-none focus-visible:ring-[3px]'
    )
  );

  // With both bars shown each track stops short of the shared corner, so no
  // part of either thumb's travel lies under the other track or the corner.
  verticalScrollbarClasses = computed(() =>
    cn(
      'absolute end-0 top-0 flex touch-none p-px transition-colors select-none',
      'w-2.5 border-s border-s-transparent',
      this.showHorizontal() ? 'bottom-2.5' : 'bottom-0'
    )
  );

  horizontalScrollbarClasses = computed(() =>
    cn(
      'absolute bottom-0 start-0 flex touch-none p-px transition-colors select-none',
      'h-2.5 flex-row border-t border-t-transparent',
      this.showVertical() ? 'end-2.5' : 'end-0'
    )
  );

  showVertical = computed(() => {
    const orientation = this.orientation();
    return (orientation === 'vertical' || orientation === 'both') &&
      this.scrollHeight() > this.clientHeight();
  });

  showHorizontal = computed(() => {
    const orientation = this.orientation();
    return (orientation === 'horizontal' || orientation === 'both') &&
      this.scrollWidth() > this.clientWidth();
  });

  thumbHeightPercent = computed(() => {
    const clientHeight = this.clientHeight();
    const scrollHeight = this.scrollHeight();
    if (scrollHeight === 0) return 100;
    return Math.max(10, (clientHeight / scrollHeight) * 100);
  });

  thumbWidthPercent = computed(() => {
    const clientWidth = this.clientWidth();
    const scrollWidth = this.scrollWidth();
    if (scrollWidth === 0) return 100;
    return Math.max(10, (clientWidth / scrollWidth) * 100);
  });

  scrollTopPercent = computed(() => {
    const scrollTop = this.scrollTop();
    const scrollHeight = this.scrollHeight();
    const clientHeight = this.clientHeight();
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll === 0) return 0;
    const thumbHeight = this.thumbHeightPercent();
    const trackPercent = 100 - thumbHeight;
    return (scrollTop / maxScroll) * trackPercent;
  });

  scrollLeftPercent = computed(() => {
    const scrollLeft = this.scrollLeft();
    const scrollWidth = this.scrollWidth();
    const clientWidth = this.clientWidth();
    const maxScroll = scrollWidth - clientWidth;
    if (maxScroll === 0) return 0;
    const thumbWidth = this.thumbWidthPercent();
    const trackPercent = 100 - thumbWidth;
    return (scrollLeft / maxScroll) * trackPercent;
  });

  ngAfterViewInit(): void {
    this.updateScrollMetrics();

    // Without ResizeObserver (jsdom, which consumers' own component tests run
    // in) the thumbs are sized from scroll events alone instead of the whole
    // view failing to render.
    if (this.viewportRef?.nativeElement && typeof globalThis.ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => {
        this.updateScrollMetrics();
      });
      this.resizeObserver.observe(this.viewportRef.nativeElement);
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.dragCleanup?.();
  }

  /**
   * Viewport `scroll` handler — re-reads the scroll/client metrics that position
   * and size the custom thumbs. Since the metrics are only sampled here, on
   * resize and when a thumb drag starts, content that changes height without a
   * resize needs an external nudge (e.g. {@link scrollToBottom}) to refresh
   * them.
   */
  onScroll(): void {
    this.updateScrollMetrics();
  }

  private updateScrollMetrics(): void {
    const viewport = this.viewportRef?.nativeElement;
    if (viewport) {
      this.scrollTop.set(viewport.scrollTop);
      this.scrollLeft.set(viewport.scrollLeft);
      this.scrollHeight.set(viewport.scrollHeight);
      this.scrollWidth.set(viewport.scrollWidth);
      this.clientHeight.set(viewport.clientHeight);
      this.clientWidth.set(viewport.clientWidth);
    }
  }

  /**
   * Starts a thumb drag from either a `mousedown` or a `touchstart` — pointer
   * tracking and teardown are delegated to `onPointerDrag`, so the same handler
   * covers mouse and touch. Movement is scaled so the thumb stays under the
   * pointer, and the default action is always prevented to stop text
   * selection, page panning or pinch-zoom mid-drag. Only the primary mouse
   * button starts a mouse drag, and a finger landing while another finger is
   * already dragging a thumb is ignored; any other grab replaces a drag still
   * registered. The track may be scaled (`transform: scale()`) but not rotated.
   * A mouse drag ends on a move with no button held, so a test driving one with
   * synthetic `mousemove` events must set `buttons: 1`.
   */
  onThumbDragStart(event: MouseEvent | TouchEvent, orientation: ScrollAxis): void {
    event.preventDefault();
    const fromTouch = 'touches' in event;
    // A second finger must not end the first finger's drag. A registered drag
    // whose finger is no longer down is stale (its touchend never reached window,
    // e.g. the thumb under it was removed) and must not block the grab.
    if (fromTouch && this.isDragFingerDown(event.touches)) return;
    if (!fromTouch && event.button !== 0) return;
    const viewport = this.viewportRef?.nativeElement;
    if (!viewport) return;

    const { clientX: startX, clientY: startY } = this.getPointerCoords(event);
    const startScrollTop = viewport.scrollTop;
    const startScrollLeft = viewport.scrollLeft;
    // The thumb percentages come from metrics sampled on scroll and resize; content
    // that grew since then would pair a stale thumb size with the live scroll range.
    // Rendering before measuring applies a corner inset the new metrics turn on.
    this.updateScrollMetrics();
    this.cdr.detectChanges();
    const scrollPerPixel = this.scrollPerThumbPixel(viewport, event.currentTarget, orientation);

    // A drag whose mouseup never reached window (released over an iframe, or
    // swallowed by a context menu) is still registered: drop it, never the grab.
    this.dragCleanup?.();
    this.dragTouchId = fromTouch ? (event.changedTouches[0] ?? event.touches[0])?.identifier : undefined;
    this.dragCleanup = onPointerDrag(
      (clientX, clientY, moveEvent) => {
        // A move of the other input kind (a brushed touchpad mid touch drag, a
        // finger mid mouse drag) is not this drag's pointer: it neither moves nor ends it.
        const moveIsTouch = 'touches' in moveEvent;
        if (moveIsTouch !== fromTouch) return;
        // No button held during a mouse drag means the mouseup was lost (released
        // outside the window).
        if (!moveIsTouch && moveEvent.buttons === 0) {
          this.dragCleanup?.();
          this.dragCleanup = undefined;
          return;
        }
        if (orientation === 'vertical') {
          viewport.scrollTop = startScrollTop + (clientY - startY) * scrollPerPixel;
        } else {
          viewport.scrollLeft = startScrollLeft + (clientX - startX) * scrollPerPixel;
        }
      },
      () => {
        this.dragCleanup = undefined;
        this.dragTouchId = undefined;
      },
    );
  }

  private isDragFingerDown(touches: TouchList): boolean {
    return this.dragTouchId !== undefined &&
      Array.from(touches).some((touch) => touch.identifier === this.dragTouchId);
  }

  /**
   * Scroll distance per pixel of thumb movement — the inverse of
   * `scrollTopPercent`/`scrollLeftPercent`, measured on the rendered track so a
   * track shortened by the corner, or a thumb held at its minimum size, still
   * keeps the thumb under the pointer. Without layout (jsdom, where consumers'
   * own component tests run) it falls back to the content/viewport ratio.
   */
  private scrollPerThumbPixel(
    viewport: HTMLElement,
    thumb: EventTarget | null,
    orientation: ScrollAxis,
  ): number {
    const vertical = orientation === 'vertical';
    const scrollSize = vertical ? viewport.scrollHeight : viewport.scrollWidth;
    const clientSize = vertical ? viewport.clientHeight : viewport.clientWidth;
    const thumbPercent = vertical ? this.thumbHeightPercent() : this.thumbWidthPercent();
    const trackLength = thumb instanceof HTMLElement ? this.trackContentLength(thumb, orientation) : 0;
    const thumbTravel = trackLength * (1 - thumbPercent / 100);
    return thumbTravel > 0 ? (scrollSize - clientSize) / thumbTravel : scrollSize / clientSize;
  }

  /**
   * Length, in viewport pixels, of the box the thumb's percentages resolve
   * against: its track minus padding. Pointer deltas are viewport pixels, so the
   * layout length is scaled by the track's rendered size — inside a CSS
   * `transform: scale()` the two differ. Without layout (jsdom) it is 0.
   */
  private trackContentLength(thumb: HTMLElement, orientation: ScrollAxis): number {
    const track = thumb.parentElement;
    if (!track) return 0;
    const vertical = orientation === 'vertical';
    const layoutLength = vertical ? track.offsetHeight : track.offsetWidth;
    if (layoutLength <= 0) return 0;
    const rect = track.getBoundingClientRect();
    const visualScale = (vertical ? rect.height : rect.width) / layoutLength;
    const style = getComputedStyle(track);
    const contentLength = vertical
      ? track.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom)
      : track.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
    return contentLength * visualScale;
  }

  private getPointerCoords(event: MouseEvent | TouchEvent): { readonly clientX: number; readonly clientY: number } {
    if ('touches' in event && event.touches.length > 0) {
      return { clientX: event.touches[0].clientX, clientY: event.touches[0].clientY };
    }
    const mouseEvent = event as MouseEvent;
    return { clientX: mouseEvent.clientX, clientY: mouseEvent.clientY };
  }

  /**
   * Jumps the viewport to the end of its content and refreshes the thumb
   * position. The scroll is deferred to the next animation frame so it happens
   * after layout, which is what makes it safe to call immediately after
   * appending content (the chat/log "stick to bottom" case). Instant, never
   * smooth-scrolled.
   */
  scrollToBottom(): void {
    const viewport = this.viewportRef?.nativeElement;
    if (viewport) {
      // Use requestAnimationFrame to ensure we scroll after layout updates
      requestAnimationFrame(() => {
        viewport.scrollTop = viewport.scrollHeight;
        this.scrollTop.set(viewport.scrollTop); // Update signal
      });
    }
  }
}
