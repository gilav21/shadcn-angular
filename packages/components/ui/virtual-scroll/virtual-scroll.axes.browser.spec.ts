import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, it, expect } from 'vitest';
import { VirtualScrollComponent, VirtualItemDirective, type VirtualScrollOrientation } from './virtual-scroll.component';

/** Browser-only: the scroll axis is asserted as computed overflow, which jsdom does not resolve. */
@Component({
    imports: [VirtualScrollComponent, VirtualItemDirective],
    template: `
        <div style="width:500px; height:200px">
            <ui-virtual-scroll [items]="items" [orientation]="orientation()" [minItemWidth]="100" [minItemHeight]="50">
                <ng-template uiVirtualItem let-item><span>{{ $any(item).id }}</span></ng-template>
            </ui-virtual-scroll>
        </div>
    `,
})
class Host {
    readonly items = Array.from({ length: 50 }, (...[, id]) => ({ id }));
    readonly orientation = signal<VirtualScrollOrientation>('horizontal');
}

describe('VirtualScrollComponent scroll axis (browser)', () => {
    it('marks the container with its orientation and scrolls on that axis only', () => {
        const fixture = TestBed.createComponent(Host);
        fixture.detectChanges();
        const container = (): HTMLElement => fixture.nativeElement.querySelector('[data-slot="virtual-scroll"]');

        expect(container().dataset['orientation']).toBe('horizontal');
        expect(getComputedStyle(container()).overflowX).toBe('auto');
        expect(getComputedStyle(container()).overflowY).toBe('hidden');

        fixture.componentInstance.orientation.set('vertical');
        fixture.detectChanges();
        expect(container().dataset['orientation']).toBe('vertical');
        expect(getComputedStyle(container()).overflowY).toBe('auto');
        expect(getComputedStyle(container()).overflowX).toBe('hidden');
    });
});

/** Rows of a known size, so the layout the assertions read is the layout the maths assumes. */
@Component({
    imports: [VirtualScrollComponent, VirtualItemDirective],
    template: `
        <div [attr.dir]="dir" style="width:500px; height:200px">
            <ui-virtual-scroll
                [items]="items"
                [orientation]="orientation"
                [minItemWidth]="100"
                [minItemHeight]="50"
                [buffer]="0"
                [loading]="loading()"
            >
                <ng-template uiVirtualItem let-item>
                    <div style="width:100px; height:50px" [attr.data-cell]="$any(item).id"></div>
                </ng-template>
            </ui-virtual-scroll>
        </div>
    `,
})
class SizedHost {
    dir: 'ltr' | 'rtl' = 'ltr';
    orientation: VirtualScrollOrientation = 'vertical';
    readonly items = Array.from({ length: 100 }, (...[, id]) => ({ id }));
    readonly loading = signal(false);
}

function nextFrame(): Promise<void> {
    return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

function mount(setup: Partial<Pick<SizedHost, 'dir' | 'orientation'>>) {
    const fixture = TestBed.createComponent(SizedHost);
    Object.assign(fixture.componentInstance, setup);
    fixture.detectChanges();
    const container: HTMLElement = fixture.nativeElement.querySelector('[data-slot="virtual-scroll"]');
    const scroll = fixture.debugElement.query(By.directive(VirtualScrollComponent)).componentInstance as VirtualScrollComponent;
    const cell = (index: number): HTMLElement | null => fixture.nativeElement.querySelector(`[data-cell="${index}"]`);
    // A scroll event is delivered with the next frame; give it two, then render what it moved.
    const settle = async (): Promise<void> => {
        await nextFrame();
        await nextFrame();
        fixture.detectChanges();
    };
    return { fixture, container, scroll, cell, settle };
}

describe('VirtualScrollComponent in a real layout (browser)', () => {
    it('follows a right-to-left list that scrolls to negative offsets: the window, scrollToIndex and scrollToBottom', async () => {
        const { container, scroll, cell, settle } = mount({ dir: 'rtl', orientation: 'horizontal' });
        const within = (el: HTMLElement | null): boolean => {
            const box = container.getBoundingClientRect();
            const rect = el?.getBoundingClientRect();
            return !!rect && rect.left >= box.left - 1 && rect.right <= box.right + 1;
        };

        container.scrollLeft = -2000;
        await settle();
        expect(within(cell(20))).toBe(true);
        expect(cell(0)).toBeNull();

        scroll.scrollToIndex(60);
        await settle();
        expect(Math.abs((cell(60)?.getBoundingClientRect().right ?? 0) - container.getBoundingClientRect().right)).toBeLessThan(1);

        scroll.scrollToBottom();
        await settle();
        expect(within(cell(99))).toBe(true);
    });

    it('gives a horizontal list the extent of all its items, wherever its window is', async () => {
        const { container, scroll, settle } = mount({ orientation: 'horizontal' });

        scroll.scrollToIndex(60);
        await settle();

        expect(container.scrollWidth).toBe(100 * 100);
    });

    it('keeps the loading row on screen at the end of a long list', async () => {
        const { fixture, container, scroll, settle } = mount({});

        scroll.scrollToBottom();
        await settle();
        fixture.componentInstance.loading.set(true);
        fixture.detectChanges();

        const spinner = fixture.nativeElement.querySelector('.animate-spin') as HTMLElement;
        const box = container.getBoundingClientRect();
        const rect = spinner.getBoundingClientRect();
        expect(rect.top).toBeGreaterThanOrEqual(box.top - 1);
        expect(rect.bottom).toBeLessThanOrEqual(box.bottom + 1);
    });

    it('follows where the browser really scrolled to when a jump goes past the end', async () => {
        const { container, scroll, cell, settle } = mount({});

        // Already at the bottom, so the jump moves nothing and the browser sends no scroll event.
        scroll.scrollToBottom();
        await settle();
        scroll.scrollToIndex(99);
        await settle();

        expect(scroll.scrollTop()).toBe(container.scrollTop);
        expect(cell(99)?.getBoundingClientRect().bottom).toBeCloseTo(container.getBoundingClientRect().bottom, 0);
    });
});
