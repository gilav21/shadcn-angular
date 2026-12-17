import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    signal,
    inject,
    ElementRef,
    effect,
    ViewChild,
    AfterViewInit,
} from '@angular/core';
import { cn, getClippingRect } from '../../../lib/utils';
import { HoverCardComponent } from '../hover-card.component';

@Component({
    selector: 'ui-hover-card-content',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrl: './hover-card-content.component.css',
    template: `
    @if (hoverCard?.open()) {
      <div
        #contentEl
        [class]="classes()"
        [style]="positionStyles()"
        [attr.data-state]="hoverCard?.open() ? 'open' : 'closed'"
        [attr.data-side]="actualSide()"
        [attr.data-slot]="'hover-card-content'"
        [attr.id]="hoverCard?.contentId"
        (mouseenter)="onMouseEnter()"
        (mouseleave)="onMouseLeave()"
      >
        @if (title()) {
          <div class="space-y-1" [attr.data-slot]="'hover-card-simple-content'">
            <h4 class="text-sm font-semibold">{{ title() }}</h4>
            @if (description()) {
              <p class="text-sm text-muted-foreground">{{ description() }}</p>
            }
          </div>
        }
        <ng-content />
      </div>
    }
  `,
    host: { class: 'contents' },
})
export class HoverCardContentComponent implements AfterViewInit {
    readonly hoverCard = inject(HoverCardComponent, { optional: true });

    /**
     * Extra classes merged onto the card. Applied last, so a `w-*` utility
     * overrides the default `w-64`; avoid positioning utilities, which fight the
     * {@link side}/{@link align} classes and the overflow nudge.
     */
    class = input('');
    /**
     * Horizontal anchoring against the trigger. Only a starting point: if the
     * card would overflow its clipping ancestor it is nudged back in by a
     * `translateX` after render.
     */
    align = input<'start' | 'center' | 'end'>('center');
    /**
     * Preferred vertical side. Flipped automatically to the opposite side when
     * the card would overflow; the resolved side is written to `data-side`,
     * which drives the slide-in animation.
     */
    side = input<'top' | 'bottom'>('bottom');
    /**
     * Simple mode: renders a heading (plus {@link description}) above any
     * projected content. Leave unset to supply the whole card body yourself.
     */
    title = input<string>();
    /** Simple-mode body text. Only rendered when {@link title} is also set. */
    description = input<string>();

    @ViewChild('contentEl') contentEl?: ElementRef<HTMLElement>;

    private readonly adjustedPosition = signal<{
        offsetX: number;
        offsetY: number;
        actualSide: 'top' | 'bottom';
    }>({ offsetX: 0, offsetY: 0, actualSide: 'bottom' });

    /** The side the card actually opened on after flipping, reflected as `data-side` so the `data-[side=…]:` slide-in classes apply. */
    protected readonly actualSide = computed(() => this.adjustedPosition().actualSide);

    constructor() {
        effect(() => {
            if (this.hoverCard?.open()) {
                this.adjustedPosition.set({
                    offsetX: 0,
                    offsetY: 0,
                    actualSide: this.side(),
                });
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        this.calculatePosition();
                    });
                });
            }
        });
    }

    ngAfterViewInit(): void {
        if (this.hoverCard?.open()) {
            this.calculatePosition();
        }
    }

    private calculatePosition(): void {
        if (!this.contentEl?.nativeElement) return;

        const content = this.contentEl.nativeElement;
        const rect = content.getBoundingClientRect();
        const boundary = getClippingRect(content);

        let offsetX = 0;
        const offsetY = 0;
        let actualSide = this.side();

        if (rect.right > boundary.right) {
            offsetX = boundary.right - rect.right - 8;
        } else if (rect.left < boundary.left) {
            offsetX = boundary.left - rect.left + 8;
        }

        if (actualSide === 'bottom' && rect.bottom > boundary.bottom) {
            actualSide = 'top';
        } else if (actualSide === 'top' && rect.top < boundary.top) {
            actualSide = 'bottom';
        }

        this.adjustedPosition.set({ offsetX, offsetY, actualSide });
    }

    /**
     * Keeps the card open when the pointer moves from the trigger onto it, by
     * cancelling the close scheduled on the trigger's mouseleave.
     */
    onMouseEnter(): void {
        this.hoverCard?.pointerEntered();
        this.hoverCard?.cancelClose();
    }

    /** Re-arms the delayed close when the pointer leaves the card itself. */
    onMouseLeave(): void {
        this.hoverCard?.pointerLeft();
    }

    positionStyles = computed(() => {
        const pos = this.adjustedPosition();
        return `transform: translateX(${pos.offsetX}px);`;
    });

    classes = computed(() => {
        const alignClasses = {
            start: 'start-0',
            center: 'left-1/2 -translate-x-1/2',
            end: 'end-0',
        };
        const pos = this.adjustedPosition();
        const sideClasses = {
            top: 'bottom-full mb-2',
            bottom: 'top-full mt-2',
        };

        return cn(
            'absolute z-50 w-64 max-w-[calc(100vw-16px)] rounded-md border bg-popover text-popover-foreground shadow-md outline-none',
            'animate-in fade-in-0 zoom-in-95',
            'data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2',
            sideClasses[pos.actualSide],
            alignClasses[this.align()],
            this.class()
        );
    });
}
