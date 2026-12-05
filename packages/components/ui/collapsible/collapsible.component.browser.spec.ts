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
        <ui-collapsible>
            <ui-collapsible-trigger><input type="checkbox" aria-label="Checkbox" /></ui-collapsible-trigger>
        </ui-collapsible>
    `,
})
class Host {}

@Component({
    imports: [CollapsibleComponent, CollapsibleTriggerComponent],
    template: `
        <ui-collapsible>
            <ui-collapsible-trigger><input aria-label="Search" /></ui-collapsible-trigger>
        </ui-collapsible>
    `,
})
class TextFieldHost {}

/** Keyboard activation needs a real browser: only it turns Enter and Space on a button into a click. */
describe('CollapsibleTriggerComponent keyboard activation (browser)', () => {
    it.each(['{Enter}', ' '])('toggles once per %j press, whatever is projected', async (key) => {
        const fixture = TestBed.createComponent(Host);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        const triggers = element.querySelectorAll<HTMLElement>('[data-slot="collapsible-trigger"]');

        for (const trigger of triggers) {
            (trigger.querySelector<HTMLElement>('button, a, input') ?? trigger).focus();
            await userEvent.keyboard(key);
            await fixture.whenStable();
            expect(trigger.dataset['state']).toBe('open');
        }
    });

    it('leaves typing in a projected text field alone', async () => {
        const fixture = TestBed.createComponent(TextFieldHost);
        await fixture.whenStable();
        const field = (fixture.nativeElement as HTMLElement).querySelector('input')!;

        field.focus();
        await userEvent.keyboard('a b');
        await fixture.whenStable();

        expect(field.value).toBe('a b');
        expect(field.closest<HTMLElement>('[data-slot="collapsible-trigger"]')!.dataset['state']).toBe('closed');
    });
});
