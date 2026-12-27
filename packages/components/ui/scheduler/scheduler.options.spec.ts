import { describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { shiftAdapter } from '../../lib/scheduler/__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_ZONE } from '../../lib/scheduler/__fixtures__/hospital-roster';
import type { Shift } from '../../lib/scheduler/__fixtures__/hospital-roster';
import { SchedulerComponent } from './scheduler.component';
import type { SchedulerCalendar, SchedulerFilter, SchedulerSlotClick, SchedulerTimeSlot, SchedulerView } from './scheduler.types';

const PERIODS: SchedulerTimeSlot[] = [
    { label: 'Period 1', start: '08:00', end: '08:45' },
    { label: 'Period 2', start: '09:00', end: '09:45' },
    { label: 'Period 3', start: '10:30', end: '12:00' },
];

const SITTINGS: SchedulerTimeSlot[] = [
    { label: 'First sitting', start: '12:00', end: '12:30' },
    { label: 'Second sitting', start: '12:30', end: '13:00' },
];

const WARDS: SchedulerCalendar[] = [
    { id: 'ward-a', name: 'Ward A', color: 'rgb(200, 0, 0)' },
    { id: 'ward-b', name: 'Ward B', color: 'rgb(0, 128, 0)' },
];

@Component({
    imports: [SchedulerComponent],
    template: `
        <div style="width: 1200px">
            <ui-scheduler [items]="items()" [adapter]="adapter" [(view)]="view" [(date)]="date" [timeZone]="zone" locale="en-GB" [sidePanel]="true"
                          [filter]="filter()" [colorBy]="colorBy()" [sideList]="sideList()" [calendars]="calendars()" [timeSlots]="timeSlots()"
                          [itemClass]="itemClass" [slotClass]="slotClass" [hourHeight]="hourHeight()" style="height: 700px" (slotClick)="slots.push($event)" />
        </div>
    `,
})
class Host {
    readonly items = signal(ROSTER_SHIFTS);
    readonly adapter = shiftAdapter;
    readonly zone = ROSTER_ZONE;
    readonly view = signal<SchedulerView>('day');
    readonly date = signal<Date | string>('2026-03-18');
    readonly filter = signal<SchedulerFilter>({});
    readonly colorBy = signal<string | undefined>(undefined);
    readonly sideList = signal('calendar');
    readonly calendars = signal<readonly SchedulerCalendar[]>([]);
    readonly timeSlots = signal<readonly SchedulerTimeSlot[]>([]);
    readonly hourHeight = signal<number | undefined>(undefined);
    readonly slots: SchedulerSlotClick[] = [];
    readonly itemClass = (occurrence: { item: Shift }): string => (occurrence.item.role === 'doctor' ? 'doctor-shift' : '');
    readonly slotClass = (slot: { start: Date }): string => (slot.start.toISOString() === '2026-03-18T11:00:00.000Z' ? 'lunch-slot' : '');
}

/** Lets the scroll events of a layout change arrive: one arriving after a click closes what it opened. */
const quiet = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 100));

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
    await fixture.whenStable();
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    await fixture.whenStable();
};

