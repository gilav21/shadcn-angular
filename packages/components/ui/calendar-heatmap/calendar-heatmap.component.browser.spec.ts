import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { CalendarHeatmapComponent } from './calendar-heatmap.component';

describe('CalendarHeatmapComponent layout', () => {
    let host: HTMLElement | undefined;
    afterEach(() => host?.remove());

    it('keeps the weekday labels inside the drawing on a right-to-left page', () => {
        const fixture = TestBed.createComponent(CalendarHeatmapComponent);
        fixture.componentRef.setInput('data', [{ date: '2026-01-01', value: 2 }]);
        fixture.componentRef.setInput('locale', 'he');
        host = fixture.nativeElement as HTMLElement;
        host.dir = 'rtl';
        document.body.appendChild(host);
        fixture.detectChanges();

        const left = host.querySelector('svg')!.getBoundingClientRect().left;
        const labels = [...host.querySelectorAll('svg text')].map((label) => label.getBoundingClientRect());

        expect(labels).toHaveLength(3);
        expect(labels.every((label) => label.width > 0 && label.left >= left - 1)).toBe(true);
    });
});
