import { describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { TEAM_WEEK } from './__fixtures__/team-week';
import { SchedulerComponent } from './scheduler.component';
import type { SchedulerSlotClick, SchedulerView } from './scheduler.types';
import { SchedulerDayHeaderDirective } from './sub/scheduler-day-header.directive';
import { SchedulerToolbarComponent } from './sub/scheduler-toolbar.component';

@Component({
    imports: [SchedulerComponent],
    template: `
        <input aria-label="outside" />
        <div [style.width.px]="width()" [style.display]="hidden() ? 'none' : null">
            <ui-scheduler [items]="items" [(view)]="view" [(date)]="date" timeZone="Europe/Berlin" [locale]="locale()"
                          [sidePanel]="true" [mobileView]="mobileView()" [dayCount]="dayCount()" [views]="views()" style="height: 600px" (slotClick)="slots.push($event)" />
        </div>
    `,
})
class Host {
    readonly items = TEAM_WEEK;
    readonly view = signal<SchedulerView>('week');
    readonly date = signal<Date | string>('2027-03-10');
    readonly locale = signal('en-GB');
    readonly width = signal(1000);
    readonly hidden = signal(false);
    readonly dayCount = signal(5);
    readonly mobileView = signal<SchedulerView>('days');
    readonly views = signal<readonly SchedulerView[]>(['day', 'week', 'days', 'month', 'year', 'agenda']);
    readonly slots: SchedulerSlotClick[] = [];
}

type Setup = Partial<{ view: SchedulerView; date: string; locale: string; width: number; mobileView: SchedulerView; views: SchedulerView[]; dayCount: number; hidden: boolean }>;

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
    await fixture.whenStable();
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    await fixture.whenStable();
};

async function render(setup: Setup = {}): Promise<{ fixture: ComponentFixture<Host>; host: Host; root: HTMLElement }> {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    if (setup.view) host.view.set(setup.view);
    if (setup.date) host.date.set(setup.date);
    if (setup.locale) host.locale.set(setup.locale);
    if (setup.width) host.width.set(setup.width);
    if (setup.mobileView) host.mobileView.set(setup.mobileView);
    if (setup.views) host.views.set(setup.views);
    if (setup.dayCount) host.dayCount.set(setup.dayCount);
    if (setup.hidden) host.hidden.set(true);
    await settle(fixture);
    return { fixture, host, root: fixture.nativeElement as HTMLElement };
}

const all = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
const one = (root: ParentNode, selector: string): HTMLElement => root.querySelector<HTMLElement>(selector)!;
const cell = (root: ParentNode, slot: string, date: string): HTMLElement => one(root, `[data-slot="${slot}"][data-date="${date}"]`);
const column = (root: ParentNode, date: string): HTMLElement => cell(root, 'scheduler-column', date);
const stops = (root: ParentNode, selector: string): HTMLElement[] => all(root, selector).filter(each => each.tabIndex === 0);
const focused = (): HTMLElement => document.activeElement as HTMLElement;
const columns = (root: ParentNode): string[] => all(root, '[data-slot="scheduler-column"]').map(each => each.dataset['date']!);

async function press(fixture: ComponentFixture<unknown>, key: string, init: KeyboardEventInit = {}): Promise<void> {
    focused().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    await settle(fixture);
}

async function swipe(fixture: ComponentFixture<unknown>, target: HTMLElement, dx: number, dy = 0): Promise<void> {
    const at = (x: number, y: number): Touch => new Touch({ identifier: 1, target, clientX: x, clientY: y });
    const send = (type: string, touches: Touch[], changedTouches: Touch[]): void => {
        target.dispatchEvent(new TouchEvent(type, { touches, changedTouches, bubbles: true }));
    };
    send('touchstart', [at(200, 200)], [at(200, 200)]);
    send('touchend', [], [at(200 + dx, 200 + dy)]);
    await settle(fixture);
}