async function render(arrange: (host: Host) => void = () => undefined): Promise<{ fixture: ComponentFixture<Host>; host: Host; root: HTMLElement }> {
    const fixture = TestBed.createComponent(Host);
    arrange(fixture.componentInstance);
    await settle(fixture);
    return { fixture, host: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
}

const all = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
const one = (root: ParentNode, selector: string): HTMLElement => root.querySelector<HTMLElement>(selector)!;
const shown = (root: ParentNode): string[] => all(root, '[data-slot="scheduler-view"] [data-event-id]').map(each => each.dataset['eventId']!);
const block = (root: ParentNode, id: string): HTMLElement => one(root, `[data-slot="scheduler-view"] [data-event-id="${id}"]`);

describe('SchedulerComponent filters, colours, classes and time slots', () => {
    it('shows only the keys asked for', async () => {
        const { fixture, host, root } = await render();
        const everyone = shown(root).length;
        host.filter.set({ worker: ['w12'] });
        await settle(fixture);
        expect(everyone).toBeGreaterThan(2);
        expect(shown(root).sort((a, b) => a.localeCompare(b))).toEqual(['w12-18-split-b', 'w12-18-split-c']);
    });

    it('colours by a dimension and switches its keys on and off in the side list', async () => {
        const { fixture, root } = await render(host => {
            host.colorBy.set('ward');
            host.sideList.set('ward');
            host.calendars.set(WARDS);
        });
        const stripe = (id: string): string => getComputedStyle(block(root, id)).borderInlineStartColor;
        expect(stripe('w02-18-early')).toBe('rgb(200, 0, 0)');
        expect(stripe('w05-18-early')).toBe('rgb(0, 128, 0)');

        one(root, '[data-calendar-id="ward-a"] input').click();
        await settle(fixture);
        expect(shown(root)).not.toContain('w02-18-early');
        expect(shown(root)).toContain('w05-18-early');
    });

    it('lists the keys of the dimension when no names are given, and remembers which are off as items change', async () => {
        const { fixture, host, root } = await render(each => each.sideList.set('ward'));
        expect(all(root, '[data-calendar-id]').map(each => each.dataset['calendarId'])).toEqual(['ward-a', 'ward-b', 'ward-c']);
        one(root, '[data-calendar-id="ward-a"] input').click();
        await settle(fixture);
        host.items.set([...ROSTER_SHIFTS]);
        await settle(fixture);
        expect(shown(root)).not.toContain('w02-18-early');
    });

    it('colours items with the swatches of the listed dimension', async () => {
        const { root } = await render(host => {
            host.sideList.set('ward');
            host.calendars.set(WARDS);
        });
        expect(getComputedStyle(block(root, 'w02-18-early')).borderInlineStartColor).toBe('rgb(200, 0, 0)');
    });

    it('adds the classes of the item and slot functions', async () => {
        const { root } = await render();
        expect(block(root, 'w12-18-split-c').classList).toContain('doctor-shift');
        expect(block(root, 'w02-18-early').classList).not.toContain('doctor-shift');
        const lunch = one(root, '.lunch-slot').getBoundingClientRect();
        const column = one(root, '[data-slot="scheduler-column"]').getBoundingClientRect();
        // 12:00 Berlin, half an hour long.
        expect((lunch.top - column.top) / column.height).toBeCloseTo(0.5, 2);
        expect(lunch.height / column.height).toBeCloseTo(0.5 / 24, 2);
    });

    it('replaces the hour rows with named periods, gaps between them', async () => {
        const { fixture, host, root } = await render(each => each.timeSlots.set(PERIODS));
        const labels = all(root, '[data-slot="scheduler-hour-label"]').map(each => each.textContent!.replace(/\s+/g, ' ').trim());
        expect(labels).toEqual(['Period 18:00', 'Period 29:00', 'Period 310:30']);
        // Name and time are both drawn inside the narrow gutter, not pushed off its edge.
        const gutter = one(root, '[data-slot="scheduler-body"] [data-slot="scheduler-gutter"]').getBoundingClientRect();
        for (const part of all(root, '[data-slot="scheduler-hour-label"] span')) {
            const drawn = part.getBoundingClientRect();
            expect(drawn.width).toBeGreaterThan(0);
            expect(drawn.left).toBeGreaterThanOrEqual(gutter.left - 0.5);
            expect(drawn.right).toBeLessThanOrEqual(gutter.right + 0.5);
        }
        const column = one(root, '[data-slot="scheduler-column"]');
        const box = column.getBoundingClientRect();
        const click = async (hour: number): Promise<void> => {
            column.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: box.left + 2, clientY: box.top + (box.height * (hour - 8)) / 4 }));
            await settle(fixture);
        };
        // Four hours from 08:00 to 12:00; 10:00 is in the break before P3.
        await click(10);
        expect(host.slots).toEqual([]);
        await click(11);
        expect(host.slots.map(each => [each.start.toISOString(), each.end.toISOString()])).toEqual([['2026-03-18T09:30:00.000Z', '2026-03-18T11:00:00.000Z']]);
        expect(all(column, '[data-slot="scheduler-break"]')).toHaveLength(2);

        // Half-hour sittings back to back: each label ends before the next begins, and a cut name can still be read.
        host.timeSlots.set(SITTINGS);
        await settle(fixture);
        const [first, second] = all(root, '[data-slot="scheduler-hour-label"]').map(each => each.getBoundingClientRect());
        expect(first.bottom).toBeLessThanOrEqual(second.top + 0.5);
        expect(all(root, '[data-slot="scheduler-period"]').map(each => each.title)).toEqual(['First sitting, 12:00 – 12:30', 'Second sitting, 12:30 – 13:00']);
    });

    it('keeps each period label inside its period, and a tap shows the whole of it', async () => {
        const { fixture, root } = await render(each => {
            each.timeSlots.set(SITTINGS);
            each.hourHeight.set(30);
        });
        // Half an hour is 15px here: no room for two lines, so the time alone is drawn.
        const [first, second] = all(root, '[data-slot="scheduler-period"]');
        expect(first.getBoundingClientRect().height).toBeCloseTo(15, 0);
        expect(first.getBoundingClientRect().bottom).toBeLessThanOrEqual(second.getBoundingClientRect().top + 0.5);
        expect(one(first, '[data-slot="scheduler-period-name"]').getBoundingClientRect().height).toBe(0);
        expect(first.innerText.trim()).toBe('12:00');

        expect(first.getAttribute('aria-label')).toBe('First sitting, 12:00 – 12:30');
        expect(first.closest('[aria-hidden="true"]')).toBeNull();
        first.click();
        await settle(fixture);
        const details = all(root, '[data-slot="scheduler-period-details"] p').map(each => each.textContent!.trim());
        expect(details).toEqual(['First sitting', '12:00 – 12:30']);
    });

    it('says the name of the period the keyboard moves to', async () => {
        const { fixture, root } = await render(each => each.timeSlots.set(SITTINGS));
        const column = one(root, '[data-slot="scheduler-column"]');
        column.focus();
        column.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        await settle(fixture);
        expect(one(root, '[data-slot="scheduler-slot-announcer"]').textContent!.trim()).toBe('Second sitting, 12:30');
    });
});

