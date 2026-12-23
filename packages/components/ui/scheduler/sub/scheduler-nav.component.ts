import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { SchedulerStore } from '../scheduler.store';

/** Today, Previous, Next and the period's title. */
@Component({
    selector: 'ui-scheduler-nav',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ButtonComponent],
    template: `
        <div [class]="classes()" data-slot="scheduler-nav">
            <ui-button variant="outline" size="sm" (clicked)="store.goToday()">{{ store.t().today }}</ui-button>
            <ui-button variant="ghost" size="icon-sm" [ariaLabel]="store.t().previous" (clicked)="store.step(-1)">
                <svg class="size-4 rtl:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
            </ui-button>
            <ui-button variant="ghost" size="icon-sm" [ariaLabel]="store.t().next" (clicked)="store.step(1)">
                <svg class="size-4 rtl:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
            </ui-button>
            <span data-slot="scheduler-title" class="min-w-0 truncate text-sm font-semibold sm:text-base">{{ store.title() }}</span>
        </div>
    `,
    host: { class: 'contents' },
})
export class SchedulerNavComponent {
    protected readonly store = inject(SchedulerStore);
    readonly class = input('');
    protected readonly classes = computed(() => cn('flex min-w-0 flex-wrap items-center gap-1', this.class()));
}
