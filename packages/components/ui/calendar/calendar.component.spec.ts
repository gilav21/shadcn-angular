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
import { describe, it, expect, beforeEach, vi } from 'vitest';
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

    describe('single-day time preservation', () => {
        it('preserves the previously selected time when picking a new day', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', new Date(2023, 0, 5, 14, 30));
            fixture.detectChanges();
            component.selectDay(new Date(2023, 0, 20));
            fixture.detectChanges();
            const val = component.selected() as Date;
            expect(val.getDate()).toBe(20);
            expect(val.getHours()).toBe(14);
            expect(val.getMinutes()).toBe(30);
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
        it('does not mutate the start Date of a range it extends backwards', () => {
            const start = new Date(2023, 0, 10);
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.componentRef.setInput('selectedTimeRange', { start: '08:00', end: '16:00' });
            fixture.componentRef.setInput('selected', { start, end: null });
            fixture.detectChanges();

            component.selectDay(new Date(2023, 0, 5));

            expect(start.getHours()).toBe(0);
            expect((component.selected() as DateRange).end?.getHours()).toBe(16);
        });

        it('does not mutate the Date it is given when carrying a time over', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', new Date(2023, 0, 5, 14, 30));
            fixture.detectChanges();

            const gridDay = new Date(2023, 0, 20);
            component.selectDay(gridDay);
            fixture.detectChanges();

            expect(gridDay.getHours()).toBe(0);
            expect(gridDay.getMinutes()).toBe(0);
            expect(component.selected()).not.toBe(gridDay);
            expect((component.selected() as Date).getHours()).toBe(14);
        });

        it('does not mutate a calendarDays() cell picked from the grid', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.componentRef.setInput('selectedTimeRange', { start: '08:00', end: '16:00' });
            fixture.detectChanges();

            const cell = component.calendarDays().find(d => d !== null) as Date;
            const cellTime = cell.getTime();

            component.selectDay(cell);
            fixture.detectChanges();

            expect(cell.getTime()).toBe(cellTime);
            expect(component.calendarDays().find(d => d !== null)?.getTime()).toBe(cellTime);
            expect((component.selected() as Date).getHours()).toBe(8);
        });
    });

    describe('updateTime without prior selection', () => {
        it('applies time onto the viewed date when nothing is selected', () => {
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.detectChanges();
            const input = fixture.debugElement.query(By.css('input[type="time"]')).nativeElement as HTMLInputElement;
            input.value = '08:45';
            input.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            const val = component.selected() as Date;
            expect(val.getHours()).toBe(8);
            expect(val.getMinutes()).toBe(45);
        });

        it('ignores an empty time value', () => {
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.detectChanges();
            const input = fixture.debugElement.query(By.css('input[type="time"]')).nativeElement as HTMLInputElement;
            input.value = '';
            input.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(component.selected()).toBeNull();
        });
    });

    describe('time-range date selection applies times', () => {
        beforeEach(() => {
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.componentRef.setInput('selectedTimeRange', { start: '08:00', end: '16:00' });
        });

        it('applies start time on a multi-mode pick', () => {
            fixture.componentRef.setInput('mode', 'multi');
            fixture.componentRef.setInput('selected', []);
            fixture.detectChanges();
            component.selectDay(new Date(2023, 0, 12));
            fixture.detectChanges();
            const arr = component.selected() as Date[];
            expect(arr[0].getHours()).toBe(8);
        });

        it('applies start/end times across a reversed range pick', () => {
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', { start: new Date(2023, 0, 15), end: null });
            fixture.detectChanges();
            component.selectDay(new Date(2023, 0, 10));
            fixture.detectChanges();
            const range = component.selected() as DateRange;
            expect(range.start?.getDate()).toBe(10);
            expect(range.start?.getHours()).toBe(8);
            expect(range.end?.getDate()).toBe(15);
            expect(range.end?.getHours()).toBe(16);
        });
    });

    describe('updateEndTime in range mode', () => {
        it('updates the end date time of the range', () => {
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.componentRef.setInput('selected', {
                start: new Date(2023, 0, 10, 9, 0),
                end: new Date(2023, 0, 15, 17, 0),
            });
            fixture.detectChanges();
            const endInput = fixture.debugElement.query(By.css('input#end-time')).nativeElement as HTMLInputElement;
            endInput.value = '18:45';
            endInput.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            const range = component.selected() as DateRange;
            expect(range.end?.getHours()).toBe(18);
            expect(range.end?.getMinutes()).toBe(45);
        });

        it('records the end time without touching the single-mode date, which carries the start time', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.componentRef.setInput('selected', new Date(2023, 0, 10, 9, 0));
            fixture.detectChanges();

            const endInput = fixture.debugElement.query(By.css('input#end-time')).nativeElement as HTMLInputElement;
            endInput.value = '18:45';
            endInput.dispatchEvent(new Event('change'));
            fixture.detectChanges();

            expect(component.selectedTimeRange().end).toBe('18:45');
            expect(component.endTimeString()).toBe('18:45');
            const selected = component.selected() as Date;
            expect(selected.getHours()).toBe(9);
            expect(selected.getMinutes()).toBe(0);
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
        it('should emit time change', () => {
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('selected', new Date(2023, 0, 1, 10, 0));
            fixture.detectChanges();

            const timeInput = fixture.debugElement.query(By.css('input[type="time"]'));
            const inputEl = timeInput.nativeElement as HTMLInputElement;

            expect(inputEl.value).toBe('10:00');

            const spy = vi.spyOn(component.selected, 'set');

            inputEl.value = '12:30';
            inputEl.dispatchEvent(new Event('change'));
            fixture.detectChanges();

            expect(spy).toHaveBeenCalled();
            const val = spy.mock.calls[0][0] as Date;
            expect(val.getHours()).toBe(12);
            expect(val.getMinutes()).toBe(30);
        });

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
        const timeEvent = (value: string): Event =>
            ({ target: { value } } as unknown as Event);

        it('isSelected parses non-ISO strings, drops unparseable ones, and only matches start and end in range mode', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', '2023/03/04');
            fixture.detectChanges();
            expect(component.isSelected(new Date(2023, 2, 4))).toBe(true);
            expect(component.isSelected(new Date(2023, 2, 5))).toBe(false);

            fixture.componentRef.setInput('selected', 'not-a-real-date');
            fixture.detectChanges();
            expect(component.isSelected(new Date(2023, 2, 4))).toBe(false);
            expect(component.selectedTimeString()).toBe('');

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

            fixture.componentRef.setInput('mode', 'unknown' as unknown as 'single');
            fixture.componentRef.setInput('selected', new Date(2023, 0, 10));
            fixture.detectChanges();
            expect(component.isSelected(new Date(2023, 0, 10))).toBe(false);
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

        it('a range pick applies the start time when opening a fresh range and the end time on a forward end selection', () => {
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.componentRef.setInput('selectedTimeRange', { start: '08:15', end: '16:45' });
            fixture.componentRef.setInput('selected', { start: null, end: null });
            fixture.detectChanges();
            component.selectDay(new Date(2023, 0, 12));
            fixture.detectChanges();
            const fresh = component.selected() as DateRange;
            expect(fresh.start?.getDate()).toBe(12);
            expect(fresh.start?.getHours()).toBe(8);
            expect(fresh.start?.getMinutes()).toBe(15);
            expect(fresh.end).toBeNull();

            fixture.componentRef.setInput('selected', { start: new Date(2023, 0, 10), end: null });
            fixture.detectChanges();
            component.selectDay(new Date(2023, 0, 20));
            fixture.detectChanges();
            const range = component.selected() as DateRange;
            expect(range.start?.getDate()).toBe(10);
            expect(range.end?.getDate()).toBe(20);
            expect(range.end?.getHours()).toBe(16);
            expect(range.end?.getMinutes()).toBe(45);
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

        it('applyTimeStringToDate is a no-op when the time string is empty', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('showTimeSelect', true);
            fixture.componentRef.setInput('timeMode', 'range');
            fixture.componentRef.setInput('selectedTimeRange', { start: '', end: '' });
            fixture.detectChanges();
            component.selectDay(new Date(2023, 0, 12, 5, 6));
            fixture.detectChanges();
            const val = component.selected() as Date;
            expect(val.getDate()).toBe(12);
            expect(val.getHours()).toBe(5);
            expect(val.getMinutes()).toBe(6);
        });

        it('updateTime falls back to the viewed date when the selection is unparseable', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', 'garbage-value');
            fixture.detectChanges();
            component.updateTime(timeEvent('07:22'));
            fixture.detectChanges();
            const val = component.selected() as Date;
            expect(val.getHours()).toBe(7);
            expect(val.getMinutes()).toBe(22);
        });

        it('updateStartTime and updateEndTime ignore an empty value', () => {
            component.selectedTimeRange.set({ start: '08:00', end: '16:00' });
            component.updateStartTime(timeEvent(''));
            component.updateEndTime(timeEvent(''));
            expect(component.selectedTimeRange()).toEqual({ start: '08:00', end: '16:00' });
        });

        it('updateStartTime in single mode applies onto the parsed selected date, or the viewed date without a selection', () => {
            fixture.componentRef.setInput('mode', 'single');
            fixture.componentRef.setInput('selected', new Date(2023, 0, 5, 9, 0));
            fixture.detectChanges();
            component.updateStartTime(timeEvent('10:30'));
            fixture.detectChanges();
            const val = component.selected() as Date;
            expect(val.getDate()).toBe(5);
            expect(val.getHours()).toBe(10);
            expect(val.getMinutes()).toBe(30);

            fixture.componentRef.setInput('selected', null);
            fixture.detectChanges();
            component.updateStartTime(timeEvent('11:15'));
            fixture.detectChanges();
            const viewed = component.selected() as Date;
            expect(viewed.getHours()).toBe(11);
            expect(viewed.getMinutes()).toBe(15);
        });

        it('updateStartTime and updateEndTime in range mode without a date only record the time string', () => {
            fixture.componentRef.setInput('mode', 'range');
            fixture.componentRef.setInput('selected', null);
            fixture.detectChanges();
            component.updateStartTime(timeEvent('09:45'));
            component.updateEndTime(timeEvent('19:05'));
            fixture.detectChanges();
            expect(component.selectedTimeRange().start).toBe('09:45');
            expect(component.selectedTimeRange().end).toBe('19:05');
            expect(component.selected()).toBeNull();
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

        it('should bind start/end times to DateRange in range date mode', () => {
            fixture.componentRef.setInput('mode', 'range');
            const startDate = new Date(2023, 0, 10, 9, 0);
            const endDate = new Date(2023, 0, 15, 17, 0);
            fixture.componentRef.setInput('selected', { start: startDate, end: endDate });
            fixture.detectChanges();

            const startInput = fixture.debugElement.query(By.css('input#start-time'));
            const endInput = fixture.debugElement.query(By.css('input#end-time'));

            expect((startInput.nativeElement as HTMLInputElement).value).toBe('09:00');
            expect((endInput.nativeElement as HTMLInputElement).value).toBe('17:00');
        });

        it('should update DateRange start date time when start time changes in range mode', () => {
            fixture.componentRef.setInput('mode', 'range');
            const startDate = new Date(2023, 0, 10, 9, 0);
            const endDate = new Date(2023, 0, 15, 17, 0);
            fixture.componentRef.setInput('selected', { start: startDate, end: endDate });
            fixture.detectChanges();

            const spy = vi.spyOn(component.selected, 'set');

            const startInput = fixture.debugElement.query(By.css('input#start-time'));
            const inputEl = startInput.nativeElement as HTMLInputElement;
            inputEl.value = '10:30';
            inputEl.dispatchEvent(new Event('change'));
            fixture.detectChanges();

            expect(spy).toHaveBeenCalled();
            const val = spy.mock.calls[0][0] as DateRange;
            expect(val.start?.getHours()).toBe(10);
            expect(val.start?.getMinutes()).toBe(30);
            expect(val.end?.getHours()).toBe(17);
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

describe('CalendarComponent — the single time field over several dates', () => {
    function render(mode: 'range' | 'multi', selected: unknown) {
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('mode', mode);
        fixture.componentRef.setInput('showTimeSelect', true);
        fixture.componentRef.setInput('selected', selected);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const type = (value: string): void => {
            const field = host.querySelector<HTMLInputElement>('input#time')!;
            field.value = value;
            field.dispatchEvent(new Event('change'));
            fixture.detectChanges();
        };
        const pick = (day: number): void => {
            dayButton(host, day).click();
            fixture.detectChanges();
        };
        const range = () => {
            const { start, end } = fixture.componentInstance.selected() as DateRange;
            return [clock(start), clock(end)];
        };
        const dates = () => (fixture.componentInstance.selected() as Date[]).map(clock);
        const field = () => host.querySelector<HTMLInputElement>('input#time')!.value;
        return { fixture, type, pick, range, dates, field };
    }

    it('stamps every selected date and keeps the shape of the selection', () => {
        const range = render('range', { start: new Date(2023, 0, 10), end: new Date(2023, 0, 15) });
        range.type('14:30');
        expect(range.range()).toEqual(['10 14:30', '15 14:30']);

        const halfOpen = render('range', { start: new Date(2023, 0, 10), end: null });
        halfOpen.type('14:30');
        expect(halfOpen.range()).toEqual(['10 14:30', null]);

        const multi = render('multi', [new Date(2023, 0, 3), new Date(2023, 0, 8)]);
        multi.type('08:05');
        expect(multi.dates()).toEqual(['3 8:5', '8 8:5']);
        expect(multi.field()).toBe('08:05');
    });

    it('gives the field time to days picked afterwards, also when it was typed before any day', () => {
        const range = render('range', null);
        range.type('09:15');
        expect(range.fixture.componentInstance.selected()).toBeNull();

        const today = new Date().getDate();
        const [first, second] = today === 1 ? [2, 3] : [1, 2];
        range.pick(first);
        range.pick(second);
        expect(range.range()).toEqual([`${first} 9:15`, `${second} 9:15`]);
        // Not setInput: it skips a value equal to the last one set that way.
        range.fixture.componentInstance.selected.set(null);
        range.fixture.detectChanges();
        expect(range.field()).toBe('');

        // A selection set from outside spends it too: clearing that must not bring it back.
        const preset = render('multi', []);
        preset.type('14:00');
        preset.fixture.componentInstance.selected.set([new Date(2023, 0, 3)]);
        preset.fixture.detectChanges();
        preset.fixture.componentInstance.selected.set([]);
        preset.fixture.detectChanges();
        expect(preset.field()).toBe('');

        const multi = render('multi', [new Date(2023, 0, 3, 7, 45)]);
        multi.pick(9);
        expect(multi.dates()).toEqual(['3 7:45', '9 7:45']);
    });

    it("closes a one-day range when the start's own day is picked again, whatever its time", () => {
        const fixture = TestBed.createComponent(CalendarComponent);
        fixture.componentRef.setInput('mode', 'range');
        fixture.componentRef.setInput('selected', { start: new Date(2023, 2, 9, 14, 30), end: null });
        fixture.detectChanges();

        dayButton(fixture.nativeElement, 9).click();
        fixture.detectChanges();

        const { start, end } = fixture.componentInstance.selected() as DateRange;
        expect([clock(start), clock(end)]).toEqual(['9 14:30', '9 14:30']);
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

        // A form may store the ends the other way round.
        fixture.componentRef.setInput('selected', { start: new Date(2024, 2, 12), end: new Date(2024, 2, 10) });
        fixture.detectChanges();
        expect([read(10)[2], read(11)[2], read(12)[2]]).toEqual(['Range start', 'In selected range', 'Range end']);
        expect(fixture.componentInstance.isRangeStart(new Date(2024, 2, 10))).toBe(true);
        expect(fixture.componentInstance.isRangeEnd(new Date(2024, 2, 12))).toBe(true);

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
