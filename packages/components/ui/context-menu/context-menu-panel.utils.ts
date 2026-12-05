import { createMutationObserver, createResizeObserver } from '../../lib/observers';

/**
 * Watches an open menu panel until the returned function is called.
 *
 * `place` runs, before the next paint, when the panel changes size: entries can
 * render or arrive after it opened. `follow` runs after it, and also when
 * entries are added or removed without changing the size, which still moves the
 * sub-triggers of a panel at its maximum height.
 */
export function watchPanel(panel: HTMLElement, place: () => void, follow: () => void): () => void {
    const size = createResizeObserver(() => {
        place();
        follow();
    });
    const entries = createMutationObserver(follow);
    size?.observe(panel);
    entries?.observe(panel, { childList: true, subtree: true });
    return () => {
        size?.disconnect();
        entries?.disconnect();
    };
}
