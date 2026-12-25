import { describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { shiftAdapter } from '../../lib/scheduler/__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_VACATION, ROSTER_ZONE, berlin } from '../../lib/scheduler/__fixtures__/hospital-roster';
import type { Shift } from '../../lib/scheduler/__fixtures__/hospital-roster';
import { SCHEDULER_EVENT_ADAPTER, coverage, maxMinutesPerPeriod } from '../../lib/scheduler';
import type { OverlapConfig, SchedulerMarking, SchedulerRule, SchedulerViolation } from '../../lib/scheduler';
import { SchedulerComponent } from './scheduler.component';
import type { SchedulerBlock, SchedulerFilter, SchedulerRange, SchedulerSlotClick, SchedulerView } from './scheduler.types';

const HOURS = maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 45 * 60 });

@Component({
    imports: [SchedulerComponent],
    template: `
        <div style="width: 1200px">
            <ui-scheduler [items]="$any(items())" [adapter]="$any(adapter())" [(view)]="view" [(date)]="date" [timeZone]="zone" locale="en-GB" [sidePanel]="true"
                          [rules]="rules()" [overlap]="overlap()" [blocks]="blocks()" [markings]="markings()" [showSkipped]="showSkipped()"
                          [loadedRange]="loadedRange()" [ruleKeys]="ruleKeys()" [filter]="filter()" style="height: 700px" (slotClick)="slots.push($event)" (violationsChange)="violations = $event" />
        </div>
    `,
})
class Host {
    readonly adapter = signal<unknown>(shiftAdapter);
    readonly zone = ROSTER_ZONE;
    readonly items = signal<readonly unknown[]>(ROSTER_SHIFTS);
    readonly view = signal<SchedulerView>('week');
    readonly date = signal<Date | string>('2026-03-18');
    readonly rules = signal<readonly SchedulerRule<Shift>[]>([]);
    readonly overlap = signal<OverlapConfig | undefined>(undefined);
    readonly blocks = signal<readonly SchedulerBlock[]>([]);
    readonly markings = signal<readonly SchedulerMarking[]>([]);
    readonly showSkipped = signal(false);
    readonly loadedRange = signal<SchedulerRange | undefined>(undefined);
    readonly ruleKeys = signal<((dimension: string) => readonly string[]) | undefined>(undefined);
    readonly filter = signal<SchedulerFilter>({});
    readonly slots: SchedulerSlotClick[] = [];
    violations: readonly SchedulerViolation[] = [];
}

type Setup = Partial<{ adapter: unknown; items: readonly unknown[]; view: SchedulerView; date: string; rules: SchedulerRule<Shift>[]; overlap: OverlapConfig; blocks: SchedulerBlock[]; markings: SchedulerMarking[]; showSkipped: boolean; loadedRange: SchedulerRange }>;

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
    await fixture.whenStable();
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    await fixture.whenStable();
};

async function render(setup: Setup = {}): Promise<{ fixture: ComponentFixture<Host>; host: Host; root: HTMLElement }> {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    for (const [name, value] of Object.entries(setup)) {
        (host[name as keyof Setup] as unknown as { set(next: unknown): void }).set(value);
    }
    await settle(fixture);
    return { fixture, host, root: fixture.nativeElement as HTMLElement };
}

const all = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
const one = (root: ParentNode, selector: string): HTMLElement => root.querySelector<HTMLElement>(selector)!;
const block = (root: ParentNode, id: string): HTMLElement => one(root, `[data-slot="scheduler-view"] [data-event-id="${id}"]`);
const column = (root: ParentNode, date: string): HTMLElement => one(root, `[data-slot="scheduler-column"][data-date="${date}"]`);
const flagged = (root: ParentNode): string[] => all(root, '[data-slot="scheduler-view"] [data-event-id][data-severity]').map(each => each.dataset['eventId']!).sort((a, b) => a.localeCompare(b));
const entries = (root: ParentNode): string[] => all(root, '[data-slot="scheduler-side-panel"] [data-slot="scheduler-conflict"]').map(each => each.textContent!.replace(/\s+/g, ' ').trim());

