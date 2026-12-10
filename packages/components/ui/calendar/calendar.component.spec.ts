import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CalendarComponent, DateRange } from './calendar.component';
import { ButtonComponent } from '../button';
import {
    SelectComponent,
    SelectTriggerComponent,
    SelectValueComponent,
    SelectContentComponent,
    SelectItemComponent
} from '../select';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach } from 'vitest';
import { signal } from '@angular/core';
import { provideUiLocale } from '../../lib/i18n';
import type { CalendarLocale } from '../../lib/i18n/calendar.locales';

describe('CalendarComponent', () => {
    let fixture: ComponentFixture<CalendarComponent>;
    let component: CalendarComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [
                CalendarComponent,
                ButtonComponent,
                SelectComponent,
                SelectTriggerComponent,
                SelectValueComponent,
                SelectContentComponent,
                SelectItemComponent
            ]
        }).compileComponents();

        fixture = TestBed.createComponent(CalendarComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('lays out the month after a weekStartsOn-aware leading offset', () => {
        fixture.componentRef.setInput('selected', new Date(2024, 1, 10));
        fixture.componentRef.setInput('weekStartsOn', 1);
        fixture.detectChanges();

        const cells = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody td')]
            .map(cell => cell.textContent!.trim());
        // 1 Feb 2024 is a Thursday: Monday-first weeks open with three fillers.
        expect(cells).toEqual(['', '', '', ...Array.from({ length: 29 }, (...[, i]) => String(i + 1))]);
    });

    describe('Navigation', () => {
        it('navigates to the next month and wraps the year', () => {
            fixture.componentRef.setInput('selected', new Date(2023, 11, 1));
            fixture.detectChanges();
            expect(component.currentMonth()).toBe(11);

            component.nextMonth();
            fixture.detectChanges();
            expect(component.currentMonth()).toBe(0);
            expect(component.currentYear()).toBe(2024);
        });

        it('previous button click navigates back', () => {
            fixture.componentRef.setInput('selected', new Date(2023, 5, 15));
            fixture.detectChanges();
            const prevBtn = fixture.debugElement.queryAll(By.css('ui-button button'))[0];
            prevBtn.nativeElement.click();
            fixture.detectChanges();
            expect(component.currentMonth()).toBe(4);
        });

        it('onMonthChange updates the viewed month', () => {
            fixture.componentRef.setInput('selected', new Date(2023, 5, 15));
            fixture.detectChanges();
            component.onMonthChange('2');
            fixture.detectChanges();
            expect(component.currentMonth()).toBe(2);
            expect(component.currentYear()).toBe(2023);
        });

        it('onYearChange updates the viewed year', () => {
            fixture.componentRef.setInput('selected', new Date(2023, 5, 15));
            fixture.detectChanges();
            component.onYearChange('2019');
            fixture.detectChanges();
            expect(component.currentYear()).toBe(2019);
            expect(component.currentMonth()).toBe(5);
        });
    });

    describe('orderedDayNames with weekStartsOn', () => {
        it('reorders day names when week starts on Monday', () => {
            fixture.componentRef.setInput('weekStartsOn', 1);
            fixture.detectChanges();
            const names = component.orderedDayNames();
            expect(names).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
        });
    });

    describe('parseDate via ISO string selection', () => {
        it('treats an ISO yyyy-mm-dd string as a local selected day', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', '2023-03-04');
            fixture.detectChanges();
            // viewDate effect should have moved to March 2023
            expect(component.currentMonth()).toBe(2);
            expect(component.currentYear()).toBe(2023);
            expect(component.isSelected(new Date(2023, 2, 4))).toBe(true);
            expect(component.isSelected(new Date(2023, 2, 5))).toBe(false);
        });
    });

    describe('multi mode', () => {
        beforeEach(() => {
            fixture.componentRef.setInput('mode', 'multi');
            fixture.componentRef.setInput('selected', []);
            fixture.detectChanges();
        });

        it('toggles a day off when selected twice', () => {
            const day = new Date(component.currentYear(), component.currentMonth(), 12);
            component.selectDay(day);
            fixture.detectChanges();
            component.selectDay(new Date(component.currentYear(), component.currentMonth(), 12));
            fixture.detectChanges();
            const sel = component.selected() as Date[];
            expect(sel).toHaveLength(0);
        });

        it('keeps multiple distinct days', () => {
            component.selectDay(new Date(component.currentYear(), component.currentMonth(), 5));
            component.selectDay(new Date(component.currentYear(), component.currentMonth(), 9));
            fixture.detectChanges();
            const sel = component.selected() as Date[];
            expect(sel.map(d => d.getDate()).sort((a, b) => a - b)).toEqual([5, 9]);
        });
    });

    describe('range helpers', () => {
        it('isInRange returns true for a day between start and end', () => {
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', {
                start: new Date(2023, 0, 10),
                end: new Date(2023, 0, 20),
            });
            fixture.detectChanges();
            expect(component.isInRange(new Date(2023, 0, 15))).toBe(true);
            expect(component.isInRange(new Date(2023, 0, 5))).toBe(false);
            expect(component.isRangeStart(new Date(2023, 0, 10))).toBe(true);
            expect(component.isRangeEnd(new Date(2023, 0, 20))).toBe(true);
        });

        it('restarts the range when both endpoints already set', () => {
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', {
                start: new Date(2023, 0, 10),
                end: new Date(2023, 0, 20),
            });
            fixture.detectChanges();
            component.selectDay(new Date(2023, 0, 25));
            fixture.detectChanges();
            const range = component.selected() as DateRange;
            expect(range.start?.getDate()).toBe(25);
            expect(range.end).toBeNull();
        });
    });

    describe('days and time are kept apart', () => {
        const at = (day: number, hours: number, minutes: number): Date => new Date(2023, 0, day, hours, minutes);

        it('stores picked days at the start of their day, whatever time the written dates and the time fields hold', () => {
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.componentRef.setInput('time', { start: '08:00', end: '16:00' });

            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', at(5, 14, 30));
            fixture.detectChanges();
            component.selectDay(at(20, 9, 15));
            expect(clock(component.selected() as Date)).toBe('20 0:0');

            fixture.componentRef.setInput('mode', 'multi');
            fixture.componentRef.setInput('selected', [at(3, 7, 45)]);
            fixture.detectChanges();
            component.selectDay(at(9, 9, 15));
            expect((component.selected() as Date[]).map(clock)).toEqual(['3 0:0', '9 0:0']);

            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', { start: at(10, 9, 0), end: null });
            fixture.detectChanges();
            component.selectDay(at(15, 17, 0));
            const { start, end } = component.selected() as DateRange;
            expect([clock(start), clock(end)]).toEqual(['10 0:0', '15 0:0']);
            expect(component.time()).toEqual({ start: '08:00', end: '16:00' });
        });

        it('selects the day a written date falls on, ignoring its time', () => {
            fixture.componentRef.setInput('selected', at(5, 23, 59));
            fixture.detectChanges();
            expect(component.isSelected(new Date(2023, 0, 5))).toBe(true);
            expect(component.isSelected(new Date(2023, 0, 6))).toBe(false);
        });
    });

    describe('a range written end-before-start', () => {
        it('reads as start-to-end for the corners, the days between and the spoken labels, and is left as written', () => {
            const written = { start: new Date(2023, 0, 20), end: new Date(2023, 0, 10) };
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', written);
            fixture.detectChanges();

            const flags = (day: number): string => {
                const date = new Date(2023, 0, day);
                return [component.isRangeStart(date), component.isInRange(date), component.isRangeEnd(date)]
                    .map(flag => (flag ? 'x' : '-')).join('');
            };
            expect([10, 15, 20].map(flags)).toEqual(['x--', '-x-', '--x']);
            expect(dayButton(fixture.nativeElement, 10).getAttribute('aria-describedby')).toMatch(/-rangeStart$/);
            expect(dayButton(fixture.nativeElement, 20).getAttribute('aria-describedby')).toMatch(/-rangeEnd$/);
            expect(component.selected()).toBe(written);
        });
    });

    it('moves the year select along with the month being viewed', async () => {
        fixture.componentRef.setInput('showYearSelect', true);
        fixture.componentRef.setInput('selected', new Date(2023, 0, 5));
        fixture.detectChanges();
        await fixture.whenStable();

        component.previousMonth();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const shown = (fixture.nativeElement as HTMLElement).querySelector('ui-select-value')!;
        expect(shown.textContent?.trim()).toBe('2022');
    });

    describe('selectDay argument immutability', () => {
        it('neither mutates the Date it is given nor stores it', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.detectChanges();

            const cell = component.calendarDays().find(d => d !== null) as Date;
            const gridDay = new Date(cell.getFullYear(), cell.getMonth(), cell.getDate(), 13, 5);
            const before = gridDay.getTime();

            component.selectDay(gridDay);
            fixture.detectChanges();

            expect(gridDay.getTime()).toBe(before);
            expect(component.selected()).not.toBe(gridDay);
        });

        it('does not mutate the start Date of a range it extends backwards', () => {
            const start = new Date(2023, 0, 10, 9, 30);
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', { start, end: null });
            fixture.detectChanges();

            component.selectDay(new Date(2023, 0, 5));

            expect(start.getHours()).toBe(9);
            expect(clock((component.selected() as DateRange).end)).toBe('10 0:0');
        });
    });

    describe('the time fields', () => {
        function render(timeMode: 'single' | 'range', time?: { start: string; end: string }) {
            const fixture = TestBed.createComponent(CalendarComponent);
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', timeMode);
            if (time) fixture.componentRef.setInput('time', time);
            fixture.componentRef.setInput('selected', { start: new Date(2023, 0, 10), end: new Date(2023, 0, 15) });
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            const field = (id: string) => host.querySelector<HTMLInputElement>(`input#${id}`)!;
            const type = (id: string, value: string): void => {
                field(id).value = value;
                field(id).dispatchEvent(new Event('change'));
                fixture.detectChanges();
            };
            return { calendar: fixture.componentInstance, field, type };
        }

        it('show the time, report what is typed or cleared, and leave the selected days alone', () => {
            const single = render('single', { start: '09:15', end: '' });
            const days = single.calendar.selected();
            expect(single.field('time').value).toBe('09:15');
            single.type('time', '14:30');
            expect(single.calendar.time()).toEqual({ start: '14:30', end: '' });
            single.type('time', '');
            expect(single.calendar.time()).toEqual({ start: '', end: '' });
            expect(single.calendar.selected()).toBe(days);

            const range = render('range', { start: '08:00', end: '16:00' });
            expect([range.field('start-time').value, range.field('end-time').value]).toEqual(['08:00', '16:00']);
            range.type('end-time', '18:45');
            range.type('start-time', '10:30');
            expect(range.calendar.time()).toEqual({ start: '10:30', end: '18:45' });
        });
    });

    describe('Modes', () => {
        it('should select single date', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', new Date(2024, 2, 1));
            fixture.detectChanges();

            dayButton(fixture.nativeElement, 15).click();
            fixture.detectChanges();

            const val = component.selected() as Date;
            expect([val.getFullYear(), val.getMonth(), val.getDate()]).toEqual([2024, 2, 15]);
        });
    });

    it('should switch to RTL for arabic locale', () => {
        fixture.componentRef.setInput('locale', 'ar');
        fixture.componentRef.setInput('showTimeSelect', true); // Enable time to check its RTL layout
        fixture.detectChanges();

        const timeLabel = fixture.debugElement.query(By.css('label[for="time"]'));
        expect(timeLabel.nativeElement.textContent).toContain('الوقت');

        const timeInput = fixture.debugElement.query(By.css('input[type="time"]'));
        expect(timeInput.nativeElement.getAttribute('dir')).toBe('rtl');
    });


    describe('Month/Year Selection', () => {


        const triggerLabels = (): string[] =>
            [...(fixture.nativeElement as HTMLElement).querySelectorAll('[aria-label="Month"], [aria-label="Year"]')]
                .map(el => el.getAttribute('aria-label')!);
        const headerTexts = (): string[] =>
            [...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-slot="calendar"] > div:first-child > div > span')]
                .map(el => el.textContent!.trim());

        it('should show year select when enabled', () => {
            fixture.componentRef.setInput('selected', new Date(2024, 2, 1));
            fixture.componentRef.setInput('showYearSelect', true);
            fixture.detectChanges();

            expect(triggerLabels()).toEqual(['Year']);
            expect(headerTexts()).toEqual(['March']);
        });

        it('should show month select when enabled', () => {
            fixture.componentRef.setInput('selected', new Date(2024, 2, 1));
            fixture.componentRef.setInput('showMonthSelect', true);
            fixture.detectChanges();

            expect(triggerLabels()).toEqual(['Month']);
            expect(headerTexts()).toEqual(['2024']);
        });
    });

    describe('Time Selection', () => {
        it('should still show single time input when timeMode defaults to single', () => {
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.detectChanges();

            const singleInput = fixture.debugElement.query(By.css('input#time'));
            expect(singleInput).toBeTruthy();

            const startInput = fixture.debugElement.query(By.css('input#start-time'));
            expect(startInput).toBeFalsy();
        });
    });

    describe('coverage completion — parse/select/time edge paths', () => {
        it('isSelected parses non-ISO strings, drops unparseable ones, and only matches start and end in range mode', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', '2023/03/04');
            fixture.detectChanges();
            expect(component.isSelected(new Date(2023, 2, 4))).toBe(true);
            expect(component.isSelected(new Date(2023, 2, 5))).toBe(false);

            fixture.componentRef.setInput('selected', 'not-a-real-date');
            fixture.detectChanges();
            expect(component.isSelected(new Date(2023, 2, 4))).toBe(false);

            fixture.componentRef.setInput('mode', 'multi');
            fixture.componentRef.setInput('selected', ['not-a-date', new Date(2023, 4, 8)]);
            fixture.detectChanges();
            expect(component.isSelected(new Date(2023, 4, 8))).toBe(true);
            expect(component.isSelected(new Date(2023, 4, 9))).toBe(false);

            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', {
                start: new Date(2023, 0, 10),
                end: new Date(2023, 0, 20),
            });
            fixture.detectChanges();
            expect(component.isSelected(new Date(2023, 0, 15))).toBe(false);
            expect(component.isSelected(new Date(2023, 0, 10))).toBe(true);
            expect(component.isSelected(new Date(2023, 0, 20))).toBe(true);
        });

        it('getDayClasses marks days outside the current month as dimmed', () => {
            fixture.componentRef.setInput('selected', new Date(2023, 5, 15));
            fixture.detectChanges();
            const outsideDay = new Date(2023, 6, 3);
            expect(component.getDayClasses(outsideDay)).toContain('opacity-50');
            const insideDay = new Date(2023, 5, 3);
            expect(component.getDayClasses(insideDay)).not.toContain('opacity-50');
        });

        it('label computeds fall back to English defaults when the locale omits them', () => {
            const bareLocale = {
                code: 'zz',
                monthNames: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11', 'M12'],
                dayNames: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6'],
            };
            fixture.componentRef.setInput('locale', bareLocale);
            fixture.detectChanges();
            expect(component.timeLabel()).toBe('Time');
            expect(component.startTimeLabel()).toBe('Start time');
            expect(component.endTimeLabel()).toBe('End time');
        });

        it('a range pick from a null selection starts a fresh range', () => {
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', null);
            fixture.detectChanges();
            component.selectDay(new Date(2023, 2, 7));
            fixture.detectChanges();
            const range = component.selected() as DateRange;
            expect(range.start?.getDate()).toBe(7);
            expect(range.end).toBeNull();
        });

        it('a multi pick from a null selection creates a single-entry array', () => {
            fixture.componentRef.setInput('mode', 'multi');
            fixture.componentRef.setInput('selected', null);
            fixture.detectChanges();
            component.selectDay(new Date(2023, 2, 7));
            fixture.detectChanges();
            const arr = component.selected() as Date[];
            expect(arr).toHaveLength(1);
            expect(arr[0].getDate()).toBe(7);
        });

    });

    describe('Time Range Selection', () => {
        beforeEach(() => {
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.detectChanges();
        });

        it('should show two time inputs when timeMode is range', () => {
            const startInput = fixture.debugElement.query(By.css('input#start-time'));
            const endInput = fixture.debugElement.query(By.css('input#end-time'));

            expect(startInput).toBeTruthy();
            expect(endInput).toBeTruthy();

            const singleInput = fixture.debugElement.query(By.css('input#time'));
            expect(singleInput).toBeFalsy();
        });

        it('should display correct start and end labels', () => {
            const startLabel = fixture.debugElement.query(By.css('label[for="start-time"]'));
            const endLabel = fixture.debugElement.query(By.css('label[for="end-time"]'));

            expect(startLabel.nativeElement.textContent).toContain('Start time');
            expect(endLabel.nativeElement.textContent).toContain('End time');
        });

        it('should display localized labels for Arabic', () => {
            fixture.componentRef.setInput('locale', 'ar');
            fixture.detectChanges();

            const startLabel = fixture.debugElement.query(By.css('label[for="start-time"]'));
            const endLabel = fixture.debugElement.query(By.css('label[for="end-time"]'));

            expect(startLabel.nativeElement.textContent).toContain('وقت البداية');
            expect(endLabel.nativeElement.textContent).toContain('وقت النهاية');
        });

    });
});

