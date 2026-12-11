/**
 * Whether a click landed outside every one of `inside`: the test a popup runs on a document click to
 * decide it should close.
 *
 * A click on a `<label>` whose control sits inside counts as inside. The browser forwards it to that
 * control as a click of its own, which is the one that toggles the popup, so closing on the label
 * click would only be undone by the forwarded one (`label.click()` on an open popup left it open).
 */
export function isOutsideClick(event: Event, ...inside: readonly (Node | null | undefined)[]): boolean {
    const target = event.target as Node;
    const roots = inside.filter((root): root is Node => !!root);
    if (roots.some(root => root.contains(target))) return false;
    const control = target instanceof Element ? target.closest('label')?.control : null;
    return !control || !roots.some(root => root.contains(control));
}
