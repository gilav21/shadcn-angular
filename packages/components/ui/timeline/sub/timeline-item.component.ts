import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    signal,
    ContentChild,
    AfterContentInit,
    inject,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { TimelineHeaderComponent } from './timeline-header.component';
import { TimelineContentComponent } from './timeline-content.component';
import { TimelineDotComponent, type TimelineDotVariant } from './timeline-dot.component';
import { TimelineConnectorComponent } from './timeline-connector.component';
import { TimelineTitleComponent } from './timeline-title.component';
import { TimelineDescriptionComponent } from './timeline-description.component';
import { TimelineTimeComponent } from './timeline-time.component';
import { TimelineComponent } from '../timeline.component';

@Component({
    selector: 'ui-timeline-item',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        TimelineHeaderComponent,
        TimelineDotComponent,
        TimelineConnectorComponent,
        TimelineContentComponent,
        TimelineTitleComponent,
        TimelineDescriptionComponent,
        TimelineTimeComponent,
    ],
    template: `
    <div
      [class]="classes()"
      data-slot="timeline-item"
      [attr.role]="timeline ? 'listitem' : null"
      [attr.data-orientation]="orientation()"
    >
      @if (hasCustomContent()) {
        <!-- Custom mode: render projected content -->
        <ng-content />
      } @else {
        <!-- Simple mode: render default structure from inputs -->
        <ui-timeline-header>
          <ui-timeline-dot [variant]="variant()" />
          @if (showConnector()) {
            <ui-timeline-connector />
          }
        </ui-timeline-header>
        <ui-timeline-content>
          @if (title()) {
            <ui-timeline-title>{{ title() }}</ui-timeline-title>
          }
          @if (description()) {
            <ui-timeline-description>{{ description() }}</ui-timeline-description>
          }
          @if (time()) {
            <ui-timeline-time>{{ time() }}</ui-timeline-time>
          }
        </ui-timeline-content>
      }
    </div>
  `,
    styleUrl: './timeline-item.component.css',
    host: { class: 'contents' },
})
export class TimelineItemComponent implements AfterContentInit {
    /** Extra utilities for the item's row wrapper, merged through `cn()` so they override the built-in layout — this is where you change the gap between dot and content. The spacing to the next item comes from the component stylesheet (every item but the last), so a `pb-*` (horizontal: `pe-*`) utility passed here overrides it. */
    class = input('');

    /**
     * Simple-mode heading, rendered as an `h4`.
     *
     * Ignored — along with {@link description}, {@link time}, {@link variant} and
     * {@link showConnector} — as soon as a `ui-timeline-header` or
     * `ui-timeline-content` is projected, because {@link hasCustomContent} then
     * swaps the whole default structure for the projected content.
     */
    title = input<string>();
    /** Simple-mode body text under the {@link title}, rendered as a muted `p`. Omitted entirely when empty, and ignored in custom mode (see {@link title}). */
    description = input<string>();
    /** Simple-mode timestamp rendered as a plain `time` element below the {@link description}; pass an already-formatted string — no date parsing or `datetime` attribute is applied. Ignored in custom mode (see {@link title}). */
    time = input<string>();
    /** Colour scheme of the simple-mode dot: `'default'` is a hollow bordered circle, `'filled'`/`'outline'` follow the primary colour, and `'success'`/`'error'`/`'warning'` are status colours. Mirrors {@link TimelineDotComponent}'s variant, and is ignored in custom mode (see {@link title}) — project a `ui-timeline-dot` and set its own `variant` instead. */
    variant = input<TimelineDotVariant>('default');
    /** Whether the simple-mode line to the next item is drawn (default `true`). The last item of a timeline hides it by itself. Ignored in custom mode (see {@link title}). */
    showConnector = input(true);

    // Content detection - use forwardRef since components are declared after
    @ContentChild(TimelineHeaderComponent) customHeader?: TimelineHeaderComponent;
    @ContentChild(TimelineContentComponent) customContent?: TimelineContentComponent;

    private readonly _hasCustomContent = signal(false);
    hasCustomContent = this._hasCustomContent.asReadonly();

    ngAfterContentInit(): void {
        this._hasCustomContent.set(!!this.customHeader || !!this.customContent);
    }

    protected readonly timeline = inject(TimelineComponent, { optional: true });
    protected readonly orientation = computed(() => this.timeline?.orientation() ?? 'vertical');

    classes = computed(() =>
        cn(
            'relative flex',
            this.orientation() === 'horizontal' ? 'min-w-0 flex-1 flex-col gap-2 break-words' : 'gap-4',
            this.class()
        )
    );
}
