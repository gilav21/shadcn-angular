import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { GaugeChartComponent } from './gauge-chart.component';

describe('GaugeChartComponent', () => {
    let component: GaugeChartComponent;
    let fixture: ComponentFixture<GaugeChartComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [GaugeChartComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(GaugeChartComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('value', 70);
        fixture.detectChanges();
    });

    it('renders with an accessible label that includes the value', () => {
        const c = fixture.nativeElement.querySelector('[role="img"]');
        expect(c).toBeTruthy();
        expect(c.getAttribute('aria-label')).toContain('70');
    });

    it('names the label in the accessible label when one is given', () => {
        fixture.componentRef.setInput('label', 'CPU');
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('[role="img"]').getAttribute('aria-label')).toContain('CPU: 70');
    });

    it('computes the fill ratio from value within min/max', () => {
        expect(component.ratio()).toBeCloseTo(0.7, 5);
    });

    it('clamps the ratio to the 0..1 range', () => {
        fixture.componentRef.setInput('value', 250);
        fixture.detectChanges();
        expect(component.ratio()).toBe(1);
        fixture.componentRef.setInput('value', -50);
        fixture.detectChanges();
        expect(component.ratio()).toBe(0);
    });

    it('respects an explicit min and max', () => {
        fixture.componentRef.setInput('min', 0);
        fixture.componentRef.setInput('max', 200);
        fixture.componentRef.setInput('value', 50);
        fixture.detectChanges();
        expect(component.ratio()).toBeCloseTo(0.25, 5);
    });

    it('renders a track arc and a value arc', () => {
        const root = fixture.nativeElement as HTMLElement;
        const track = root.querySelector('path[data-slot="gauge-track"]')!;
        const value = root.querySelector('path[data-slot="gauge-value"]')!;
        expect(value.getAttribute('fill')).toBe(component.activeColor());
        expect(value.getAttribute('d')).toMatch(/^M/);
        expect(value.getAttribute('d')).not.toBe(track.getAttribute('d'));

        // At the minimum there is nothing to fill: the value arc goes, the track stays.
        fixture.componentRef.setInput('value', 0);
        fixture.detectChanges();
        expect(root.querySelector('path[data-slot="gauge-value"]')).toBeNull();
        expect(root.querySelector('path[data-slot="gauge-track"]')?.getAttribute('d')).toBe(track.getAttribute('d'));
    });

    it('selects the active threshold color for the value', () => {
        fixture.componentRef.setInput('thresholds', [
            { value: 0, color: 'green' },
            { value: 60, color: 'orange' },
            { value: 90, color: 'red' },
        ]);
        fixture.componentRef.setInput('value', 70);
        fixture.detectChanges();
        expect(component.activeColor()).toBe('orange');
    });

    it('shows the formatted value with its unit', () => {
        fixture.componentRef.setInput('unit', '%');
        fixture.detectChanges();
        expect(component.displayValue()).toContain('70');
        expect(component.displayValue()).toContain('%');
    });
});

describe('GaugeChart - a value that is not there', () => {
    it('draws an empty arc and reads a dash, while a numeric string still renders', () => {
        const fixture = TestBed.createComponent(GaugeChartComponent);
        fixture.componentRef.setInput('unit', '%');
        const root: HTMLElement = fixture.nativeElement;
        for (const missing of [undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
            fixture.componentRef.setInput('value', missing);
            fixture.detectChanges();
            expect(root.querySelector('[data-slot="gauge-value"]')).toBeNull();
            expect(root.querySelector('text')!.textContent).toBe('—');
            expect(root.querySelector('[role="img"]')!.getAttribute('aria-label')).not.toContain('NaN');
        }

        fixture.componentRef.setInput('value', '75');
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="gauge-value"]')).not.toBeNull();
        expect(root.querySelector('text')!.textContent).toBe('75%');
    });
});
