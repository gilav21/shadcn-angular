import { ChangeDetectionStrategy, Component, ElementRef, Injector, computed, inject, input } from '@angular/core';
import { cn } from '../../../lib/utils';
import { focusAfterRender } from '../scheduler.keyboard';
import { SchedulerStore } from '../scheduler.store';
import { dayStamp, isoDay } from '../scheduler.utils';
import { SchedulerMiniMonthComponent } from './scheduler-mini-month.component';

/** The year view: twelve small months; picking a day opens it. */
@Component({
    selector: 'ui-scheduler-year',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SchedulerMiniMonthComponent],
    template: `
        <div [class]="classes()" data-slot="scheduler-year">
            @for (month of months(); track month.stamp) {
                <section data-slot="scheduler-year-month">
                    <h3 data-slot="scheduler-year-title">{{ month.name }}</h3>
                    <ui-scheduler-mini-month [month]="month.stamp" [busy]="busy()" (pick)="open($event)" (toggleDay)="open($event)" (leave)="moveTo($event)" />
                </section>
            }
        </div>
    `,
    styles: `
        :host {
            display: block;
            flex: 1;
            min-height: 0;
            overflow: auto;
            --_d: var(--density-scheduler, var(--density, 1));
        }

        @layer components {
            [data-slot="scheduler-year"] {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(min(13rem, 100%), 1fr));
                gap: calc(1rem * var(--_d));
                padding: calc(0.75rem * var(--_d));
            }

            [data-slot="scheduler-year-title"] {
                margin-bottom: 0.25rem;
                text-align: center;
                font-size: 0.875rem;
                font-weight: 500;
            }
        }
    `,
})
export class SchedulerYearComponent {
    readonly class = input('');

    protected readonly classes = computed(() => cn(this.class()));
    private readonly store = inject(SchedulerStore);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly injector = inject(Injector);

    protected readonly months = computed(() => {
        const year = new Date(this.store.day()).getUTCFullYear();
        const format = this.store.formatter({ month: 'long' });
        return Array.from({ length: 12 }, (...[, index]) => {
            const stamp = dayStamp(year, index + 1, 1);
            return { stamp, name: format.format(stamp) };
        });
    });

    protected readonly busy = computed(() => this.store.busyDays(this.store.period()));

    protected moveTo(day: number): void {
        if (new Date(day).getUTCFullYear() !== new Date(this.store.day()).getUTCFullYear()) this.store.goToDay(day);
        focusAfterRender(this.element, `[data-date="${isoDay(day)}"]`, this.injector);
    }

    protected open(day: number): void {
        this.store.openDay(day);
    }
}
