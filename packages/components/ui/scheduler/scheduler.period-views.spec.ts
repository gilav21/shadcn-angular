import { describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { SchedulerEvent } from '../../lib/scheduler';
import { TEAM_WEEK } from './__fixtures__/team-week';
import { SchedulerComponent } from './scheduler.component';
import type { SchedulerCalendar, SchedulerSlotClick, SchedulerView } from './scheduler.types';

@Component({
    imports: [SchedulerComponent],
    template: `
        <ui-scheduler [items]="items()" [(view)]="view" [(date)]="date" timeZone="Europe/Berlin" locale="en-GB"
                      [calendars]="calendars()" (calendarsChange)="changes.push($event)" [sidePanel]="sidePanel()" [views]="views()"
                      [(selectedDays)]="selectedDays" [showWeekNumbers]="true" style="width: 1100px" [style.height.px]="height()"
                      (slotClick)="slots.push($event)" />
    `,
})
class Host {
    readonly items = signal<SchedulerEvent[]>(TEAM_WEEK);
    readonly view = signal<SchedulerView>('month');
    readonly date = signal<Date | string>('2027-03-10');
    readonly calendars = signal<SchedulerCalendar[]>([]);
    readonly sidePanel = signal(false);
    readonly views = signal<readonly SchedulerView[]>(['day', 'week', 'month', 'year', 'agenda']);
    readonly selectedDays = signal<readonly string[]>([]);
    readonly height = signal(800);
    readonly slots: SchedulerSlotClick[] = [];
    readonly changes: SchedulerCalendar[][] = [];
}

async function render(setup: (host: Host) => void = () => undefined): Promise<{ fixture: ComponentFixture<Host>; root: HTMLElement }> {
    const fixture = TestBed.createComponent(Host);
    setup(fixture.componentInstance);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
}

const all = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
const one = (root: ParentNode, selector: string): HTMLElement => root.querySelector<HTMLElement>(selector)!;
const cell = (root: ParentNode, date: string): HTMLElement => one(root, `[data-slot="scheduler-month-cell"][data-date="${date}"]`);
const bars = (root: ParentNode, id: string): HTMLElement[] => all(root, `[data-slot="scheduler-month"] [data-event-id="${id}"]`);
const box = (element: HTMLElement): DOMRect => element.getBoundingClientRect();

describe('SchedulerComponent month view', () => {
    it('spans a multi-day item over its days and splits it at the week edge', async () => {
        const { root } = await render();
        const [first, second] = bars(root, 'offsite');

        expect(all(root, '[data-slot="scheduler-month-cell"]')).toHaveLength(35);
        expect(box(first).left).toBeCloseTo(box(cell(root, '2027-03-11')).left, -1);
        expect(box(first).right).toBeCloseTo(box(cell(root, '2027-03-14')).right, -1);
        expect(first.hasAttribute('data-ends-after')).toBe(true);
        expect(box(second).left).toBeCloseTo(box(cell(root, '2027-03-15')).left, -1);
        expect(box(second).right).toBeCloseTo(box(cell(root, '2027-03-15')).right, -1);
        expect(second.hasAttribute('data-starts-before')).toBe(true);
        expect(box(second).top).toBeGreaterThan(box(first).bottom);
        expect(all(root, '[data-slot="scheduler-week-number"]').map(each => each.textContent?.trim())).toEqual(['9', '10', '11', '12', '13']);
    });

    it('counts what does not fit a day in "+N more" and lists the whole day on activation', async () => {
        const { fixture, root } = await render(host => host.height.set(520));
        const day = cell(root, '2027-03-10');
        const inside = (bar: HTMLElement): boolean => Math.abs(box(bar).left - box(day).left) < 4 && box(bar).top >= box(day).top && box(bar).bottom <= box(day).bottom + 1;
        const shown = all(root, '[data-slot="scheduler-month"] [data-event-id]').filter(inside).length;
        const more = one(day, '[data-slot="scheduler-more"]');

        expect(shown + Number(/\d+/.exec(more.textContent!)![0])).toBe(4);
        more.querySelector('button')!.click();
        await fixture.whenStable();
        expect(all(document, '[data-slot="scheduler-day-events"] [data-event-id]').map(each => each.dataset['eventId']).sort((a, b) => String(a).localeCompare(String(b))))
            .toEqual(['design-review', 'hiring', 'incident', 'standup']);
        // The popover sits inside the day's cell: a click in it is not a click on the day.
        one(document, '[data-slot="scheduler-day-events-title"]').click();
        expect(fixture.componentInstance.slots).toEqual([]);
    });

    it('keeps a second "+N more" filled when another one was open', async () => {
        const { fixture, root } = await render(host => host.items.set(crowd(6, '2027-03-02', '2027-03-24')));
        for (const date of ['2027-03-02', '2027-03-24']) {
            one(cell(root, date), '[data-slot="scheduler-more"] button').click();
            // The one open before closes on a timer, after this one has opened.
            await new Promise(resolve => setTimeout(resolve, 20));
            await fixture.whenStable();
        }
        expect(all(document, '[data-slot="scheduler-day-events"] [data-event-id]').map(each => each.dataset['eventId']![8] + each.dataset['eventId']![9]))
            .toEqual(['24', '24', '24', '24', '24', '24']);
    });

    it('fits the bars to the rows again when the month has more weeks', async () => {
        const { fixture, root } = await render(host => {
            host.items.set(crowd(6, '2027-03-10', '2027-05-12'));
            host.height.set(700);
        });
        fixture.componentInstance.date.set('2027-05-12');
        await fixture.whenStable();
        const day = cell(root, '2027-05-12');
        const bottom = Math.max(...all(day, '[data-event-id]').map(each => box(each).bottom));
        expect(all(root, '[data-slot="scheduler-month-cell"]')).toHaveLength(42);
        expect(bottom).toBeLessThanOrEqual(box(one(day, '[data-slot="scheduler-more"]')).top + 1);
    });

    it('writes the start time on the first bar of a timed item only', async () => {
        const { root } = await render(host => host.items.set([{ id: 'shift', title: 'Shift', start: '2027-03-13T21:00:00Z', end: '2027-03-16T06:00:00Z' }]));
        expect(bars(root, 'shift').map(each => each.querySelector('[data-slot="scheduler-event-time"]') !== null)).toEqual([true, false]);
    });

    it('reports an activated day as an all-day slot, and opens the day from its number', async () => {
        const { fixture, root } = await render();
        cell(root, '2027-03-24').click();
        expect(fixture.componentInstance.slots).toEqual([{ start: new Date('2027-03-23T23:00:00Z'), end: new Date('2027-03-24T23:00:00Z'), allDay: true }]);

        one(cell(root, '2027-03-24'), '[data-slot="scheduler-day-link"]').click();
        await fixture.whenStable();
        expect([fixture.componentInstance.view(), fixture.componentInstance.date()]).toEqual(['day', '2027-03-24']);
        expect(fixture.componentInstance.slots).toHaveLength(1);
    });
});

describe('SchedulerComponent year view', () => {
    it('marks the days that have items and opens the one activated', async () => {
        const { fixture, root } = await render(host => host.view.set('year'));
        const march = one(root, '[data-slot="scheduler-mini-month"][data-month="2027-03"]');

        expect(all(root, '[data-slot="scheduler-mini-month"]')).toHaveLength(12);
        expect(one(march, '[data-date="2027-03-10"]').hasAttribute('data-busy')).toBe(true);
        expect(one(march, '[data-date="2027-03-20"]').hasAttribute('data-busy')).toBe(false);

        one(march, '[data-date="2027-03-20"]').click();
        await fixture.whenStable();
        expect([fixture.componentInstance.view(), fixture.componentInstance.date()]).toEqual(['day', '2027-03-20']);
    });

    it('opens a day activated with Ctrl too, and stays when the day view is not offered', async () => {
        const { fixture, root } = await render(host => host.view.set('year'));
        one(root, '[data-date="2027-03-20"]').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
        await fixture.whenStable();
        expect([fixture.componentInstance.view(), fixture.componentInstance.date()]).toEqual(['day', '2027-03-20']);

        fixture.componentInstance.views.set(['month', 'year']);
        fixture.componentInstance.view.set('year');
        await fixture.whenStable();
        one(root, '[data-date="2027-04-02"]').click();
        await fixture.whenStable();
        expect([fixture.componentInstance.view(), fixture.componentInstance.date()]).toEqual(['year', '2027-04-02']);
    });
});

/** `count` half-hour items on each of `days`, from 09:00. */
const crowd = (count: number, ...days: string[]): SchedulerEvent[] => days.flatMap(day => Array.from({ length: count }, (...[, index]) => ({
    id: `${day}-${index}`, title: `Item ${index}`, start: `${day}T${String(9 + index).padStart(2, '0')}:00:00Z`, end: `${day}T${String(9 + index).padStart(2, '0')}:30:00Z`,
})));

const releases = (root: ParentNode): HTMLElement[] => all(root, '[data-slot="scheduler-agenda"] [data-event-id="release"]');

describe('SchedulerComponent agenda view', () => {
    it('lists the items grouped under their days, all-day first', async () => {
        const { root } = await render(host => host.view.set('agenda'));
        const rows = all(root, '[data-slot="scheduler-agenda-day"], [data-slot="scheduler-agenda"] [data-event-id]')
            .map(each => each.dataset['date'] ?? each.dataset['eventId']);

        expect(rows.slice(0, 6)).toEqual(['2027-03-10', 'standup', 'design-review', 'hiring', 'incident', '2027-03-11']);
        // The release runs past midnight: its start time belongs to the first day only.
        expect(releases(root).map(each => each.querySelector('[data-slot="scheduler-event-time"]') !== null)).toEqual([true, false]);
        // A multi-day item shows on each day it covers within the period.
        expect(rows.filter(each => each === 'offsite').length).toBeGreaterThan(1);
    });

    it('keeps few rows in the document for thousands of items, and says when there are none', async () => {
        const many = Array.from({ length: 5000 }, (...[, index]): SchedulerEvent => ({
            id: `i${index}`, title: `Item ${index}`, start: '2027-03-12T09:00:00Z', end: '2027-03-12T09:30:00Z',
        }));
        const { fixture, root } = await render(host => {
            host.view.set('agenda');
            host.items.set(many);
        });
        expect(all(root, '[data-slot="scheduler-agenda"] [data-event-id]').length).toBeGreaterThan(0);
        expect(all(root, '[data-slot="scheduler-agenda"] [data-event-id]').length).toBeLessThan(200);

        fixture.componentInstance.items.set([]);
        await fixture.whenStable();
        expect(one(root, '[data-slot="scheduler-empty"]').textContent?.trim()).toBeTruthy();
    });
});

describe('SchedulerComponent agenda view, moving on', () => {
    it('starts each period at its top', async () => {
        const { fixture, root } = await render(host => {
            host.view.set('agenda');
            host.height.set(400);
            host.items.set(crowd(10, '2027-03-12', '2027-03-20', '2027-04-12', '2027-04-20'));
        });
        const list = one(root, '[data-slot="scheduler-agenda-list"] > div');
        list.scrollTop = 400;
        list.dispatchEvent(new Event('scroll'));
        await fixture.whenStable();
        expect(list.scrollTop).toBeGreaterThan(0);

        one(root, '[data-slot="scheduler-nav"] [aria-label="Next"]').click();
        await fixture.whenStable();
        expect(one(root, '[data-slot="scheduler-agenda-list"] > div').scrollTop).toBe(0);
    });
});

const CALENDARS: SchedulerCalendar[] = [
    { id: 'team', name: 'Team', color: 'rgb(0, 128, 0)' },
    { id: 'private', name: 'Private', color: 'rgb(0, 0, 255)' },
];
const OWNED: SchedulerEvent[] = [
    { id: 'planning', title: 'Planning', start: '2027-03-10T09:00:00Z', end: '2027-03-10T10:00:00Z', calendarId: 'team' },
    { id: 'dentist', title: 'Dentist', start: '2027-03-11T09:00:00Z', end: '2027-03-11T10:00:00Z', calendarId: 'private' },
    { id: 'demo', title: 'Demo', start: '2027-03-12T09:00:00Z', end: '2027-03-12T10:00:00Z', calendarId: 'team', color: 'rgb(255, 0, 0)' },
];
const colorOf = (element: HTMLElement): string => getComputedStyle(element).borderInlineStartColor;

describe('SchedulerComponent side panel', () => {
    it('colours items by their calendar unless they have a colour, and hides a calendar switched off', async () => {
        const { fixture, root } = await render(host => {
            host.items.set(OWNED);
            host.calendars.set(CALENDARS);
            host.sidePanel.set(true);
        });
        expect(colorOf(bars(root, 'planning')[0])).toBe('rgb(0, 128, 0)');
        expect(colorOf(bars(root, 'demo')[0])).toBe('rgb(255, 0, 0)');
        const box = one(root, '[data-calendar-id="team"] [data-slot="checkbox"]');
        expect(getComputedStyle(box).backgroundColor).toBe('rgb(0, 128, 0)');

        one(root, '[data-calendar-id="private"] input').click();
        await fixture.whenStable();
        expect(bars(root, 'dentist')).toHaveLength(0);
        expect(bars(root, 'planning')).toHaveLength(1);
        expect(fixture.componentInstance.changes.at(-1)).toEqual([CALENDARS[0], { ...CALENDARS[1], visible: false }]);
    });

    it('hides a calendar without bringing back what was moved out of it', async () => {
        const { root } = await render(host => {
            host.sidePanel.set(true);
            host.calendars.set([{ ...CALENDARS[0] }, { ...CALENDARS[1], visible: false }]);
            host.items.set([
                { id: 'sync', title: 'Sync', start: '2027-03-09T09:00:00Z', end: '2027-03-09T10:00:00Z', rrule: 'FREQ=WEEKLY;COUNT=2', calendarId: 'team' },
                { id: 'moved', title: 'Sync', start: '2027-03-17T09:00:00Z', end: '2027-03-17T10:00:00Z', seriesId: 'sync', recurrenceId: '2027-03-16T09:00:00Z', calendarId: 'private' },
            ]);
        });
        expect(all(root, '[data-slot="scheduler-month"] [data-event-id]').map(each => each.dataset['eventId'])).toEqual(['sync']);
    });

    it('shows the visible period and busy days in the mini month, and goes to the day picked', async () => {
        const { fixture, root } = await render(host => {
            host.view.set('week');
            host.sidePanel.set(true);
        });
        const panel = one(root, '[data-slot="scheduler-side-panel"]');

        expect(all(panel, '[data-in-range]').map(each => each.dataset['date'])).toEqual(
            ['08', '09', '10', '11', '12', '13', '14'].map(day => `2027-03-${day}`));
        expect(one(panel, '[data-date="2027-03-10"]').hasAttribute('data-busy')).toBe(true);
        const last = getComputedStyle(one(panel, '[data-date="2027-03-14"]').parentElement!);
        expect([last.borderStartStartRadius, last.borderStartEndRadius === '0px']).toEqual(['0px', false]);

        one(panel, '[data-slot="scheduler-mini-next"] button').click();
        await fixture.whenStable();
        // Browsing the mini month does not move the calendar.
        expect(fixture.componentInstance.date()).toBe('2027-03-10');
        one(panel, '[data-date="2027-04-07"]').click();
        await fixture.whenStable();
        expect([fixture.componentInstance.view(), fixture.componentInstance.date()]).toEqual(['week', '2027-04-07']);
        expect(box(panel).right).toBeLessThanOrEqual(box(one(root, 'ui-scheduler-time-grid')).left + 1);
    });
});

describe('SchedulerComponent separate days', () => {
    const march = (...days: string[]): string[] => days.map(day => `2027-03-${day}`);
    const columns = (root: ParentNode): string[] => all(root, '[data-slot="scheduler-day-header"]').map(each => each.dataset['date']!);
    const marked = (root: ParentNode): string[] => all(root, '[data-slot="scheduler-side-panel"] [data-in-range]').map(each => each.dataset['date']!);
    const day = (root: ParentNode, date: string): HTMLElement => one(root, `[data-slot="scheduler-side-panel"] [data-date="${date}"]`);

    async function pickDays(...dates: string[]) {
        const rendered = await render(host => {
            host.view.set('week');
            host.sidePanel.set(true);
        });
        const toggle = async (date: string): Promise<void> => {
            day(rendered.root, date).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
            await rendered.fixture.whenStable();
        };
        for (const date of dates) await toggle(date);
        return { ...rendered, host: rendered.fixture.componentInstance, toggle };
    }

    it('shows the days picked with Ctrl beside each other, and drops one picked again', async () => {
        const { fixture, root, host, toggle } = await pickDays(...march('16', '12'));
        // The pick starts from the current date.
        expect(columns(root)).toEqual(march('10', '12', '16'));
        expect(marked(root)).toEqual(march('10', '12', '16'));
        expect([host.view(), host.selectedDays()]).toEqual(['day', march('10', '12', '16')]);

        await toggle('2027-03-10');
        await toggle('2027-03-16');
        expect([columns(root), host.selectedDays(), host.date()]).toEqual([march('12'), [], '2027-03-12']);

        await toggle('2027-03-18');
        day(root, '2027-03-22').click();
        await fixture.whenStable();
        expect([columns(root), host.selectedDays()]).toEqual([march('22'), []]);
    });

    it('moves the picked days by whole weeks, and drops the pick on another view', async () => {
        const { fixture, root, host } = await pickDays(...march('12'));
        one(root, '[data-slot="scheduler-nav"] [aria-label="Next"]').click();
        await fixture.whenStable();
        expect(columns(root)).toEqual(march('17', '19'));

        one(root, 'button[data-view="week"], [data-view="week"] button').click();
        await fixture.whenStable();
        expect([columns(root).length, host.selectedDays()]).toEqual([7, []]);
    });

    it('only moves the date on Ctrl when the day view is not offered', async () => {
        const { fixture, host, toggle } = await pickDays();
        host.views.set(['week', 'month']);
        await fixture.whenStable();
        await toggle('2027-03-18');
        expect([host.view(), host.date(), host.selectedDays()]).toEqual(['week', '2027-03-18', []]);
    });

    it('ends the pick when the date is set away from it', async () => {
        const { fixture, root, host } = await pickDays(...march('12'));
        host.date.set('2027-03-12');
        await fixture.whenStable();
        expect(columns(root)).toEqual(march('10', '12'));

        host.date.set('2027-03-25');
        await fixture.whenStable();
        expect([columns(root), host.selectedDays()]).toEqual([march('25'), []]);
    });

    it('picks a day by long press, for touch', async () => {
        const { fixture, root } = await pickDays();
        const target = day(root, '2027-03-12');
        target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [new Touch({ identifier: 1, target })] }));
        await new Promise(resolve => setTimeout(resolve, 600));
        target.dispatchEvent(new TouchEvent('touchend', { bubbles: true }));
        // The click a browser sends after the finger lifts must not replace the pick.
        target.click();
        await fixture.whenStable();
        expect(columns(root)).toEqual(march('10', '12'));
    });
});
