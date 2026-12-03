import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { ScrollAreaComponent } from './scroll-area.component';

/** Browser-only: whether the native scrollbar is hidden is a computed style. */
@Component({
  imports: [ScrollAreaComponent],
  template: `
    <ui-scroll-area class="h-[200px] w-[200px]">
      <div style="height: 900px">Long content</div>
    </ui-scroll-area>
  `,
})
class OverflowingHostComponent {}

@Component({
  imports: [ScrollAreaComponent],
  template: `
    <div [attr.dir]="dir()" [style.transform]="'scale(' + scale() + ')'" style="transform-origin: 0 0">
      <ui-scroll-area class="h-[100px] w-[200px]" [orientation]="orientation()">
        <div [style.width.px]="contentWidth()" style="height: 300px">Wide and tall content</div>
      </ui-scroll-area>
    </div>
  `,
})
class OverflowingBothWaysHostComponent {
  readonly dir = input<'ltr' | 'rtl'>('ltr');
  readonly orientation = input<'horizontal' | 'both'>('both');
  readonly scale = input(1);
  readonly contentWidth = input(1000);
}

describe('ScrollAreaComponent native scrollbar (browser)', () => {
  it('hides the native scrollbar on the viewport so only the custom one shows', async () => {
    await TestBed.configureTestingModule({ imports: [OverflowingHostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(OverflowingHostComponent);
    fixture.detectChanges();

    const viewport = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    )!;
    expect(getComputedStyle(viewport).scrollbarWidth).toBe('none');
    // A visible native scrollbar would take its width out of the client box.
    expect(viewport.offsetWidth - viewport.clientWidth).toBe(0);
  });
});

describe('ScrollAreaComponent horizontal thumb (browser)', () => {
  // Within the track's 1px padding plus sub-pixel rounding of percentage offsets.
  const expectNear = (actual: number, expected: number): void => {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1.5);
  };

  // A 0.5 scale makes pointer (viewport) pixels differ from the track's layout
  // pixels; content grown without a scroll leaves the sampled thumb size stale.
  it.each([
    { name: 'ltr, both bars', dir: 'ltr' as const, orientation: 'both' as const, scale: 1, grownTo: 0 },
    { name: 'rtl, both bars', dir: 'rtl' as const, orientation: 'both' as const, scale: 1, grownTo: 0 },
    { name: 'ltr, horizontal bar only', dir: 'ltr' as const, orientation: 'horizontal' as const, scale: 1, grownTo: 0 },
    { name: 'rtl, both bars, scaled 0.5', dir: 'rtl' as const, orientation: 'both' as const, scale: 0.5, grownTo: 0 },
    { name: 'ltr, both bars, content grown without a scroll', dir: 'ltr' as const, orientation: 'both' as const, scale: 1, grownTo: 2000 },
  ])('$name: the horizontal thumb starts at the inline-start edge and follows drag and scroll to the track end', async ({ dir, orientation, scale, grownTo }) => {
    await TestBed.configureTestingModule({ imports: [OverflowingBothWaysHostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(OverflowingBothWaysHostComponent);
    fixture.componentRef.setInput('dir', dir);
    fixture.componentRef.setInput('orientation', orientation);
    fixture.componentRef.setInput('scale', scale);
    fixture.detectChanges();
    fixture.detectChanges();
    if (grownTo > 0) {
      fixture.componentRef.setInput('contentWidth', grownTo);
      fixture.detectChanges();
    }

    const towardEnd = dir === 'rtl' ? -1 : 1;
    const host = fixture.nativeElement as HTMLElement;
    const viewport = host.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
    const track = host.querySelector<HTMLElement>('[data-orientation="horizontal"]')!;
    const thumb = track.querySelector<HTMLElement>('[data-slot="scroll-area-thumb"]')!;
    const trackRect = track.getBoundingClientRect();
    const startEdge = (rect: DOMRect): number => (dir === 'rtl' ? rect.right : rect.left);
    const endEdge = (rect: DOMRect): number => (dir === 'rtl' ? rect.left : rect.right);
    const syncScroll = (): void => {
      viewport.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
    };

    expectNear(startEdge(thumb.getBoundingClientRect()), startEdge(trackRect));

    // Grabbed at its start end — the corner both tracks share must not cover it —
    // the thumb stays under the cursor: a 40px drag toward the end moves it ~40px.
    const grab = thumb.getBoundingClientRect();
    const grabX = startEdge(grab) + 3 * towardEnd;
    const grabY = grab.top + grab.height / 2;
    const target = document.elementFromPoint(grabX, grabY)!;
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: grabX, clientY: grabY }));
    globalThis.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: grabX + 40 * towardEnd, clientY: grabY }));
    globalThis.dispatchEvent(new MouseEvent('mouseup', {}));
    syncScroll();
    expect(viewport.scrollLeft * towardEnd).toBeGreaterThan(0);
    expectNear((thumb.getBoundingClientRect().left - grab.left) * towardEnd, 40);

    // At the end of the range the thumb reaches its track's end, which stops
    // short of the shared corner only when both bars show, and is grabbable
    // right up to that end.
    viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) * towardEnd;
    viewport.scrollTop = viewport.scrollHeight - viewport.clientHeight;
    syncScroll();
    const viewportRect = viewport.getBoundingClientRect();
    const end = thumb.getBoundingClientRect();
    const cornerGap = orientation === 'both' ? 10 * scale : 0;
    expectNear(endEdge(end), endEdge(trackRect));
    expectNear(Math.abs(endEdge(viewportRect) - endEdge(trackRect)), cornerGap);
    expect(document.elementFromPoint(endEdge(end) - 2 * towardEnd, end.top + end.height / 2)).toBe(thumb);

    const vertical = host.querySelector<HTMLElement>('[data-orientation="vertical"] [data-slot="scroll-area-thumb"]');
    if (orientation === 'both') {
      const bottom = vertical!.getBoundingClientRect();
      expectNear(viewportRect.bottom - vertical!.parentElement!.getBoundingClientRect().bottom, cornerGap);
      expect(document.elementFromPoint(bottom.left + bottom.width / 2, bottom.bottom - 2)).toBe(vertical);
    } else {
      expect(vertical).toBeNull();
    }
  });

  it('a vertical drag that starts as grown content turns the horizontal bar on keeps the thumb under the pointer', async () => {
    await TestBed.configureTestingModule({ imports: [OverflowingBothWaysHostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(OverflowingBothWaysHostComponent);
    fixture.componentRef.setInput('contentWidth', 150);
    fixture.detectChanges();
    fixture.detectChanges();
    // Widened without a scroll or resize of the viewport: only the grab notices,
    // and the horizontal bar it turns on shortens the vertical track by the corner.
    fixture.componentRef.setInput('contentWidth', 1000);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const viewport = host.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
    const thumb = host.querySelector<HTMLElement>('[data-orientation="vertical"] [data-slot="scroll-area-thumb"]')!;
    expect(host.querySelector('[data-orientation="horizontal"]')).toBeNull();

    const grab = thumb.getBoundingClientRect();
    const grabX = grab.left + grab.width / 2;
    const grabY = grab.top + 3;
    document.elementFromPoint(grabX, grabY)!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: grabX, clientY: grabY }));
    globalThis.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: grabX, clientY: grabY + 40 }));
    globalThis.dispatchEvent(new MouseEvent('mouseup', {}));
    viewport.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(host.querySelector('[data-orientation="horizontal"]')).not.toBeNull();
    expectNear(thumb.getBoundingClientRect().top - grab.top, 40);
  });
});