describe('CalendarComponent — i18n integration', () => {
    it('defaults to English when no locale input and no provider is configured', async () => {
        await TestBed.configureTestingModule({
            imports: [CalendarComponent],
        }).compileComponents();
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.detectChanges();
        const dayLabels = fixture.debugElement
            .queryAll(By.css('thead th'))
            .map(d => d.nativeElement.textContent.trim());
        expect(dayLabels).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
        const calendarDiv = fixture.debugElement.query(By.css('[data-slot="calendar"]'));
        expect(calendarDiv.attributes['dir']).not.toBe('rtl');
    });

    it('falls back to the global UI_LOCALE_ID when no locale input is set', async () => {
        await TestBed.configureTestingModule({
            imports: [CalendarComponent],
            providers: [provideUiLocale('he')],
        }).compileComponents();
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.detectChanges();
        const dayLabels = fixture.debugElement
            .queryAll(By.css('thead th'))
            .map(d => d.nativeElement.textContent.trim());
        expect(dayLabels).toContain('א׳');
        const calendarDiv = fixture.debugElement.query(By.css('[data-slot="calendar"]'));
        expect(calendarDiv.attributes['dir']).toBe('rtl');
    });

    it('per-instance locale input overrides the global signal', async () => {
        await TestBed.configureTestingModule({
            imports: [CalendarComponent],
            providers: [provideUiLocale('he')],
        }).compileComponents();
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('locale', 'fr');
        fixture.detectChanges();
        const dayLabels = fixture.debugElement
            .queryAll(By.css('thead th'))
            .map(d => d.nativeElement.textContent.trim());
        expect(dayLabels[0]).toBe('Di');
        const calendarDiv = fixture.debugElement.query(By.css('[data-slot="calendar"]'));
        expect(calendarDiv.attributes['dir']).not.toBe('rtl');
    });

    it('reacts to a signal-based global locale change', async () => {
        const localeSignal = signal('en');
        await TestBed.configureTestingModule({
            imports: [CalendarComponent],
            providers: [provideUiLocale(localeSignal)],
        }).compileComponents();
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.detectChanges();

        const enDayLabels = fixture.debugElement
            .queryAll(By.css('thead th'))
            .map(d => d.nativeElement.textContent.trim());
        expect(enDayLabels[0]).toBe('Su');

        localeSignal.set('ar');
        fixture.detectChanges();

        const arDayLabels = fixture.debugElement
            .queryAll(By.css('thead th'))
            .map(d => d.nativeElement.textContent.trim());
        expect(arDayLabels[0]).toBe('أح');
        const calendarDiv = fixture.debugElement.query(By.css('[data-slot="calendar"]'));
        expect(calendarDiv.attributes['dir']).toBe('rtl');
    });

    it('preserves a consumer-set rtl model when the active locale omits the rtl field', async () => {
        const ambiguousLocale: CalendarLocale = {
            code: 'xx',
            monthNames: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11', 'M12'],
            dayNames: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6'],
        };
        await TestBed.configureTestingModule({
            imports: [CalendarComponent],
        }).compileComponents();
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('rtl', true);
        fixture.componentRef.setInput('locale', ambiguousLocale);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.componentInstance.rtl()).toBe(true);
    });

    it('accepts a fully custom locale object as input', async () => {
        const customLocale: CalendarLocale = {
            code: 'xx',
            rtl: true,
            monthNames: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11', 'M12'],
            dayNames: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6'],
            prevMonthLabel: 'Prev',
            nextMonthLabel: 'Next',
        };
        await TestBed.configureTestingModule({
            imports: [CalendarComponent],
        }).compileComponents();
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('locale', customLocale);
        fixture.detectChanges();

        const dayLabels = fixture.debugElement
            .queryAll(By.css('thead th'))
            .map(d => d.nativeElement.textContent.trim());
        expect(dayLabels).toEqual(['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6']);
        const calendarDiv = fixture.debugElement.query(By.css('[data-slot="calendar"]'));
        expect(calendarDiv.attributes['dir']).toBe('rtl');
    });
});

