import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    isTouchDevice,
    hasHover,
    onLongPress,
    onDoubleTap,
    onPointerDrag,
    onContextGesture,
    dismissOnOutsideTouch,
    pointOf,
    type ContextGesture,
} from './touch';
import { motionScale, prefersReducedMotion } from './media';
import { prefersReducedMotion as utilsPrefersReducedMotion } from './utils';

type TouchCallback = (event: TouchEvent) => void;
type MoveCallback = (clientX: number, clientY: number, event: MouseEvent | TouchEvent) => void;
type EndCallback = (event: MouseEvent | TouchEvent) => void;

/**
 * The code under test reads only `touches[n].clientX/clientY` and
 * `touches.length`, so a plain event carrying a `touches` array exercises it
 * faithfully — and unlike `new TouchEvent(...)` it needs no `Touch` constructor,
 * which not every engine running this suite exposes.
 */
function touchEvent(
    type: string,
    points: Array<{ clientX: number; clientY: number }> = [],
    changed: Array<{ clientX: number; clientY: number }> = [],
): TouchEvent {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: points, configurable: true });
    // A `touchend` reports the finger that LEFT in `changedTouches`; `touches`
    // by then holds only the fingers still down.
    Object.defineProperty(event, 'changedTouches', { value: changed, configurable: true });
    return event as TouchEvent;
}

/** One finger down at a point, then up at (optionally) another. */
function tap(
    element: HTMLElement,
    from: { clientX: number; clientY: number },
    to: { clientX: number; clientY: number } = from,
): void {
    element.dispatchEvent(touchEvent('touchstart', [from], [from]));
    if (to !== from) element.dispatchEvent(touchEvent('touchmove', [to], [to]));
    element.dispatchEvent(touchEvent('touchend', [], [to]));
}

function stubMatchMedia(matches: (query: string) => boolean): void {
    Object.defineProperty(globalThis, 'matchMedia', {
        configurable: true,
        value: (query: string) => ({ matches: matches(query), media: query }) as MediaQueryList,
    });
}

describe('isTouchDevice / hasHover', () => {
    // The window is shared by every later file in the worker: put it back.
    let own: PropertyDescriptor | undefined;
    beforeEach(() => {
        own = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
    });
    afterEach(() => {
        if (own) Object.defineProperty(globalThis, 'matchMedia', own);
        else Reflect.deleteProperty(globalThis, 'matchMedia');
    });

    it('reports a touch device when the pointer is coarse', () => {
        stubMatchMedia(q => q.includes('coarse'));
        expect(isTouchDevice()).toBe(true);
    });

    it('reports no touch device when the pointer is fine', () => {
        stubMatchMedia(() => false);
        expect(isTouchDevice()).toBe(false);
    });

    it('reports hover support from the hover query', () => {
        stubMatchMedia(q => q.includes('hover'));
        expect(hasHover()).toBe(true);
    });

    it('reports no hover when the query does not match', () => {
        stubMatchMedia(() => false);
        expect(hasHover()).toBe(false);
    });
});

describe('motionScale / prefersReducedMotion', () => {
    let own: PropertyDescriptor | undefined;
    beforeEach(() => {
        own = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
    });
    afterEach(() => {
        if (own) Object.defineProperty(globalThis, 'matchMedia', own);
        else Reflect.deleteProperty(globalThis, 'matchMedia');
        document.documentElement.style.removeProperty('--motion');
    });

    it('the OS reduced-motion setting always gives 0; otherwise a set --motion token scales and an unset one gives 1', () => {
        const root = document.documentElement.style;
        // The suite's stylesheet sets --motion: 1; `initial` unsets it, as a stylesheet without the token would.
        const cases: Array<[os: boolean, motion: string | null, scale: number]> = [
            [false, null, 1],
            [false, '1.5', 1.5],
            [false, '0', 0],
            // A stylesheet from an older `init` sets the token but never maps the OS setting onto it.
            [true, '1', 0],
            [false, 'initial', 1],
            [true, 'initial', 0],
        ];
        for (const [os, motion, scale] of cases) {
            stubMatchMedia(q => os && q.includes('prefers-reduced-motion: reduce'));
            if (motion === null) root.removeProperty('--motion');
            else root.setProperty('--motion', motion);
            const label = JSON.stringify({ os, motion });
            expect(motionScale(), label).toBe(scale);
            expect(prefersReducedMotion(), label).toBe(scale === 0);
            // The copy in lib/utils.ts (what `init` writes for every consumer) must answer the same.
            expect(utilsPrefersReducedMotion(), label).toBe(scale === 0);
        }
    });
});

