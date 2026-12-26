import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { cn } from '../../../lib/utils';
import type { Occurrence } from '../../../lib/scheduler';
import { worstOf } from '../scheduler.conflicts';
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

    protected readonly classes = computed(() => cn('flex size-full flex-col items-stretch justify-start cursor-pointer overflow-hidden rounded-md text-start outline-none', this.store.itemClass(this.wall().key), this.class()));

    protected readonly template = computed(() => this.store.template(this.wall().item));
    protected readonly context = computed(() => ({ $implicit: this.store.original(this.wall().key) }));
    protected readonly color = computed(() => this.store.color(this.wall().item));
    protected readonly title = computed(() => this.store.adapter().title(this.wall().item));
    protected readonly location = computed(() => this.store.location(this.wall().item));
    protected readonly time = computed(() => (this.wall().allDay ? '' : this.store.time(this.wall().start)));
    private readonly violations = computed(() => this.store.violationsOf(this.wall().key));
    protected readonly severity = computed(() => worstOf(this.violations()));
    protected readonly skipped = computed(() => this.store.isSkipped(this.wall().key));
    protected readonly label = computed(() => {
        const t = this.store.t();
        const continues = this.startsBefore() || this.endsAfter() ? `, ${t.continues}` : '';
        const said = this.store.describe(this.wall()) + continues;
        const names = { error: t.severityError, warning: t.severityWarning, info: t.severityInfo };
        const problems = this.violations().map(each => `. ${names[each.severity]}: ${each.message}`).join('');
        return (this.skipped() ? t.cancelled.replace('{title}', said) : said) + problems;
    });

    protected activate(event: MouseEvent): void {
        // The column behind the block would read the same click as a slot.
        event.stopPropagation();
        // Tapping the mark asks what is wrong, not for the item.
        if ((event.target as Element).closest('[data-slot="scheduler-event-flag"]')) this.store.conflictsOpen.set(true);
        else this.store.activate(this.wall().key, event);
    }
}
