import { Component, CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { InfiniteCanvasComponent } from './infinite-canvas.component';

@Component({
    imports: [InfiniteCanvasComponent],
    template: `
        <div [attr.contenteditable]="embedded() ? true : null">
        <div [attr.contenteditable]="embedded() ? false : null" style="width: 400px; height: 300px">
            <ui-infinite-canvas>
                <div data-slot="canvas-item">
                    <button type="button" (click)="clicks.set(clicks() + 1)">Run</button>
                    <input aria-label="Name" />
                    <input type="image" alt="Go" src="" (click)="$event.preventDefault(); clicks.set(clicks() + 1)" />
                    <button type="button" data-testid="isolated" (click)="clicks.set(clicks() + 1)">Own keys</button>
                </div>
            </ui-infinite-canvas>
        </div>
        </div>
    `,
})
class Host {
    /** A non-editable island inside an editor, the way a block embed mounts a canvas. */
    readonly embedded = signal(false);
    readonly clicks = signal(0);
}

async function renderCanvas() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return {
        fixture,
        clicks: fixture.componentInstance.clicks,
        canvas: element.querySelector<HTMLElement>('[data-slot="infinite-canvas"]')!,
        field: element.querySelector('input')!,
        isolated: element.querySelector<HTMLElement>('[data-testid="isolated"]')!,
    };
}

/** Only a real browser turns Space on a button into a click, and drops it when the keys are prevented. */
describe('InfiniteCanvasComponent keys from its content (browser)', () => {
    it.each(['button', 'input[type="image"]'])(
        'arms space-to-pan on a focused %s and still presses it once on release',
        async (selector) => {
            const { fixture, clicks, canvas } = await renderCanvas();
            canvas.querySelector<HTMLElement>(selector)!.focus();

            await userEvent.keyboard('{ >}');
            await fixture.whenStable();
            expect(canvas.dataset['panReady']).toBe('true');
            await userEvent.keyboard('{/ }');

            expect(clicks()).toBe(1);
        },
    );

    it('does not press the focused button when the Space hold was used to pan', async () => {
        const { fixture, clicks, canvas, isolated } = await renderCanvas();
        canvas.focus();
        await userEvent.tab();

        await userEvent.keyboard('{ >}');
        await userEvent.click(canvas);
        // Focus moving between controls inside the canvas does not end the hold.
        isolated.focus();
        await fixture.whenStable();
        expect(canvas.dataset['panReady']).toBe('true');
        await userEvent.keyboard('{/ }');
        expect(clicks()).toBe(0);

        // The next press counts, even where the canvas only sees its release.
        isolated.addEventListener('keydown', (event) => event.stopPropagation());
        isolated.focus();
        await userEvent.keyboard(' ');
        expect(clicks()).toBe(1);
    });

    it('presses a button again after a panned hold whose release it never saw', async () => {
        const { fixture, clicks, canvas, isolated } = await renderCanvas();
        isolated.addEventListener('keydown', (event) => event.stopPropagation());
        canvas.focus();
        await userEvent.tab();
        const button = document.activeElement as HTMLElement;

        await userEvent.keyboard('{ >}');
        await userEvent.click(canvas);
        // Tabbing or switching window mid-hold: the release happens outside the canvas.
        button.blur();
        await fixture.whenStable();
        expect(canvas.dataset['panReady']).toBe('false');
        await userEvent.keyboard('{/ }');
        isolated.focus();
        await userEvent.keyboard(' ');
        expect(clicks()).toBe(1);

        // Focus stays, but content keeps the release to itself.
        const swallow = (event: Event) => event.stopPropagation();
        button.focus();
        await userEvent.keyboard('{ >}');
        await userEvent.click(canvas);
        button.addEventListener('keyup', swallow);
        await userEvent.keyboard('{/ }');
        button.removeEventListener('keyup', swallow);
        const before = clicks();
        await userEvent.keyboard(' ');
        expect(clicks()).toBe(before + 1);
    });

    it('leaves Space to a text field inside the canvas', async () => {
        const { fixture, canvas, field } = await renderCanvas();
        field.focus();

        await userEvent.keyboard('a{ >}');
        await fixture.whenStable();
        expect(canvas.dataset['panReady']).toBe('false');
        await userEvent.keyboard('{/ }b');

        expect(field.value).toBe('a b');
    });

    it('still arms space-to-pan on itself when it sits inside an editable host', async () => {
        const fixture = TestBed.createComponent(Host);
        fixture.componentInstance.embedded.set(true);
        await fixture.whenStable();
        const canvas = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
            '[data-slot="infinite-canvas"]',
        )!;

        canvas.focus();
        await userEvent.keyboard('{ >}');
        await fixture.whenStable();

        expect(canvas.dataset['panReady']).toBe('true');
        await userEvent.keyboard('{/ }');
    });
});

