import type { DestroyRef } from '@angular/core';

/**
 * Whether a click landed outside every one of `inside`: the test a popup runs on a document click to
 * decide it should close.
 *
 * A click on a `<label>` whose enabled control sits inside counts as inside. The browser forwards it
 * to that control as a click of its own, which is the one that toggles the popup, so closing on the
 * label click would only be undone by the forwarded one (`label.click()` on an open popup left it
 * open). A disabled control gets no forwarded click, so that label click closes the popup like any other.
 */
export function isOutsideClick(event: Event, ...inside: readonly (Node | null | undefined)[]): boolean {
    const target = event.target as Node;
    const roots = inside.filter((root): root is Node => !!root);
    if (roots.some(root => root.contains(target))) return false;
    const control = target instanceof Element ? target.closest('label')?.control : null;
    if (!control || control.matches(':disabled')) return true;
    return !roots.some(root => root.contains(control));
}

/**
 * Listens for document clicks in the capture phase until `destroyRef` is destroyed. A popup has to
 * see every click, including one whose target stops propagation (a trigger, a table cell): in the
 * bubble phase that click never reaches the document and the popup stays open.
 *
 * The listener therefore runs before the target's own handlers: a button outside the popup that
 * toggles it reopens what this click just closed, so an outside control should be a dedicated open or close button.
 */
export function listenForDocumentClicks(doc: Document, destroyRef: DestroyRef, listener: (event: MouseEvent) => void): void {
    doc.addEventListener('click', listener, true);
    destroyRef.onDestroy(() => doc.removeEventListener('click', listener, true));
}
