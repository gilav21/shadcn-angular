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
                <div data-slot="canvas-item"><button type="button" (click)="clicks.set(clicks() + 1)">Run</button></div>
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

/** Only a real browser turns Space on a button into a click, and drops it when the keydown is prevented. */
describe('InfiniteCanvasComponent keys from its content (browser)', () => {
    it('leaves Space to a button reached by keyboard inside the canvas', async () => {
        const fixture = TestBed.createComponent(Host);
        await fixture.whenStable();

        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-slot="infinite-canvas"]')!.focus();
        await userEvent.tab();
        await userEvent.keyboard(' ');

        expect(fixture.componentInstance.clicks()).toBe(1);
    });

    it('arms space-to-pan, not a second press, after the button was clicked with the pointer', async () => {
        const fixture = TestBed.createComponent(Host);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        const canvas = element.querySelector<HTMLElement>('[data-slot="infinite-canvas"]')!;

        await userEvent.click(element.querySelector('button')!);
        await userEvent.keyboard('{ >}');
        await fixture.whenStable();

        expect(canvas.dataset['panReady']).toBe('true');
        await userEvent.keyboard('{/ }');
        expect(fixture.componentInstance.clicks()).toBe(1);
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