describe('SchedulerComponent period details', () => {
    it('opens them on screen from a gutter at either edge', async () => {
        for (const dir of ['ltr', 'rtl']) {
            const { fixture, root } = await render(each => each.timeSlots.set([{ label: 'First lesson of a long school day', start: '08:00', end: '08:45' }]));
            root.dir = dir;
            // Narrower than the window, so a panel the popover had to push back shows by no longer lining up.
            (root.firstElementChild as HTMLElement).style.cssText = 'width:300px;margin-inline-start:20px';
            await settle(fixture);
            await quiet();
            one(root, '[data-slot="scheduler-period"]').click();
            await settle(fixture);
            await new Promise(resolve => setTimeout(resolve, 250));
            const panel = one(root, '[data-slot="popover-content"]').getBoundingClientRect();
            const label = one(root, '[data-slot="scheduler-period"]').getBoundingClientRect();
            const edge = dir === 'ltr' ? 'left' : 'right';
            expect(Math.abs(panel[edge] - label[edge])).toBeLessThan(2);
            expect(panel.left).toBeGreaterThanOrEqual(0);
            expect(panel.right).toBeLessThanOrEqual(window.innerWidth);
            fixture.destroy();
        }
    });

    it('opens them above a label at the bottom of the window, and drops them when the grid scrolls', async () => {
        const { fixture, root } = await render(each => {
            each.timeSlots.set([{ label: 'First', start: '08:00', end: '09:00' }, { label: 'Last', start: '16:00', end: '17:00' }]);
            each.hourHeight.set(100);
        });
        (root.firstElementChild as HTMLElement).style.cssText = 'position:fixed;inset-inline:0;bottom:0';
        const scroller = one(root, '[data-slot="scheduler-scroller"]');
        scroller.scrollTop = scroller.scrollHeight;
        await settle(fixture);
        await quiet();
        const last = all(root, '[data-slot="scheduler-period"]')[1];
        last.click();
        await settle(fixture);
        await new Promise(resolve => setTimeout(resolve, 250));
        const panel = one(root, '[data-slot="popover-content"]').getBoundingClientRect();
        expect(panel.top).toBeGreaterThanOrEqual(0);
        expect(panel.bottom).toBeLessThanOrEqual(last.getBoundingClientRect().top + 1);

        // Nothing focused the button, as with a tap in Safari: closing must not hand it the focus, which would scroll back to it.
        scroller.scrollTop = 0;
        await new Promise(resolve => setTimeout(resolve, 100));
        await settle(fixture);
        expect(root.querySelector('[data-slot="popover-content"]')).toBeNull();
        expect(scroller.scrollTop).toBe(0);
    });

    it('takes slots that overlap or have no name', async () => {
        const { fixture, host, root } = await render(each => each.timeSlots.set([
            { label: 'First sitting', start: '12:00', end: '12:45' },
            { label: 'Second sitting', start: '12:30', end: '13:15' },
        ]));
        const column = one(root, '[data-slot="scheduler-column"]');
        const down = async (): Promise<string> => {
            column.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
            await settle(fixture);
            return one(root, '[data-slot="scheduler-slot-announcer"]').textContent!.trim();
        };
        column.focus();
        expect(await down()).toBe('Second sitting, 12:30');

        host.timeSlots.set([{ label: '', start: '08:00', end: '09:00' }, { label: '', start: '10:00', end: '11:00' }]);
        await settle(fixture);
        // The cursor was past both, so the first press lands on the first of the new slots.
        expect(await down()).toBe('8:00');
        expect(await down()).toBe('10:00');
        // An unnamed slot's time sits astride its line, like an hour's.
        const label = all(root, '[data-slot="scheduler-hour-label"]')[1].getBoundingClientRect();
        // One line tall, not the slot's height, or the text sits at the top of a box centred on the line.
        expect(label.height).toBeLessThan(20);
        const box = column.getBoundingClientRect();
        expect((label.top + label.bottom) / 2).toBeCloseTo(box.top + (box.height * 2) / 3, 0);

        host.timeSlots.set([{ label: 'A', start: '12:00', end: '12:30' }, { label: 'B', start: '12:00', end: '13:00' }, { label: 'C', start: '14:00', end: '15:00' }]);
        await settle(fixture);
        expect(await down()).toBe('A, 12:00');
        expect(await down()).toBe('C, 14:00');
    });
});
