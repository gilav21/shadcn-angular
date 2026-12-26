import { describe, expect, it, vi } from 'vitest';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideUiLocale } from '../../lib/i18n';
import { defineSchedulerAdapter } from '../../lib/scheduler';
import type { SchedulerEvent, SchedulerItemType, Weekday } from '../../lib/scheduler';
import { TEAM_WEEK } from './__fixtures__/team-week';
import { SchedulerComponent } from './scheduler.component';
import type { SchedulerEventClick, SchedulerRange, SchedulerSlotClick, SchedulerView } from './scheduler.types';
import { SchedulerEventDirective } from './sub/scheduler-event.directive';
import { SchedulerItemDirective } from './sub/scheduler-item.directive';

@Component({
    imports: [SchedulerComponent],
    template: `
        <ui-scheduler [items]="items()" [(view)]="view" [(date)]="date" [timeZone]="zone()" locale="en-GB"
                      [secondaryTimeZone]="secondary()" [weekStartsOn]="weekStartsOn()"
                      [minTime]="minTime()" [slotDuration]="slot()" style="width: 1000px; height: 600px"
                      (rangeChange)="ranges.push($event)" (eventClick)="clicks.push($event)" (slotClick)="slots.push($event)" />
    `,
})
class Host {
    readonly scheduler = viewChild.required<SchedulerComponent<SchedulerEvent>>(SchedulerComponent);
    readonly items = signal<SchedulerEvent[]>(TEAM_WEEK);
    readonly view = signal<SchedulerView>('week');
    readonly date = signal<Date | string>('2027-03-10');
    readonly secondary = signal<string | undefined>(undefined);
    readonly zone = signal('Europe/Berlin');
    readonly weekStartsOn = signal<Weekday | undefined>(undefined);
    readonly minTime = signal('00:00');
    readonly slot = signal(30);
    readonly ranges: SchedulerRange[] = [];
    readonly clicks: SchedulerEventClick<SchedulerEvent>[] = [];
    readonly slots: SchedulerSlotClick[] = [];
}

async function render<T>(type: new () => T): Promise<{ fixture: ComponentFixture<T>; root: HTMLElement }> {
    const fixture = TestBed.createComponent(type);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
}

const byName = (a: unknown, b: unknown): number => String(a).localeCompare(String(b));
const all = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
const one = (root: ParentNode, selector: string): HTMLElement => root.querySelector<HTMLElement>(selector)!;
const column = (root: ParentNode, date: string): HTMLElement => one(root, `[data-slot="scheduler-column"][data-date="${date}"]`);
const eventsOf = (root: ParentNode, id: string): HTMLElement[] => all(root, `[data-event-id="${id}"]`);
const iso = (range: SchedulerRange): string[] => [range.start.toISOString(), range.end.toISOString()];

