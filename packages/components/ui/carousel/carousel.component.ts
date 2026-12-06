import { DOCUMENT } from '@angular/common';
import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    signal,
    inject,
    ElementRef,
    OnDestroy,
    InjectionToken,
    forwardRef,
} from '@angular/core';
import { ARROW_KEY_USERS_SELECTOR, startedWithin } from '../../lib/a11y';
import { cn, isRtl } from '../../lib/utils';
import { createMutationObserver, createResizeObserver } from '../../lib/observers';
import { createLocaleSelector, type LocaleInput } from '../../lib/i18n';
import { CAROUSEL_LOCALES, type CarouselLocale } from './carousel.locales';

type CarouselOrientation = 'horizontal' | 'vertical';

export const CAROUSEL = new InjectionToken<CarouselComponent>('CAROUSEL');

@Component({
    selector: 'ui-carousel',
    changeDetection: ChangeDetectionStrategy.OnPush,
    // No `provideComponentLocale` here: `providers` reach the projected slides,
    // so a calendar or table inside a slide would take the carousel's language
    // instead of the app's. The carousel's own parts read its `locale` through
    // `inheritLocale` and need no re-broadcast.
    providers: [{ provide: CAROUSEL, useExisting: forwardRef(() => CarouselComponent) }],
    template: `
    <div
      [class]="classes()"
      [attr.data-slot]="'carousel'"
      [attr.data-orientation]="orientation()"
      role="region"
      [attr.aria-roledescription]="t().carousel"
      (keydown)="onKeydown($event)"
    >
      <ng-content />
    </div>
  `,
    host: { class: 'contents' },
})
export class CarouselComponent implements OnDestroy {
    /** Extra classes merged onto the `relative` root. Keep it positioned — the previous/next buttons are absolutely placed against it, and on desktop they sit just outside its edges. */
    class = input('');
    /**
     * Scroll axis. Also decides which arrow keys page the carousel and where the
     * previous/next buttons are placed (sides when horizontal, above and below —
     * rotated — when vertical). The horizontal form is RTL-aware: direction is
     * detected from the document and the buttons swap behaviour accordingly.
     */
    orientation = input<CarouselOrientation>('horizontal');
    /**
     * Locale dictionary or registry key for the region's and slides' role
     * descriptions and the previous/next labels; every sub-component inherits
     * it. Falls back to `UI_LOCALE_ID` when not set.
     */
    readonly locale = input<LocaleInput<CarouselLocale>>();
    protected readonly t = createLocaleSelector(this.locale, CAROUSEL_LOCALES);
    private readonly rootEl = inject(ElementRef<HTMLElement>);
    private readonly document = inject(DOCUMENT);

    rtl = signal(false);
    private readonly dirObserver: MutationObserver | null = null;

    canScrollPrev = signal(false);
    canScrollNext = signal(true);
    currentIndex = signal(0);

    private scrollContainer: HTMLElement | null = null;
    private releaseContent: (() => void) | null = null;

    constructor() {
        this.updateRtlState();
        // Watches the document it was given, not the global: this runs in the constructor, which a
        // server renders too, where neither the global `document` nor `MutationObserver` exists.
        this.dirObserver = createMutationObserver(() => this.updateRtlState());
        this.dirObserver?.observe(this.document.documentElement, {
            attributes: true,
            attributeFilter: ['dir']
        });
    }

    private updateRtlState(): void {
        this.rtl.set(isRtl(this.rootEl?.nativeElement));
        this.updateScrollState();
    }

    classes = computed(() => cn(
        'relative',
        this.class()
    ));

    /**
     * Called by `ui-carousel-content` once its scrolling track is in the page,
     * whenever that is: the content may sit behind an `@if` and arrive late. The
     * carousel follows the track's scrolling, its size, and slides being added or
     * removed, and replaces any track it followed before.
     */
    attachContent(track: HTMLElement): void {
        this.releaseContent?.();
        this.scrollContainer = track;

        const update = (): void => this.updateScrollState();
        track.addEventListener('scroll', update);
        const resizeObserver = createResizeObserver(update);
        resizeObserver?.observe(track);
        // A slide added or removed changes how far the track scrolls, not the size of its box.
        const mutationObserver = createMutationObserver(update);
        mutationObserver?.observe(track, { childList: true, subtree: true });

        this.releaseContent = () => {
            track.removeEventListener('scroll', update);
            resizeObserver?.disconnect();
            mutationObserver?.disconnect();
            this.releaseContent = null;
            this.scrollContainer = null;
        };
        this.updateRtlState();
    }

    /** Called by `ui-carousel-content` when it is destroyed; ignored for a track that has already been replaced. */
    detachContent(track: HTMLElement): void {
        if (this.scrollContainer === track) this.releaseContent?.();
    }

    ngOnDestroy(): void {
        this.releaseContent?.();
        this.dirObserver?.disconnect();
    }

