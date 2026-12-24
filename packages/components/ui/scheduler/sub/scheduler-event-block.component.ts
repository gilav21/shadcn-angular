import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { cn } from '../../../lib/utils';
import type { Occurrence } from '../../../lib/scheduler';
import { SchedulerStore } from '../scheduler.store';

/** One event as a button: in a day column (`timed`) or as a bar of the all-day row. */
@Component({
    selector: 'ui-scheduler-event-block',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet],
    templateUrl: './scheduler-event-block.component.html',
    styleUrl: './scheduler-event-block.component.css',
})
export class SchedulerEventBlockComponent {
    private readonly store = inject(SchedulerStore);

    /** The occurrence on the display zone's clock. */
    readonly wall = input.required<Occurrence<unknown>>();
    readonly timed = input(false);
    /** Writes the start time before the title, for timed items shown as a single line. */
    readonly showTime = input(false, { transform: booleanAttribute });
    readonly startsBefore = input(false);
    readonly endsAfter = input(false);
    readonly class = input('');

    protected readonly classes = computed(() => cn('flex size-full flex-col items-stretch justify-start cursor-pointer overflow-hidden rounded-md text-start outline-none', this.class()));

    protected readonly template = computed(() => this.store.template(this.wall().item));
    protected readonly context = computed(() => ({ $implicit: this.store.original(this.wall().key) }));
    protected readonly color = computed(() => this.store.color(this.wall().item));
    protected readonly title = computed(() => this.store.adapter().title(this.wall().item));
    protected readonly location = computed(() => this.store.location(this.wall().item));
    protected readonly time = computed(() => (this.wall().allDay ? '' : this.store.time(this.wall().start)));
    protected readonly label = computed(() => {
        const continues = this.startsBefore() || this.endsAfter() ? `, ${this.store.t().continues}` : '';
        return this.store.describe(this.wall()) + continues;
    });

    protected activate(event: MouseEvent): void {
        // The column behind the block would read the same click as a slot.
        event.stopPropagation();
        this.store.activate(this.wall().key, event);
    }
}
