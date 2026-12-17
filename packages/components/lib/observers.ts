/**
 * Observer constructors that return `null` instead of throwing where the API
 * does not exist.
 *
 * `ResizeObserver` and `IntersectionObserver` are missing in jsdom — where a
 * consumer's own component tests run — and in server rendering and some older
 * WebViews. A bare `new ResizeObserver(…)` there throws out of the lifecycle
 * hook and the whole view fails to render. Every caller handles `null` by
 * falling back to what it does without an observer: keep the size it measured
 * once, or reveal content straight away instead of waiting to be scrolled
 * into view.
 */

/** A `ResizeObserver` for `callback`, or `null` where the API is unavailable. */
export function createResizeObserver(callback: ResizeObserverCallback): ResizeObserver | null {
    return typeof globalThis.ResizeObserver === 'function' ? new ResizeObserver(callback) : null;
}

/** A `MutationObserver` for `callback`, or `null` where the API is unavailable (server rendering). */
export function createMutationObserver(callback: MutationCallback): MutationObserver | null {
    return typeof globalThis.MutationObserver === 'function' ? new MutationObserver(callback) : null;
}

/** An `IntersectionObserver` for `callback`, or `null` where the API is unavailable. */
export function createIntersectionObserver(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
): IntersectionObserver | null {
    return typeof globalThis.IntersectionObserver === 'function'
        ? new IntersectionObserver(callback, options)
        : null;
}

/**
 * Calls `onChange` with whether `element` holds anything to show (an element, or text that is not blank), now
 * and after every change. For projected content no query can see, such as bare text. Where there is no
 * `MutationObserver` it reports once. Returns the function that stops watching.
 */
export function watchContent(element: Node, onChange: (hasContent: boolean) => void): () => void {
    const report = (): void => onChange(Array.from(element.childNodes).some(
        node => node.nodeType === Node.ELEMENT_NODE || (node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim()),
    ));
    report();
    const observer = createMutationObserver(report);
    observer?.observe(element, { childList: true, characterData: true, subtree: true });
    return () => observer?.disconnect();
}
