import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DurationInputComponent } from './duration-input.component';

@Component({
    imports: [DurationInputComponent],
    template: `
        <div dir="rtl" style="width: 400px">
            <ui-duration-input class="w-full ps-8" />
            <div dir="ltr"><ui-duration-input /></div>
        </div>
    `,
})
class RtlHost {}

/** Segment order is bidi layout, which only a browser performs. */
describe('DurationInputComponent in a right-to-left page (browser)', () => {
    it("reads hours then minutes while the box keeps the page's direction", async () => {
        const fixture = TestBed.createComponent(RtlHost);
        await fixture.whenStable();
        const boxes = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[data-slot="duration-input"]');
        const rect = (box: HTMLElement, unit: string): DOMRect =>
            box.querySelector(`[data-unit="${unit}"]`)!.getBoundingClientRect();

        for (const box of boxes) {
            expect(rect(box, 'hours').left).toBeLessThan(rect(box, 'minutes').left);
        }
        // A consumer's start padding and the segments both stay on the page's start side.
        const [stretched] = boxes;
        expect(getComputedStyle(stretched).paddingRight).toBe('32px');
        expect(stretched.getBoundingClientRect().right - rect(stretched, 'minutes').right).toBeLessThan(40);
    });
});