describe('SchedulerComponent', () => {
    it('places each event at its start and duration, overlapping ones side by side', async () => {
        const { root } = await render(Host);
        const wednesday = column(root, '2027-03-10');
        const box = wednesday.getBoundingClientRect();
        const hour = box.height / 24;
        const rect = (id: string): DOMRect => one(wednesday, `[data-event-id="${id}"]`).getBoundingClientRect();

        const review = rect('design-review');
        expect(review.top - box.top).toBeCloseTo(10 * hour, 0);
        expect(review.height).toBeCloseTo(1.5 * hour, 0);

        const overlapping = ['design-review', 'hiring', 'incident'].map(rect).sort((a, b) => a.left - b.left);
        expect(overlapping[1].left).toBeGreaterThanOrEqual(overlapping[0].right - 0.5);
        expect(overlapping[2].left).toBeGreaterThanOrEqual(overlapping[1].right - 0.5);
        expect(overlapping.reduce((sum, each) => sum + each.width, 0)).toBeGreaterThan(box.width - 10);

        // The day name and number sit together, centred over their column.
        const header = one(root, '[data-slot="scheduler-day-header"][data-date="2027-03-10"]').getBoundingClientRect();
        const part = (slot: string): DOMRect => one(root, `[data-date="2027-03-10"] [data-slot="${slot}"]`).getBoundingClientRect();
        const name = part('scheduler-weekday');
        const number = part('scheduler-day-number');
        expect(number.left - name.right).toBeGreaterThan(2);
        expect(name.left - header.left).toBeCloseTo(header.right - number.right, -1);
    });

    it('expands the series, leaves out the cancelled day, shows the moved one at its new time', async () => {
        const { root } = await render(Host);

        const standups = [...eventsOf(root, 'standup'), ...eventsOf(root, 'standup-moved')]
            .map(each => each.closest('[data-date]')!.getAttribute('data-date'));

        standups.sort(byName);
        expect(standups).toEqual(['2027-03-08', '2027-03-10', '2027-03-11', '2027-03-12']);
        expect(eventsOf(root, 'standup-moved')[0].getAttribute('aria-label')).toContain('11:30');
        expect(eventsOf(root, 'standup')[0].querySelector('[data-slot="scheduler-recurrence"]')).not.toBeNull();
    });

    it('spans the offsite across the all-day row from Thursday to the end of the week', async () => {
        const { root } = await render(Host);
        const bar = eventsOf(root, 'offsite')[0].getBoundingClientRect();

        expect(bar.left).toBeCloseTo(column(root, '2027-03-11').getBoundingClientRect().left, -1);
        expect(bar.right).toBeCloseTo(column(root, '2027-03-14').getBoundingClientRect().right, -1);
        expect(eventsOf(root, 'offsite')[0].hasAttribute('data-ends-after')).toBe(true);
    });

    it('opens scrolled to the start of the working day', async () => {
        const { root } = await render(Host);
        const box = column(root, '2027-03-10').getBoundingClientRect();
        const head = one(root, '[data-slot="scheduler-head"]').getBoundingClientRect();

        expect(box.top + (box.height * 9) / 24 - head.bottom).toBeCloseTo(8, -1);
    });

    it('keeps an all-day item on its date when its zone is a day away from the display zone', async () => {
        const { fixture, root } = await render(Host);
        fixture.componentInstance.zone.set('Pacific/Pago_Pago');
        fixture.componentInstance.items.set([
            { id: 'holiday', title: 'Holiday', start: '2027-03-08', end: '2027-03-09', timeZone: 'Pacific/Kiritimati' },
        ]);
        await fixture.whenStable();

        expect(eventsOf(root, 'holiday')[0].closest('[data-date]')!.getAttribute('data-date')).toBe('2027-03-08');
    });

    it('moves by the view\'s unit and reports the exact new range', async () => {
        const { fixture, root } = await render(Host);
        const host = fixture.componentInstance;
        expect(iso(host.ranges[0])).toEqual(['2027-03-07T23:00:00.000Z', '2027-03-14T23:00:00.000Z']);

        one(root, '[data-slot="scheduler-nav"] button[aria-label="Next"]').click();
        await fixture.whenStable();
        expect(iso(host.ranges[1])).toEqual(['2027-03-14T23:00:00.000Z', '2027-03-21T23:00:00.000Z']);

        one(root, '[data-view="day"] button').click();
        await fixture.whenStable();
        expect(host.view()).toBe('day');
        expect(all(root, '[data-slot="scheduler-column"]').map(each => each.dataset['date'])).toEqual(['2027-03-17']);
        expect(one(root, '[data-slot="scheduler-announcer"]').textContent).toContain('17 March 2027');

        // The day navigated to stays that day in a zone further west.
        host.zone.set('America/New_York');
        await fixture.whenStable();
        expect(all(root, '[data-slot="scheduler-column"]').map(each => each.dataset['date'])).toEqual(['2027-03-17']);
        host.zone.set('Europe/Berlin');
        await fixture.whenStable();

        all(root, '[data-slot="scheduler-nav"] button').find(each => each.textContent?.trim() === 'Today')!.click();
        await fixture.whenStable();
        const shown = host.ranges.at(-1)!;
        expect(shown.start.getTime() <= Date.now() && Date.now() < shown.end.getTime()).toBe(true);
    });

    it('draws in the display zone and labels a second gutter in the secondary one', async () => {
        const { fixture, root } = await render(Host);
        // Authored 16:00 in Jerusalem (UTC+2) is 15:00 in Berlin.
        expect(eventsOf(root, 'partner-call')[0].getAttribute('aria-label')).toContain('15:00');

        fixture.componentInstance.secondary.set('America/New_York');
        await fixture.whenStable();

        const labels = all(root, '[data-slot="scheduler-hour-label"]');
        expect(labels[15].textContent).toContain('9:00');
        expect(labels[15].textContent).toContain('15:00');

        // Sunday 14 March starts six hours ahead of New York; the rest of that week is five.
        fixture.componentInstance.weekStartsOn.set(0);
        fixture.componentInstance.date.set('2027-03-17');
        await fixture.whenStable();
        expect(all(root, '[data-slot="scheduler-hour-label"]')[0].textContent).toContain('19:00');
    });

    it('draws the now line at the display zone\'s time and stops the clock while hidden', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(new Date('2027-03-10T11:00:00Z'));
        try {
            const { fixture, root } = await render(Host);
            const lineMinutes = (): number => {
                const box = column(root, '2027-03-10').getBoundingClientRect();
                const line = one(root, '[data-slot="scheduler-now"]').getBoundingClientRect();
                return Math.round(((line.top - box.top) / box.height) * 1440);
            };
            expect(lineMinutes()).toBe(12 * 60);

            await vi.advanceTimersByTimeAsync(5 * 60_000);
            await fixture.whenStable();
            expect(lineMinutes()).toBe(12 * 60 + 5);

            Object.defineProperty(document, 'hidden', { configurable: true, value: true });
            document.dispatchEvent(new Event('visibilitychange'));
            await vi.advanceTimersByTimeAsync(5 * 60_000);
            await fixture.whenStable();
            expect(lineMinutes()).toBe(12 * 60 + 5);
        } finally {
            Reflect.deleteProperty(document, 'hidden');
            vi.useRealTimers();
        }
    });

    it('reports the clicked occurrence, and the slot under the pointer or behind Enter', async () => {
        const { fixture, root } = await render(Host);
        const host = fixture.componentInstance;

        eventsOf(root, 'hiring')[0].click();
        expect(host.clicks.map(click => click.occurrence.item)).toEqual([TEAM_WEEK.find(each => each.id === 'hiring')]);
        expect(host.slots).toEqual([]);
        // Real time, not the Berlin clock the grid is drawn in.
        expect(host.clicks[0].occurrence.start).toBe(Date.parse(String(TEAM_WEEK.find(each => each.id === 'hiring')!.start)));

        const tuesday = column(root, '2027-03-09');
        const box = tuesday.getBoundingClientRect();
        tuesday.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        tuesday.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: box.left + 5, clientY: box.top + (box.height * 13.75) / 24 }));
        // The click moved the keyboard's cursor to its slot.
        tuesday.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        one(root, '[data-slot="scheduler-all-day-cell"][data-date="2027-03-09"]').click();

        expect(host.slots.map(slot => [slot.start.toISOString(), slot.end.toISOString(), slot.allDay])).toEqual([
            ['2027-03-09T08:00:00.000Z', '2027-03-09T08:30:00.000Z', false],
            ['2027-03-09T12:30:00.000Z', '2027-03-09T13:00:00.000Z', false],
            ['2027-03-09T12:30:00.000Z', '2027-03-09T13:00:00.000Z', false],
            ['2027-03-08T23:00:00.000Z', '2027-03-09T23:00:00.000Z', true],
        ]);

        // 02:30 to 03:00 on the night the clocks spring forward: 02:30 does not exist.
        host.date.set('2027-03-28');
        await fixture.whenStable();
        const sunday = column(root, '2027-03-28');
        const sundayBox = sunday.getBoundingClientRect();
        sunday.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: sundayBox.left + 5, clientY: sundayBox.top + (sundayBox.height * 2.75) / 24 }));
        const skipped = host.slots.at(-1)!;
        expect([skipped.start.toISOString(), skipped.end.toISOString()]).toEqual(['2027-03-28T01:30:00.000Z', '2027-03-28T02:00:00.000Z']);

        host.date.set('2027-03-09');
        host.minTime.set('08:30');
        host.slot.set(60);
        await fixture.whenStable();
        const late = column(root, '2027-03-09');
        const lateBox = late.getBoundingClientRect();
        // 09:10 lies in the first drawn slot, 08:30 to 09:30, on a grid of 15.5 hours.
        late.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: lateBox.left + 5, clientY: lateBox.top + (lateBox.height * 40) / 930 }));
        const first = host.slots.at(-1)!;
        expect([first.start.toISOString(), first.end.toISOString()]).toEqual(['2027-03-09T07:30:00.000Z', '2027-03-09T08:30:00.000Z']);
        // The 09:00 label sits centred on its line, also when it is the first one.
        const label = one(root, '[data-slot="scheduler-hour-label"]').getBoundingClientRect();
        expect((label.top + label.bottom) / 2).toBeCloseTo(lateBox.top + (lateBox.height * 30) / 930, -0.5);
    });

    it('is a grid with dated cells and fully named events', async () => {
        const { root } = await render(Host);

        expect(one(root, '[role="grid"]').getAttribute('aria-label')).toContain('2027');
        expect(column(root, '2027-03-10').matches('table[role="grid"] td[role="gridcell"]')).toBe(true);
        expect(column(root, '2027-03-10').getAttribute('aria-label')).toContain('Wednesday');
        expect(eventsOf(root, 'standup')[0].getAttribute('aria-label')).toMatch(/Standup, .*Monday.*09:00.*Room Spree, Repeats/);
    });

    it('keeps the calendar when an item cannot be read, and shows a broken series once', async () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { fixture, root } = await render(Host);

        fixture.componentInstance.items.set([
            { id: 'bad-date', title: 'Bad date', start: 'next tuesday', end: '2027-03-10T10:00:00Z' },
            { id: 'bad-rule', title: 'Bad rule', start: '2027-03-09T10:00:00+01:00', end: '2027-03-09T11:00:00+01:00', rrule: 'FREQ=HOURLY' },
            { id: 'bad-zone', title: 'Bad zone', start: '2027-03-10T10:00:00+01:00', end: '2027-03-10T11:00:00+01:00', timeZone: 'Europe/Jeruslem' },
            { id: 'no-date', title: 'No date', start: new Date(Number.NaN) as unknown as string, end: new Date(Number.NaN) as unknown as string, rrule: 'FREQ=DAILY' },
        ]);
        await fixture.whenStable();

        const shown = all(root, '[data-event-id]').map(each => each.dataset['eventId']);
        shown.sort(byName);
        expect(shown).toEqual(['bad-rule', 'bad-zone']);
        expect(errors).toHaveBeenCalledTimes(4);
        errors.mockRestore();
    });
});

