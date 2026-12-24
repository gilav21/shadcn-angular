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
            @if (store.inputs.sidePanel() && store.narrow()) {
                <ui-button data-slot="scheduler-panel-button" variant="ghost" size="icon-sm" class="pointer-coarse:size-11" [ariaLabel]="store.t().sidePanel" (clicked)="store.panelOpen.set(true)">
                    <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>
                </ui-button>
            }
            <ui-button variant="outline" size="sm" class="pointer-coarse:h-11" (clicked)="store.goToday()">{{ store.t().today }}</ui-button>
            <ui-button variant="ghost" size="icon-sm" class="pointer-coarse:size-11" [ariaLabel]="store.t().previous" (clicked)="store.step(-1)">
                <svg class="size-4 rtl:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
            </ui-button>
            <ui-button variant="ghost" size="icon-sm" class="pointer-coarse:size-11" [ariaLabel]="store.t().next" (clicked)="store.step(1)">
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
