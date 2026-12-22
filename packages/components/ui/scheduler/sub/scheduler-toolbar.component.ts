import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { cn } from '../../../lib/utils';
import { SchedulerStore } from '../scheduler.store';
import { SchedulerNavComponent } from './scheduler-nav.component';
import { SchedulerViewSwitcherComponent } from './scheduler-view-switcher.component';

/**
 * The bar above the calendar. Empty, it holds the navigation, the view
 * switcher and the zone; with content, the content replaces them.
 */
@Component({
    selector: 'ui-scheduler-toolbar',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SchedulerNavComponent, SchedulerViewSwitcherComponent],
    template: `
        <div [class]="classes()" data-slot="scheduler-toolbar">
            <ng-content>
                <ui-scheduler-nav />
                <div class="flex flex-wrap items-center gap-2">
                    <span data-slot="scheduler-zone-label" class="text-muted-foreground text-xs">{{ store.zone() }}</span>
                    <ui-scheduler-view-switcher />
                </div>
            </ng-content>
        </div>
    `,
    host: { class: 'contents' },
})
export class SchedulerToolbarComponent {
    protected readonly store = inject(SchedulerStore);
    readonly class = input('');
    protected readonly classes = computed(() => cn('flex flex-wrap items-center justify-between gap-2 border-b p-2', this.class()));
}