const dayButton = (host: HTMLElement, day: number): HTMLButtonElement =>
    [...host.querySelectorAll('button')].find(button => button.textContent!.trim() === String(day))!;

const clock = (date: Date | null): string | null =>
    date && `${date.getDate()} ${date.getHours()}:${date.getMinutes()}`;

describe('CalendarComponent — a one-day range', () => {
    it("closes when the start's own day is picked again, whatever time the start was written with", () => {
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('mode', 'range');
        fixture.componentRef.setInput('selected', { start: new Date(2023, 2, 9, 14, 30), end: null });
        fixture.detectChanges();

        dayButton(fixture.nativeElement, 9).click();
        fixture.detectChanges();

        const { start, end } = fixture.componentInstance.selected() as DateRange;
        expect([clock(start), clock(end)]).toEqual(['9 0:0', '9 0:0']);
        expect(dayButton(fixture.nativeElement, 9).getAttribute('aria-describedby')).toMatch(/-selected$/);
    });
});

describe('CalendarComponent — constrained dates', () => {
    function render(inputs: Record<string, unknown>) {
        const fixture = TestBed.createComponent(CalendarComponent);
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        fixture.detectChanges();
        return { fixture, host: fixture.nativeElement as HTMLElement, calendar: fixture.componentInstance };
    }

    it('refuses days before min, after max or rejected by disabledDate, by click and by time field', () => {
        const { fixture, host, calendar } = render({
            mode: 'multi',
            selected: [new Date(2024, 2, 20)],
            // A time of day on the bounds must not exclude the bound's own day.
            min: new Date(2024, 2, 5, 15, 0),
            max: '2024-03-25',
            disabledDate: (date: Date) => date.getDate() === 12,
        });

        for (const day of [4, 5, 12, 25, 26]) {
            dayButton(host, day).click();
            fixture.detectChanges();
        }

        expect((calendar.selected() as Date[]).map(date => date.getDate())).toEqual([20, 5, 25]);
        const refused = [4, 5, 12, 25, 26].map(day => dayButton(host, day).getAttribute('aria-disabled'));
        expect(refused).toEqual(['true', null, 'true', null, 'true']);

        const timed = render({ showTimeSelect: true, disabledDate: () => true });
        const field = timed.host.querySelector<HTMLInputElement>('input#time')!;
        field.value = '10:00';
        field.dispatchEvent(new Event('change'));
        expect(timed.calendar.selected()).toBeNull();
    });

    it('lists the years of yearRange, else of min and max, else the last hundred', () => {
        const thisYear = new Date().getFullYear();
        const span = (inputs: Record<string, unknown>) => {
            const years = render(inputs).calendar.years();
            return [years.at(-1), years[0]];
        };

        expect(span({})).toEqual([thisYear - 100, thisYear]);
        expect(span({ min: new Date(2020, 0, 1), max: new Date(2040, 0, 1) })).toEqual([2020, 2040]);
        // An open end reaches a hundred years from the given bound and never drops the current year.
        expect(span({ min: new Date(thisYear, 0, 1) })).toEqual([thisYear, thisYear + 100]);
        expect(span({ min: new Date(1800, 0, 1) })).toEqual([1800, thisYear]);
        expect(span({ max: new Date(1990, 0, 1) })).toEqual([1890, 1990]);
        expect(span({ max: new Date(thisYear + 150, 0, 1) })).toEqual([thisYear, thisYear + 150]);
        expect(span({ min: new Date(2020, 0, 1), yearRange: { from: 2000, to: 2002 } })).toEqual([2000, 2002]);
    });

    it('opens on the closest allowed month when nothing is selected', () => {
        const later = render({ min: new Date(2200, 4, 10) }).calendar;
        expect([later.currentYear(), later.currentMonth()]).toEqual([2200, 4]);

        const earlier = render({ max: new Date(1990, 7, 3) }).calendar;
        expect([earlier.currentYear(), earlier.currentMonth()]).toEqual([1990, 7]);

        const born = render({ yearRange: { from: 1920, to: 2010 } }).calendar;
        expect([born.currentYear(), born.currentMonth()]).toEqual([2010, 11]);

        const planned = render({ yearRange: { from: 2200, to: 2210 } }).calendar;
        expect([planned.currentYear(), planned.currentMonth()]).toEqual([2200, 0]);
    });
});