@Component({
    imports: [SchedulerComponent],
    template: `<ui-scheduler date="2027-03-10" timeZone="Europe/Berlin" [locale]="locale()" [dayCount]="10" [view]="view()" [workingDays]="workingDays()" style="width: 1000px" />`,
})
class PlainHost {
    readonly locale = signal<string | undefined>(undefined);
    readonly view = signal<SchedulerView>('week');
    readonly workingDays = signal<number[] | undefined>(undefined);
}

describe('SchedulerComponent without a locale of its own', () => {
    it('shows the locale\'s own work week unless working days are given', async () => {
        const { fixture, root } = await render(PlainHost);
        const dates = (): (string | undefined)[] => all(root, '[data-slot="scheduler-column"]').map(each => each.dataset['date']);
        fixture.componentInstance.view.set('workWeek');
        fixture.componentInstance.locale.set('he');
        await fixture.whenStable();
        expect(dates()).toEqual(['2027-03-07', '2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11']);

        fixture.componentInstance.workingDays.set([1, 3]);
        await fixture.whenStable();
        expect(dates()).toEqual(['2027-03-08', '2027-03-10']);
    });

    it('follows the app-wide locale\'s region, and survives a malformed tag', async () => {
        TestBed.configureTestingModule({ providers: [provideUiLocale('en-GB')] });
        const { fixture, root } = await render(PlainHost);
        const firstDate = (): string | undefined => one(root, '[data-slot="scheduler-column"]').dataset['date'];
        // en-GB weeks start on Monday; bare "en" would start on Sunday the 7th.
        expect(firstDate()).toBe('2027-03-08');
        // The view clamps 10 days to 7, and says so.
        expect(one(root, '[data-view="days"]').textContent).toContain('7 days');

        fixture.componentInstance.locale.set('en_US');
        await fixture.whenStable();
        expect(all(root, '[data-slot="scheduler-column"]')).toHaveLength(7);
    });
});

