import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { HeatmapComponent } from './heatmap.component';

describe('HeatmapComponent layout', () => {
    let host: HTMLElement | undefined;
    afterEach(() => host?.remove());

    it('keeps the row and column labels inside the drawing on a right-to-left page', () => {
        const fixture = TestBed.createComponent(HeatmapComponent);
        fixture.componentRef.setInput('data', [
            { row: 'Mon', col: 'AM', value: 1 },
            { row: 'Tue', col: 'PM', value: 3 },
        ]);
        host = fixture.nativeElement as HTMLElement;
        host.dir = 'rtl';
        document.body.appendChild(host);
        fixture.detectChanges();

        const left = host.querySelector('svg')!.getBoundingClientRect().left;
        const labels = [...host.querySelectorAll('svg text')].map((label) => label.getBoundingClientRect());

        expect(labels).toHaveLength(4);
        expect(labels.every((label) => label.width > 0 && label.left >= left - 1)).toBe(true);
    });
});
