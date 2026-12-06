import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ScrollAreaComponent } from './scroll-area.component';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Orientation = 'vertical' | 'horizontal' | 'both';

interface Metrics {
  readonly scrollTop?: number;
  readonly scrollLeft?: number;
  readonly scrollHeight?: number;
  readonly scrollWidth?: number;
  readonly clientHeight?: number;
  readonly clientWidth?: number;
}

@Component({
  template: `
    <ui-scroll-area class="h-[200px] w-[200px]" [orientation]="orientation()">
      <div class="content">Content</div>
    </ui-scroll-area>
  `,
  imports: [ScrollAreaComponent],
})
class TestHostComponent {
  readonly orientation = signal<Orientation>('vertical');
}

const injectMetrics = (el: HTMLElement, m: Metrics): void => {
  const store = { top: m.scrollTop ?? 0, left: m.scrollLeft ?? 0 };
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => store.top,
    set: (v: number) => {
      store.top = v;
    },
  });
  Object.defineProperty(el, 'scrollLeft', {
    configurable: true,
    get: () => store.left,
    set: (v: number) => {
      store.left = v;
    },
  });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => m.scrollHeight ?? 0 });
  Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => m.scrollWidth ?? 0 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => m.clientHeight ?? 0 });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => m.clientWidth ?? 0 });
};

// Drags scale by the rendered track, so the drag tests give the mocked viewport
// the track's content length: the 200px host less 2px padding (less the 10px
// corner too when both bars show). One thumb pixel is then 10 scroll pixels.
const verticalDragMetrics: Metrics = { scrollHeight: 1980, clientHeight: 198, scrollWidth: 100, clientWidth: 100 };
const bothDragMetrics: Metrics = { scrollHeight: 1880, clientHeight: 188, scrollWidth: 1880, clientWidth: 188 };

/** The fields of a `Touch` the scroll area reads. */
interface FakeTouch {
  readonly identifier: number;
  readonly clientX: number;
  readonly clientY: number;
}