describe('media-query helpers where matchMedia does not exist', () => {
    /*
     * jsdom and SSR have no matchMedia; a consumer's own tests run there.
     * Every helper must answer its documented default instead of throwing.
     */
    it('fall back to their defaults', () => {
        const own = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
        Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: undefined });
        try {
            expect(isTouchDevice()).toBe(false);
            expect(hasHover()).toBe(true);
            expect(prefersReducedMotion()).toBe(false);
        } finally {
            if (own) Object.defineProperty(globalThis, 'matchMedia', own);
            else Reflect.deleteProperty(globalThis, 'matchMedia');
        }
    });
});

describe('onLongPress', () => {
    let element: HTMLElement;
    let callback: ReturnType<typeof vi.fn<TouchCallback>>;
    let dispose: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        element = document.createElement('div');
        document.body.appendChild(element);
        callback = vi.fn<TouchCallback>();
        dispose = onLongPress(element, callback, 500);
    });

    afterEach(() => {
        dispose();
        element.remove();
        vi.useRealTimers();
    });

    it('fires once the touch is held for the full duration', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));

        vi.advanceTimersByTime(499);
        expect(callback).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1);
        expect(callback).toHaveBeenCalledTimes(1);
    });

    /*
     * "A finger arriving mid-press is handled by `onTouchStart`; this is the
     * belt to that braces, for a platform that reports the extra contact only
     * on the move."
     *
     * That belt had no test: neutering the move-path finger check left all 31
     * specs green, because every other two-finger test announces the second
     * finger with a `touchstart` the primary guard already catches. On a
     * platform that only reports it on the move, the menu would open under a
     * pinch — the exact bug the two-finger rule exists to prevent.
     */
    it('cancels when a second finger appears only on the move', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        element.dispatchEvent(
            touchEvent('touchmove', [
                { clientX: 0, clientY: 0 },
                { clientX: 60, clientY: 60 },
            ]),
        );

        vi.advanceTimersByTime(1000);
        expect(callback).not.toHaveBeenCalled();
    });

    it('cancels when the finger moves more than 10px', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        element.dispatchEvent(touchEvent('touchmove', [{ clientX: 8, clientY: 8 }]));

        vi.advanceTimersByTime(1000);

        // hypot(8, 8) ≈ 11.3 — past the threshold, so the press is abandoned.
        expect(callback).not.toHaveBeenCalled();
    });

    it('tolerates a small drift within the 10px threshold', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        element.dispatchEvent(touchEvent('touchmove', [{ clientX: 3, clientY: 4 }]));

        vi.advanceTimersByTime(500);

        expect(callback).toHaveBeenCalledTimes(1);
    });

    it('cancels when the finger lifts before the duration', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        element.dispatchEvent(touchEvent('touchend'));

        vi.advanceTimersByTime(1000);

        expect(callback).not.toHaveBeenCalled();
    });

    it('cancels when the gesture is interrupted by touchcancel', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        element.dispatchEvent(touchEvent('touchcancel'));

        vi.advanceTimersByTime(1000);

        expect(callback).not.toHaveBeenCalled();
    });

    /*
     * Reported from a phone: two fingers on the canvas, and the context menu
     * opens anyway.
     *
     * `touchstart` fires again for every finger that joins, and the handler
     * assigned a fresh timer over the top of the pending one. The first was
     * never cleared, so nothing could reach it: not the move handler, not the
     * lift, not a third finger. It simply fired 500ms later, whatever the hand
     * was doing by then.
     */
    it('does not fire when a second finger joins the gesture', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        element.dispatchEvent(
            touchEvent('touchstart', [
                { clientX: 0, clientY: 0 },
                { clientX: 200, clientY: 200 },
            ]),
        );

        vi.advanceTimersByTime(2000);

        expect(callback).not.toHaveBeenCalled();
    });

    /** Two fingers mean pan and zoom. There is no press to wait for. */
    it('never starts a press for a gesture that begins with two fingers', () => {
        element.dispatchEvent(
            touchEvent('touchstart', [
                { clientX: 0, clientY: 0 },
                { clientX: 200, clientY: 200 },
            ]),
        );

        vi.advanceTimersByTime(2000);

        expect(callback).not.toHaveBeenCalled();
    });

    /** The pinch continues; the leaked timer used to survive all of it. */
    it('stays cancelled while a two-finger gesture moves', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        element.dispatchEvent(
            touchEvent('touchstart', [
                { clientX: 0, clientY: 0 },
                { clientX: 200, clientY: 200 },
            ]),
        );
        element.dispatchEvent(
            touchEvent('touchmove', [
                { clientX: 40, clientY: 40 },
                { clientX: 260, clientY: 260 },
            ]),
        );

        vi.advanceTimersByTime(2000);

        expect(callback).not.toHaveBeenCalled();
    });

    /** One finger lifting out of a pinch must not leave a press running. */
    it('does not fire after a second finger has come and gone', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        element.dispatchEvent(
            touchEvent('touchstart', [
                { clientX: 0, clientY: 0 },
                { clientX: 200, clientY: 200 },
            ]),
        );
        element.dispatchEvent(touchEvent('touchend', [{ clientX: 0, clientY: 0 }]));

        vi.advanceTimersByTime(2000);

        expect(callback).not.toHaveBeenCalled();
    });

    it('ignores a move that arrives without a press in flight', () => {
        element.dispatchEvent(touchEvent('touchmove', [{ clientX: 50, clientY: 50 }]));

        vi.advanceTimersByTime(1000);

        expect(callback).not.toHaveBeenCalled();
    });

    it('drops a pending press and detaches on cleanup', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        dispose();

        vi.advanceTimersByTime(1000);
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 0, clientY: 0 }]));
        vi.advanceTimersByTime(1000);

        expect(callback).not.toHaveBeenCalled();
    });
});

