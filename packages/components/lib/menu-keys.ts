/**
 * The keys a menu answers beyond its arrows, shared by the dropdown, context
 * menu and menubar (WAI-ARIA menu pattern): Home, End, PageUp and PageDown,
 * type-to-find, and Tab leaving the menu. Tab does not walk the controls inside
 * a menu; content that needs it belongs in a popover. A printable key pressed
 * on an item is type-to-find's, so it does not reach a `(keydown)` handler on
 * the item.
 */

import { isImeKey } from './ime';
import { jumpIndex, Typeahead } from './typeahead';

/** The enabled items of `menu` itself: those of a sub-menu belong to that sub-menu's own `role="menu"`. */
export function ownMenuItems(menu: HTMLElement): HTMLElement[] {
    return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])'))
        .filter((item) => item.closest('[role="menu"]') === menu);
}

/**
 * Closes a menu that Tab is leaving; a Ctrl, Alt or Meta chord, or a Tab the IME
 * is using, leaves it open.
 * The panel stays in the DOM until the next render, and the browser moves focus
 * before that: inert, the panel cannot take it, whatever link or field it holds.
 */
export function leaveByTab(event: KeyboardEvent, panel: HTMLElement | null, close: () => void): void {
    if (event.ctrlKey || event.altKey || event.metaKey || isImeKey(event)) return;
    // First, so that `close` can move focus out of the panel.
    close();
    panel?.setAttribute('inert', '');
    // A menu held open by its owner stays usable.
    setTimeout(() => panel?.removeAttribute('inert'));
}

/**
 * Listens on `host` in the capture phase, so one listener serves the panel and
 * the sub-menus rendered inside it, and runs before an item's own Space handler:
 * a Space typed in the middle of a search is part of the search, not an
 * activation.
 *
 * Apart from Tab, only a key pressed on an item or on the panel itself counts.
 * One from a control inside the menu (an input, a switch) belongs to that
 * control.
 *
 * @param onTab Closes the menu, on Tab from anywhere inside it. The event is not
 * cancelled, so focus then moves on from wherever `onTab` put it.
 * @returns cleanup
 */
export function bindMenuKeys(host: HTMLElement, onTab?: () => void): () => void {
    const typeahead = new Typeahead();

    const onKeydown = (event: KeyboardEvent): void => {
        const target = event.target as HTMLElement;
        const panel = target.closest<HTMLElement>('[role="menu"]');
        if (!panel) return;
        if (event.key === 'Tab') {
            if (onTab) leaveByTab(event, host.querySelector<HTMLElement>('[role="menu"]'), onTab);
            return;
        }
        const items = ownMenuItems(panel);
        const current = items.indexOf(target);
        if (current < 0 && target !== panel) return;
        const enabled = (): boolean => true;
        const labels = items.map((item) => item.textContent ?? '');
        // Type-ahead first: it also has to see Home and End, which end a search.
        const searched = typeahead.handle(event, labels, current, enabled);
        const next = searched ?? jumpIndex(event, current, items.length, enabled);
        // A jump with nowhere to go (PageUp on the panel) is left to scroll it. A key the search took stays taken
        // when nothing matches, or a Space would run the item the search stopped on.
        if (next === null || (searched === null && next < 0)) return;
        event.preventDefault();
        event.stopPropagation();
        items[next]?.focus();
    };

    host.addEventListener('keydown', onKeydown, { capture: true });
    return () => host.removeEventListener('keydown', onKeydown, { capture: true });
}
