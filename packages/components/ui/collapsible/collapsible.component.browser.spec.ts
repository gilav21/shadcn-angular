import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { CollapsibleComponent } from './collapsible.component';
import { CollapsibleTriggerComponent } from './sub/collapsible-trigger.component';

@Component({
    imports: [CollapsibleComponent, CollapsibleTriggerComponent],
    template: `
        <ui-collapsible>
            <ui-collapsible-trigger><span>Plain</span></ui-collapsible-trigger>
        </ui-collapsible>
        <ui-collapsible>
            <ui-collapsible-trigger><button type="button">Button</button></ui-collapsible-trigger>
        </ui-collapsible>
        <ui-collapsible>
            <ui-collapsible-trigger><a href="#" (click)="$event.preventDefault()">Link</a></ui-collapsible-trigger>
        </ui-collapsible>
    `,
})
class Host {}

/** Keyboard activation needs a real browser: only it turns Enter and Space on a button into a click. */
describe('CollapsibleTriggerComponent keyboard activation (browser)', () => {
    it.each(['{Enter}', ' '])('toggles once per %j press, whatever is projected', async (key) => {
        const fixture = TestBed.createComponent(Host);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        const triggers = element.querySelectorAll<HTMLElement>('[data-slot="collapsible-trigger"]');

        for (const trigger of triggers) {
            (trigger.querySelector<HTMLElement>('button, a') ?? trigger).focus();
            await userEvent.keyboard(key);
            await fixture.whenStable();
            expect(trigger.dataset['state']).toBe('open');
        }
    });
});