describe('onDoubleTap', () => {
    let element: HTMLElement;
    let callback: ReturnType<typeof vi.fn<TouchCallback>>;
    let dispose: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        element = document.createElement('div');
        document.body.appendChild(element);
        callback = vi.fn<TouchCallback>();
        dispose = onDoubleTap(element, callback, 300);
    });

    afterEach(() => {
        dispose();
        element.remove();
        vi.useRealTimers();
    });

    it('fires on a second tap inside the window, and suppresses the default', () => {
        element.dispatchEvent(touchEvent('touchend'));
        vi.advanceTimersByTime(100);

        const second = touchEvent('touchend');
        element.dispatchEvent(second);

        expect(callback).toHaveBeenCalledTimes(1);
        expect(second.defaultPrevented).toBe(true);
    });

    it('does not fire when the taps are too far apart', () => {
        element.dispatchEvent(touchEvent('touchend'));
        vi.advanceTimersByTime(400);
        element.dispatchEvent(touchEvent('touchend'));

        expect(callback).not.toHaveBeenCalled();
    });

    it('needs a fresh pair after firing, so a third tap does not re-fire', () => {
        element.dispatchEvent(touchEvent('touchend'));
        vi.advanceTimersByTime(100);
        element.dispatchEvent(touchEvent('touchend'));
        expect(callback).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(100);
        element.dispatchEvent(touchEvent('touchend'));

        expect(callback).toHaveBeenCalledTimes(1);
    });

    it('detaches on cleanup', () => {
        dispose();

        element.dispatchEvent(touchEvent('touchend'));
        vi.advanceTimersByTime(100);
        element.dispatchEvent(touchEvent('touchend'));

        expect(callback).not.toHaveBeenCalled();
    });

    /*
     * From a phone, dragging a node on the canvas.
     *
     * Two taps close in TIME were enough, wherever they landed and whatever
     * the finger did in between — so two attempts to drag something, a moment
     * apart, were read as a double tap and opened the node palette. On the
     * node editor that arrived on top of the context menu the same hold had
     * already opened.
     */
    it('does not fire for two taps in different places', () => {
        tap(element, { clientX: 20, clientY: 20 });
        vi.advanceTimersByTime(100);
        tap(element, { clientX: 300, clientY: 400 });

        expect(callback).not.toHaveBeenCalled();
    });

    it('still fires for two taps in the same place', () => {
        tap(element, { clientX: 50, clientY: 50 });
        vi.advanceTimersByTime(100);
        tap(element, { clientX: 53, clientY: 48 });

        expect(callback).toHaveBeenCalledTimes(1);
    });

    /** A finger that travelled was dragging, and a drag is not half a double tap. */
    it('does not count a drag as a tap', () => {
        tap(element, { clientX: 20, clientY: 20 }, { clientX: 120, clientY: 20 });
        vi.advanceTimersByTime(100);
        tap(element, { clientX: 20, clientY: 20 }, { clientX: 120, clientY: 20 });

        expect(callback).not.toHaveBeenCalled();
    });

    /*
     * Two fingers tapping together, neither of them moving.
     *
     * The finger count was only checked when a finger LIFTED, and by the time
     * the second one left there was one finger's worth of contact and no
     * travel to show for it — so a two-finger tap looked exactly like a one
     * finger tap, and two of them in a row opened whatever a double tap opens.
     */
    it('does not count a two-finger tap, however still the fingers were', () => {
        const twoFingerTap = (): void => {
            element.dispatchEvent(
                touchEvent('touchstart', [{ clientX: 10, clientY: 10 }], [{ clientX: 10, clientY: 10 }]),
            );
            element.dispatchEvent(
                touchEvent(
                    'touchstart',
                    [{ clientX: 10, clientY: 10 }, { clientX: 90, clientY: 90 }],
                    [{ clientX: 90, clientY: 90 }],
                ),
            );
            element.dispatchEvent(
                touchEvent('touchend', [{ clientX: 10, clientY: 10 }], [{ clientX: 90, clientY: 90 }]),
            );
            element.dispatchEvent(
                touchEvent('touchend', [], [{ clientX: 10, clientY: 10 }]),
            );
        };

        twoFingerTap();
        vi.advanceTimersByTime(100);
        twoFingerTap();

        expect(callback).not.toHaveBeenCalled();
    });

    /** Two fingers mean pan and zoom, so lifting one of them is not a tap. */
    it('does not count a finger lifting out of a two-finger gesture', () => {
        element.dispatchEvent(touchEvent('touchstart', [{ clientX: 10, clientY: 10 }]));
        element.dispatchEvent(
            touchEvent('touchend', [{ clientX: 90, clientY: 90 }], [{ clientX: 10, clientY: 10 }]),
        );
        vi.advanceTimersByTime(100);
        tap(element, { clientX: 10, clientY: 10 });

        expect(callback).not.toHaveBeenCalled();
    });
});

