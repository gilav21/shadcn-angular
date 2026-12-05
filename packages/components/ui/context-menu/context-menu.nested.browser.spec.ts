import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { ContextMenuComponent, type ContextMenuItem } from './';

/** Browser-only: which flyouts a real pointer keeps open as it travels between panels that are portalled apart. */
const ITEMS: ContextMenuItem[] = [
    {
        type: 'sub',
        label: 'A',
        children: [{ label: 'One' }, { type: 'sub', label: 'B', children: [{ label: 'Deep' }] }],
    },
    { label: 'Other' },
];

/** Longer than the 100ms grace a flyout is given before it closes. */
const pastTheGrace = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 250));

const row = (label: string): HTMLElement =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
        .find(item => item.textContent?.trim() === label)!;

/** The entries of each open flyout, outermost first. */
const flyouts = (): string[] =>
    Array.from(document.querySelectorAll('[data-slot="context-menu-sub-content"]'), panel =>
        Array.from(panel.querySelectorAll('[role="menuitem"]'), item => item.textContent!.trim()).join(' '));

const focused = (): string => document.activeElement?.textContent?.trim() ?? '';

function press(key: string): void {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** An empty spot outside every panel, for the pointer to rest on. */
function blank(): HTMLElement {
    const spot = document.createElement('div');
    spot.dataset['blank'] = '';
    spot.style.cssText = 'position: fixed; right: 0; bottom: 0; width: 24px; height: 24px';
    document.body.appendChild(spot);
    return spot;
}

async function openMenu() {
    const outside = blank();
    await userEvent.hover(outside);
    await TestBed.configureTestingModule({ imports: [ContextMenuComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ContextMenuComponent);
    fixture.componentRef.setInput('items', ITEMS);
    fixture.componentInstance.show(8, 8);
    fixture.detectChanges();
    await pastTheGrace();
    return { fixture, menu: fixture.componentInstance, outside };
}

afterEach(() => {
    document.querySelectorAll('[data-blank], [data-context-menu-portal], [data-context-menu-sub-portal]')
        .forEach(el => el.remove());
});

describe('ContextMenu nested flyouts (real browser)', () => {
    it('keeps the whole chain open while the pointer is in it, and closes it together once the pointer leaves', async () => {
        const { menu, outside } = await openMenu();
        await userEvent.hover(row('A'));
        await userEvent.hover(row('B'));
        await userEvent.hover(row('Deep'));
        await pastTheGrace();

        expect(flyouts()).toEqual(['One B', 'Deep']);

        await userEvent.hover(row('One'));
        await pastTheGrace();

        expect(flyouts()).toEqual(['One B']);

        await userEvent.hover(row('B'));
        await userEvent.hover(row('Deep'));
        await userEvent.hover(outside);
        await pastTheGrace();

        expect(flyouts()).toEqual([]);
        expect(menu.open()).toBe(true);
    });

    it('keeps keyboard focus in the menu when the pointer closes the flyouts it is in', async () => {
        const { outside } = await openMenu();
        row('A').focus();
        press('ArrowRight');
        await vi.waitFor(() => expect(focused()).toBe('One'));
        row('B').focus();
        press('ArrowRight');
        await vi.waitFor(() => expect(focused()).toBe('Deep'));

        // The pointer visits the middle flyout only: focus is one level further down than what it leaves.
        await userEvent.hover(row('One'));
        await userEvent.hover(outside);
        await pastTheGrace();

        expect(flyouts()).toEqual([]);
        expect(focused()).toBe('A');
    });

    it('closes one level per arrow key, and a level closed from the keyboard takes its flyouts with it', async () => {
        await openMenu();
        row('A').focus();
        press('ArrowRight');
        await vi.waitFor(() => expect(focused()).toBe('One'));
        row('B').focus();
        press('ArrowRight');
        await vi.waitFor(() => expect(focused()).toBe('Deep'));

        press('ArrowLeft');
        await pastTheGrace();

        expect(flyouts()).toEqual(['One B']);
        expect(focused()).toBe('B');

        press('ArrowRight');
        await vi.waitFor(() => expect(focused()).toBe('Deep'));
        row('One').focus();
        press('ArrowLeft');
        await pastTheGrace();

        expect(flyouts()).toEqual([]);
        expect(focused()).toBe('A');
    });
});
