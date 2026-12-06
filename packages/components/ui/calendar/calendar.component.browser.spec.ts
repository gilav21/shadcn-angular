import { TestBed } from '@angular/core/testing';
import { describe, it, expect, afterEach } from 'vitest';
import { userEvent } from 'vitest/browser';
import { CalendarComponent } from './calendar.component';

/**
 * Real-layout checks for the calendar's time field. The clock icon's side and
 * its divider come from the ltr: and rtl: variants, which only a browser resolves.
 */
describe('CalendarComponent time field layout (browser)', () => {
    function measure(locale: string, timeMode: 'single' | 'range') {
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('locale', locale);
        fixture.componentRef.setInput('showTimeSelect', true);
        fixture.componentRef.setInput('timeMode', timeMode);
        fixture.detectChanges();
        const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('input[type="time"]')!;
        const slot = input.parentElement!;
        const icon = slot.nextElementSibling as HTMLElement;
        const style = getComputedStyle(icon);
        return {
            input: input.getBoundingClientRect(),
            slot: slot.getBoundingClientRect(),
            icon: icon.getBoundingClientRect(),
            borderLeft: style.borderLeftWidth,
            borderRight: style.borderRightWidth,
        };
    }

    it('keeps the clock icon at the inline end, divided from the field on its inner side', () => {
        for (const timeMode of ['single', 'range'] as const) {
            const ltr = measure('en', timeMode);
            expect(ltr.icon.left).toBeGreaterThanOrEqual(ltr.slot.right - 0.5);
            expect([ltr.borderLeft, ltr.borderRight]).toEqual(['1px', '0px']);

            const rtl = measure('ar', timeMode);
            expect(rtl.icon.right).toBeLessThanOrEqual(rtl.slot.left + 0.5);
            expect([rtl.borderLeft, rtl.borderRight]).toEqual(['0px', '1px']);
        }
    });

    it('focuses the time when the empty part of its field is pressed', async () => {
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('showTimeSelect', true);
        const host = fixture.nativeElement as HTMLElement;
        document.body.appendChild(host);
        fixture.detectChanges();
        const input = host.querySelector<HTMLInputElement>('input[type="time"]')!;
        const slot = input.parentElement!;

        const { right, top, height } = input.getBoundingClientRect();
        await userEvent.click(slot, { position: { x: right - slot.getBoundingClientRect().left + 8, y: height / 2 + (top - slot.getBoundingClientRect().top) } });

        expect(document.activeElement).toBe(input);
        host.remove();
    });

    it('puts the time at the inline start of the field, away from the icon', () => {
        // The input is only as wide as its time, so the engine cannot align the text
        // inside it differently from its box (Android Chrome did).
        for (const timeMode of ['single', 'range'] as const) {
            const ltr = measure('en', timeMode);
            expect(ltr.input.width).toBeLessThan(ltr.slot.width - 24);
            expect(ltr.input.left - ltr.slot.left).toBeCloseTo(12, 0);

            const rtl = measure('ar', timeMode);
            expect(rtl.input.width).toBeLessThan(rtl.slot.width - 24);
            expect(rtl.slot.right - rtl.input.right).toBeCloseTo(12, 0);
        }
    });
});

