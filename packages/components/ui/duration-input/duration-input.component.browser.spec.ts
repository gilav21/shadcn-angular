import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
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

describe('DurationInputComponent typing (browser)', () => {
    /** Replacing relies on the real selection, which jsdom does not apply to typed keys. */
    it('replaces the focused segment, however it was focused, and never overflows a bounded one', async () => {
        const fixture = TestBed.createComponent(DurationInputComponent);
        fixture.componentRef.setInput('value', 5400);
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        const hours = root.querySelector<HTMLInputElement>('[data-unit="hours"]')!;
        const minutes = root.querySelector<HTMLInputElement>('[data-unit="minutes"]')!;
        const read = (): unknown[] => [hours.value, minutes.value, fixture.componentInstance.value()];

        await userEvent.click(minutes);
        await userEvent.keyboard('45');
        await fixture.whenStable();
        expect(read()).toEqual(['1', '45', 6300]);

        // A third digit shifts in; it does not roll 456 minutes into the hours.
        await userEvent.keyboard('6');
        await fixture.whenStable();
        expect(read()).toEqual(['1', '56', 6960]);

        // Clicking the already focused segment selects it again.
        await userEvent.click(minutes);
        await userEvent.keyboard('7');
        await fixture.whenStable();
        expect(read()).toEqual(['1', '07', 4020]);

        await userEvent.keyboard('{ArrowUp}');
        await userEvent.keyboard('2');
        await fixture.whenStable();
        expect(read()).toEqual(['1', '02', 3720]);

        // A rejected key leaves the segment selected, so the next digit still replaces.
        await userEvent.click(minutes);
        await userEvent.keyboard('a4');
        await fixture.whenStable();
        expect(read()).toEqual(['1', '04', 3840]);

        // Focus given from code, as a label or a dialog does, selects it too.
        minutes.blur();
        minutes.focus();
        await userEvent.keyboard('3');
        await fixture.whenStable();
        expect(read()).toEqual(['1', '03', 3780]);

        // The leading segment is unbounded: a fresh entry replaces it and keeps every digit.
        await userEvent.tab({ shift: true });
        await userEvent.keyboard('120');
        await fixture.whenStable();
        expect(read()).toEqual(['120', '03', 432180]);

        await userEvent.keyboard('{Backspace}{Backspace}{Backspace}');
        await userEvent.tab();
        await userEvent.keyboard('{Backspace}');
        await fixture.whenStable();
        expect(read()).toEqual(['', '', null]);

        // Text set whole, as a paste is, can roll over and leave the minutes as they were.
        await userEvent.fill(minutes, '15');
        await userEvent.fill(minutes, '75');
        await fixture.whenStable();
        expect(read()).toEqual(['1', '15', 4500]);
    });
});

describe("DurationInputComponent a consumer's layout classes (browser)", () => {
    @Component({
        imports: [DurationInputComponent],
        template: `<ui-duration-input class="ms-4 mt-2 py-2" /><ui-duration-input />`,
    })
    class SpacedHost {}

    it('apply over the fieldset reset, which still holds without them', async () => {
        const fixture = TestBed.createComponent(SpacedHost);
        await fixture.whenStable();
        const [spaced, plain] = [...(fixture.nativeElement as HTMLElement).querySelectorAll('fieldset')]
            .map(box => getComputedStyle(box));

        expect([spaced.marginLeft, spaced.marginTop, spaced.paddingTop]).toEqual(['16px', '8px', '8px']);
        expect([plain.marginLeft, plain.marginTop, plain.paddingTop]).toEqual(['0px', '0px', '0px']);
    });
});