interface Shift {
    ref: string;
    who: string;
    from: Date;
    to: Date;
    kind: string;
    color?: string;
}

@Component({
    imports: [SchedulerComponent, SchedulerEventDirective, SchedulerItemDirective],
    template: `
        <ui-scheduler [items]="shifts" [adapter]="adapter" [itemTypes]="types" date="2027-03-10" timeZone="UTC" (eventClick)="clicked = $event.occurrence.item">
            @if (generic()) {
                <ng-template [uiSchedulerEvent]="adapter" let-occurrence><b>generic {{ occurrence.item.who }}</b></ng-template>
            }
            <ng-template uiSchedulerItem="night" [uiSchedulerItemOf]="adapter" let-occurrence><i>night {{ occurrence.item.who }}</i></ng-template>
        </ui-scheduler>
    `,
})
class ShiftHost {
    readonly generic = signal(false);
    readonly adapter = defineSchedulerAdapter<Shift>({ id: 'ref', start: 'from', end: 'to', title: 'who', type: 'kind' });
    readonly types: SchedulerItemType<Shift>[] = [
        { id: 'day', label: 'Day', color: 'rgb(0, 128, 0)' },
        { id: 'night', label: 'Night', color: 'rgb(0, 0, 255)' },
    ];
    readonly shifts: Shift[] = [
        { ref: 's1', who: 'Dana', from: new Date('2027-03-10T07:00:00Z'), to: new Date('2027-03-10T15:00:00Z'), kind: 'day' },
        { ref: 's3', who: 'Noa', from: new Date('2027-03-11T07:00:00Z'), to: new Date('2027-03-11T15:00:00Z'), kind: 'day', color: 'rgb(255, 0, 0)' },
        { ref: 's2', who: 'Amir', from: new Date('2027-03-10T15:00:00Z'), to: new Date('2027-03-10T23:00:00Z'), kind: 'night' },
    ];
    clicked: Shift | undefined;
}

describe('SchedulerComponent with your own data', () => {
    it('reads it through the adapter and hands the same object back', async () => {
        const { fixture, root } = await render(ShiftHost);

        eventsOf(root, 's1')[0].click();

        expect(fixture.componentInstance.clicked).toBe(fixture.componentInstance.shifts[0]);
    });

    it('draws a type with its own template, else the generic one, else the default, in the type\'s colour', async () => {
        const { fixture, root } = await render(ShiftHost);
        const text = (id: string): string => eventsOf(root, id)[0].textContent!.replaceAll(/\s+/g, ' ').trim();
        expect([text('s1'), text('s2')]).toEqual(['Dana 7:00 AM', 'night Amir']);
        expect(getComputedStyle(eventsOf(root, 's1')[0]).borderInlineStartColor).toBe('rgb(0, 128, 0)');
        // An item's own colour beats its type's.
        expect(getComputedStyle(eventsOf(root, 's3')[0]).borderInlineStartColor).toBe('rgb(255, 0, 0)');

        fixture.componentInstance.generic.set(true);
        await fixture.whenStable();

        expect([text('s1'), text('s2')]).toEqual(['generic Dana', 'night Amir']);
    });
});
