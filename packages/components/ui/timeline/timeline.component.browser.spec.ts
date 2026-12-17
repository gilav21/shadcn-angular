import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import {
    TimelineComponent,
    TimelineConnectorComponent,
    TimelineContentComponent,
    TimelineHeaderComponent,
    TimelineItemComponent,
} from './index';

@Component({
    template: `
        <ui-timeline>
            <ui-timeline-item title="One" />
            <ui-timeline-item title="Two" />
            <ui-timeline-item title="Three" />
        </ui-timeline>
        <ui-timeline>
            <ui-timeline-item title="Only" />
        </ui-timeline>
        <ui-timeline>
            <ui-timeline-item title="First" />
            <ui-timeline-item title="Last" />
            <button type="button">Load more</button>
        </ui-timeline>
    `,
    imports: [TimelineComponent, TimelineItemComponent],
})
class Host {}

@Component({
    template: `
        <ui-timeline>
            <div><ui-timeline-item title="One" /></div>
            <div><ui-timeline-item title="Two" /></div>
        </ui-timeline>
        <ui-timeline>
            @for (step of ['One', 'Two']; track step) {
                <ui-timeline-item>
                    <ui-timeline-header><ui-timeline-connector /></ui-timeline-header>
                </ui-timeline-item>
            }
        </ui-timeline>
        <ui-timeline>
            <ui-timeline-item>
                <ui-timeline-content>
                    <ui-timeline data-nested>
                        <ui-timeline-item title="Nested one" />
                        <ui-timeline-item title="Nested two" />
                    </ui-timeline>
                </ui-timeline-content>
                <ui-timeline-connector />
            </ui-timeline-item>
        </ui-timeline>
    `,
    imports: [
        TimelineComponent,
        TimelineItemComponent,
        TimelineHeaderComponent,
        TimelineContentComponent,
        TimelineConnectorComponent,
    ],
})
class ConnectorHost {}

@Component({
    template: `
        <ui-timeline orientation="horizontal" style="width: 600px">
            <ui-timeline-item title="One" />
            <ui-timeline-item title="Two" />
        </ui-timeline>
    `,
    imports: [TimelineComponent, TimelineItemComponent],
})
class HorizontalHost {}

describe('Timeline spacing (browser)', () => {
    it('pads every item except the last item, so events are separated by 2rem even with a trailing non-item sibling', () => {
        const fixture = TestBed.createComponent(Host);
        fixture.detectChanges();
        const timelines = (fixture.nativeElement as HTMLElement).querySelectorAll('ui-timeline');
        const paddings = Array.from(timelines, t =>
            Array.from(t.querySelectorAll<HTMLElement>('[data-slot="timeline-item"]'), r => getComputedStyle(r).paddingBottom));
        expect(paddings).toEqual([['32px', '32px', '0px'], ['0px'], ['32px', '0px']]);
    });

    it('draws the line between events only, however the items are wrapped', () => {
        const fixture = TestBed.createComponent(ConnectorHost);
        fixture.detectChanges();
        const lines = (fixture.nativeElement as HTMLElement).querySelectorAll('ui-timeline:not([data-nested])');
        const drawn = Array.from(lines, t =>
            Array.from(t.querySelectorAll<HTMLElement>('[data-slot="timeline-connector"]'), c => getComputedStyle(c).display));
        // A wrapper per item, projected parts, then an outer timeline whose last item nests another.
        expect(drawn).toEqual([['block', 'none'], ['block', 'none'], ['block', 'none', 'none']]);
    });

    it('lays a horizontal timeline out side by side, with each line running to the next dot', () => {
        const fixture = TestBed.createComponent(HorizontalHost);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const rects = (slot: string) =>
            Array.from(root.querySelectorAll(`[data-slot="timeline-${slot}"]`), e => e.getBoundingClientRect());
        const [first, second] = rects('item');
        const [dot, nextDot] = rects('dot');
        const [line] = rects('connector');
        const orientations = Array.from(root.querySelectorAll<HTMLElement>('[data-slot="timeline-item"]'), e => e.dataset['orientation']);

        expect(orientations).toEqual(['horizontal', 'horizontal']);
        expect(second.top).toBe(first.top);
        expect(second.left).toBeGreaterThanOrEqual(first.right);
        // Equal text columns: only the first carries the gap to its neighbour.
        expect(second.width).toBeCloseTo(first.width - 16, 0);
        expect(line.left).toBeCloseTo(dot.right, 0);
        expect(line.right).toBeCloseTo(nextDot.left, 0);
        expect((line.top + line.bottom) / 2).toBeCloseTo((dot.top + dot.bottom) / 2, 0);
        expect(getComputedStyle(root.querySelector('[data-slot="timeline-item"]')!).paddingRight).toBe('16px');
        expect(root.querySelectorAll('[role="list"] [role="listitem"]')).toHaveLength(2);
    });
});
