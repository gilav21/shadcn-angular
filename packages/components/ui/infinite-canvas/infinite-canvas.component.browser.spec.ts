import { Component, signal } from '@angular/core';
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
