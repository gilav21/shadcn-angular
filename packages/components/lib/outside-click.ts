import { DestroyRef, NgZone, inject } from '@angular/core';

/**
 * Whether a click landed outside every one of `inside`: the test a popup runs on a document click to
 * decide it should close.
 *
 * A click on a `<label>` whose enabled control sits inside counts as inside. The browser forwards it
 * to that control as a click of its own, which is the one that toggles the popup, so closing on the
 * label click would only be undone by the forwarded one (`label.click()` on an open popup left it
 * open). A disabled control gets no forwarded click, and neither does a link or button inside the
 * label, so those clicks close the popup like any other.
 */
export function isOutsideClick(event: Event, ...inside: readonly (Node | null | undefined)[]): boolean {
    const target = event.target as Node;
    const roots = inside.filter((root): root is Node => !!root);
    if (roots.some(root => root.contains(target))) return false;
    if (!(target instanceof Element)) return true;
    const label = target.closest('label');
    const control = label?.control;
    if (!label || !control || control.matches(':disabled')) return true;
    const interactive = target.closest('a[href], button, input, select, textarea, summary');
    if (interactive && label.contains(interactive)) return true;
    return !roots.some(root => root.contains(control));
}

/**
 * Closes a popup on a document click, including one whose target stops propagation (a trigger, a
 * table cell). Those never reach the document in the bubble phase, so `shouldClose` is asked in the
 * capture phase, before any handler could change the DOM, and `close` runs when the click reaches the
 * document or, if it never does, right after it was dispatched. Call it from an injection context;
 * the listener is removed when that context is destroyed.
 *
 * Deciding at capture time and closing at the end of the click keeps both ways of driving a popup
 * from outside working: a button that opens it needs no `stopPropagation()`, and a button that toggles
 * it closes it instead of reopening what the click closed.
 *
 * @param shouldClose Whether this click should close the popup: it is open and the click is outside it.
 */
export function listenForDocumentClicks(doc: Document, shouldClose: (event: MouseEvent) => boolean, close: () => void): void {
    const zone = inject(NgZone);
    let destroyed = false;
    const arm = (event: MouseEvent): void => {
        if (!shouldClose(event)) return;
        const settle = (): void => {
            doc.removeEventListener('click', settle);
            clearTimeout(timer);
            if (!destroyed) zone.run(close);
        };
        // Outside the zone: a click that bubbled settles from the listener, so this timer only fires, and
        // only costs a change-detection pass, for a click that something stopped.
        const timer = zone.runOutsideAngular(() => setTimeout(settle, 0));
        doc.addEventListener('click', settle);
    };
    doc.addEventListener('click', arm, true);
    inject(DestroyRef).onDestroy(() => {
        destroyed = true;
        doc.removeEventListener('click', arm, true);
    });
}