/** A click at `hour` in a day column, which spans 00:00–24:00. */
async function clickAt(fixture: ComponentFixture<unknown>, root: ParentNode, date: string, hour: number): Promise<void> {
    const target = column(root, date);
    const box = target.getBoundingClientRect();
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: box.left + 5, clientY: box.top + (box.height * (hour + 0.1)) / 24 }));
    await settle(fixture);
}

describe('SchedulerComponent rules and conflicts', () => {
    it('is a plain calendar until rules are given, then marks what they break', async () => {
        const { fixture, host, root } = await render();
        const [a, b] = [block(root, 'w12-18-split-c'), block(root, 'w12-18-split-b')].map(each => each.getBoundingClientRect());
        expect(a.right <= b.left + 0.5 || b.right <= a.left + 0.5).toBe(true);
        expect(flagged(root)).toEqual([]);
        expect(one(root, '[data-slot="scheduler-conflicts-button"]')).toBeNull();

        // A level that only notifies leaves nothing behind.
        host.overlap.set({ worker: 'notify' });
        await settle(fixture);
        expect(flagged(root)).toEqual([]);

        host.overlap.set({ worker: 'block' });
        await settle(fixture);

        expect(flagged(root)).toEqual(['w12-18-split-b', 'w12-18-split-c']);
        const marked = block(root, 'w12-18-split-c');
        expect(marked.dataset['severity']).toBe('error');
        expect(marked.getAttribute('aria-label')).toContain('double-booked');
        expect(marked.querySelector('[data-slot="scheduler-event-flag"]')).not.toBeNull();
        expect(getComputedStyle(marked).boxShadow).not.toBe(getComputedStyle(block(root, 'w01-18-night')).boxShadow);
        expect(host.violations.map(each => each.key)).toEqual(['w12']);
        expect(one(root, '[data-slot="scheduler-conflicts-button"]').textContent).toContain('1');
    });

    it('explains each conflict with its value and bound, errors first, and goes to the one activated', async () => {
        const { fixture, host, root } = await render({ rules: [HOURS], overlap: { worker: 'block' } });
        expect(entries(root)).toHaveLength(2);
        expect(entries(root)[0]).toContain('w12');
        expect(entries(root)[1]).toContain('46 h');
        expect(entries(root)[1]).toContain('45 h');

        host.date.set('2026-03-25');
        await settle(fixture);
        expect(entries(root)).toEqual([]);

        host.date.set('2026-03-18');
        await settle(fixture);
        one(root, '[data-slot="scheduler-side-panel"] [data-slot="scheduler-conflict"]').click();
        await settle(fixture);
        expect((document.activeElement as HTMLElement).dataset['eventId']).toMatch(/^w12-18-split/);
    });

    it('reports a key with no items at all, when the keys are given', async () => {
        const { fixture, host } = await render({ items: [], rules: [coverage<Shift>({ dimension: 'ward', min: 1 })] });
        expect(host.violations).toEqual([]);
        host.ruleKeys.set(() => ['ward-z']);
        await settle(fixture);
        expect([...new Set(host.violations.map(each => each.key))]).toEqual(['ward-z']);
    });

    it('says when a conflict was measured on less than the loaded items', async () => {
        const loadedRange = { start: new Date(berlin(1, 0)), end: new Date(berlin(20, 0)) };
        const { root } = await render({ rules: [HOURS], loadedRange });
        expect(entries(root)[0] ?? '').toContain('loaded');
    });

    it('draws blocked and shaded periods, and refuses a slot in a blocked one', async () => {
        const { fixture, host, root } = await render({
            items: [],
            blocks: [{ start: berlin(18, 12), end: berlin(18, 13), label: 'Lunch' }],
            markings: [{ id: 'exams', effect: 'shade', label: 'Exams', start: berlin(19, 0), end: berlin(20, 0) }, { ...ROSTER_VACATION, start: berlin(18, 0), end: berlin(19, 0) }],
        });
        const day = column(root, '2026-03-18').getBoundingClientRect();
        const lunch = one(column(root, '2026-03-18'), '[data-slot="scheduler-marking"][data-effect="block"]').getBoundingClientRect();
        expect((lunch.top - day.top) / day.height).toBeCloseTo(0.5, 2);
        expect(lunch.height / day.height).toBeCloseTo(1 / 24, 2);
        expect(column(root, '2026-03-19').textContent).toContain('Exams');
        // One worker's vacation is not the whole calendar's.
        expect(root.textContent).not.toContain('Vacation');

        await clickAt(fixture, root, '2026-03-18', 12);
        expect(host.slots).toEqual([]);
        expect(one(root, '[data-slot="scheduler-slot-announcer"]').textContent).toContain('Lunch');
        await clickAt(fixture, root, '2026-03-18', 13);
        expect(host.slots).toHaveLength(1);
    });

    it('lets a day be picked unless blocks cover the whole of it, and survives a block it cannot read', async () => {
        const { fixture, host, root } = await render({
            items: [],
            view: 'month',
            blocks: [
                { start: berlin(18, 12), end: berlin(18, 13), label: 'Lunch' },
                { start: berlin(19, 0), end: berlin(20, 0), label: 'Closed' },
                // The 23-hour day of the spring change, closed from midnight to midnight.
                { start: '2026-03-29', end: '2026-03-30', label: 'Spring' },
                { start: 'soon', end: 'later', label: 'Broken' },
            ],
        });
        const day = (date: string): HTMLElement => one(root, `[data-slot="scheduler-month-cell"][data-date="${date}"]`);
        day('2026-03-19').click();
        day('2026-03-29').click();
        await settle(fixture);
        expect(host.slots).toEqual([]);
        day('2026-03-18').click();
        await settle(fixture);
        expect(host.slots).toHaveLength(1);
    });

    it('lets a developer colour a marking with a class', async () => {
        const style = document.createElement('style');
        style.textContent = '@layer theme, base, components, utilities; @layer utilities { .exam-tint { background: rgb(1, 2, 3); } }';
        document.head.prepend(style);
        const { fixture, host, root } = await render({ items: [], markings: [{ id: 'exams', effect: 'shade', className: 'exam-tint', start: berlin(18, 8), end: berlin(18, 10) }] });
        const colour = (): string => getComputedStyle(one(root, '.exam-tint[data-slot="scheduler-marking"]')).backgroundColor;
        expect(colour()).toBe('rgb(1, 2, 3)');
        host.view.set('month');
        await settle(fixture);
        expect(colour()).toBe('rgb(1, 2, 3)');
        style.remove();
    });

    it('shows where a picked conflict is: stays when its items are on screen, else goes to them', async () => {
        const at = (id: string, day: number): Shift => ({ id, workerId: 'w01', wardId: 'ward-a', startsAt: berlin(day, 8), endsAt: berlin(day, 20), role: 'nurse', breakMin: 0 });
        // Tuesday to Friday, 48 h, and the week starts on Monday with nothing on it.
        const { fixture, host, root } = await render({ items: [at('tue', 17), at('wed', 18), at('thu', 19), at('fri', 20)], rules: [HOURS], view: 'day', date: '2026-03-19' });
        const pick = async (): Promise<void> => {
            one(root, '[data-slot="scheduler-side-panel"] [data-slot="scheduler-conflict"]').click();
            await settle(fixture);
        };
        await pick();
        expect(host.date()).toBe('2026-03-19');
        expect((document.activeElement as HTMLElement).dataset['eventId']).toBe('thu');

        // A month or a list shows many days: what is on it stays put.
        for (const view of ['month', 'agenda'] as const) {
            host.view.set(view);
            host.date.set('2026-03-16');
            await settle(fixture);
            await pick();
            expect(host.date()).toBe('2026-03-16');
        }

        host.view.set('year');
        await settle(fixture);
        one(root, '[data-slot="scheduler-conflicts-button"] button').click();
        await settle(fixture);
        one(document, '[data-slot="popover-content"] [data-slot="scheduler-conflict"]').click();
        await settle(fixture);
        expect([host.view(), host.date()]).toEqual(['day', '2026-03-17']);
        expect((document.activeElement as HTMLElement).dataset['eventId']).toBe('tue');
    });

    it('opens the day of a picked conflict whose items the month folds away', async () => {
        const at = (id: string, workerId: string, hour: number): Shift => ({ id, workerId, wardId: 'ward-a', startsAt: berlin(18, hour), endsAt: berlin(18, hour + 2), role: 'nurse', breakMin: 0 });
        const early = Array.from({ length: 12 }, (...[, index]) => at(`early-${index}`, `e${index}`, 6));
        const { fixture, host, root } = await render({ items: [...early, at('first', 'w1', 20), at('second', 'w1', 21)], overlap: { worker: 'block' }, view: 'month' });
        expect(block(root, 'first')).toBeNull();
        one(root, '[data-slot="scheduler-side-panel"] [data-slot="scheduler-conflict"]').click();
        await settle(fixture);
        await settle(fixture);
        expect([host.view(), host.date()]).toEqual(['day', '2026-03-18']);
        expect((document.activeElement as HTMLElement).dataset['eventId']).toBe('first');
    });

    it('keeps a focus ring on a flagged item', async () => {
        const { root } = await render({ overlap: { worker: 'block' } });
        const flagged = block(root, 'w12-18-split-c');
        const resting = getComputedStyle(flagged).boxShadow;
        flagged.focus({ focusVisible: true } as FocusOptions);
        expect(getComputedStyle(flagged).boxShadow).not.toBe(resting);
    });

    it('tells the consumer when the items of a violation change, and isolates a rule that cannot say how far it reads', async () => {
        const { fixture, host } = await render({ overlap: { worker: 'block' } });
        const before = host.violations;
        host.items.set(ROSTER_SHIFTS.map(each => (each.id === 'w12-18-split-c' ? { ...each, id: 'replacement' } : each)));
        await settle(fixture);
        expect(host.violations).not.toBe(before);
        expect(host.violations[0].occurrenceKeys).toContain('replacement');

        host.rules.set([{ id: 'broken', lookaround: () => { throw new Error('no reach'); }, check: () => [] }]);
        await settle(fixture);
        expect(host.violations.map(each => each.ruleId).sort((a, b) => a.localeCompare(b))).toEqual(['broken', 'overlap:worker']);
    });

    it('draws a scoped block only when every key asked for has it', async () => {
        const vacation = { ...ROSTER_VACATION, start: berlin(18, 0), end: berlin(19, 0) };
        const [key] = vacation.keys!;
        const { fixture, host, root } = await render({ items: [], markings: [vacation] });
        host.filter.set({ [vacation.dimension!]: [key, 'somebody-else'] });
        await settle(fixture);
        expect(all(root, '[data-slot="scheduler-marking"]')).toEqual([]);
        host.filter.set({ [vacation.dimension!]: [key] });
        await settle(fixture);
        expect(all(root, '[data-slot="scheduler-marking"]')).toHaveLength(1);
    });

    it('leaves out what a skip marking cancels, and ghosts it on request', async () => {
        const items = [{ id: 'round', title: 'Ward round', start: berlin(16, 9), end: berlin(16, 10), timeZone: ROSTER_ZONE, rrule: 'FREQ=DAILY;COUNT=3' }];
        const { fixture, host, root } = await render({ adapter: SCHEDULER_EVENT_ADAPTER, items, markings: [{ id: 'holiday', effect: 'skip', label: 'Purim', start: berlin(17, 0), end: berlin(18, 0) }] });
        const shown = (): string[] => all(root, '[data-slot="scheduler-view"] [data-event-id]').map(each => each.closest<HTMLElement>('[data-date]')!.dataset['date']!);
        expect(shown()).toEqual(['2026-03-16', '2026-03-18']);

        host.showSkipped.set(true);
        await settle(fixture);
        const ghost = one(column(root, '2026-03-17'), '[data-event-id][data-skipped]');
        expect(ghost.getAttribute('aria-label')).toContain('Cancelled');
    });

    it('reads a level from the whole of a conflict that began before the period', async () => {
        const at = (id: string, from: string, to: string): Shift => ({ id, workerId: 'w01', wardId: 'ward-a', startsAt: from, endsAt: to, role: 'nurse', breakMin: 0 });
        const items = [at('long', berlin(15, 20), berlin(16, 8)), at('late', berlin(15, 23), berlin(16, 1)), at('before', berlin(15, 23), berlin(15, 23, 30))];
        const { root } = await render({ items, overlap: { worker: { markAt: 2, blockAt: 3 } } });
        expect(block(root, 'long').dataset['severity']).toBe('error');
    });
});
