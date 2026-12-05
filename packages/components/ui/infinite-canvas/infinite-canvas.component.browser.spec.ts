import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { InfiniteCanvasComponent } from './infinite-canvas.component';

@Component({
    imports: [InfiniteCanvasComponent],
    template: `
        <div contenteditable="true" style="width: 400px; height: 300px">
            <ui-infinite-canvas><button type="button" (click)="clicks.set(clicks() + 1)">Run</button></ui-infinite-canvas>
        </div>
    `,
})
class Host {
    readonly clicks = signal(0);
}

/** Only a real browser turns Space on a button into a click, and drops it when the keydown is prevented. */
describe('InfiniteCanvasComponent keys from its content (browser)', () => {
    it('leaves Space to a button inside the canvas', async () => {
        const fixture = TestBed.createComponent(Host);
        await fixture.whenStable();

        (fixture.nativeElement as HTMLElement).querySelector('button')!.focus();
        await userEvent.keyboard(' ');

        expect(fixture.componentInstance.clicks()).toBe(1);
    });

    it('still arms space-to-pan on itself when it sits inside an editable host', async () => {
        const fixture = TestBed.createComponent(Host);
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
