import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked, viewChild } from '@angular/core';
import { cn } from '../../../lib/utils';
import type { Occurrence } from '../../../lib/scheduler';
import { VirtualItemDirective, VirtualScrollComponent } from '../../virtual-scroll';
import { SchedulerStore } from '../scheduler.store';
import { DAY, isoDay, onDay } from '../scheduler.utils';
import { SchedulerEventBlockComponent } from './scheduler-event-block.component';

/** A line of the list: a day's heading (`heading`) or one of its items (`wall`). */
interface AgendaRow {
    id: string;
    date: string;
    heading: string;
    wall: Occurrence<unknown> | null;
    /** The item began on an earlier day. */
    continued: boolean;
}

/** The agenda view: the items of the period as a list under their days. */
@Component({
    selector: 'ui-scheduler-agenda',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [VirtualScrollComponent, VirtualItemDirective, SchedulerEventBlockComponent],
    template: `
        <div [class]="classes()" data-slot="scheduler-agenda">
            @if (rows().length > 0) {
                <ui-virtual-scroll class="h-full" data-slot="scheduler-agenda-list" [items]="rows()" [minItemHeight]="36">
                    <ng-template uiVirtualItem let-item>
                        @let row = asRow(item);
                        @if (row.wall) {
                            <div data-slot="scheduler-agenda-item">
                                <ui-scheduler-event-block [wall]="row.wall" [showTime]="!row.continued" [startsBefore]="row.continued" />
                            </div>
                        } @else {
                            <h3 data-slot="scheduler-agenda-day" [attr.data-date]="row.date">{{ row.heading }}</h3>
                        }
                    </ng-template>
                </ui-virtual-scroll>
            } @else {
                <p data-slot="scheduler-empty">{{ store.t().noEvents }}</p>
            }
        </div>
    `,
    styles: `
        :host {
            display: flex;
            flex-direction: column;
            flex: 1;
            min-height: 0;
            --_d: var(--density-scheduler, var(--density, 1));
        }

        [data-slot="scheduler-agenda"] {
            flex: 1;
            min-height: 0;
        }

        [data-slot="scheduler-agenda-list"] {
            display: block;
            height: 100%;
        }

        @layer components {
            [data-slot="scheduler-agenda-day"] {
                padding: calc(0.5rem * var(--_d)) calc(0.75rem * var(--_d)) calc(0.25rem * var(--_d));
                font-size: 0.875rem;
                font-weight: 600;
            }

            [data-slot="scheduler-agenda-item"] {
                padding: calc(0.125rem * var(--_d)) calc(0.75rem * var(--_d));
            }

            [data-slot="scheduler-empty"] {
                padding: calc(2rem * var(--_d));
                text-align: center;
                font-size: 0.875rem;
                color: var(--muted-foreground);
            }
        }
    `,
})
export class SchedulerAgendaComponent {
    readonly class = input('');

    protected readonly classes = computed(() => cn(this.class()));
    protected readonly store = inject(SchedulerStore);
    private readonly list = viewChild(VirtualScrollComponent);

    constructor() {
        // The list is reused from one period to the next, and would keep its scroll position.
        effect(() => {
            this.store.period();
            untracked(() => this.list()?.scrollToTop());
        });
    }

    /** The virtual list hands its item template an untyped value. */
    protected asRow(item: unknown): AgendaRow {
        return item as AgendaRow;
    }

    protected readonly rows = computed<AgendaRow[]>(() => {
        const wall = this.store.wall();
        const { start, end } = this.store.period();
        const rows: AgendaRow[] = [];
        for (let day = start; day < end; day += DAY) {
            const items = onDay(wall, day);
            if (items.length === 0) continue;
            const date = isoDay(day);
            rows.push(
                { id: date, date, heading: this.store.dayName(day), wall: null, continued: false },
                ...items.map(each => ({ id: `${date}/${each.key}`, date, heading: '', wall: each, continued: each.start < day })),
            );
        }
        return rows;
    });
}
