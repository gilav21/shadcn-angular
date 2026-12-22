import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from '../../select';
import { SchedulerStore } from '../scheduler.store';
import type { SchedulerView } from '../scheduler.types';

/** The view buttons; a select below `sm`, where they would not fit. */
@Component({
    selector: 'ui-scheduler-view-switcher',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ButtonComponent, SelectComponent, SelectTriggerComponent, SelectValueComponent, SelectContentComponent, SelectItemComponent],
    template: `
        <div [class]="classes()" data-slot="scheduler-view-switcher" role="group" [attr.aria-label]="store.t().view">
            <div class="hidden flex-wrap gap-1 sm:flex">
                @for (option of options(); track option.view) {
                    <ui-button size="sm" [variant]="option.view === store.view() ? 'secondary' : 'ghost'"
                               [aria-pressed]="option.view === store.view()" [attr.data-view]="option.view" (clicked)="store.setView(option.view)">
                        {{ option.label }}
                    </ui-button>
                }
            </div>
            <ui-select class="sm:hidden" [value]="store.view()" [ariaLabel]="store.t().view" (valueChange)="pick($event)">
                <ui-select-trigger class="w-36">
                    <ui-select-value />
                </ui-select-trigger>
                <ui-select-content>
                    @for (option of options(); track option.view) {
                        <ui-select-item [value]="option.view">{{ option.label }}</ui-select-item>
                    }
                </ui-select-content>
            </ui-select>
        </div>
    `,
    host: { class: 'contents' },
})
export class SchedulerViewSwitcherComponent {
    protected readonly store = inject(SchedulerStore);
    /** The views offered; default: the shell's `views`. */
    readonly views = input<readonly SchedulerView[]>();
    readonly class = input('');
    protected readonly classes = computed(() => cn('flex items-center', this.class()));

    protected readonly options = computed(() => {
        const t = this.store.t();
        const count = this.store.viewOptions().dayCount;
        return (this.views() ?? this.store.inputs.views()).map(view => ({
            view,
            label: view === 'days' ? t.days.replace('{count}', String(count)) : t[view],
        }));
    });

    protected pick(value: unknown): void {
        if (typeof value === 'string' && value) this.store.setView(value as SchedulerView);
    }
}