/** A web component with its field in a shadow root: `event.target` outside names only the host. */
class ShadowFieldElement extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' }).innerHTML = '<input aria-label="Shadow" />';
    }
}
if (!customElements.get('app-shadow-field')) customElements.define('app-shadow-field', ShadowFieldElement);

@Component({
    imports: [InfiniteCanvasComponent],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    template: `
        <div style="width: 400px; height: 300px">
            <ui-infinite-canvas>
                <button type="button" style="position: absolute; top: 8px; left: 8px" (click)="clicks = clicks + 1">Add</button>
                <div data-slot="canvas-item" style="position: absolute; top: 80px; left: 8px">
                    <input aria-label="Formula" />
                    <div contenteditable="true" aria-label="Note"></div>
                    <app-shadow-field></app-shadow-field>
                    <div role="slider" tabindex="0" aria-label="Amount" aria-valuenow="1"></div>
                    <div data-testid="own-keys" tabindex="0" (keydown)="$event.preventDefault()"></div>
                    <button type="button">Run</button>
                </div>
            </ui-infinite-canvas>
        </div>
        <button type="button" data-testid="outside">Outside</button>
    `,
})
class ContentKeysHost {
    clicks = 0;
}

describe('InfiniteCanvasComponent and the controls it holds (browser)', () => {
    async function render() {
        const fixture = TestBed.createComponent(ContentKeysHost);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        const instance = fixture.debugElement.children[0].children[0].componentInstance as InfiniteCanvasComponent;
        const [overlay, run, outside] = Array.from(element.querySelectorAll('button'));
        return {
            fixture,
            element,
            overlay,
            run,
            outside,
            canvas: element.querySelector<HTMLElement>('[data-slot="infinite-canvas"]')!,
            view: () => ({ ...instance.viewport }),
        };
    }

    it('leaves every key to a field, in the light DOM or a shadow root', async () => {
        const { element, canvas, view } = await render();
        const fields = [
            element.querySelector('input')!,
            element.querySelector<HTMLElement>('[contenteditable]')!,
            element.querySelector('app-shadow-field')!.shadowRoot!.querySelector('input')!,
        ];

        for (const field of fields) {
            field.focus();
            await userEvent.keyboard('10-5 =+_{ArrowLeft}{ArrowUp}');
            const typed = field instanceof HTMLInputElement ? field.value : field.textContent;
            expect(typed?.replace(/\s/g, ' ')).toBe('10-5 =+_');
        }
        expect(view()).toEqual({ x: 0, y: 0, zoom: 1 });
        expect(canvas.dataset['panReady']).toBe('false');
    });

    it('leaves the keys to a widget that uses them or has already acted on them', async () => {
        const { element, view } = await render();

        for (const selector of ['[role="slider"]', '[data-testid="own-keys"]']) {
            element.querySelector<HTMLElement>(selector)!.focus();
            await userEvent.keyboard('{ArrowRight}');
        }

        expect(view()).toEqual({ x: 0, y: 0, zoom: 1 });
    });

    it('still pans from a button, which has no use for the arrows', async () => {
        const { run, view } = await render();
        run.focus();

        await userEvent.keyboard('{ArrowRight}');

        expect(view().x).toBe(-64);
    });

    it('releases space-to-pan when focus leaves the canvas from a control inside, not before', async () => {
        const { fixture, element, canvas, run, outside } = await render();
        run.focus();
        await userEvent.keyboard('{ >}');
        element.querySelector('input')!.focus();
        await fixture.whenStable();
        expect(canvas.dataset['panReady']).toBe('true');
        run.focus();

        outside.focus();
        await fixture.whenStable();
        expect(canvas.dataset['panReady']).toBe('false');
        await userEvent.keyboard('{/ }');
    });

    it('clicks a button placed on the canvas outside any item', async () => {
        const { fixture, overlay, view } = await render();
        const fixtureClicks = (): number => fixture.componentInstance.clicks;

        await userEvent.click(overlay);

        expect(fixtureClicks()).toBe(1);
        expect(view()).toEqual({ x: 0, y: 0, zoom: 1 });
    });
});
