import {
    Component,
    ChangeDetectionStrategy,
    inject,
    input,
    effect,
    untracked,
    ElementRef,
    OnDestroy,
} from '@angular/core';
import { isTouchDevice } from '../../../lib/touch';
import { describeBy } from '../../../lib/a11y';
import { HoverCardComponent } from '../hover-card.component';

@Component({
    selector: 'ui-hover-card-trigger',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <span
      [class]="class()"
      tabindex="0"
      (mouseenter)="onMouseEnter()"
      (mouseleave)="onMouseLeave()"
      (click)="onClick($event)"
      (keydown.enter)="onClick($event)"
      (keydown.space)="onClick($event)"
      [attr.data-slot]="'hover-card-trigger'"
    >
      <ng-content />
    </span>
  `,
    host: { class: 'contents' },
})
export class HoverCardTriggerComponent implements OnDestroy {
    private readonly hoverCard = inject(HoverCardComponent, { optional: true });
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private undescribe?: () => void;

    constructor() {
        effect(() => {
            const open = this.hoverCard?.open() ?? false;
            untracked(() => {
                this.undescribe?.();
                this.undescribe = open && this.hoverCard ? describeBy(this.host, this.hoverCard.contentId) : undefined;
            });
        });
    }

    ngOnDestroy(): void {
        this.undescribe?.();
    }

    /** Extra classes for the focusable wrapper around the projected trigger. */
    readonly class = input('');

    /**
     * Opens the card after the hover delay; keyboard focus opens it too (handled
     * by `ui-hover-card`). Ignored on touch devices, where {@link onClick} owns
     * the interaction.
     */
    onMouseEnter(): void {
        if (isTouchDevice()) return;
        this.hoverCard?.pointerEntered();
        this.hoverCard?.show();
    }

    /**
     * Schedules the delayed close on pointer leave, leaving time to move onto the
     * card itself. Ignored on touch devices.
     */
    onMouseLeave(): void {
        if (isTouchDevice()) return;
        this.hoverCard?.pointerLeft();
    }

    /**
     * Touch alternative to hover: on a touch device a tap (or Enter/Space)
     * toggles the card immediately and a tap outside closes it; on a pointer
     * device it is a no-op, since hover already opens it. `preventDefault()`
     * suppresses
     * the projected content's own default action, so do not wrap a link or
     * submit button you still need to activate on touch.
     */
    onClick(event: Event): void {
        if (!isTouchDevice()) return;
        event.preventDefault();
        this.hoverCard?.toggle();
    }
}
