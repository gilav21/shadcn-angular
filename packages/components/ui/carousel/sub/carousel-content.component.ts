import {
    afterNextRender,
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    viewChild,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { CAROUSEL } from '../carousel.component';

@Component({
    selector: 'ui-carousel-content',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div #track [class]="classes()" tabindex="0" [attr.data-slot]="'carousel-content'">
      <ng-content />
    </div>
  `,
    host: { class: 'contents' },
})
export class CarouselContentComponent {
    /**
     * Extra classes merged onto the scrolling track. It is the element that
     * actually scrolls (with hidden scrollbars and mandatory snapping), and it
     * carries a negative start margin that cancels the slides' gutter — so change
     * `-ms-4`/`-mt-4` and the slides' padding together.
     */
    class = input('');
    readonly carousel = inject(CAROUSEL);
    private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');

    private readonly destroyRef = inject(DestroyRef);

    constructor() {
        // After the first render, so the slides are in the track; the server renders no scrolling to follow.
        afterNextRender(() => {
            const track = this.track().nativeElement;
            this.carousel.attachContent(track);
            this.destroyRef.onDestroy(() => this.carousel.detachContent(track));
        });
    }

    classes = computed(() => {
        const isHorizontal = this.carousel.orientation() === 'horizontal';
        return cn(
            'flex',
            isHorizontal ? '-ms-4' : '-mt-4 flex-col',
            'scroll-smooth snap-mandatory scrollbar-hide',
            isHorizontal ? 'overflow-x-auto snap-x' : 'overflow-y-auto snap-y',
            this.class()
        );
    });
}
