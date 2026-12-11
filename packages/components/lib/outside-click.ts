import type { DestroyRef } from '@angular/core';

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
 * Runs `listener` for every document click that happens while the popup is open, until `destroyRef`
 * is destroyed, including a click whose target stops propagation (a trigger, a table cell). Those
 * never reach the document in the bubble phase, so the click is picked up in the capture phase and
 * `listener` runs when it reaches the document or, if it never does, right after it was dispatched.
 *
 * Deciding at capture time whether the popup is open, and acting only once the click's own handlers
 * have run, keeps both ways of driving a popup from outside working: a button that opens it needs no
 * `stopPropagation()`, and a button that toggles it closes it instead of reopening what the click closed.
 */
export function listenForDocumentClicks(
    doc: Document,
    destroyRef: DestroyRef,
    isOpen: () => boolean,
    listener: (event: MouseEvent) => void,
): void {
    let destroyed = false;
    const arm = (event: MouseEvent): void => {
        if (!isOpen()) return;
        const settle = (): void => {
            doc.removeEventListener('click', settle);
            clearTimeout(timer);
            if (!destroyed) listener(event);
        };
        const timer = setTimeout(settle, 0);
        doc.addEventListener('click', settle);
    };
    doc.addEventListener('click', arm, true);
    destroyRef.onDestroy(() => {
        destroyed = true;
        doc.removeEventListener('click', arm, true);
    });
}