describe('CalendarComponent — what assistive technology reads', () => {
    it('names each day with its full date and exposes selected, in-range and today state', () => {
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('mode', 'range');
        fixture.componentRef.setInput('selected', { start: new Date(2024, 2, 10), end: new Date(2024, 2, 12, 14, 30) });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const read = (day: number) => {
            const button = dayButton(host, day);
            const description = button.getAttribute('aria-describedby');
            return [
                button.getAttribute('aria-label'),
                button.closest('td')!.getAttribute('aria-selected'),
                description && host.querySelector(`#${description}`)!.textContent!.trim(),
            ];
        };

        expect(read(10)).toEqual(['Sunday, March 10, 2024', 'true', 'Range start']);
        expect(read(11)).toEqual(['Monday, March 11, 2024', 'true', 'In selected range']);
        expect(read(12)).toEqual(['Tuesday, March 12, 2024', 'true', 'Range end']);
        expect(read(13)).toEqual(['Wednesday, March 13, 2024', 'false', null]);

        const grid = host.querySelector('[role="grid"]')!;
        expect([grid.getAttribute('aria-label'), grid.getAttribute('aria-multiselectable')]).toEqual(['March 2024', 'true']);
        const headers = [...grid.querySelectorAll('th')].map(cell => cell.getAttribute('aria-label'));
        expect(headers.slice(0, 2)).toEqual(['Sunday', 'Monday']);

        fixture.componentRef.setInput('locale', 'de');
        fixture.componentRef.setInput('mode', 'single');
        fixture.componentRef.setInput('selected', new Date(2024, 2, 10));
        fixture.detectChanges();
        expect(read(10)).toEqual(['Sonntag, 10. März 2024', 'true', 'Ausgewählt']);

        // A binding can hand over null, which reads as no locale.
        fixture.componentRef.setInput('locale', null);
        fixture.detectChanges();
        expect(read(10)[0]).toBe('Sunday, March 10, 2024');

        const today = new Date();
        fixture.componentInstance.onYearChange(String(today.getFullYear()));
        fixture.componentInstance.onMonthChange(String(today.getMonth()));
        fixture.detectChanges();
        const current = [...host.querySelectorAll('[aria-current="date"]')].map(button => button.textContent!.trim());
        expect(current).toEqual([String(today.getDate())]);
    });
});

