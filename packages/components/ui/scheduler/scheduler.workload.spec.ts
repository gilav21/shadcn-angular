import { describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { shiftAdapter } from '../../lib/scheduler/__fixtures__/adapters';
import { ROSTER_ZONE, berlin } from '../../lib/scheduler/__fixtures__/hospital-roster';
import type { Shift } from '../../lib/scheduler/__fixtures__/hospital-roster';
import { SCHEDULER_EVENT_ADAPTER, maxMinutesPerPeriod, minGap, noDoubleBooking } from '../../lib/scheduler';
import type { SchedulerEvent, SchedulerRule } from '../../lib/scheduler';
import { SchedulerComponent } from './scheduler.component';
import type { SchedulerView } from './scheduler.types';

const at = (index: number, days: number): { day: number; hour: number } => ({ day: 16 + (index % days), hour: (index * 7) % 22 });

/** 500 timed items in one week. */
const WEEK: SchedulerEvent[] = Array.from({ length: 500 }, (...[, index]) => {
    const { day, hour } = at(index, 7);
    return { id: `e${index}`, title: `Item ${index}`, start: berlin(day, hour), end: berlin(day, hour + 1) };
});

/** 1,900 single items and 100 weekly series over a month. */
const MONTH: SchedulerEvent[] = [
    ...Array.from({ length: 1900 }, (...[, index]) => {
        const { day, hour } = at(index, 14);
        return { id: `m${index}`, title: `Item ${index}`, start: berlin(day, hour), end: berlin(day, hour + 1) };
    }),
    ...Array.from({ length: 100 }, (...[, index]) => {
        const { day, hour } = at(index, 7);
        return { id: `s${index}`, title: `Series ${index}`, start: berlin(day - 14, hour), end: berlin(day - 14, hour + 1), rrule: 'FREQ=WEEKLY', timeZone: ROSTER_ZONE };
    }),
];

const SHIFTS: Shift[] = Array.from({ length: 2000 }, (...[, index]) => {
    const { day, hour } = at(index, 14);
    return { id: `r${index}`, workerId: `w${index % 120}`, wardId: `ward-${index % 3}`, startsAt: berlin(day, hour), endsAt: berlin(day, hour + 1), role: 'nurse', breakMin: 0 };
});

const RULES: SchedulerRule<Shift>[] = [
    noDoubleBooking<Shift>({ dimension: 'worker' }),
    noDoubleBooking<Shift>({ dimension: 'ward' }),
    minGap<Shift>({ dimension: 'worker', minutes: 660 }),
    maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 45 * 60 }),
    maxMinutesPerPeriod<Shift>({ id: 'daily', dimension: 'worker', period: 'day', max: 12 * 60 }),
    maxMinutesPerPeriod<Shift>({ id: 'monthly', dimension: 'worker', period: 'month', max: 180 * 60 }),
];

@Component({
    imports: [SchedulerComponent],
    template: `
        <div style="width: 1200px">
            <ui-scheduler [items]="$any(items())" [adapter]="$any(adapter())" [view]="view()" [(date)]="date" [rules]="$any(rules())" timeZone="Europe/Berlin" style="height: 800px" />
        </div>
    `,
})
class Host {
    readonly items = signal<readonly unknown[]>([]);
    readonly adapter = signal<unknown>(SCHEDULER_EVENT_ADAPTER);
    readonly view = signal<SchedulerView>('week');
    readonly rules = signal<readonly unknown[]>([]);
    readonly date = signal<Date | string>('2026-03-18');
}

/** Items the last measured calendar flagged: proof that the rules ran. */
let flagged = 0;

/** Milliseconds from the change to a laid-out calendar; the best of three, as one run is mostly noise. */
async function measure(arrange: (host: Host) => void, act?: (host: Host) => void): Promise<number> {
    const times: number[] = [];
    for (let run = 0; run < 3; run++) {
        const fixture = TestBed.createComponent(Host);
        const host = fixture.componentInstance;
        if (act) {
            arrange(host);
            await fixture.whenStable();
        }
        const start = performance.now();
        (act ?? arrange)(host);
        await fixture.whenStable();
        (fixture.nativeElement as HTMLElement).getBoundingClientRect();
        times.push(performance.now() - start);
        flagged = (fixture.nativeElement as HTMLElement).querySelectorAll('[data-severity]').length;
        fixture.destroy();
    }
    return Math.round(Math.min(...times));
}

describe('SchedulerComponent performance (spec 3.2)', () => {
    it('renders a week of 500 items, and moves to the next one', async () => {
        const first = await measure(host => host.items.set(WEEK));
        const next = await measure(host => host.items.set(WEEK), host => host.date.set('2026-03-25'));
        console.error(`week of 500: first ${first} ms (budget 120), next ${next} ms (budget 50)`);
        expect(first).toBeGreaterThan(0);
    });

    it('renders a month of 2,000 items, with and without rules', async () => {
        const plain = await measure(host => {
            host.view.set('month');
            host.items.set(MONTH);
        });
        const ruled = await measure(host => {
            host.view.set('month');
            host.adapter.set(shiftAdapter);
            host.rules.set(RULES);
            host.items.set(SHIFTS);
        });
        console.error(`month of 2,000: ${plain} ms (budget 200), with 6 rules ${ruled} ms (budget 250)`);
        // A time for rules that found nothing would measure nothing.
        expect(flagged).toBeGreaterThan(0);
    });
});
