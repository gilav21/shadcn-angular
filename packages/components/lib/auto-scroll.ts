/**
 * Edge-triggered auto-scroll for drag operations.
 *
 * Usage:
 *   const scroller = startAutoScroll({ edge: 40, maxSpeed: 12 });
 *   // on every pointer move during a drag:
 *   scroller.update(clientX, clientY);
 *   // on drag end:
 *   scroller.stop();
 *
 * Each frame, for each axis separately, the controller walks up from the
 * element under the pointer to the first scroller of that axis whose edge is
 * within `edge` pixels of the pointer and that can still move that way, and
 * scrolls it toward that edge at a speed proportional to proximity; the window
 * is the last resort. A column that scrolls only vertically therefore leaves a
 * horizontal drag to the board around it. Independent scroll containers (e.g.
 * separate kanban columns) are handled naturally because the target is
 * recomputed every frame via `elementFromPoint`.
 *
 * The controller is idempotent: calling stop() without an active loop is
 * safe; calling update() after stop() restarts the loop.
 */

export interface AutoScrollOptions {
    /** Distance from a scrollable edge (in px) within which scrolling kicks in. Default 40. */
    readonly edge?: number;
    /** Maximum scroll speed in pixels per frame at the edge itself. Default 12. */
    readonly maxSpeed?: number;
    /** Override the window used for elementFromPoint and rAF (testing hook). */
    readonly win?: Window;
}

export interface AutoScrollController {
    /** Report the current pointer position; starts the rAF loop if needed. */
    update(clientX: number, clientY: number): void;
    /** Stop the rAF loop. Safe to call repeatedly. */
    stop(): void;
}

interface Vec2 {
    readonly x: number;
    readonly y: number;
}

type Axis = 'x' | 'y';

type ScrollTarget = HTMLElement | Window;

interface AxisScroll {
    readonly axis: Axis;
    readonly container: ScrollTarget;
    readonly delta: number;
}

/** Sub-pixel slack when deciding whether a scroller has reached an end. */
const END_TOLERANCE = 1;

function styleOf(el: HTMLElement): CSSStyleDeclaration | undefined {
    return el.ownerDocument.defaultView?.getComputedStyle(el);
}

/** Whether `el` can scroll along `axis` at all: it clips that axis and has more content than room. */
function scrollsOnAxis(el: Element, axis: Axis): boolean {
    if (!(el instanceof HTMLElement)) return false;
    const style = styleOf(el);
    if (!style) return false;
    const overflow = axis === 'x' ? style.overflowX : style.overflowY;
    const hasRoom = axis === 'x' ? el.scrollWidth > el.clientWidth : el.scrollHeight > el.clientHeight;
    return (overflow === 'auto' || overflow === 'scroll') && hasRoom;
}

/** Whether `el` has anything left to scroll toward the right/bottom (`forward`) or the left/top. */
function canMove(el: HTMLElement, axis: Axis, forward: boolean): boolean {
    if (axis === 'y') {
        return forward ? el.scrollTop + el.clientHeight < el.scrollHeight - END_TOLERANCE : el.scrollTop > END_TOLERANCE;
    }
    // In a right-to-left scroller `scrollLeft` is 0 at the start and negative
    // toward the end, so the distance scrolled is its magnitude and "right" is
    // the way back to the start.
    const rtl = styleOf(el)?.direction === 'rtl';
    const scrolled = Math.abs(el.scrollLeft);
    const towardEnd = forward !== rtl;
    return towardEnd ? scrolled + el.clientWidth < el.scrollWidth - END_TOLERANCE : scrolled > END_TOLERANCE;
}

function axisDelta(distStart: number, distEnd: number, edge: number, maxSpeed: number): number {
    if (distStart < edge && distStart >= 0) {
        return -Math.round(maxSpeed * (1 - distStart / edge));
    }
    if (distEnd < edge && distEnd >= 0) {
        return Math.round(maxSpeed * (1 - distEnd / edge));
    }
    return 0;
}

function edgeDelta(rect: DOMRect, pointer: Vec2, axis: Axis, edge: number, maxSpeed: number): number {
    return axis === 'x'
        ? axisDelta(pointer.x - rect.left, rect.right - pointer.x, edge, maxSpeed)
        : axisDelta(pointer.y - rect.top, rect.bottom - pointer.y, edge, maxSpeed);
}

function viewportRect(win: Window): DOMRect {
    return new DOMRect(0, 0, win.innerWidth, win.innerHeight);
}

/**
 * Who scrolls along `axis`: the first ancestor that scrolls that axis, has the
 * pointer in its edge zone, and can still move that way — else the window. An
 * ancestor that cannot is stepped over rather than ending the search, which is
 * what lets a tall column hand a horizontal drag on to the board around it.
 */
function pickForAxis(
    win: Window,
    beneath: Element | null,
    pointer: Vec2,
    axis: Axis,
    edge: number,
    maxSpeed: number,
): AxisScroll | null {
    for (let node = beneath; node !== null; node = node.parentElement) {
        if (!(node instanceof HTMLElement) || !scrollsOnAxis(node, axis)) continue;
        const delta = edgeDelta(node.getBoundingClientRect(), pointer, axis, edge, maxSpeed);
        if (delta !== 0 && canMove(node, axis, delta > 0)) return { axis, container: node, delta };
    }
    const delta = edgeDelta(viewportRect(win), pointer, axis, edge, maxSpeed);
    return delta === 0 ? null : { axis, container: win, delta };
}

/** Applies the picks, one `scrollBy` per container even when it takes both axes. */
function scrollAll(scrolls: readonly (AxisScroll | null)[]): void {
    const byContainer = new Map<ScrollTarget, { left: number; top: number }>();
    for (const scroll of scrolls) {
        if (scroll === null) continue;
        const amount = byContainer.get(scroll.container) ?? { left: 0, top: 0 };
        if (scroll.axis === 'x') amount.left = scroll.delta;
        else amount.top = scroll.delta;
        byContainer.set(scroll.container, amount);
    }
    for (const [container, amount] of byContainer) {
        container.scrollBy({ ...amount, behavior: 'auto' });
    }
}

/** Start an auto-scroll controller. Caller must invoke `update()` on every pointer move. */
export function startAutoScroll(options: AutoScrollOptions = {}): AutoScrollController {
    const edge = options.edge ?? 40;
    const maxSpeed = options.maxSpeed ?? 12;
    const win = options.win ?? globalThis.window;

    let pointer: Vec2 | null = null;
    let rafId: number | null = null;

    const tick = (): void => {
        rafId = null;
        if (pointer === null || !win) return;
        const beneath = win.document.elementFromPoint(pointer.x, pointer.y);
        scrollAll([
            pickForAxis(win, beneath, pointer, 'x', edge, maxSpeed),
            pickForAxis(win, beneath, pointer, 'y', edge, maxSpeed),
        ]);
        rafId = win.requestAnimationFrame(tick);
    };

    return {
        update(clientX: number, clientY: number): void {
            pointer = { x: clientX, y: clientY };
            if (rafId === null && win) {
                rafId = win.requestAnimationFrame(tick);
            }
        },
        stop(): void {
            pointer = null;
            if (rafId !== null && win) {
                win.cancelAnimationFrame(rafId);
                rafId = null;
            }
        },
    };
}
