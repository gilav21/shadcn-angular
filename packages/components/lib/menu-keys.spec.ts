import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindMenuKeys } from './menu-keys';

/** A menu as the components render it: a panel, items with shortcuts, a disabled row, a sub-menu and a field. */
const MENU = `
  <div role="menu" id="root" tabindex="-1">
    <div role="menuitem" tabindex="-1">New Tab <span>⌘T</span></div>
    <div role="menuitem" tabindex="-1">New Window <span>⌘N</span></div>
    <div role="menuitem" tabindex="-1" data-disabled="true">New Folder</div>
    <div role="menuitem" tabindex="-1">Print…</div>
    <div role="menuitem" tabindex="-1">Share</div>
    <div role="menu" tabindex="-1">
      <div role="menuitem" tabindex="-1">Email link</div>
      <div role="menuitem" tabindex="-1">Messages</div>
    </div>
    <input aria-label="filter" />
  </div>`;

describe('bindMenuKeys', () => {
    let host: HTMLElement;
    let onTab: ReturnType<typeof vi.fn<() => void>>;
    let unbind: () => void;

    const items = (): HTMLElement[] => Array.from(host.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const item = (label: string): HTMLElement => items().find((el) => el.textContent?.trim().startsWith(label))!;
    const focused = (): string | undefined => document.activeElement?.textContent?.trim().split(' ⌘')[0];
    const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
        document.activeElement!.dispatchEvent(event);
        return event;
    };

    beforeEach(() => {
        host = document.createElement('div');
        host.innerHTML = MENU;
        document.body.appendChild(host);
        onTab = vi.fn<() => void>();
        unbind = bindMenuKeys(host, onTab);
        item('New Tab').focus();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        unbind();
        host.remove();
    });

    it('jumps to the first and last enabled item of the menu the focus is in', () => {
        press('End');
        expect(focused()).toBe('Share');
        press('Home');
        expect(focused()).toBe('New Tab');

        item('Email link').focus();
        press('End');
        expect(focused()).toBe('Messages');
        press('Home');
        expect(focused()).toBe('Email link');

        // Nothing lies above the panel itself, so the key is left to scroll it.
        host.querySelector<HTMLElement>('#root')!.focus();
        expect(press('PageUp').defaultPrevented).toBe(false);
    });

    it('finds an item by what is read out, past an aria-hidden icon', () => {
        item('Share').insertAdjacentHTML('afterbegin', '<span aria-hidden="true">⚙ </span>');
        press('s');
        expect(focused()).toContain('Share');
    });

    it('finds an item by what is typed, a Space mid-search included, without reaching the item', () => {
        const activated = vi.fn<() => void>();
        items().forEach((el) => el.addEventListener('keydown', (event) => {
            if (event.key === ' ') activated();
        }));

        for (const key of 'new w') press(key);
        expect(focused()).toBe('New Window');
        expect(activated).not.toHaveBeenCalled();

        press('ArrowDown');
        press(' ');
        expect(activated).toHaveBeenCalledTimes(1);

        // Still the search when nothing matches: the Space must not run the item the search stopped on.
        for (const key of 's ') press(key);
        expect(focused()).toBe('Share');
        expect(activated).toHaveBeenCalledTimes(1);
    });

    it('leaves a shortcut chord and a field inside the menu alone', () => {
        expect(press('p', { ctrlKey: true }).defaultPrevented).toBe(false);
        expect(press('End', { ctrlKey: true }).defaultPrevented).toBe(false);
        press('Tab', { ctrlKey: true });
        // The IME picks a candidate with Tab.
        press('Tab', { isComposing: true });
        expect(onTab).not.toHaveBeenCalled();
        expect(focused()).toBe('New Tab');

        const field = host.querySelector('input')!;
        field.focus();
        expect(press('p').defaultPrevented).toBe(false);
        expect(press('Home').defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(field);
    });

    it('closes on Tab from an item or a field, the panel inert until the browser has moved focus on', () => {
        const panel = host.querySelector('#root')!;
        expect(press('Tab').defaultPrevented).toBe(false);
        expect(panel.hasAttribute('inert')).toBe(true);

        vi.runAllTimers();
        expect(panel.hasAttribute('inert')).toBe(false);
        host.querySelector('input')!.focus();
        press('Tab', { shiftKey: true });
        expect(onTab).toHaveBeenCalledTimes(2);
    });
});
