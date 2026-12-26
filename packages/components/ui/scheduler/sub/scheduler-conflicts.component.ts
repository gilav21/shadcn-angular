import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { cn } from '../../../lib/utils';
import type { ShownConflict } from '../scheduler.conflicts';
import { SchedulerStore } from '../scheduler.store';

interface ConflictGroup {
    id: string;
    title: string;
    conflicts: ShownConflict[];
}

/** What the rules found in the visible period, grouped by rule and level, worst first. Activating one goes to it. */
@Component({
    selector: 'ui-scheduler-conflicts',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './scheduler-conflicts.component.html',
    styleUrl: './scheduler-conflicts.component.css',
})
export class SchedulerConflictsComponent {
    readonly class = input('');

    protected readonly classes = computed(() => cn('flex flex-col gap-2 text-sm', this.class()));
    protected readonly store = inject(SchedulerStore);

    protected readonly groups = computed<ConflictGroup[]>(() => {
        const groups = new Map<string, ConflictGroup>();
        for (const conflict of this.store.conflicts()) {
            const { ruleId, ruleLabel, level } = conflict.violation;
            const id = `${ruleId}|${level?.index ?? ''}`;
            // The `overlap` shorthand's rules are unnamed, and their level labels are action names.
            const title = ruleId.startsWith('overlap:') ? this.store.t().overlap : [ruleLabel ?? ruleId, level?.label].filter(Boolean).join(' · ');
            const group = groups.get(id) ?? { id, title, conflicts: [] };
            group.conflicts.push(conflict);
            groups.set(id, group);
        }
        return [...groups.values()];
    });

    protected readonly severityNames = computed(() => {
        const t = this.store.t();
        return { error: t.severityError, warning: t.severityWarning, info: t.severityInfo };
    });
}