describe('CalendarComponent keyboard (browser)', () => {
    let attached: HTMLElement | undefined;
    afterEach(() => attached?.remove());

    async function render(inputs: Record<string, unknown>) {
        const fixture = TestBed.createComponent(CalendarComponent);
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        attached = fixture.nativeElement as HTMLElement;
        document.body.appendChild(attached);
        fixture.autoDetectChanges();
        await fixture.whenStable();
        const host = attached;
        const calendar = fixture.componentInstance;
        const day = (number: number): HTMLButtonElement =>
            [...host.querySelectorAll('button')].find(button => button.textContent!.trim() === String(number))!;
        const press = async (keys: string): Promise<string> => {
            await userEvent.keyboard(keys);
            await fixture.whenStable();
            return where();
        };
        /** The focused day, as long as it is also the grid's only tab stop. */
        const where = (): string => {
            const stops = [...host.querySelectorAll<HTMLElement>('[data-slot="calendar-day"][tabindex="0"]')];
            if (stops.length !== 1 || stops[0] !== document.activeElement) return `${stops.length} tab stops, focus elsewhere`;
            return `${calendar.currentYear()}-${calendar.currentMonth() + 1}-${stops[0].textContent!.trim()}`;
        };
        return { fixture, host, calendar, day, press };
    }

    it('moves focus by day, week, month and year while the grid keeps one tab stop', async () => {
        const { host, day, press } = await render({ selected: new Date(2024, 2, 15) });
        expect([...host.querySelectorAll('[data-slot="calendar-day"][tabindex="0"]')]).toEqual([day(15)]);
        day(15).focus();
        const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: false, cancelable: true });
        // Handled keys must not also scroll the page.
        expect(day(15).dispatchEvent(arrow)).toBe(false);
        expect(await press('{ArrowUp}')).toBe('2024-3-15');

        expect(await press('{ArrowRight}')).toBe('2024-3-16');
        expect(await press('{ArrowDown}')).toBe('2024-3-23');
        expect(await press('{ArrowUp}')).toBe('2024-3-16');
        expect(await press('{ArrowLeft}')).toBe('2024-3-15');
        expect(await press('{Home}')).toBe('2024-3-10');
        expect(await press('{End}')).toBe('2024-3-16');
        expect(await press('{ArrowDown}{ArrowDown}{ArrowDown}')).toBe('2024-4-6');
        expect(await press('{PageUp}')).toBe('2024-3-6');
        expect(await press('{PageDown}')).toBe('2024-4-6');
        expect(await press('{Shift>}{PageUp}{/Shift}')).toBe('2023-4-6');
        expect(await press('{Shift>}{PageDown}{/Shift}')).toBe('2024-4-6');
    });

    it('takes Home and End to the ends of the week as laid out', async () => {
        const { day, press } = await render({ selected: new Date(2024, 2, 13), weekStartsOn: 1 });
        day(13).focus();

        expect(await press('{Home}')).toBe('2024-3-11');
        expect(await press('{End}')).toBe('2024-3-17');
    });

    it('takes the last day of a shorter month instead of spilling into the next', async () => {
        const { day, press } = await render({ selected: new Date(2024, 0, 31) });
        day(31).focus();

        expect(await press('{PageDown}')).toBe('2024-2-29');
    });

    it('mirrors the horizontal arrows in a right-to-left calendar', async () => {
        const { day, press } = await render({ locale: 'he', selected: new Date(2024, 2, 13) });
        expect(day(14).getBoundingClientRect().left).toBeLessThan(day(13).getBoundingClientRect().left);
        day(13).focus();

        expect(await press('{ArrowLeft}')).toBe('2024-3-14');
        expect(await press('{ArrowRight}{ArrowRight}')).toBe('2024-3-12');
    });

    it('stops at min and max, and still lands on a day disabledDate rejects', async () => {
        const { calendar, day, press } = await render({
            selected: new Date(2024, 2, 6),
            min: new Date(2024, 2, 5),
            max: new Date(2024, 3, 10),
            disabledDate: (date: Date) => date.getDate() === 7,
        });
        day(6).focus();

        expect(await press('{ArrowLeft}{ArrowLeft}')).toBe('2024-3-5');
        expect(await press('{ArrowRight}{ArrowRight}')).toBe('2024-3-7');
        await press('{Enter}');
        expect((calendar.selected() as Date).getDate()).toBe(6);
        expect(await press('{PageDown}{PageDown}')).toBe('2024-4-10');
    });

    it('acts once per Enter or Space on a day and on the month arrows', async () => {
        const { host, calendar, day, press } = await render({ mode: 'multi', selected: [new Date(2024, 2, 1)] });
        const count = () => (calendar.selected() as Date[]).length;

        day(12).focus();
        await press('{Enter}');
        expect(count()).toBe(2);
        await press(' ');
        expect(count()).toBe(1);

        host.querySelector<HTMLButtonElement>('button[aria-label="Next month"]')!.focus();
        await press('{Enter}');
        expect(calendar.currentMonth()).toBe(3);
        host.querySelector<HTMLButtonElement>('button[aria-label="Previous month"]')!.focus();
        await press(' ');
        expect(calendar.currentMonth()).toBe(2);
    });
});
