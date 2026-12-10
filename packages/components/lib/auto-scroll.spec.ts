import { describe, it, expect, beforeEach } from 'vitest';
import { startAutoScroll } from './auto-scroll';

interface ScrollCall {
    readonly target: HTMLElement | Window;
    readonly left: number;
    readonly top: number;
}

let scrollCalls: ScrollCall[];
let frameCallbacks: Array<() => void>;
let rafCounter: number;
let rafCancelled: Set<number>;

function makeFakeWindow(elementAt: (x: number, y: number) => Element | null): Window {
    const win = {
        innerWidth: 1024,
        innerHeight: 768,
        document: {
            elementFromPoint: elementAt,
            defaultView: undefined as unknown as Window,
        } as unknown as Document,
        requestAnimationFrame(cb: () => void): number {
            const id = ++rafCounter;
            frameCallbacks.push(() => {
                if (!rafCancelled.has(id)) cb();
            });
            return id;
        },
        cancelAnimationFrame(id: number): void {
            rafCancelled.add(id);
        },
        scrollBy(opts: { left: number; top: number }): void {
            scrollCalls.push({ target: win as unknown as Window, left: opts.left, top: opts.top });
        },
        getComputedStyle(): CSSStyleDeclaration {
            return { overflowX: 'visible', overflowY: 'visible' } as CSSStyleDeclaration;
        },
    } as unknown as Window;
    (win.document as { defaultView: Window }).defaultView = win;
    return win;
}

interface ScrollerOptions {
    /** Content size; the defaults leave plenty to scroll on both axes. */
    readonly scrollWidth?: number;
    readonly scrollHeight?: number;
    /** Where it is scrolled to; the defaults sit mid-way, so it can still move either way. */
    readonly scrollLeft?: number;
    readonly scrollTop?: number;
    readonly overflowX?: string;
    readonly overflowY?: string;
    readonly direction?: string;
    readonly parent?: HTMLElement;
}

function makeScrollableEl(rect: DOMRect, options: ScrollerOptions = {}): HTMLElement {
    const el = {
        scrollHeight: options.scrollHeight ?? 2000,
        clientHeight: rect.height,
        scrollWidth: options.scrollWidth ?? 2000,
        clientWidth: rect.width,
        scrollTop: options.scrollTop ?? 300,
        scrollLeft: options.scrollLeft ?? 300,
        ownerDocument: {
            defaultView: {
                getComputedStyle: (): CSSStyleDeclaration => ({
                    overflowX: options.overflowX ?? 'auto',
                    overflowY: options.overflowY ?? 'auto',
                    direction: options.direction ?? 'ltr',
                } as CSSStyleDeclaration),
            },
        },
        getBoundingClientRect: (): DOMRect => rect,
        scrollBy(opts: { left: number; top: number }): void {
            scrollCalls.push({ target: el as unknown as HTMLElement, left: opts.left, top: opts.top });
        },
        parentElement: options.parent ?? null,
    } as unknown as HTMLElement;
    Object.setPrototypeOf(el, HTMLElement.prototype);
    return el;
}

function flushFrames(times = 1): void {
    for (let i = 0; i < times; i++) {
        const callbacks = frameCallbacks;
        frameCallbacks = [];
        for (const cb of callbacks) cb();
    }
}

