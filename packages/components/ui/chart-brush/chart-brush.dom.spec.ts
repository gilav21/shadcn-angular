import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ChartBrushComponent, BrushSelection } from './chart-brush.component';

/**
 * Portable jsdom coverage for the DOM event handlers (localX/pointerToSvg
 * plumbing, mouse + touch down handlers, and the window-level move/up
 * listeners) plus the pure early-return guards. getBoundingClientRect is
 * stubbed on Element.prototype so the SVG maps client pixels 1:1 to user space
 * (rect left=0/width=400 and viewBox width=400), and restored in afterEach.
 */
describe('ChartBrushComponent DOM handlers', () => {
    let component: ChartBrushComponent;
    let fixture: ComponentFixture<ChartBrushComponent>;
    let originalGBCR: PropertyDescriptor | undefined;

    const stubRect = {
        top: 0, left: 0, right: 400, bottom: 100,
        width: 400, height: 100, x: 0, y: 0,
        toJSON() { /* jsdom DOMRect shim */ },
    };

    beforeEach(async () => {
        originalGBCR = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
        Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
            configurable: true,
            value: () => stubRect,
        });

        await TestBed.configureTestingModule({
            imports: [ChartBrushComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(ChartBrushComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('width', 400);
        fixture.componentRef.setInput('height', 100);
        fixture.detectChanges();
    });

    afterEach(() => {
        if (originalGBCR) {
            Object.defineProperty(Element.prototype, 'getBoundingClientRect', originalGBCR);
        } else {
            delete (Element.prototype as unknown as Record<string, unknown>)['getBoundingClientRect'];
        }
    });

    function rects(): SVGRectElement[] {
        return Array.from(fixture.nativeElement.querySelectorAll('svg rect')) as SVGRectElement[];
    }

    function mouse(target: EventTarget, type: string, clientX: number): void {
        target.dispatchEvent(new MouseEvent(type, { clientX, clientY: 10, bubbles: true, cancelable: true }));
    }

    function touch(target: EventTarget, type: string, clientX: number): Event {
        const evt = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(evt, 'touches', { value: [{ clientX, clientY: 10 }] });
        Object.defineProperty(evt, 'changedTouches', { value: [{ clientX, clientY: 10 }] });
        target.dispatchEvent(evt);
        return evt;
    }

    it('starts no brush from a right or middle press, on the track, the band or an edge', () => {
        mouse(rects()[0], 'mousedown', 20);
        mouse(window, 'mousemove', 80);
        mouse(window, 'mouseup', 80);
        fixture.detectChanges();
        const emitted: (BrushSelection | null)[] = [];
        component.selectionChange.subscribe(s => emitted.push(s));

        expect(rects()).toHaveLength(4);
        for (const rect of rects()) {
            for (const button of [1, 2]) {
                rect.dispatchEvent(new MouseEvent('mousedown', { button, clientX: 40, clientY: 10, bubbles: true, cancelable: true }));
                mouse(window, 'mousemove', 200);
                mouse(window, 'mouseup', 200);
            }
        }

        expect(emitted).toEqual([]);
        expect(component.current()).toEqual({ start: 20, end: 80 });
    });

    it('creates a selection from a mouse drag driven entirely through the DOM', () => {
        let emitted: BrushSelection | null | undefined;
        component.selectionChange.subscribe(s => (emitted = s));

        mouse(rects()[0], 'mousedown', 20);
        expect(component.current()).toEqual({ start: 20, end: 20 });

        mouse(window, 'mousemove', 80);
        mouse(window, 'mouseup', 80);

        expect(emitted).toEqual({ start: 20, end: 80 });
    });

    it('pans the selection when the move rect is dragged via the DOM', () => {
        fixture.componentRef.setInput('selection', { start: 100, end: 200 });
        fixture.detectChanges();
        let emitted: BrushSelection | null | undefined;
        component.selectionChange.subscribe(s => (emitted = s));

        mouse(rects()[1], 'mousedown', 150);
        mouse(window, 'mousemove', 170);
        mouse(window, 'mouseup', 170);

        expect(emitted).toEqual({ start: 120, end: 220 });
    });

    it('resizes the end edge when the end handle is dragged via the DOM', () => {
        fixture.componentRef.setInput('selection', { start: 100, end: 200 });
        fixture.detectChanges();
        let emitted: BrushSelection | null | undefined;
        component.selectionChange.subscribe(s => (emitted = s));

        mouse(rects()[3], 'mousedown', 200);
        mouse(window, 'mousemove', 250);
        mouse(window, 'mouseup', 250);

        expect(emitted).toEqual({ start: 100, end: 250 });
    });

    it('resizes the start edge when the start handle is dragged via the DOM', () => {
        fixture.componentRef.setInput('selection', { start: 100, end: 200 });
        fixture.detectChanges();
        let emitted: BrushSelection | null | undefined;
        component.selectionChange.subscribe(s => (emitted = s));

        mouse(rects()[2], 'mousedown', 100);
        mouse(window, 'mousemove', 60);
        mouse(window, 'mouseup', 60);

        expect(emitted).toEqual({ start: 60, end: 200 });
    });

    it('drives a create drag through touch events (preventDefault on window touchmove)', () => {
        let emitted: BrushSelection | null | undefined;
        component.selectionChange.subscribe(s => (emitted = s));

        touch(rects()[0], 'touchstart', 30);
        expect(component.current()).toEqual({ start: 30, end: 30 });

        const move = touch(window, 'touchmove', 90);
        touch(window, 'touchend', 90);

        expect(emitted).toEqual({ start: 30, end: 90 });
        expect(move.defaultPrevented).toBe(true);
    });

    it('ignores window move/up while idle (no selection created)', () => {
        let emitted: BrushSelection | null | undefined;
        let calls = 0;
        component.selectionChange.subscribe(s => {
            emitted = s;
            calls++;
        });

        mouse(window, 'mousemove', 100);
        mouse(window, 'mouseup', 100);

        expect(calls).toBe(0);
        expect(emitted).toBeUndefined();
        expect(component.current()).toBeNull();
    });

    const resting = { identifier: 1, clientX: 350, clientY: 10 };
    const finger = (clientX: number, identifier = 7) => ({ identifier, clientX, clientY: 10 });
    const withFingers = (target: EventTarget, type: string, touches: object[], changedTouches: object[]): void => {
        target.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches }));
    };

    it('a touch brush follows its own finger, with another resting and a second one on the brush', () => {
        const second = finger(200, 9);
        withFingers(rects()[0], 'touchstart', [resting, finger(30)], [finger(30)]);
        withFingers(rects()[0], 'touchstart', [resting, finger(30), second], [second]);

        withFingers(window, 'touchmove', [resting, finger(90), second], [finger(90)]);
        withFingers(window, 'touchend', [resting, finger(90)], [second]);
        withFingers(window, 'touchmove', [resting, finger(100)], [finger(100)]);

        expect(component.current()).toEqual({ start: 30, end: 100 });
        withFingers(window, 'touchend', [resting], [finger(100)]);
    });

    it('a cancelled touch brush restores the previous selection and reports it', () => {
        fixture.componentRef.setInput('selection', { start: 100, end: 200 });
        fixture.detectChanges();
        let emitted: BrushSelection | null | undefined;
        // A controlled host: every report comes back in as the `selection` input.
        component.selectionChange.subscribe(s => {
            emitted = s;
            fixture.componentRef.setInput('selection', s);
        });

        withFingers(rects()[1], 'touchstart', [finger(150)], [finger(150)]);
        withFingers(window, 'touchmove', [finger(170)], [finger(170)]);
        withFingers(window, 'touchcancel', [], [finger(170)]);

        expect(component.current()).toEqual({ start: 100, end: 200 });
        expect(emitted).toEqual({ start: 100, end: 200 });
        fixture.componentRef.setInput('selection', { start: 10, end: 20 });
        expect(component.current()).toEqual({ start: 10, end: 20 });
    });

    it('a touch cancelled before it moved reports nothing', () => {
        // After an earlier brush, so that what that one reported does not count for this touch.
        mouse(rects()[0], 'mousedown', 20);
        mouse(window, 'mousemove', 80);
        mouse(window, 'mouseup', 80);
        const emitted: (BrushSelection | null)[] = [];
        component.selectionChange.subscribe(s => emitted.push(s));

        withFingers(rects()[0], 'touchstart', [finger(200)], [finger(200)]);
        withFingers(window, 'touchcancel', [], [finger(200)]);

        expect(emitted).toEqual([]);
        expect(component.current()).toEqual({ start: 20, end: 80 });
    });
});

