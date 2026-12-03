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
    <div [attr.dir]="dir()">
      <ui-scroll-area class="h-[100px] w-[200px]" orientation="both">
        <div style="width: 1000px; height: 300px">Wide and tall content</div>
      </ui-scroll-area>
    </div>
  `,
})
class OverflowingBothWaysHostComponent {
  readonly dir = input<'ltr' | 'rtl'>('ltr');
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

  it.each([
    { dir: 'ltr' as const, towardEnd: 1 },
    { dir: 'rtl' as const, towardEnd: -1 },
  ])('in $dir, the horizontal thumb starts at the inline-start edge and follows drag and scroll to an end clear of the corner', async ({ dir, towardEnd }) => {
    await TestBed.configureTestingModule({ imports: [OverflowingBothWaysHostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(OverflowingBothWaysHostComponent);
    fixture.componentRef.setInput('dir', dir);
    fixture.detectChanges();
    fixture.detectChanges();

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
    globalThis.dispatchEvent(new MouseEvent('mousemove', { clientX: grabX + 40 * towardEnd, clientY: grabY }));
    globalThis.dispatchEvent(new MouseEvent('mouseup', {}));
    syncScroll();
    expect(viewport.scrollLeft * towardEnd).toBeGreaterThan(0);
    expectNear((thumb.getBoundingClientRect().left - grab.left) * towardEnd, 40);

    // At the end of both ranges each thumb reaches its track's end, which stops
    // short of the shared corner, and is grabbable right up to that end.
    const vertical = host.querySelector<HTMLElement>('[data-orientation="vertical"] [data-slot="scroll-area-thumb"]')!;
    viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) * towardEnd;
    viewport.scrollTop = viewport.scrollHeight - viewport.clientHeight;
    syncScroll();
    const viewportRect = viewport.getBoundingClientRect();
    const end = thumb.getBoundingClientRect();
    const bottom = vertical.getBoundingClientRect();
    expectNear(endEdge(end), endEdge(trackRect));
    expectNear(Math.abs(endEdge(viewportRect) - endEdge(trackRect)), 10);
    expectNear(viewportRect.bottom - vertical.parentElement!.getBoundingClientRect().bottom, 10);
    expect(document.elementFromPoint(endEdge(end) - 2 * towardEnd, end.top + end.height / 2)).toBe(thumb);
    expect(document.elementFromPoint(bottom.left + bottom.width / 2, bottom.bottom - 2)).toBe(vertical);
  });
});