describe('onPointerDrag', () => {
    let onMove: ReturnType<typeof vi.fn<MoveCallback>>;
    let onEnd: ReturnType<typeof vi.fn<EndCallback>>;
    let dispose: () => void;

    beforeEach(() => {
        onMove = vi.fn<MoveCallback>();
        onEnd = vi.fn<EndCallback>();
        dispose = onPointerDrag(onMove, onEnd);
    });

    afterEach(() => {
        dispose();
    });

    it('reports mouse movement', () => {
        globalThis.dispatchEvent(new MouseEvent('mousemove', { clientX: 12, clientY: 34 }));

        expect(onMove).toHaveBeenCalledWith(12, 34, expect.any(MouseEvent));
    });

    it('reports touch movement from the first touch point', () => {
        globalThis.dispatchEvent(touchEvent('touchmove', [{ clientX: 56, clientY: 78 }]));

        expect(onMove).toHaveBeenCalledWith(56, 78, expect.any(Event));
    });

    it('ignores a touchmove that carries no touch points', () => {
        globalThis.dispatchEvent(touchEvent('touchmove', []));

        expect(onMove).not.toHaveBeenCalled();
    });

    it('ends the drag on mouseup and stops tracking', () => {
        globalThis.dispatchEvent(new MouseEvent('mouseup'));
        globalThis.dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 5 }));

        expect(onEnd).toHaveBeenCalledTimes(1);
        expect(onMove).not.toHaveBeenCalled();
    });

    it('ends the drag on touchend and stops tracking', () => {
        globalThis.dispatchEvent(touchEvent('touchend'));
        globalThis.dispatchEvent(touchEvent('touchmove', [{ clientX: 5, clientY: 5 }]));

        expect(onEnd).toHaveBeenCalledTimes(1);
        expect(onMove).not.toHaveBeenCalled();
    });

    it('ends the drag on touchcancel', () => {
        globalThis.dispatchEvent(touchEvent('touchcancel'));

        expect(onEnd).toHaveBeenCalledTimes(1);
    });

    it('stops tracking after an explicit cleanup', () => {
        dispose();

        globalThis.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1 }));
        globalThis.dispatchEvent(new MouseEvent('mouseup'));

        expect(onMove).not.toHaveBeenCalled();
        expect(onEnd).not.toHaveBeenCalled();
    });
});

