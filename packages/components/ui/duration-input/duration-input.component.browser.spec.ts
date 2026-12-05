import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DurationInputComponent } from './duration-input.component';

@Component({
    imports: [DurationInputComponent],
    template: `<div dir="rtl"><ui-duration-input /></div>`,
})
class RtlHost {}

/** Segment order is bidi layout, which only a browser performs. */
describe('DurationInputComponent in a right-to-left page (browser)', () => {
    it('still reads hours then minutes from left to right', async () => {
        const fixture = TestBed.createComponent(RtlHost);
        await fixture.whenStable();
        const left = (unit: string): number =>
            (fixture.nativeElement as HTMLElement).querySelector(`[data-unit="${unit}"]`)!.getBoundingClientRect().left;

        expect(left('hours')).toBeLessThan(left('minutes'));
    });
});
