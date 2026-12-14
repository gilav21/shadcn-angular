import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    inject,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { TimelineComponent } from '../timeline.component';

@Component({
    selector: 'ui-timeline-header',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div [class]="classes()" [attr.data-slot]="'timeline-header'">
      <ng-content />
    </div>
  `,
    host: { class: 'contents' },
})
export class TimelineHeaderComponent {
    /** Extra utilities for the narrow gutter column that holds the dot and connector, merged through `cn()` so they override its `flex items-center` and direction. Projecting this component is also what switches the parent `ui-timeline-item` into custom mode and disables its simple-mode inputs. */
    class = input('');

    private readonly timeline = inject(TimelineComponent, { optional: true });

    classes = computed(() =>
        cn(
            'flex items-center',
            this.timeline?.orientation() === 'horizontal' ? 'flex-row' : 'flex-col',
            this.class()
        )
    );
}