describe('startAutoScroll', () => {
    beforeEach(() => {
        scrollCalls = [];
        frameCallbacks = [];
        rafCounter = 0;
        rafCancelled = new Set();
    });

    it('scrolls down when pointer is near the bottom edge of a scrollable ancestor', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(200, 280);
        flushFrames(1);

        expect(scrollCalls).toHaveLength(1);
        expect(scrollCalls[0].target).toBe(container);
        expect(scrollCalls[0].top).toBeGreaterThan(0);
        expect(scrollCalls[0].left).toBe(0);
    });

    it('scrolls up when pointer is near the top edge', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(200, 10);
        flushFrames(1);

        expect(scrollCalls[0].target).toBe(container);
        expect(scrollCalls[0].top).toBeLessThan(0);
    });

    it('scrolls horizontally when pointer is near a horizontal edge', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(395, 150);
        flushFrames(1);

        expect(scrollCalls[0].left).toBeGreaterThan(0);
        expect(scrollCalls[0].top).toBe(0);
    });

    it('does not scroll when pointer is comfortably inside the container', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(200, 150);
        flushFrames(1);

        expect(scrollCalls).toHaveLength(0);
    });

    it('scales speed proportional to proximity to the edge', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 12 });

        scroller.update(200, 280);
        flushFrames(1);
        const farFromEdge = scrollCalls[0].top;

        scroller.update(200, 299);
        flushFrames(1);
        const nearEdge = scrollCalls[1].top;

        expect(nearEdge).toBeGreaterThan(farFromEdge);
    });

    it('falls back to scrolling the window when there is no scrollable ancestor', () => {
        const win = makeFakeWindow(() => null);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(500, 760);
        flushFrames(1);

        expect(scrollCalls).toHaveLength(1);
        expect(scrollCalls[0].target).toBe(win);
        expect(scrollCalls[0].top).toBeGreaterThan(0);
    });

    it('keeps the rAF loop running while update() is being called', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(200, 280);
        flushFrames(1);
        flushFrames(1);
        flushFrames(1);

        expect(scrollCalls.length).toBeGreaterThanOrEqual(3);
    });

    it('stop() cancels the rAF loop', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(200, 280);
        flushFrames(1);
        scroller.stop();
        flushFrames(2);

        expect(scrollCalls).toHaveLength(1);
    });

    it('stop() is idempotent', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        expect(() => scroller.stop()).not.toThrow();
        expect(() => scroller.stop()).not.toThrow();

        scroller.update(200, 280);
        flushFrames(1);
        scroller.stop();
        expect(() => scroller.stop()).not.toThrow();
    });

    it('update() after stop() restarts the loop', () => {
        const container = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const win = makeFakeWindow(() => container);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(200, 280);
        flushFrames(1);
        scroller.stop();
        scrollCalls = [];

        scroller.update(200, 280);
        flushFrames(1);
        expect(scrollCalls.length).toBeGreaterThan(0);
    });

    it('hands a drag along an axis the element under the pointer does not scroll to the scroller around it', () => {
        // A tall column inside a wide board: the column scrolls only vertically,
        // and its right edge is the board's right edge.
        const board = makeScrollableEl(new DOMRect(0, 0, 400, 300), { overflowY: 'visible', scrollHeight: 300 });
        const column = makeScrollableEl(new DOMRect(300, 0, 100, 300), { overflowX: 'visible', scrollWidth: 100, parent: board });
        const win = makeFakeWindow(() => column);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(395, 150);
        flushFrames(1);

        expect(scrollCalls).toEqual([{ target: board, left: expect.any(Number), top: 0 }]);
        expect(scrollCalls[0].left).toBeGreaterThan(0);
    });

    it('leaves alone an element that clips an axis without offering to scroll it', () => {
        const clipped = makeScrollableEl(new DOMRect(100, 100, 300, 300), { overflowX: 'hidden', scrollWidth: 900, scrollLeft: 100 });
        const win = makeFakeWindow(() => clipped);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(395, 250);
        flushFrames(1);

        expect(scrollCalls).toHaveLength(0);
    });

    it('hands a drag on to the scroller around one that has reached its end, and back when it can move again', () => {
        const outer = makeScrollableEl(new DOMRect(0, 0, 400, 300));
        const inner = makeScrollableEl(new DOMRect(0, 0, 400, 300), { scrollTop: 1700, scrollHeight: 2000, parent: outer });
        const win = makeFakeWindow(() => inner);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(200, 290);
        flushFrames(1);
        expect(scrollCalls.map(call => call.target)).toEqual([outer]);

        (inner as { scrollTop: number }).scrollTop = 1000;
        scrollCalls = [];
        flushFrames(1);
        expect(scrollCalls.map(call => call.target)).toEqual([inner]);
    });

    it('scrolls the page when the pointer is at the viewport edge and the scroller under it has reached its end', () => {
        const list = makeScrollableEl(new DOMRect(0, 500, 400, 260), { scrollTop: 1740, scrollHeight: 2000 });
        const win = makeFakeWindow(() => list);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        scroller.update(200, 755);
        flushFrames(1);

        expect(scrollCalls).toEqual([{ target: win, left: 0, top: expect.any(Number) }]);
        expect(scrollCalls[0].top).toBeGreaterThan(0);
    });

    it('treats a right-to-left scroller by the way it really scrolls: start at 0, the end at negative offsets', () => {
        const rtl = { direction: 'rtl', scrollLeft: 0 };
        const atStart = makeScrollableEl(new DOMRect(300, 100, 400, 300), rtl);
        const win = makeFakeWindow(() => atStart);
        const scroller = startAutoScroll({ win, edge: 40, maxSpeed: 10 });

        // Right edge of a scroller at its start: that is back toward the start, so nothing to do.
        scroller.update(695, 250);
        flushFrames(1);
        expect(scrollCalls).toHaveLength(0);

        // Left edge: onward to the end.
        scroller.update(305, 250);
        flushFrames(1);
        expect(scrollCalls[0].left).toBeLessThan(0);

        // At the far end, the left edge has nowhere to go and the right edge is the way back.
        (atStart as { scrollLeft: number }).scrollLeft = -1600;
        scrollCalls = [];
        flushFrames(1);
        expect(scrollCalls).toHaveLength(0);
        scroller.update(695, 250);
        flushFrames(1);
        expect(scrollCalls[0].left).toBeGreaterThan(0);
    });
});