    /**
     * Recomputes `canScrollPrev`, `canScrollNext` and `currentIndex` from the
     * content element's live scroll metrics. Wired to the content's scroll and
     * resize events and to slides being added or removed; call it manually for
     * any other change to the track. `currentIndex` assumes uniformly sized slides, since it is
     * derived from the first slide's dimensions.
     */
    updateScrollState(): void {
        if (!this.scrollContainer) return;

        const isHorizontal = this.orientation() === 'horizontal';

        if (isHorizontal) {
            const scrollLeft = this.scrollContainer.scrollLeft;
            const scrollWidth = this.scrollContainer.scrollWidth;
            const clientWidth = this.scrollContainer.clientWidth;
            const maxScroll = scrollWidth - clientWidth;

            const normalizedScroll = Math.abs(scrollLeft);

            const atStart = normalizedScroll < 1;
            const atEnd = normalizedScroll >= maxScroll - 1;

            this.canScrollPrev.set(!atStart);
            this.canScrollNext.set(!atEnd);

            const items = this.scrollContainer.querySelectorAll('[data-slot="carousel-item"]');
            if (items.length > 0) {
                const itemWidth = (items[0] as HTMLElement).offsetWidth;
                if (itemWidth > 0) {
                    this.currentIndex.set(Math.round(normalizedScroll / itemWidth));
                }
            }
        } else {
            const scrollTop = this.scrollContainer.scrollTop;
            const scrollHeight = this.scrollContainer.scrollHeight;
            const clientHeight = this.scrollContainer.clientHeight;

            this.canScrollPrev.set(scrollTop > 1);
            this.canScrollNext.set(scrollTop < scrollHeight - clientHeight - 1);

            const items = this.scrollContainer.querySelectorAll('[data-slot="carousel-item"]');
            if (items.length > 0) {
                const itemHeight = (items[0] as HTMLElement).offsetHeight;
                if (itemHeight > 0) {
                    this.currentIndex.set(Math.round(scrollTop / itemHeight));
                }
            }
        }
    }

    /** Smooth-scrolls back by one full viewport of the content, flipping sign in RTL. A no-op while there is no `ui-carousel-content` in the page (it may sit behind an `@if` and attach late). */
    scrollPrev(): void {
        if (!this.scrollContainer) return;

        const isHorizontal = this.orientation() === 'horizontal';
        const scrollAmount = isHorizontal ? this.scrollContainer.clientWidth : this.scrollContainer.clientHeight;
        const direction = (isHorizontal && this.rtl()) ? 1 : -1;

        this.scrollContainer.scrollBy({
            [isHorizontal ? 'left' : 'top']: scrollAmount * direction,
            behavior: 'smooth'
        });
    }

    /** Smooth-scrolls forward by one full viewport of the content, flipping sign in RTL. Pages by viewport, not by slide, so it moves several slides at once when they are narrower than the viewport. */
    scrollNext(): void {
        if (!this.scrollContainer) return;

        const isHorizontal = this.orientation() === 'horizontal';
        const scrollAmount = isHorizontal ? this.scrollContainer.clientWidth : this.scrollContainer.clientHeight;
        const direction = (isHorizontal && this.rtl()) ? -1 : 1;

        this.scrollContainer.scrollBy({
            [isHorizontal ? 'left' : 'top']: scrollAmount * direction,
            behavior: 'smooth'
        });
    }

    /** Smooth-scrolls a specific slide into view by its position in the DOM. Out-of-range indices are ignored. Use it to wire up dot indicators. */
    scrollTo(index: number): void {
        if (!this.scrollContainer) return;

        const items = this.scrollContainer.querySelectorAll('[data-slot="carousel-item"]');
        const item = items[index] as HTMLElement;
        if (item) {
            // Optional call: jsdom (a consumer's unit tests) has no scrollIntoView.
            item.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'start' });
        }
    }

    /**
     * Keyboard paging on the carousel region: Left/Right when horizontal, Up/Down
     * when vertical. The default is prevented so the keys page the carousel
     * instead of scrolling the page. A key follows the side it names, so in a
     * right-to-left carousel ArrowLeft goes the way the left-hand button does.
     * A key that comes from a field or widget inside a slide (a text box, a
     * slider, a radio group) is that control's, and is left alone, and so is a
     * key with Alt, Ctrl or Meta held (Alt+Arrow is the browser's Back/Forward).
     */
    onKeydown(event: KeyboardEvent): void {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || startedWithin(event, ARROW_KEY_USERS_SELECTOR)) return;

        const step = this.stepForKey(event.key);
        if (step === null) return;
        event.preventDefault();
        if (step === 'next') this.scrollNext();
        else this.scrollPrev();
    }

    private stepForKey(key: string): 'previous' | 'next' | null {
        if (this.orientation() === 'vertical') {
            if (key === 'ArrowUp') return 'previous';
            return key === 'ArrowDown' ? 'next' : null;
        }
        const towardStart = this.rtl() ? 'ArrowRight' : 'ArrowLeft';
        const towardEnd = this.rtl() ? 'ArrowLeft' : 'ArrowRight';
        if (key === towardStart) return 'previous';
        return key === towardEnd ? 'next' : null;
    }
}
