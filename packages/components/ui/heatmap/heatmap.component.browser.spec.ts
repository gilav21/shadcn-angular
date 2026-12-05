import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { HeatmapComponent } from './heatmap.component';

/** Whether the last character is drawn left of the first: read from the glyphs, not the string. */
const endsOnTheLeft = (label: SVGTextElement): boolean =>
    label.getExtentOfChar(label.textContent!.length - 1).x < label.getExtentOfChar(0).x;

describe('HeatmapComponent layout', () => {
    let host: HTMLElement | undefined;
    afterEach(() => host?.remove());

    it('keeps each label inside the drawing, in its own reading order, on a right-to-left page', () => {
        const fixture = TestBed.createComponent(HeatmapComponent);
        fixture.componentRef.setInput('data', [
            { row: 'Mon:', col: 'בוקר:', value: 1 },
            { row: 'שני:', col: 'PM:', value: 3 },
        ]);
        host = fixture.nativeElement as HTMLElement;
        host.dir = 'rtl';
        document.body.appendChild(host);
        fixture.detectChanges();

        const left = host.querySelector('svg')!.getBoundingClientRect().left;
        const texts = [...host.querySelectorAll<SVGTextElement>('svg text')];
        const labels = texts.map((label) => label.getBoundingClientRect());

        expect(labels).toHaveLength(4);
        expect(labels.every((label) => label.width > 0 && label.left >= left - 1)).toBe(true);
        expect(texts.map((label) => [label.textContent, endsOnTheLeft(label)])).toEqual(
            [['בוקר:', true], ['PM:', false], ['Mon:', false], ['שני:', true]],
        );
    });
});