describe('onPointerDrag started by a pointer', () => {
    /** A resting thumb (id 1, first in `touches`) and the finger that grabs (id 7). */
    const resting = { identifier: 1, clientX: 5, clientY: 500 };
    const grabbing = (clientX: number) => ({ identifier: 7, clientX, clientY: 40 });

    const move = vi.fn<MoveCallback>();
    const end = vi.fn<EndCallback>();
    let dispose: () => void;

    beforeEach(() => {
        move.mockReset();
        end.mockReset();
    });

    afterEach(() => {
        dispose();
    });

    const moved = (): number[] => move.mock.calls.map(([x]) => x);

    it('follows the grabbing finger alone, whatever other fingers and the mouse do', () => {
        const start = touchEvent('touchstart', [resting, grabbing(100)], [grabbing(100)]);
        dispose = onPointerDrag(move, end, start);

        globalThis.dispatchEvent(touchEvent('touchmove', [resting, grabbing(120)], [grabbing(120)]));
        globalThis.dispatchEvent(touchEvent('touchmove', [resting, grabbing(120)], [resting]));
        globalThis.dispatchEvent(touchEvent('touchend', [grabbing(120)], [resting]));
        globalThis.dispatchEvent(touchEvent('touchcancel', [grabbing(120)], [resting]));
        globalThis.dispatchEvent(new MouseEvent('mousemove', { clientX: 900 }));
        globalThis.dispatchEvent(new MouseEvent('mouseup'));
        globalThis.dispatchEvent(touchEvent('touchmove', [grabbing(130)], [grabbing(130)]));

        expect([moved(), end.mock.calls.length]).toEqual([[120, 130], 0]);

        globalThis.dispatchEvent(touchEvent('touchend', [], [grabbing(130)]));
        globalThis.dispatchEvent(touchEvent('touchmove', [grabbing(140)], [grabbing(140)]));

        expect([moved(), end.mock.calls.length]).toEqual([[120, 130], 1]);
    });

    it('ends when its finger is gone and no touchend for it ever arrived', () => {
        dispose = onPointerDrag(move, end, touchEvent('touchstart', [grabbing(100)], [grabbing(100)]));
        const other = { identifier: 9, clientX: 300, clientY: 40 };

        globalThis.dispatchEvent(touchEvent('touchmove', [other], [other]));
        globalThis.dispatchEvent(touchEvent('touchmove', [grabbing(130)], [grabbing(130)]));

        expect([moved(), end.mock.calls.length]).toEqual([[], 1]);
    });

    it('ignores fingers while the mouse is the one dragging', () => {
        dispose = onPointerDrag(move, end, new MouseEvent('mousedown'));

        globalThis.dispatchEvent(touchEvent('touchmove', [resting], [resting]));
        globalThis.dispatchEvent(touchEvent('touchend', [], [resting]));
        globalThis.dispatchEvent(new MouseEvent('mousemove', { clientX: 60 }));

        expect([moved(), end.mock.calls.length]).toEqual([[60], 0]);

        globalThis.dispatchEvent(new MouseEvent('mouseup'));

        expect(end).toHaveBeenCalledTimes(1);
    });

    const mouse = (type: string, init: MouseEventInit): boolean => globalThis.dispatchEvent(new MouseEvent(type, init));

    it('ends a mouse drag with the button that started it, not with another', () => {
        dispose = onPointerDrag(move, end, new MouseEvent('mousedown', { button: 0, buttons: 1 }));

        mouse('mouseup', { button: 2, buttons: 1 });
        mouse('mousemove', { buttons: 1, clientX: 60 });

        expect([moved(), end.mock.calls.length]).toEqual([[60], 0]);

        mouse('mouseup', { button: 0 });

        expect(end).toHaveBeenCalledTimes(1);
    });

    it('ends on the first move without the starting button when its release never arrived', () => {
        // A middle press: its bit in `buttons` is 4, not 1 << button.
        dispose = onPointerDrag(move, end, new MouseEvent('mousedown', { button: 1, buttons: 4 }));

        mouse('mousemove', { buttons: 6, clientX: 60 });
        mouse('mousemove', { buttons: 2, clientX: 90 });
        mouse('mousemove', { buttons: 4, clientX: 120 });

        expect([moved(), end.mock.calls.length]).toEqual([[60], 1]);
    });
});

describe('pointOf', () => {
    it('reads the point of a mouse event and of the first finger of a touch event', () => {
        const click = new MouseEvent('contextmenu', { clientX: 12, clientY: 34 });
        const hold = touchEvent('touchstart', [{ clientX: 56, clientY: 78 }, { clientX: 1, clientY: 1 }]);
        const lift = touchEvent('touchend', [], [{ clientX: 9, clientY: 8 }]);

        expect([pointOf(click), pointOf(hold), pointOf(lift), pointOf(touchEvent('touchcancel'))]).toEqual([
            { x: 12, y: 34 },
            { x: 56, y: 78 },
            { x: 9, y: 8 },
            { x: 0, y: 0 },
        ]);
    });
});

/** What a browser raises for a mouse right-click: a PointerEvent typed 'mouse'. */
function rightClick(target: Element, point = { clientX: 140, clientY: 90 }): MouseEvent {
    const event = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, pointerType: 'mouse', ...point });
    target.dispatchEvent(event);
    return event;
}

/** What Android raises for a held finger: the same event, typed 'touch'. */
function touchContextMenu(target: Element, point: { clientX: number; clientY: number }): MouseEvent {
    const event = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, button: 0, pointerType: 'touch', ...point });
    target.dispatchEvent(event);
    return event;
}