describe('ScrollAreaComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let component: TestHostComponent;
  let originalResizeObserver: typeof ResizeObserver;
  let resizeCallbacks: ResizeObserverCallback[];

  const getScrollArea = (): ScrollAreaComponent =>
    fixture.debugElement.query(By.directive(ScrollAreaComponent)).componentInstance as ScrollAreaComponent;

  const getViewport = (): HTMLElement =>
    fixture.debugElement.query(By.css('[data-slot="scroll-area-viewport"]')).nativeElement as HTMLElement;

  const applyMetrics = (m: Metrics): void => {
    injectMetrics(getViewport(), m);
    getViewport().dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
  };

  /** A touchstart as the thumb handler receives it: every finger down, and the one that just landed. */
  const touchStart = (touches: readonly FakeTouch[]): TouchEvent => ({
    preventDefault: () => {
      /* no-op */
    },
    touches,
    changedTouches: touches.slice(-1),
  }) as unknown as TouchEvent;

  const dispatchTouchMove = (touches: readonly FakeTouch[]): void => {
    const move = new Event('touchmove');
    Object.defineProperty(move, 'touches', { value: touches });
    globalThis.window.dispatchEvent(move);
  };

  /** The last finger leaves: none remain down. */
  const dispatchTouchEnd = (): void => {
    const end = new Event('touchend');
    Object.defineProperty(end, 'touches', { value: [] });
    globalThis.window.dispatchEvent(end);
  };

  beforeEach(async () => {
    originalResizeObserver = globalThis.ResizeObserver;
    resizeCallbacks = [];

    class ResizeObserverStub {
      constructor(cb: ResizeObserverCallback) {
        resizeCallbacks.push(cb);
      }
      observe(): void {
        /* no-op */
      }
      unobserve(): void {
        /* no-op */
      }
      disconnect(): void {
        /* no-op */
      }
    }
    globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;

    await TestBed.configureTestingModule({ imports: [TestHostComponent] }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    try {
      fixture.destroy();
    } catch {
      /* fixture may already be destroyed by a test */
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('applies the custom class to the root element', () => {
    const root = fixture.debugElement.query(By.css('[data-slot="scroll-area"]')).nativeElement as HTMLElement;
    expect(root.getAttribute('class') ?? '').toContain('h-[200px]');
  });

  it('reports default thumb percentages when no metrics are available', () => {
    const scrollArea = getScrollArea();
    expect(scrollArea.thumbHeightPercent()).toBe(100);
    expect(scrollArea.thumbWidthPercent()).toBe(100);
    expect(scrollArea.scrollTopPercent()).toBe(0);
    expect(scrollArea.scrollLeftPercent()).toBe(0);
    expect(scrollArea.showVertical()).toBe(false);
  });

  it('shows the vertical scrollbar and computes thumb metrics when content overflows vertically', () => {
    applyMetrics({ scrollHeight: 1000, clientHeight: 100, scrollTop: 200, scrollWidth: 100, clientWidth: 100 });
    const scrollArea = getScrollArea();

    expect(scrollArea.showVertical()).toBe(true);
    expect(scrollArea.thumbHeightPercent()).toBe(10);
    // 200 of 900 scrollable px, over the 90% of track the thumb leaves free.
    expect(scrollArea.scrollTopPercent()).toBe(20);
    const thumb = fixture.debugElement.query(
      By.css('[data-orientation="vertical"] [data-slot="scroll-area-thumb"]'),
    ).nativeElement as HTMLElement;
    expect(thumb.style.height).toBe('10%');
    expect(thumb.style.top).toBe('20%');
  });

  it('hides scrollbars when content fits', () => {
    applyMetrics({ scrollHeight: 100, clientHeight: 100, scrollWidth: 100, clientWidth: 100 });
    const scrollArea = getScrollArea();

    expect(scrollArea.showVertical()).toBe(false);
    expect(scrollArea.scrollTopPercent()).toBe(0);
    expect(fixture.debugElement.query(By.css('[data-orientation="vertical"]'))).toBeFalsy();
  });

  it('shows the horizontal scrollbar for horizontal orientation', () => {
    component.orientation.set('horizontal');
    fixture.detectChanges();
    applyMetrics({ scrollWidth: 1000, clientWidth: 100, scrollLeft: 200, scrollHeight: 100, clientHeight: 100 });
    const scrollArea = getScrollArea();

    expect(scrollArea.showHorizontal()).toBe(true);
    expect(scrollArea.showVertical()).toBe(false);
    expect(scrollArea.thumbWidthPercent()).toBe(10);
    expect(scrollArea.scrollLeftPercent()).toBe(20);
    const thumb = fixture.debugElement.query(
      By.css('[data-orientation="horizontal"] [data-slot="scroll-area-thumb"]'),
    ).nativeElement as HTMLElement;
    expect(thumb.style.width).toBe('10%');
    expect(thumb.style.left).toBe('20%');
  });

  it('renders both scrollbars for orientation "both"', () => {
    component.orientation.set('both');
    fixture.detectChanges();
    applyMetrics({ scrollHeight: 1000, clientHeight: 100, scrollWidth: 1000, clientWidth: 100 });
    const scrollArea = getScrollArea();

    expect(scrollArea.showVertical()).toBe(true);
    expect(scrollArea.showHorizontal()).toBe(true);
    expect(fixture.debugElement.queryAll(By.css('[data-slot="scroll-area-scrollbar"]'))).toHaveLength(2);
  });

  it('recomputes metrics when the ResizeObserver fires', () => {
    injectMetrics(getViewport(), { scrollHeight: 1000, clientHeight: 100 });
    expect(getScrollArea().showVertical()).toBe(false);

    resizeCallbacks[0]([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(getScrollArea().showVertical()).toBe(true);
  });

  it('sizes the thumbs from scroll events alone where ResizeObserver is unavailable', async () => {
    fixture.destroy();
    vi.stubGlobal('ResizeObserver', undefined);
    fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    applyMetrics({ scrollHeight: 1000, clientHeight: 100, scrollTop: 200, scrollWidth: 100, clientWidth: 100 });

    expect(getScrollArea().showVertical()).toBe(true);
    expect(getScrollArea().thumbHeightPercent()).toBe(10);
  });

  it.each([
    { name: 'primary', button: 0, scrolled: 500 },
    { name: 'middle', button: 1, scrolled: 0 },
    { name: 'secondary', button: 2, scrolled: 0 },
  ])('a $name-button drag on the vertical thumb scrolls the viewport by $scrolled', ({ button, scrolled }) => {
    applyMetrics(verticalDragMetrics);
    const viewport = getViewport();
    const thumb = fixture.debugElement.query(
      By.css('[data-orientation="vertical"] [data-slot="scroll-area-thumb"]'),
    ).nativeElement as HTMLElement;

    thumb.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button, clientX: 0, clientY: 100 }));
    globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 0, clientY: 150 }));

    expect(viewport.scrollTop).toBeCloseTo(scrolled);

    globalThis.window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 0, clientY: 300 }));
    expect(viewport.scrollTop).toBeCloseTo(scrolled);
  });

  it('measures a thumb drag on the rendered track, scaled as the track is drawn', () => {
    component.orientation.set('both');
    fixture.detectChanges();
    applyMetrics(bothDragMetrics);
    const thumb = fixture.debugElement.query(By.css('[data-orientation="vertical"] [data-slot="scroll-area-thumb"]'))
      .nativeElement as HTMLElement;
    const track = thumb.parentElement!;
    // jsdom has no layout: a 100px track drawn at twice its size.
    Object.defineProperty(track, 'offsetHeight', { configurable: true, get: () => 100 });
    Object.defineProperty(track, 'clientHeight', { configurable: true, get: () => 100 });
    track.getBoundingClientRect = () => new DOMRect(0, 0, 10, 200);
    track.style.padding = '0px';

    thumb.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, clientX: 95, clientY: 100 }));
    globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 95, clientY: 118 }));
    globalThis.window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    // 18px of a 200px track whose thumb takes a tenth, over 1692px of scroll.
    expect(getViewport().scrollTop).toBeCloseTo(169.2);
  });

  it('a drag whose mouseup never reached the window ends on a new grab or on a move with no button held', () => {
    component.orientation.set('both');
    fixture.detectChanges();
    applyMetrics(bothDragMetrics);
    const viewport = getViewport();
    const thumbOf = (orientation: string): HTMLElement =>
      fixture.debugElement.query(By.css(`[data-orientation="${orientation}"] [data-slot="scroll-area-thumb"]`))
        .nativeElement as HTMLElement;

    try {
      thumbOf('vertical').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, clientX: 95, clientY: 100 }));
      globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 95, clientY: 150 }));
      // The mouseup is lost (released over an iframe); the user grabs the other thumb.
      thumbOf('horizontal').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, clientX: 10, clientY: 195 }));
      globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 30, clientY: 120 }));

      expect(viewport.scrollLeft).toBeCloseTo(200);
      expect(viewport.scrollTop).toBeCloseTo(500);

      // That mouseup is lost too, and no grab follows: the next move without a
      // held button ends the drag instead of scrolling with the hover.
      globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 0, clientX: 60, clientY: 120 }));
      globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 80, clientY: 120 }));
      expect(viewport.scrollLeft).toBeCloseTo(200);
    } finally {
      globalThis.window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    }
  });

  it('scrolls the viewport horizontally when dragging the horizontal thumb with a mouse', () => {
    component.orientation.set('horizontal');
    fixture.detectChanges();
    applyMetrics({ scrollWidth: 1980, clientWidth: 198, scrollHeight: 100, clientHeight: 100 });
    const viewport = getViewport();
    const thumb = fixture.debugElement.query(
      By.css('[data-orientation="horizontal"] [data-slot="scroll-area-thumb"]'),
    ).nativeElement as HTMLElement;

    thumb.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 20, clientY: 0 }));
    globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 70, clientY: 0 }));

    expect(viewport.scrollLeft).toBeCloseTo(500);
    globalThis.window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });

  it('scrolls the viewport when dragging the thumb with touch input', () => {
    applyMetrics({ scrollHeight: 1000, clientHeight: 100, scrollWidth: 100, clientWidth: 100 });
    const viewport = getViewport();

    try {
      getScrollArea().onThumbDragStart(touchStart([{ identifier: 1, clientX: 5, clientY: 5 }]), 'vertical');
      dispatchTouchMove([{ identifier: 1, clientX: 5, clientY: 30 }]);

      expect(viewport.scrollTop).toBe(250);
    } finally {
      dispatchTouchEnd();
    }
  });

  it('keeps following the first finger when a second finger lands on the other thumb', () => {
    component.orientation.set('both');
    fixture.detectChanges();
    applyMetrics(bothDragMetrics);
    const viewport = getViewport();
    const thumbOf = (orientation: string): HTMLElement =>
      fixture.debugElement.query(By.css(`[data-orientation="${orientation}"] [data-slot="scroll-area-thumb"]`))
        .nativeElement as HTMLElement;
    const touchEvent = (type: string, touches: readonly FakeTouch[]): Event => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: touches });
      Object.defineProperty(event, 'changedTouches', { value: touches.slice(-1) });
      return event;
    };
    const first = { identifier: 1, clientX: 95, clientY: 10 };

    try {
      thumbOf('vertical').dispatchEvent(touchEvent('touchstart', [first]));
      const secondFinger = touchEvent('touchstart', [first, { identifier: 2, clientX: 20, clientY: 95 }]);
      thumbOf('horizontal').dispatchEvent(secondFinger);
      globalThis.window.dispatchEvent(touchEvent('touchmove', [{ identifier: 1, clientX: 75, clientY: 30 }]));

      expect(viewport.scrollTop).toBeCloseTo(200);
      expect(viewport.scrollLeft).toBe(0);
      // Ignored as a grab, but still cancelled so the browser cannot pinch-zoom mid-drag.
      expect(secondFinger.defaultPrevented).toBe(true);
    } finally {
      globalThis.window.dispatchEvent(touchEvent('touchend', []));
    }
  });

  it.each([
    {
      name: 'a finger already resting on the screen',
      staleDragFirst: false,
      // A thumb resting on the screen edge is the first touch; the grab is the second.
      grab: touchStart([{ identifier: 1, clientX: 300, clientY: 300 }, { identifier: 2, clientX: 5, clientY: 5 }]),
      move: [{ identifier: 1, clientX: 300, clientY: 300 }, { identifier: 2, clientX: 5, clientY: 30 }],
    },
    {
      name: 'a touch drag whose touchend never reached the window',
      staleDragFirst: true,
      grab: touchStart([{ identifier: 2, clientX: 5, clientY: 5 }]),
      move: [{ identifier: 2, clientX: 5, clientY: 30 }],
    },
    {
      name: 'a stale drag whose identifier the new finger reuses',
      staleDragFirst: true,
      grab: touchStart([{ identifier: 1, clientX: 5, clientY: 5 }]),
      move: [{ identifier: 1, clientX: 5, clientY: 30 }],
    },
  ])('$name does not stop another finger grabbing a thumb', ({ staleDragFirst, grab, move }) => {
    applyMetrics({ scrollHeight: 1000, clientHeight: 100, scrollWidth: 100, clientWidth: 100 });
    const viewport = getViewport();
    const scrollArea = getScrollArea();

    try {
      if (staleDragFirst) {
        // The thumb under that finger was removed mid-grab, so its lift went nowhere.
        scrollArea.onThumbDragStart(touchStart([{ identifier: 1, clientX: 5, clientY: 50 }]), 'vertical');
      }
      scrollArea.onThumbDragStart(grab, 'vertical');
      // Only the grabbing finger travels.
      dispatchTouchMove(move);

      expect(viewport.scrollTop).toBe(250);
    } finally {
      dispatchTouchEnd();
    }
  });

  it.each([
    { name: 'a mouse move during a touch drag', grabTouches: true },
    { name: 'a finger move during a mouse drag', grabTouches: false },
  ])('$name neither moves nor ends the drag', ({ grabTouches }) => {
    applyMetrics({ scrollHeight: 1000, clientHeight: 100, scrollWidth: 100, clientWidth: 100 });
    const viewport = getViewport();
    const grab = grabTouches
      ? touchStart([{ identifier: 1, clientX: 5, clientY: 5 }])
      : new MouseEvent('mousedown', { button: 0, clientX: 5, clientY: 5 });
    const moveDrag = (clientY: number): void => {
      if (grabTouches) dispatchTouchMove([{ identifier: 1, clientX: 5, clientY }]);
      else globalThis.window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 5, clientY }));
    };
    const moveOther = (clientY: number): void => {
      if (grabTouches) globalThis.window.dispatchEvent(new MouseEvent('mousemove', { buttons: 0, clientX: 5, clientY }));
      else dispatchTouchMove([{ identifier: 1, clientX: 5, clientY }]);
    };

    try {
      getScrollArea().onThumbDragStart(grab, 'vertical');
      moveDrag(15);
      expect(viewport.scrollTop).toBe(100);

      moveOther(60);
      expect(viewport.scrollTop).toBe(100);

      moveDrag(30);
      expect(viewport.scrollTop).toBe(250);
    } finally {
      dispatchTouchEnd();
      globalThis.window.dispatchEvent(new MouseEvent('mouseup'));
    }
  });

  it('ignores thumb drag and scroll when the viewport is unavailable', () => {
    const scrollArea = getScrollArea();
    scrollArea.viewportRef = undefined;

    const event = new MouseEvent('mousedown', { clientX: 0, clientY: 0 });
    expect(() => scrollArea.onThumbDragStart(event, 'vertical')).not.toThrow();
    expect(() => scrollArea.onScroll()).not.toThrow();
    expect(scrollArea.scrollTopPercent()).toBe(0);
  });

  it('scrolls to the bottom via requestAnimationFrame', () => {
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    const scrollArea = getScrollArea();
    const viewport = getViewport();
    injectMetrics(viewport, { scrollHeight: 800, clientHeight: 100 });

    scrollArea.scrollToBottom();

    expect(viewport.scrollTop).toBe(800);
  });

  it('cleans up an active drag when the component is destroyed', () => {
    applyMetrics(verticalDragMetrics);
    const viewport = getViewport();
    const thumb = fixture.debugElement.query(
      By.css('[data-orientation="vertical"] [data-slot="scroll-area-thumb"]'),
    ).nativeElement as HTMLElement;

    thumb.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 0, clientY: 100 }));
    fixture.destroy();
    globalThis.window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 0, clientY: 150 }));

    expect(viewport.scrollTop).toBe(0);
  });
});
