import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { CalendarHeatmapComponent } from './calendar-heatmap.component';
import { CalendarDay } from '../../lib/chart.types';

describe('CalendarHeatmapComponent', () => {
    let component: CalendarHeatmapComponent;
    let fixture: ComponentFixture<CalendarHeatmapComponent>;

    const data: CalendarDay[] = [
        { date: '2026-01-01', value: 2 }, // Thursday
        { date: '2026-01-02', value: 5 },
        { date: '2026-01-05', value: 9 }, // next week (Monday)
        { date: '2026-01-08', value: 1 },
    ];

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [CalendarHeatmapComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(CalendarHeatmapComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', data);
        fixture.detectChanges();
    });

    it('renders one cell per day', () => {
        expect(fixture.nativeElement.querySelectorAll('rect[data-slot="calendar-day"]')).toHaveLength(4);
    });

    it('derives the value domain from the data', () => {
        expect(component.valueDomain()).toEqual([1, 9]);
    });

    it('places days in different weeks in different columns', () => {
        const cells = component.cells();
        const jan1 = cells.find(c => c.day.date === '2026-01-01')!;
        const jan5 = cells.find(c => c.day.date === '2026-01-05')!;
        expect(jan5.x).toBeGreaterThan(jan1.x);
    });

    it('places the same week on the same column', () => {
        const cells = component.cells();
        const jan1 = cells.find(c => c.day.date === '2026-01-01')!;
        const jan2 = cells.find(c => c.day.date === '2026-01-02')!;
        expect(jan2.x).toBe(jan1.x);
        expect(jan2.y).toBeGreaterThan(jan1.y); // Friday below Thursday
    });

    it('maps the maximum value to the end color', () => {
        fixture.componentRef.setInput('fromColor', 'hsl(120, 60%, 92%)');
        fixture.componentRef.setInput('toColor', 'hsl(120, 60%, 30%)');
        fixture.detectChanges();
        expect(component.colorFor(9)).toBe('hsl(120, 60%, 30%)');
    });

    it('builds a tooltip with the date and value', () => {
        component.setHover({ date: '2026-01-05', value: 9 });
        expect(component.hoverTitle()).toContain('2026-01-05');
        expect(component.tooltipRows()[0].value).toContain('9');
    });

    it('falls back to safe defaults when the data set is empty', () => {
        fixture.componentRef.setInput('data', []);
        fixture.detectChanges();
        expect(component.valueDomain()).toEqual([0, 1]);
        expect(component.weekCount()).toBe(0);
        expect(component.usedWidth()).toBe(26);
        expect(component.cells()).toEqual([]);
    });

    it('prefixes the accessible label with the title when provided', () => {
        fixture.componentRef.setInput('title', 'Commits');
        fixture.detectChanges();
        expect(component.ariaLabel()).toBe('Commits. Calendar heatmap with 4 days.');
    });

    it('omits the title prefix from the accessible label by default', () => {
        const group = fixture.nativeElement.querySelector('[role="group"]');
        expect(group.getAttribute('aria-label')).toBe('Calendar heatmap with 4 days.');
    });

    it('sets the hover state and tooltip position on cell enter', () => {
        const rect = fixture.nativeElement.querySelector('rect[data-slot="calendar-day"]');
        rect.dispatchEvent(new MouseEvent('mouseenter'));
        fixture.detectChanges();
        const placed = component.cells()[0];
        expect(component.hovered()).toBe(placed.day);
        expect(component.tooltipPos()).toEqual({
            x: placed.x + placed.size,
            y: Math.max(8, placed.y - 8),
        });
    });

    it('clears the hover state on cell leave', () => {
        const rect = fixture.nativeElement.querySelector('rect[data-slot="calendar-day"]');
        rect.dispatchEvent(new MouseEvent('mouseenter'));
        fixture.detectChanges();
        expect(component.hovered()).not.toBeNull();
        rect.dispatchEvent(new MouseEvent('mouseleave'));
        fixture.detectChanges();
        expect(component.hovered()).toBeNull();
    });

    it('emits the day that is clicked or activated from the keyboard', () => {
        const emitted: CalendarDay[] = [];
        component.dayClick.subscribe(day => emitted.push(day));
        const marks = fixture.nativeElement.querySelectorAll('rect[data-slot="calendar-day"]');
        const [first, second, third] = component.cells();

        marks[0].dispatchEvent(new MouseEvent('click'));
        marks[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        const space = new KeyboardEvent('keydown', { key: ' ', cancelable: true });
        marks[2].dispatchEvent(space);

        expect(emitted).toEqual([first.day, second.day, third.day]);
        expect(space.defaultPrevented).toBe(true);
    });

    it('emits the hovered day through the dayHover output', () => {
        const emitted: (CalendarDay | null)[] = [];
        component.dayHover.subscribe(d => emitted.push(d));
        const placed = component.cells()[0];
        component.onCellEnter(placed);
        component.onLeave();
        expect(emitted).toEqual([placed.day, null]);
    });
});
