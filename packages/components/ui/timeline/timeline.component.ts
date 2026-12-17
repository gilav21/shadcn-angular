import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
} from '@angular/core';
import { cn } from '../../lib/utils';

export type TimelineOrientation = 'vertical' | 'horizontal';

@Component({
    selector: 'ui-timeline',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div [class]="classes()" [attr.data-slot]="'timeline'" role="list">
      <ng-content />
    </div>
  `,
    styleUrl: './timeline.component.css',
    host: { class: 'block' },
})
export class TimelineComponent {
    /** Extra utilities for the timeline's own wrapper `div` (the flex container the items lay out in), merged through `cn()` so they win over the built-in `relative` / `flex` defaults. */
    class = input('');
    /**
     * `'vertical'` (default) stacks the items with the line running down their
     * start side; `'horizontal'` puts them side by side in equal columns with the
     * line running between the dots. Items and their parts follow it by themselves.
     */
    orientation = input<TimelineOrientation>('vertical');

    classes = computed(() =>
        cn(
            'relative',
            this.orientation() === 'vertical' ? 'flex flex-col' : 'flex flex-row',
            this.class()
        )
    );
}
