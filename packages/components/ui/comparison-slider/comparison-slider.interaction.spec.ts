import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ComparisonSliderComponent } from './comparison-slider.component';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

interface MockResizeObserverEntry {
    contentRect: { width: number; height: number };
}

class MockResizeObserver {
    static readonly instances: MockResizeObserver[] = [];
    private readonly cb: (entries: MockResizeObserverEntry[]) => void;
    constructor(cb: (entries: MockResizeObserverEntry[]) => void) {
        this.cb = cb;
        MockResizeObserver.instances.push(this);
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    trigger(width: number, height: number): void {
        this.cb([{ contentRect: { width, height } }]);
    }
}

const RECT = { top: 0, left: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON() {} };

describe('ComparisonSliderComponent — pointer & resize interactions', () => {
    let component: ComparisonSliderComponent;
    let fixture: ComponentFixture<ComparisonSliderComponent>;
    let root: HTMLElement;
    let savedResizeObserver: PropertyDescriptor | undefined;

    beforeEach(async () => {
        savedResizeObserver = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
        MockResizeObserver.instances.length = 0;
        Object.defineProperty(globalThis, 'ResizeObserver', {
            configurable: true,
            writable: true,
            value: MockResizeObserver,
        });

        await TestBed.configureTestingModule({
            imports: [ComparisonSliderComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(ComparisonSliderComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('beforeSrc', 'a.png');
        fixture.componentRef.setInput('afterSrc', 'b.png');
        fixture.detectChanges();
        root = fixture.nativeElement.querySelector('[data-slot="comparison-slider"]');
        // Stubbed on the instance, not on Element.prototype: spec files share
        // one window and run concurrently, so a prototype stub is visible to
        // every other running file and theirs to this one.
        Object.defineProperty(root, 'getBoundingClientRect', {
            configurable: true,
            value: () => ({ ...RECT }),
        });
    });

    afterEach(() => {
        fixture.destroy();
        if (savedResizeObserver) {
            Object.defineProperty(globalThis, 'ResizeObserver', savedResizeObserver);
        } else {
            delete (globalThis as unknown as Record<string, unknown>)['ResizeObserver'];
        }
    });

    it('updates rootWidth/rootHeight when the ResizeObserver fires', () => {
        expect(MockResizeObserver.instances).toHaveLength(1);
        MockResizeObserver.instances[0].trigger(640, 360);
        expect(component.rootWidth()).toBe(640);
        expect(component.rootHeight()).toBe(360);
    });

    it('tracks the divider on window mousemove and stops on mouseup', () => {
        root.dispatchEvent(new MouseEvent('mousedown', { clientX: 200, clientY: 0, bubbles: true }));
        expect(component.position()).toBe(50);

        globalThis.window.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 0 }));
        expect(component.position()).toBe(75);

        globalThis.window.dispatchEvent(new MouseEvent('mouseup'));
        globalThis.window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 0 }));
        expect(component.position()).toBe(75);
    });

    it('starts no drag from a right or middle press', () => {
        for (const button of [1, 2]) {
            root.dispatchEvent(new MouseEvent('mousedown', { button, clientX: 100, clientY: 0, bubbles: true }));
            globalThis.window.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 0 }));
            globalThis.window.dispatchEvent(new MouseEvent('mouseup', { button }));
        }

        expect(component.position()).toBe(50);
    });

    it('clamps pointer position beyond the right edge to 100', () => {
        root.dispatchEvent(new MouseEvent('mousedown', { clientX: 999, clientY: 0, bubbles: true }));
        expect(component.position()).toBe(100);
    });

    it('computes vertical position from clientY', () => {
        fixture.componentRef.setInput('orientation', 'vertical');
        fixture.detectChanges();
        root.dispatchEvent(new MouseEvent('mousedown', { clientX: 0, clientY: 150, bubbles: true }));
        expect(component.position()).toBe(50);
    });

    it('a touch drag follows the grabbing finger, not one already resting', () => {
        const resting = { identifier: 1, clientX: 300, clientY: 0 };
        const finger = (clientX: number) => ({ identifier: 7, clientX, clientY: 0 });
        const touch = (type: string, touches: object[], changedTouches: object[]): Event =>
            Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches });

        root.dispatchEvent(touch('touchstart', [resting, finger(100)], [finger(100)]));
        expect(component.position()).toBe(25);

        const second = { identifier: 9, clientX: 360, clientY: 0 };
        root.dispatchEvent(touch('touchstart', [resting, finger(100), second], [second]));
        expect(component.position()).toBe(25);

        globalThis.dispatchEvent(touch('touchend', [finger(100)], [resting]));
        globalThis.dispatchEvent(touch('touchmove', [finger(200)], [finger(200)]));
        expect(component.position()).toBe(50);
        globalThis.dispatchEvent(touch('touchend', [], [finger(200)]));
    });

    it('ignores touchstart with no active touches', () => {
        component.position.set(42);
        const event = { touches: [], preventDefault() {} } as unknown as TouchEvent;
        component.onTrackTouchStart(event);
        expect(component.position()).toBe(42);
    });

    it('restarts drag cleanly when a new drag begins mid-drag', () => {
        root.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 0, bubbles: true }));
        expect(component.position()).toBe(25);
        root.dispatchEvent(new MouseEvent('mousedown', { clientX: 300, clientY: 0, bubbles: true }));
        expect(component.position()).toBe(75);
        globalThis.window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 0 }));
        expect(component.position()).toBe(50);
    });
});
