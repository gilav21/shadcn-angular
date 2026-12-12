/**
 * The keys a menu answers beyond its arrows, shared by the dropdown, context
 * menu and menubar (WAI-ARIA menu pattern): Home and End, type-to-find, and Tab
 * leaving the menu.
 */

import { jumpIndex, Typeahead } from './typeahead';

/** The enabled items of `menu` itself: those of a sub-menu belong to that sub-menu's own `role="menu"`. */
export function ownMenuItems(menu: HTMLElement): HTMLElement[] {
    return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])'))
        .filter((item) => item.closest('[role="menu"]') === menu);
}

/**
 * Listens on `host` in the capture phase, so one listener serves the panel and
 * the sub-menus rendered inside it, and runs before an item's own Space handler:
 * a Space typed in the middle of a search is part of the search, not an
 * activation.
 *
 * Only a key pressed on an item or on the panel itself counts. One from a
 * control inside the menu (an input, a switch) belongs to that control.
 *
 * @param onTab Closes the menu. The event is not cancelled, so focus then moves
 * on from wherever `onTab` put it.
 * @returns cleanup
 */
export function bindMenuKeys(host: HTMLElement, onTab?: () => void): () => void {
    const typeahead = new Typeahead();

    const onKeydown = (event: KeyboardEvent): void => {
        const target = event.target as HTMLElement;
        const panel = target.closest<HTMLElement>('[role="menu"]');
        if (!panel) return;
        const items = ownMenuItems(panel);
        const current = items.indexOf(target);
        if (current < 0 && target !== panel) return;

        if (event.key === 'Tab') {
            if (!event.ctrlKey && !event.altKey && !event.metaKey) onTab?.();
            return;
        }
        const enabled = (): boolean => true;
        const labels = items.map((item) => item.textContent ?? '');
        // Type-ahead first: it also has to see Home and End, which end a search.
        const next = typeahead.handle(event, labels, current, enabled) ?? jumpIndex(event, current, items.length, enabled);
        if (next === null) return;
        event.preventDefault();
        event.stopPropagation();
        items[next]?.focus();
    };

    host.addEventListener('keydown', onKeydown, { capture: true });
    return () => host.removeEventListener('keydown', onKeydown, { capture: true });
}