describe('CalendarComponent grid keys', () => {
    function render(inputs: Record<string, unknown>) {
        const fixture = TestBed.createComponent(CalendarComponent);
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const stop = (): HTMLElement => host.querySelector<HTMLElement>('[data-slot="calendar-day"][tabindex="0"]')!;
        const press = (key: string, modifiers: KeyboardEventInit = {}): string => {
            stop().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
            fixture.detectChanges();
            const calendar = fixture.componentInstance;
            return `${calendar.currentYear()}-${calendar.currentMonth() + 1}-${stop().textContent!.trim()}`;
        };
        return { fixture, host, stop, press };
    }

    it('moves the tab stop by day, week, month and year, and leaves other keys alone', () => {
        const { press } = render({ selected: new Date(2024, 2, 15), min: new Date(2024, 2, 5) });

        expect(press('ArrowRight')).toBe('2024-3-16');
        expect(press('ArrowDown')).toBe('2024-3-23');
        expect(press('ArrowUp')).toBe('2024-3-16');
        expect(press('ArrowLeft')).toBe('2024-3-15');
        expect(press('Home')).toBe('2024-3-10');
        expect(press('End')).toBe('2024-3-16');
        expect(press('PageDown')).toBe('2024-4-16');
        expect(press('PageUp')).toBe('2024-3-16');
        expect(press('PageDown', { shiftKey: true })).toBe('2025-3-16');
        expect(press('ArrowRight', { ctrlKey: true })).toBe('2025-3-16');
        expect(press('a')).toBe('2025-3-16');
        expect(press('PageUp', { shiftKey: true })).toBe('2024-3-16');
        // Stops at min instead of walking past it.
        expect(press('PageUp')).toBe('2024-3-5');
    });

    it('never moves against the key from a month outside the bounds', () => {
        const { press } = render({ selected: new Date(2024, 3, 1), max: new Date(2024, 2, 20) });

        expect(press('ArrowRight')).toBe('2024-4-1');
        expect(press('PageDown')).toBe('2024-4-1');
        expect(press('ArrowLeft')).toBe('2024-3-20');
    });

    it('selects a first day when the single time field has no time yet', () => {
        const { fixture, stop } = render({ showTimeSelect: true });

        stop().click();
        fixture.detectChanges();

        expect(fixture.componentInstance.selected()).toBeInstanceOf(Date);
    });
});

describe('CalendarComponent with an app locale that is no language tag', () => {
    it('still names its days', async () => {
        await TestBed.configureTestingModule({ imports: [CalendarComponent], providers: [provideUiLocale('x')] }).compileComponents();
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('selected', new Date(2024, 2, 15));
        fixture.detectChanges();

        const day = (fixture.nativeElement as HTMLElement).querySelector('[data-slot="calendar-day"][tabindex="0"]')!;
        expect(day.getAttribute('aria-label')).toContain('2024');
    });
});