describe('onContextGesture', () => {
    let outer: HTMLElement;
    let inner: HTMLElement;
    let leaf: HTMLElement;
    let disposers: Array<() => void>;

    /** Registers on `element` and returns the recorder; `claims` is what the handler answers. */
    function listen(element: HTMLElement, claims = true): ReturnType<typeof vi.fn<(gesture: ContextGesture) => boolean>> {
        const handler = vi.fn<(gesture: ContextGesture) => boolean>(() => claims);
        disposers.push(onContextGesture(element, handler, 500));
        return handler;
    }

    beforeEach(() => {
        vi.useFakeTimers();
        disposers = [];
        outer = document.createElement('div');
        inner = document.createElement('div');
        leaf = document.createElement('span');
        inner.appendChild(leaf);
        outer.appendChild(inner);
        document.body.appendChild(outer);
    });

    afterEach(() => {
        for (const dispose of disposers) dispose();
        outer.remove();
        vi.useRealTimers();
    });

    const finger = { clientX: 60, clientY: 40 };

    /** A finger lands on the leaf. */
    function touchDown(points = [finger]): TouchEvent {
        const event = touchEvent('touchstart', points, points);
        leaf.dispatchEvent(event);
        return event;
    }

    it('answers a right-click once, with the point, the target and the event itself', () => {
        const handler = listen(outer, true);

        const event = rightClick(leaf, { clientX: 140, clientY: 90 });

        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith({ target: leaf, clientX: 140, clientY: 90, source: event, viaTouch: false });
        expect(event.defaultPrevented).toBe(true);
    });

    it('leaves the native menu alone when the handler does not claim the gesture', () => {
        listen(outer, false);

        expect(rightClick(leaf).defaultPrevented).toBe(false);
    });

    it('answers a one-finger long-press once, at the finger, with the touchstart as source', () => {
        const handler = listen(outer, true);

        const start = touchDown();
        vi.advanceTimersByTime(499);
        expect(handler).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);

        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith({ target: leaf, clientX: 60, clientY: 40, source: start, viaTouch: true });
    });

    // Android raises its own contextmenu for a held finger; iOS does not. One
    // gesture must reach the handler once on both.
    it('swallows the contextmenu Android raises after a claimed long-press, but not a later right-click', () => {
        const handler = listen(outer, true);

        touchDown();
        vi.advanceTimersByTime(500);
        vi.advanceTimersByTime(100);
        const echo = touchContextMenu(leaf, finger);

        expect(handler).toHaveBeenCalledTimes(1);
        expect(echo.defaultPrevented).toBe(true);

        vi.advanceTimersByTime(1000);
        rightClick(leaf);
        expect(handler).toHaveBeenCalledTimes(2);
    });

    // Releasing the finger can still raise a click on the element that was held (iOS does, and so does
    // Chromium's touch emulation); it would close the menu the hold just opened, or activate the target.
    it('swallows the click that follows the release of a claimed long-press, and only that one', () => {
        const handler = listen(outer, true);
        const reached = vi.fn<() => void>();
        document.addEventListener('click', reached, true);
        try {
            touchDown();
            vi.advanceTimersByTime(900);
            expect(handler).toHaveBeenCalledTimes(1);

            leaf.dispatchEvent(touchEvent('touchend', [], [finger]));
            vi.advanceTimersByTime(50);
            const release = new MouseEvent('click', { bubbles: true, cancelable: true });
            leaf.dispatchEvent(release);
            expect(reached).not.toHaveBeenCalled();
            expect(release.defaultPrevented).toBe(true);

            leaf.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            expect(reached).toHaveBeenCalledTimes(1);
        } finally {
            document.removeEventListener('click', reached, true);
        }
    });

    // Android raises no release click, and a quick tap on a menu item right after lifting the finger is a real one.
    it('swallows only a click that lands on the held element, and nothing when the hold never ends or a newer one replaces it', () => {
        listen(outer, true);
        const reached = vi.fn<() => void>();
        const elsewhere = document.createElement('button');
        document.body.appendChild(elsewhere);
        document.addEventListener('click', reached, true);
        try {
            touchDown();
            vi.advanceTimersByTime(600);
            // No touchend: nothing is armed, so an unrelated click goes through.
            elsewhere.click();
            expect(reached).toHaveBeenCalledTimes(1);

            // Released: a click somewhere else (a tap on a menu item) is still not the release click...
            leaf.dispatchEvent(touchEvent('touchend', [], [finger]));
            elsewhere.click();
            expect(reached).toHaveBeenCalledTimes(2);
            // ...and the one on the held element still is.
            leaf.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            expect(reached).toHaveBeenCalledTimes(2);

            // Two holds, one release: only one guard was ever waiting, so only one click is taken.
            vi.advanceTimersByTime(1000);
            touchDown();
            vi.advanceTimersByTime(600);
            touchDown();
            vi.advanceTimersByTime(600);
            leaf.dispatchEvent(touchEvent('touchend', [], [finger]));
            leaf.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            leaf.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            expect(reached).toHaveBeenCalledTimes(3);
        } finally {
            document.removeEventListener('click', reached, true);
            elsewhere.remove();
        }
    });

    it('lets a click through that comes long after the release, or after a long-press nobody claimed', () => {
        const handler = listen(outer, false);
        const reached = vi.fn<() => void>();
        document.addEventListener('click', reached, true);
        try {
            touchDown();
            vi.advanceTimersByTime(600);
            leaf.dispatchEvent(touchEvent('touchend', [], [finger]));
            leaf.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            expect(handler).toHaveBeenCalledTimes(1);
            expect(reached).toHaveBeenCalledTimes(1);
        } finally {
            document.removeEventListener('click', reached, true);
        }

        const claimingHandler = listen(inner, true);
        document.addEventListener('click', reached, true);
        try {
            touchDown();
            vi.advanceTimersByTime(600);
            leaf.dispatchEvent(touchEvent('touchend', [], [finger]));
            vi.advanceTimersByTime(2000);
            leaf.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            expect(claimingHandler).toHaveBeenCalledTimes(1);
            expect(reached).toHaveBeenCalledTimes(2);
        } finally {
            document.removeEventListener('click', reached, true);
        }
    });

    // The echo is not always late: the browser's own hold timer can beat ours.
    it('answers the gesture once when the browser contextmenu arrives before the hold completes', () => {
        const handler = listen(outer, true);

        touchDown();
        vi.advanceTimersByTime(450);
        touchContextMenu(leaf, finger);
        vi.advanceTimersByTime(1000);

        expect(handler).toHaveBeenCalledTimes(1);
    });

    // Firefox types contextmenu as a plain MouseEvent: only a finger on the element a moment ago makes it a finger's.
    it('takes an untyped contextmenu for a finger\'s only when a finger was just on the element', () => {
        const handler = listen(outer, true);

        const mouse = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 140, clientY: 90 });
        leaf.dispatchEvent(mouse);
        vi.advanceTimersByTime(2000);
        touchDown();
        const afterFinger = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 40 });
        leaf.dispatchEvent(afterFinger);

        expect(handler).toHaveBeenNthCalledWith(1, expect.objectContaining({ source: mouse, viaTouch: false }));
        expect(handler).toHaveBeenNthCalledWith(2, expect.objectContaining({ source: afterFinger, viaTouch: true }));
    });

    // Hybrid devices: a finger's leftovers never eat a mouse click made a moment later.
    it('honours a mouse right-click made right after a claimed long-press or a pan', () => {
        const handler = listen(outer, true);

        touchDown();
        vi.advanceTimersByTime(500);
        rightClick(leaf);
        expect(handler).toHaveBeenCalledTimes(2);

        vi.advanceTimersByTime(2000);
        touchDown();
        leaf.dispatchEvent(touchEvent('touchmove', [{ clientX: 160, clientY: 40 }]));
        rightClick(leaf);
        expect(handler).toHaveBeenCalledTimes(3);
    });

    // The swallow is for a gesture somebody answered. A long-press the handler
    // declined leaves the browser's own contextmenu a genuine second chance.
    it('hands the contextmenu after a declined long-press to the handler instead of swallowing it', () => {
        const handler = listen(outer, false);

        touchDown();
        vi.advanceTimersByTime(600);
        const echo = touchContextMenu(leaf, finger);

        expect(handler).toHaveBeenCalledTimes(2);
        expect(handler).toHaveBeenLastCalledWith(expect.objectContaining({ viaTouch: true, source: echo }));
        expect(echo.defaultPrevented).toBe(false);
    });

    it.each([
        { name: 'the finger travels 15px', gesture: () => leaf.dispatchEvent(touchEvent('touchmove', [{ clientX: 75, clientY: 40 }])) },
        { name: 'a second finger joins', gesture: () => touchDown([finger, { clientX: 200, clientY: 40 }]) },
        { name: 'the finger lifts', gesture: () => leaf.dispatchEvent(touchEvent('touchend', [], [finger])) },
    ])('never opens when $name before the hold completes', ({ gesture }) => {
        const handler = listen(outer, true);

        touchDown();
        vi.advanceTimersByTime(200);
        gesture();
        vi.advanceTimersByTime(1000);

        expect(handler).not.toHaveBeenCalled();
    });

    // The platform's own long-press arriving in the middle of a pan: the finger
    // travelled, so it is not a press, and the browser's guess must lose.
    it('ignores and suppresses the contextmenu a browser raises mid-pan', () => {
        const handler = listen(outer, true);

        touchDown();
        leaf.dispatchEvent(touchEvent('touchmove', [{ clientX: 120, clientY: 40 }]));
        vi.advanceTimersByTime(300);
        const midPan = touchContextMenu(leaf, { clientX: 120, clientY: 40 });

        expect(handler).not.toHaveBeenCalled();
        expect(midPan.defaultPrevented).toBe(true);
    });

    // What Chromium really sends for the key (measured): a PointerEvent with button -1 and
    // the centre of the focused element. It is a real point and passes through untouched.
    it('passes the point of a keyboard-initiated contextmenu through as reported', () => {
        const handler = listen(outer, true);

        const key = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, button: -1, clientX: 260, clientY: 170 });
        leaf.dispatchEvent(key);

        expect(handler).toHaveBeenCalledWith({ target: leaf, clientX: 260, clientY: 170, source: key, viaTouch: false });
        expect(key.defaultPrevented).toBe(true);
    });

    it('stops a pending long-press when the browser starts a drag of the element', () => {
        const handler = listen(outer, true);

        touchDown();
        vi.advanceTimersByTime(200);
        leaf.dispatchEvent(new Event('dragstart', { bubbles: true }));
        vi.advanceTimersByTime(1000);

        expect(handler).not.toHaveBeenCalled();
    });

    // Nested targets: the innermost one that acts owns the gesture, for the
    // right-click and for the long-press alike.
    it.each([
        { gesture: 'right-click', perform: () => { rightClick(leaf); } },
        { gesture: 'long-press', perform: () => { touchDown(); vi.advanceTimersByTime(500); } },
    ])('the innermost claiming target owns a $gesture', ({ perform }) => {
        const outerHandler = listen(outer, true);
        const innerHandler = listen(inner, true);

        perform();

        expect(innerHandler).toHaveBeenCalledTimes(1);
        expect(outerHandler).not.toHaveBeenCalled();
    });

    it.each([
        { gesture: 'right-click', perform: () => { rightClick(leaf); } },
        { gesture: 'long-press', perform: () => { touchDown(); vi.advanceTimersByTime(500); } },
    ])('the outer target answers a $gesture the inner one declined', ({ perform }) => {
        const outerHandler = listen(outer, true);
        const innerHandler = listen(inner, false);

        perform();

        expect(innerHandler).toHaveBeenCalledTimes(1);
        expect(outerHandler).toHaveBeenCalledTimes(1);
    });

    // stopPropagation cannot separate two listeners on one element (a table with both
    // the directive and the addon), so the claim itself has to.
    it.each([
        { gesture: 'right-click', perform: () => { rightClick(leaf); } },
        { gesture: 'long-press', perform: () => { touchDown(); vi.advanceTimersByTime(500); } },
    ])('a second handler on the same element does not answer a $gesture the first one claimed', ({ perform }) => {
        const first = listen(outer, true);
        const second = listen(outer, true);

        perform();

        expect(first).toHaveBeenCalledTimes(1);
        expect(second).not.toHaveBeenCalled();
    });

    it('stops answering after cleanup', () => {
        const handler = listen(outer, true);
        for (const dispose of disposers.splice(0)) dispose();

        rightClick(leaf);
        touchDown();
        vi.advanceTimersByTime(1000);

        expect(handler).not.toHaveBeenCalled();
    });
});