describe('SchedulerComponent keyboard, phone and touch', () => {
    it('is one tab stop whose arrows move by day and slot, over the edge of the week too', async () => {
        const { fixture, host, root } = await render();
        expect(stops(root, '[role="gridcell"]')).toEqual([column(root, '2027-03-10')]);

        column(root, '2027-03-10').focus();
        await press(fixture, 'ArrowRight');
        expect(focused()).toBe(column(root, '2027-03-11'));

        await press(fixture, 'ArrowDown');
        expect(one(root, '[data-slot="scheduler-slot-announcer"]').textContent).toContain('9:30');
        await press(fixture, 'Enter');
        expect(host.slots.at(-1)!.start.toISOString()).toBe('2027-03-11T08:30:00.000Z');

        await press(fixture, 'End');
        expect(focused()).toBe(column(root, '2027-03-14'));
        await press(fixture, 'ArrowRight');
        // The date moves by a week, as with Next; the focus goes to the column beside the one it left.
        expect(host.date()).toBe('2027-03-17');
        expect(focused()).toBe(column(root, '2027-03-15'));
    });

    it('reaches the all-day row above the first slot', async () => {
        const { fixture, host, root } = await render();
        column(root, '2027-03-10').focus();
        for (let slot = 0; slot < 19; slot++) await press(fixture, 'ArrowUp');
        expect(focused()).toBe(cell(root, 'scheduler-all-day-cell', '2027-03-10'));
        await press(fixture, 'Enter');
        expect(host.slots.at(-1)!.allDay).toBe(true);
        await press(fixture, 'ArrowDown');
        expect(focused()).toBe(column(root, '2027-03-10'));
    });

    it('changes period, jumps to today and switches view from keys pressed inside it only', async () => {
        const { fixture, host, root } = await render();
        const outside = one(root, 'input');
        outside.focus();
        await press(fixture, 'm');
        await press(fixture, 'PageDown');
        // Nor from the rest of the page, where no field of its own would swallow the key.
        outside.blur();
        await press(fixture, 'm');
        expect([host.view(), host.date()]).toEqual(['week', '2027-03-10']);

        column(root, '2027-03-10').focus();
        await press(fixture, 'm', { ctrlKey: true });
        expect(host.view()).toBe('week');
        await press(fixture, 'PageDown');
        expect(host.date()).toBe('2027-03-17');
        expect(focused().dataset['slot']).toBe('scheduler-column');
        await press(fixture, 'PageUp');
        expect(host.date()).toBe('2027-03-10');

        await press(fixture, 'm');
        expect(host.view()).toBe('month');
        expect(focused()).toBe(cell(root, 'scheduler-month-cell', '2027-03-10'));
        // A Hebrew layout types another letter on the same key.
        await press(fixture, 'ש', { code: 'KeyA' });
        expect(host.view()).toBe('agenda');
        await press(fixture, '2');
        expect(host.view()).toBe('week');
        // The work week is not offered here.
        await press(fixture, '3');
        expect(host.view()).toBe('week');
        await press(fixture, 't');
        expect(host.date()).not.toBe('2027-03-10');
    });

    it('moves through the month by day and week, into the next month', async () => {
        const { fixture, host, root } = await render({ view: 'month', date: '2027-03-31' });
        const day = (date: string): HTMLElement => cell(root, 'scheduler-month-cell', date);
        expect(stops(root, '[data-slot="scheduler-month"] [tabindex]')).toEqual([day('2027-03-31')]);

        day('2027-03-31').focus();
        await press(fixture, 'ArrowUp');
        expect(focused()).toBe(day('2027-03-24'));
        await press(fixture, 'ArrowDown');
        await press(fixture, 'ArrowDown');
        expect(host.date()).toBe('2027-04-07');
        expect(focused()).toBe(day('2027-04-07'));
    });

    it('moves through the small months of the year, one stop each', async () => {
        const { fixture, root } = await render({ view: 'year', date: '2027-03-31' });
        const year = one(root, '[data-slot="scheduler-year"]');
        const day = (date: string): HTMLElement => one(year, `[data-date="${date}"]`);
        expect(stops(year, 'button')).toHaveLength(12);

        day('2027-03-31').focus();
        await press(fixture, 'ArrowRight');
        expect(focused()).toBe(day('2027-04-01'));
        expect(stops(year, 'button')).toHaveLength(12);
    });

    it('runs right to left in Hebrew, arrows included', async () => {
        const { fixture, root } = await render({ locale: 'he' });
        const [first, second] = all(root, '[data-slot="scheduler-column"]').map(each => each.getBoundingClientRect());
        const gutter = one(root, '[data-slot="scheduler-body"] [data-slot="scheduler-gutter"]').getBoundingClientRect();
        expect(first.left).toBeGreaterThan(second.left);
        expect(gutter.left).toBeGreaterThanOrEqual(first.right - 1);
        expect(one(root, '[data-slot="scheduler-title"]').textContent).toContain('במרץ');

        column(root, '2027-03-10').focus();
        await press(fixture, 'ArrowLeft');
        expect(focused()).toBe(column(root, '2027-03-11'));
    });

    it('shows three days on a phone, with the side panel behind a button and nothing wider than the screen', async () => {
        const { fixture, host, root } = await render({ width: 320 });
        expect(host.view()).toBe('days');
        expect(columns(root)).toEqual(['2027-03-10', '2027-03-11', '2027-03-12']);
        expect(root.querySelector('ui-scheduler-side-panel')).toBeNull();
        const shell = one(root, 'ui-scheduler');
        expect(shell.scrollWidth).toBeLessThanOrEqual(shell.clientWidth);
        const scroller = one(root, '[data-slot="scheduler-scroller"]');
        expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);

        one(root, '[data-slot="scheduler-panel-button"] button').click();
        await settle(fixture);
        const sheet = one(root, '[data-slot="sheet-content"]');
        cell(sheet, 'scheduler-mini-day', '2027-03-18').click();
        await settle(fixture);
        expect(host.date()).toBe('2027-03-18');
        expect(root.querySelector('[data-slot="sheet-content"]')).toBeNull();
    });

    it('keeps the view a phone was asked to keep, or was not left at the default', async () => {
        expect((await render({ width: 320, mobileView: 'week' })).host.view()).toBe('week');
        expect((await render({ width: 320, view: 'month' })).host.view()).toBe('month');
        expect((await render({ width: 320, views: ['week', 'month'] })).host.view()).toBe('week');
        const wide = await render();
        expect(wide.host.view()).toBe('week');
        expect(wide.root.querySelector('[data-slot="scheduler-panel-button"]')).toBeNull();
    });

    it('takes the phone view when it first has a width, with no more days than were asked for', async () => {
        const { fixture, host, root } = await render({ width: 320, hidden: true, dayCount: 2 });
        expect(host.view()).toBe('week');
        host.hidden.set(false);
        await settle(fixture);
        expect(host.view()).toBe('days');
        expect(columns(root)).toHaveLength(2);
    });

    it('forgets an open panel once wide again, so the keys work', async () => {
        const { fixture, host, root } = await render({ width: 320, view: 'day' });
        one(root, '[data-slot="scheduler-panel-button"] button').click();
        await settle(fixture);
        host.width.set(1000);
        await settle(fixture);
        column(root, '2027-03-10').focus();
        await press(fixture, 'PageDown');
        expect(host.date()).toBe('2027-03-11');
        host.width.set(320);
        await settle(fixture);
        expect(root.querySelector('[data-slot="sheet-content"]')).toBeNull();
    });

    it('leaves the Page keys to scrolling in the agenda, and punctuation to nobody', async () => {
        const { fixture, host, root } = await render({ view: 'agenda' });
        const scroll = new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true });
        one(root, '[data-slot="scheduler-view"]').dispatchEvent(scroll);
        await settle(fixture);
        expect([scroll.defaultPrevented, host.date()]).toEqual([false, '2027-03-10']);

        one(root, '[data-slot="scheduler-view"]').focus();
        // AZERTY types a comma where QWERTY has M.
        await press(fixture, ',', { code: 'KeyM' });
        expect(host.view()).toBe('agenda');
        // A Hebrew layout types an apostrophe where QWERTY has W.
        await press(fixture, "'", { code: 'KeyW' });
        expect(host.view()).toBe('week');
    });

    it('changes period on a sideways swipe, mirrored right to left, and not on a scroll', async () => {
        const { fixture, host, root } = await render();
        const view = (): HTMLElement => one(root, '[data-slot="scheduler-view"]');
        await swipe(fixture, view(), -20);
        await swipe(fixture, view(), -90, 120);
        expect(host.date()).toBe('2027-03-10');
        await swipe(fixture, view(), -120, 10);
        expect(host.date()).toBe('2027-03-17');
        await swipe(fixture, view(), 120);
        expect(host.date()).toBe('2027-03-10');

        host.locale.set('he');
        await settle(fixture);
        await swipe(fixture, view(), 120);
        expect(host.date()).toBe('2027-03-17');
    });

    it('does not take a swipe inside the list of a day for a swipe of the month', async () => {
        const { fixture, host, root } = await render({ view: 'month' });
        one(root, '[data-date="2027-03-10"] [data-slot="scheduler-more-button"]').click();
        await settle(fixture);
        await swipe(fixture, one(root, '[data-slot="scheduler-day-events"]'), -120);
        expect(host.date()).toBe('2027-03-10');
    });
});

