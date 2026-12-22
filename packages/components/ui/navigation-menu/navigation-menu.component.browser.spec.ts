import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import {
    NavigationMenuComponent,
    NavigationMenuListComponent,
    NavigationMenuItemComponent,
    NavigationMenuTriggerComponent,
    NavigationMenuContentComponent,
    NavigationMenuLinkComponent,
} from './index';

@Component({
    imports: [
        NavigationMenuComponent, NavigationMenuListComponent, NavigationMenuItemComponent,
        NavigationMenuTriggerComponent, NavigationMenuContentComponent, NavigationMenuLinkComponent,
    ],
    template: `
        <ui-navigation-menu>
            <ui-navigation-menu-list>
                <ui-navigation-menu-item>
                    <ui-navigation-menu-trigger>Docs</ui-navigation-menu-trigger>
                    <ui-navigation-menu-content>
                        <ui-navigation-menu-link href="#a">Intro</ui-navigation-menu-link>
                    </ui-navigation-menu-content>
                </ui-navigation-menu-item>
            </ui-navigation-menu-list>
        </ui-navigation-menu>
    `,
})
class Host {}

/** Only a browser knows that focus came from the keyboard (`:focus-visible`). */
describe('NavigationMenu keyboard focus and the pointer (browser)', () => {
    it.each(['the page', 'a shadow root'])('keeps a panel open in %s when the pointer leaves while keyboard focus is inside it', async (mount) => {
        const fixture = TestBed.createComponent(Host);
        fixture.autoDetectChanges();
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        const shadowHost = document.createElement('div');
        document.body.append(shadowHost);
        if (mount === 'a shadow root') shadowHost.attachShadow({ mode: 'open' }).append(root);
        const trigger = root.querySelector<HTMLElement>('button')!;
        trigger.focus();
        await userEvent.keyboard('{ArrowDown}');
        await fixture.whenStable();

        trigger.closest('li')!.dispatchEvent(new MouseEvent('mouseleave'));
        await new Promise(resolve => setTimeout(resolve, 250));
        await fixture.whenStable();

        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        shadowHost.remove();
    });
});