describe('dismissOnOutsideTouch', () => {
    let host: HTMLElement;
    let inside: HTMLElement;
    let onDismiss: ReturnType<typeof vi.fn<() => void>>;

    beforeEach(() => {
        host = document.createElement('div');
        inside = document.createElement('button');
        host.appendChild(inside);
        document.body.appendChild(host);
        onDismiss = vi.fn<() => void>();
    });

    afterEach(() => {
        host.remove();
    });

    // The tooltip opens on a touchstart and registers its dismissal inside that
    // very touch; a listener added mid-dispatch fires for the event in flight
    // unless it is in a phase that has already passed.
    it('does not fire for the touch that registered it, then fires once for a touch outside', () => {
        let dispose = (): void => undefined;
        host.addEventListener('touchstart', () => {
            dispose = dismissOnOutsideTouch(host, onDismiss);
        }, { once: true });

        inside.dispatchEvent(touchEvent('touchstart', [{ clientX: 1, clientY: 1 }]));
        expect(onDismiss).not.toHaveBeenCalled();

        inside.dispatchEvent(touchEvent('touchstart', [{ clientX: 1, clientY: 1 }]));
        expect(onDismiss).not.toHaveBeenCalled();

        document.body.dispatchEvent(touchEvent('touchstart', [{ clientX: 300, clientY: 300 }]));
        expect(onDismiss).toHaveBeenCalledTimes(1);

        dispose();
    });

    // The opening touch can land anywhere - here beside the host - so "not for the
    // touch that registered it" cannot lean on the inside-the-host check: a listener
    // added mid-dispatch in the bubble phase would still receive that same event.
    it('does not fire for an opening touch that landed outside the host either', () => {
        const beside = document.createElement('div');
        document.body.appendChild(beside);
        let dispose = (): void => undefined;
        beside.addEventListener('touchstart', () => {
            dispose = dismissOnOutsideTouch(host, onDismiss);
        }, { once: true });

        beside.dispatchEvent(touchEvent('touchstart', [{ clientX: 1, clientY: 1 }]));
        expect(onDismiss).not.toHaveBeenCalled();

        beside.dispatchEvent(touchEvent('touchstart', [{ clientX: 1, clientY: 1 }]));
        expect(onDismiss).toHaveBeenCalledTimes(1);

        dispose();
        beside.remove();
    });

    it('stops listening once cleaned up', () => {
        const dispose = dismissOnOutsideTouch(host, onDismiss);
        dispose();

        document.body.dispatchEvent(touchEvent('touchstart', [{ clientX: 300, clientY: 300 }]));

        expect(onDismiss).not.toHaveBeenCalled();
    });
});