@Component({
    imports: [SchedulerComponent, SchedulerToolbarComponent, SchedulerDayHeaderDirective],
    template: `
        <ui-scheduler [items]="[]" date="2027-03-10" locale="en-GB" style="width: 1000px; height: 600px">
            @if (custom()) {
                <ui-scheduler-toolbar><span class="mine">Team</span></ui-scheduler-toolbar>
            }
            <div><ui-scheduler-toolbar><span>Wrapped</span></ui-scheduler-toolbar></div>
            <ng-template uiSchedulerDayHeader let-day><em>{{ day.dayOfMonth }}!</em></ng-template>
        </ui-scheduler>
    `,
})
class Custom {
    readonly custom = signal(false);
}

describe('SchedulerComponent custom content', () => {
    it('keeps the built-in toolbar until one is projected, and draws the given day headers', async () => {
        const fixture = TestBed.createComponent(Custom);
        const root = fixture.nativeElement as HTMLElement;
        await settle(fixture);
        expect(root.querySelector('[data-slot="scheduler-title"]')).not.toBeNull();
        expect(one(root, '[data-slot="scheduler-day-header"]').textContent).toContain('8!');

        fixture.componentInstance.custom.set(true);
        await settle(fixture);
        expect(all(root, '[data-slot="scheduler-toolbar"]')).toHaveLength(1);
        expect(one(root, '[data-slot="scheduler-toolbar"]').textContent?.trim()).toBe('Team');
    });
});
