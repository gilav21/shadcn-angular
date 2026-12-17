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
    selector: 'ui-timeline-connector',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div [class]="classes()" [attr.data-slot]="'timeline-connector'"></div>
  `,
    styleUrl: './timeline-connector.component.css',
    host: { class: 'contents' },
})
export class TimelineConnectorComponent {
    /** Extra utilities for the connector bar itself, merged through `cn()` so they override its defaults — this is how you recolour it (it is `bg-border` by default), change its thickness, or retune the offsets that assume a 24px {@link TimelineDotComponent} before it. The bar is absolutely positioned, so its containing item must stay `relative`. It is hidden on the last item of a timeline; `class="block"` shows it there. */
    class = input('');

    private readonly timeline = inject(TimelineComponent, { optional: true });

    classes = computed(() =>
        cn(
            'absolute bg-border',
            this.timeline?.orientation() === 'horizontal'
                ? 'start-6 top-[11px] h-0.5 w-[calc(100%-24px)]'
                : 'top-6 h-[calc(100%-24px)] w-0.5',
            this.class()
        )
    );
}
