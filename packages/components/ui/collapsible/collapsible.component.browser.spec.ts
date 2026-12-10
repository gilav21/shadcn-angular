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
        <ui-collapsible>
            <ui-collapsible-trigger><div contenteditable="true" aria-label="Title"></div></ui-collapsible-trigger>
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

    it('leaves typing in a projected editable control alone', async () => {
        const fixture = TestBed.createComponent(TextFieldHost);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        const field = element.querySelector('input')!;
        const title = element.querySelector<HTMLElement>('[contenteditable]')!;

        field.focus();
        await userEvent.keyboard('a b');
        title.focus();
        await userEvent.keyboard('a b');
        // A web component's field: outside its shadow root, `target` names only the host.
        const shadowHost = field.parentElement!.appendChild(document.createElement('span'));
        const shadowField = shadowHost.attachShadow({ mode: 'open' }).appendChild(document.createElement('input'));
        shadowField.focus();
        await userEvent.keyboard('a b');
        await fixture.whenStable();

        expect(shadowField.value).toBe('a b');
        expect(field.value).toBe('a b');
        expect(title.textContent).toBe('a b');
        for (const trigger of element.querySelectorAll<HTMLElement>('[data-slot="collapsible-trigger"]')) {
            expect(trigger.dataset['state']).toBe('closed');
        }
    });
});

@Component({
    imports: [CollapsibleComponent, CollapsibleTriggerComponent],
    template: `
        <div data-testid="page" style="height: 80px; overflow: auto">
            <ui-collapsible>
                <ui-collapsible-trigger><a href="#" (click)="$event.preventDefault()">More</a></ui-collapsible-trigger>
            </ui-collapsible>
            <div style="height: 600px"></div>
        </div>
        <ui-collapsible>
            <ui-collapsible-trigger>
                <div contenteditable="true" aria-label="Title">Chapter</div>
                <span data-testid="chevron">v</span>
            </ui-collapsible-trigger>
        </ui-collapsible>
        <ui-collapsible>
            <ui-collapsible-trigger><details><summary>Details</summary>Body</details></ui-collapsible-trigger>
        </ui-collapsible>
    `,
})
class ContentHost {}

describe('CollapsibleTriggerComponent around projected content (browser)', () => {
    async function render() {
        const fixture = TestBed.createComponent(ContentHost);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        const triggers = element.querySelectorAll<HTMLElement>('[data-slot="collapsible-trigger"]');
        return { fixture, element, link: triggers[0], editable: triggers[1], summary: triggers[2] };
    }

    it('toggles on Space from a link without also scrolling', async () => {
        const { fixture, element, link } = await render();
        const page = element.querySelector<HTMLElement>('[data-testid="page"]')!;
        link.querySelector('a')!.focus();

        await userEvent.keyboard(' ');
        await fixture.whenStable();
        // A scroll the browser started would land over the next frames.
        await new Promise(resolve => setTimeout(resolve, 150));

        expect(link.dataset['state']).toBe('open');
        expect(page.scrollTop).toBe(0);
    });

    it('is not a second control around editable or summary content', async () => {
        const { editable, summary } = await render();

        for (const trigger of [editable, summary]) {
            expect(trigger.getAttribute('role')).toBeNull();
            expect(trigger.getAttribute('tabindex')).toBeNull();
        }
    });

    it('opens from beside editable text but not from a click that places the caret', async () => {
        const { fixture, element, editable } = await render();

        await userEvent.click(editable.querySelector('[contenteditable]')!);
        await fixture.whenStable();
        expect(editable.dataset['state']).toBe('closed');

        await userEvent.click(element.querySelector('[data-testid="chevron"]')!);
        await fixture.whenStable();
        expect(editable.dataset['state']).toBe('open');
    });
});