describe('ChartBrushComponent guard clauses', () => {
    let component: ChartBrushComponent;
    let fixture: ComponentFixture<ChartBrushComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [ChartBrushComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(ChartBrushComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('beginMove is a no-op when there is no selection', () => {
        component.beginMove(50);
        component.pointerMoveTo(90);
        expect(component.current()).toBeNull();
    });

    it('beginResize is a no-op when there is no selection', () => {
        component.beginResize('start', 50);
        component.pointerMoveTo(90);
        expect(component.current()).toBeNull();
    });

    it('pointerMoveTo does nothing while idle', () => {
        let calls = 0;
        component.selectionChange.subscribe(() => calls++);
        component.pointerMoveTo(120);
        expect(calls).toBe(0);
        expect(component.current()).toBeNull();
    });
});

describe('ChartBrushComponent window listeners', () => {
    @Component({
        imports: [ChartBrushComponent],
        template: `<ui-chart-brush [width]="400" [height]="100" />{{ probe() }}`,
    })
    class HostComponent {
        checks = 0;
        /** Constant text, so a re-evaluation never trips the dev-mode changed-after-checked guard. */
        probe(): string {
            this.checks++;
            return '';
        }
    }

    function moveWindowPointer(moves: number): void {
        for (let i = 0; i < moves; i++) {
            window.dispatchEvent(new MouseEvent('mousemove', { clientX: i * 5, clientY: 10 }));
        }
        window.dispatchEvent(new MouseEvent('mouseup', { clientX: 0, clientY: 10 }));
        window.dispatchEvent(new Event('touchend'));
        window.dispatchEvent(new Event('touchcancel'));
    }

    it('adds no change detection to window pointer events while no gesture is in progress', async () => {
        const fixture = TestBed.createComponent(HostComponent);
        await fixture.whenStable();
        const idleChecks = fixture.componentInstance.checks;

        moveWindowPointer(20);
        await fixture.whenStable();
        expect(fixture.componentInstance.checks).toBe(idleChecks);

        const track = fixture.nativeElement.querySelector('svg rect') as SVGRectElement;
        track.dispatchEvent(new MouseEvent('mousedown', { clientX: 10, clientY: 10, bubbles: true, cancelable: true }));
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 10 }));
        window.dispatchEvent(new MouseEvent('mouseup', { clientX: 200, clientY: 10 }));
        await fixture.whenStable();
        const afterGesture = fixture.componentInstance.checks;

        moveWindowPointer(20);
        await fixture.whenStable();
        expect(fixture.componentInstance.checks).toBe(afterGesture);

        track.dispatchEvent(new MouseEvent('mousedown', { clientX: 50, clientY: 10, bubbles: true, cancelable: true }));
        (fixture.debugElement.children[0].componentInstance as ChartBrushComponent).reset();
        await fixture.whenStable();
        const afterReset = fixture.componentInstance.checks;

        moveWindowPointer(20);
        await fixture.whenStable();
        expect(fixture.componentInstance.checks).toBe(afterReset);

        const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
        Object.defineProperty(touchStart, 'touches', { value: [{ clientX: 60, clientY: 10 }] });
        track.dispatchEvent(touchStart);
        window.dispatchEvent(new Event('touchend'));
        await fixture.whenStable();
        const afterTouch = fixture.componentInstance.checks;

        moveWindowPointer(20);
        await fixture.whenStable();
        expect(fixture.componentInstance.checks).toBe(afterTouch);
    });

    /** Records which pointer listeners are currently attached to `window`. */
    function watchWindowListeners(): { live: () => string[]; restore: () => void } {
        const POINTER_TYPES = new Set(['mousemove', 'mouseup', 'touchmove', 'touchend', 'touchcancel']);
        const attached = new Map<EventListenerOrEventListenerObject, Set<string>>();
        const originalAdd = window.addEventListener;
        const originalRemove = window.removeEventListener;
        window.addEventListener = function (this: Window, type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void {
            if (POINTER_TYPES.has(type)) attached.set(listener, (attached.get(listener) ?? new Set()).add(type));
            originalAdd.call(this, type, listener, options);
        } as typeof window.addEventListener;
        window.removeEventListener = function (this: Window, type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void {
            attached.get(listener)?.delete(type);
            originalRemove.call(this, type, listener, options);
        } as typeof window.removeEventListener;
        return {
            live: () => [...attached.values()].flatMap(types => [...types]).sort((a, b) => a.localeCompare(b)),
            restore: () => {
                window.addEventListener = originalAdd;
                window.removeEventListener = originalRemove;
            },
        };
    }

    it('holds window pointer listeners only while a gesture is in progress', () => {
        const watch = watchWindowListeners();
        try {
            const press = (fixture: ComponentFixture<ChartBrushComponent>): void => {
                const track = fixture.nativeElement.querySelector('svg rect') as SVGRectElement;
                track.dispatchEvent(new MouseEvent('mousedown', { clientX: 30, clientY: 10, bubbles: true, cancelable: true }));
            };
            const fixture = TestBed.createComponent(ChartBrushComponent);
            fixture.detectChanges();
            expect(watch.live()).toEqual([]);

            press(fixture);
            expect(watch.live()).toEqual(['mousemove', 'mouseup']);
            window.dispatchEvent(new MouseEvent('mouseup'));
            expect(watch.live()).toEqual([]);

            press(fixture);
            fixture.componentInstance.reset();
            expect(watch.live()).toEqual([]);

            press(fixture);
            fixture.destroy();
            expect(watch.live()).toEqual([]);
        } finally {
            watch.restore();
        }
    });

    it('leaves no window listener behind when destroyed mid-drag', () => {
        const fixture = TestBed.createComponent(ChartBrushComponent);
        fixture.detectChanges();
        const brush = fixture.componentInstance;
        const track = fixture.nativeElement.querySelector('svg rect') as SVGRectElement;
        track.dispatchEvent(new MouseEvent('mousedown', { clientX: 20, clientY: 10, bubbles: true, cancelable: true }));
        const grabbed = brush.current();
        expect(grabbed).not.toBeNull();

        fixture.destroy();
        moveWindowPointer(10);

        expect(brush.current()).toEqual(grabbed);
    });
});
