import {
    Component,
    ChangeDetectionStrategy,
    ElementRef,
    afterNextRender,
    inject,
    signal,
    input,
} from '@angular/core';
import { EMOJI_PICKER } from '../emoji-picker.component';
import { hasInteractiveContent } from '../../../lib/a11y';

@Component({
    selector: 'ui-emoji-picker-trigger',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <span
            [class]="class()"
            [attr.tabindex]="wrapsInteractive() ? null : 0"
            [attr.role]="wrapsInteractive() ? null : 'button'"
            (click)="onClick($event)"
            (keydown.enter)="onKeydown($event)"
            (keydown.space)="onKeydown($event)"
            [attr.data-slot]="'emoji-picker-trigger'"
        >
            <ng-content />
        </span>
    `,
    host: { class: 'contents' },
})
export class EmojiPickerTriggerComponent {
    /** Extra classes for the element that wraps the projected trigger. */
    readonly class = input('');

    private readonly picker = inject(EMOJI_PICKER, { optional: true });
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /** See `lib/a11y.ts` — stays transparent when the projected content is already a control. */
    readonly wrapsInteractive = signal(false);

    constructor() {
        afterNextRender(() => {
            this.wrapsInteractive.set(hasInteractiveContent(this.host.nativeElement));
        });
    }

    /**
     * Toggles the parent picker and stops propagation, so an ancestor's click
     * handler does not also run. The popups' outside-click listeners run in the
     * capture phase, so they still see this click.
     */
    onClick(event: Event): void {
        event.stopPropagation();
        this.picker?.toggle();
    }

    /**
     * `Enter`/`Space` activation for the synthesized button. Ignores keys that bubbled
     * from projected content — when {@link wrapsInteractive} is true that inner control
     * fires its own click, and handling both would toggle twice. `preventDefault()`
     * keeps `Space` from scrolling the page.
     */
    onKeydown(event: Event): void {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        this.onClick(event);
    }
}
