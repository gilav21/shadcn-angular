import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { WobbleCardComponent } from './wobble-card.component';

/** Computed `display` needs the component's stylesheet applied, which jsdom does not do. */
describe('WobbleCardComponent layout (browser)', () => {
    it('is a block box so width and height utilities apply to the host', () => {
        const fixture = TestBed.createComponent(WobbleCardComponent);
        fixture.detectChanges();
        document.body.appendChild(fixture.nativeElement);

        expect(getComputedStyle(fixture.nativeElement as HTMLElement).display).toBe('block');
        fixture.destroy();
    });
});
