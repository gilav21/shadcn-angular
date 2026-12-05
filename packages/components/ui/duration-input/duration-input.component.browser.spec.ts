import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DurationInputComponent } from './duration-input.component';

@Component({
    imports: [DurationInputComponent],
    template: `<div dir="rtl"><ui-duration-input class="ps-8" /></div>`,
})
class RtlHost {}

/** Segment order is bidi layout, which only a browser performs. */
describe('DurationInputComponent in a right-to-left page (browser)', () => {
    it("reads hours then minutes from left to right, without flipping the box's own direction", async () => {
        const fixture = TestBed.createComponent(RtlHost);
        await fixture.whenStable();
        const left = (unit: string): number =>
            (fixture.nativeElement as HTMLElement).querySelector(`[data-unit="${unit}"]`)!.getBoundingClientRect().left;

        expect(left('hours')).toBeLessThan(left('minutes'));
        // A consumer's start padding stays on the page's start side.
        const box = (fixture.nativeElement as HTMLElement).querySelector('[data-slot="duration-input"]')!;
        expect(getComputedStyle(box).paddingRight).toBe('32px');
    });
});
