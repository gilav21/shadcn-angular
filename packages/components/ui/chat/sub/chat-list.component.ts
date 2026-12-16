import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  ViewChild,
  ElementRef,
  effect,
  afterRenderEffect,
  signal,
  AfterViewInit,
  OnDestroy,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { createResizeObserver } from '../../../lib/observers';
import { createLocaleSelector, type LocaleInput } from '../../../lib/i18n';
import { ScrollAreaComponent } from '../../scroll-area';
import { ButtonComponent } from '../../button';
import { CHAT_LOCALES, type ChatLocale } from '../chat.locales';

/** How far from the end still counts as "at the bottom": fractional zoom leaves a pixel or so over. */
const BOTTOM_TOLERANCE = 2;

function isAtBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_TOLERANCE;
}

@Component({
  selector: 'ui-chat-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollAreaComponent, ButtonComponent],
  host: {
    'class': 'relative flex flex-col flex-1 overflow-hidden'
  },
  template: `
    <ui-scroll-area [class]="classes()" [attr.data-slot]="'chat-list'">
      <div #content class="p-4 flex flex-col" role="log">
        <ng-content />
      </div>
    </ui-scroll-area>
    @if (autoScroll() && !pinned()) {
      <div class="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
        <ui-button
          class="pointer-events-auto"
          variant="secondary"
          size="icon"
          [ariaLabel]="t().jumpToLatest"
          (click)="jumpToLatest()"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true">
            <path d="M12 5v14"/>
            <path d="m19 12-7 7-7-7"/>
          </svg>
        </ui-button>
      </div>
    }
  `,
})
export class ChatListComponent implements AfterViewInit, OnDestroy {
  /**
   * Keeps the list on the newest message while the reader is at the bottom: any
   * change in the content's height — a new message, a streaming reply, an image
   * that finishes loading — is followed. Scrolling up stops the following and
   * shows a "jump to latest" button; returning to the bottom resumes it.
   */
  autoScroll = input(false);
  /** Extra classes merged onto the scroll viewport. The host is already a flex child that fills and clips, so overriding the height here is rarely needed. */
  class = input('');
  classes = computed(() => cn('h-full w-full', this.class()));
  /** Locale dictionary or registry key for the "jump to latest" button's label. Falls back to `UI_LOCALE_ID` when not set. */
  readonly locale = input<LocaleInput<ChatLocale>>();
  protected readonly t = createLocaleSelector(this.locale, CHAT_LOCALES);

  /** Whether the list follows new content: true until the reader scrolls up. */
  protected readonly pinned = signal(true);

  @ViewChild(ScrollAreaComponent) scrollArea?: ScrollAreaComponent;
  @ViewChild('content') contentRef?: ElementRef<HTMLElement>;

  private observer: ResizeObserver | null = null;
  private listening?: HTMLElement;
  private lastScrollTop = 0;

  constructor() {
    effect(() => {
      this.updateObserver();
    });
    // While following, keeping the end in view is this list's job: the browser's scroll anchoring
    // moves the view up when rows above it are removed, which reads as the reader scrolling away.
    afterRenderEffect(() => {
      const following = this.autoScroll() && this.pinned();
      const viewport = this.scrollArea?.viewportRef?.nativeElement;
      if (viewport) viewport.style.overflowAnchor = following ? 'none' : '';
    });
  }

  ngAfterViewInit(): void {
    this.listening = this.scrollArea?.viewportRef?.nativeElement;
    this.listening?.addEventListener('scroll', this.onViewportScroll, { passive: true });
    this.updateObserver();
  }

  private updateObserver(): void {
    this.observer?.disconnect();

    if (this.autoScroll() && this.contentRef?.nativeElement) {
      this.pinned.set(true);
      this.observer = createResizeObserver(() => this.follow());
      this.observer?.observe(this.contentRef.nativeElement);
      // The viewport too: an on-screen keyboard shrinks it without touching the content.
      if (this.listening) this.observer?.observe(this.listening);
      this.scrollToBottom();
    }
  }

  /** Runs after layout and after the frame's scroll events, so a reader who has just scrolled up is not pulled back. */
  private follow(): void {
    const viewport = this.scrollArea?.viewportRef?.nativeElement;
    if (!viewport) return;
    if (this.pinned()) {
      viewport.scrollTop = viewport.scrollHeight;
    } else if (isAtBottom(viewport)) {
      // Content that shrank to fit raises no scroll event.
      this.pinned.set(true);
    }
  }

  /**
   * Only a move towards the top unpins. A move down that stops short of the end is
   * our own scroll overtaken by content that grew before its event arrived.
   */
  private readonly onViewportScroll = (event: Event): void => {
    const viewport = event.currentTarget as HTMLElement;
    if (isAtBottom(viewport)) {
      this.pinned.set(true);
    } else if (viewport.scrollTop < this.lastScrollTop) {
      this.pinned.set(false);
    }
    this.lastScrollTop = viewport.scrollTop;
  };

  /** Jumps to the newest message and, while {@link autoScroll} is on, resumes following it. */
  scrollToBottom(): void {
    this.pinned.set(true);
    this.scrollArea?.scrollToBottom();
  }

  protected jumpToLatest(): void {
    this.scrollToBottom();
    // The button is about to go: keep keyboard focus in the list.
    this.listening?.focus({ preventScroll: true });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.listening?.removeEventListener('scroll', this.onViewportScroll);
  }
}
