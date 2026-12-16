import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  signal,
  viewChild,
  AfterViewInit,
  OnDestroy,
  ElementRef,
  inject,
  NgZone,
} from '@angular/core';
import { cn } from '../../lib/utils';
import { createMutationObserver } from '../../lib/observers';
import { createLocaleSelector, type LocaleInput } from '../../lib/i18n';
import { SPINNER_LOCALES, type SpinnerLocale } from './spinner.locales';

type SpinnerSize = 'xs' | 'sm' | 'default' | 'lg' | 'xl' | 'page';
type SpinnerVariant = 'ring' | 'dots' | 'bars' | 'pulse';

const DOT_SIZE_MAP: Record<SpinnerSize, string> = {
  xs: 'h-1 w-1',
  sm: 'h-1.5 w-1.5',
  default: 'h-2 w-2',
  lg: 'h-2.5 w-2.5',
  xl: 'h-3 w-3',
  page: 'h-4 w-4',
};

const BAR_SIZE_MAP: Record<SpinnerSize, string> = {
  xs: 'w-0.5 h-3',
  sm: 'w-1 h-4',
  default: 'w-1 h-5',
  lg: 'w-1.5 h-6',
  xl: 'w-2 h-8',
  page: 'w-2.5 h-10',
};

const PULSE_SIZE_MAP: Record<SpinnerSize, string> = {
  xs: 'h-3 w-3',
  sm: 'h-4 w-4',
  default: 'h-5 w-5',
  lg: 'h-6 w-6',
  xl: 'h-8 w-8',
  page: 'h-12 w-12',
};

const RING_SIZE_MAP: Record<SpinnerSize, string> = {
  xs: 'h-3 w-3',
  sm: 'h-4 w-4',
  default: 'h-5 w-5',
  lg: 'h-6 w-6',
  xl: 'h-8 w-8',
  page: 'h-12 w-12',
};

/**
 * Spinner - Loading indicator with animated spinning icon
 *
 * Usage:
 * <ui-spinner />
 * <ui-spinner size="lg" />
 * <ui-spinner variant="dots" />
 * <ui-spinner variant="bars" size="xl" />
 * <ui-spinner variant="pulse" />
 * <ui-spinner [customSize]="48" />
 *
 * Custom loader via content projection:
 * <ui-spinner><my-custom-loader /></ui-spinner>
 *
 * Full page spinner:
 * <div class="fixed inset-0 flex items-center justify-center bg-background/80">
 *   <ui-spinner size="page" />
 * </div>
 */
@Component({
  selector: 'ui-spinner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './spinner.component.html',
  host: { class: 'contents' },
})
export class SpinnerComponent implements AfterViewInit, OnDestroy {
  /** Extra classes merged onto the spinner element (the ring's `<svg>`, the other variants' `<output>`) — `text-*` is the usual one, since every variant paints itself in `currentColor`. */
  readonly class = input('');
  /**
   * Preset scale. Each {@link variant} has its own size table, so `'lg'` means
   * a bigger ring, fatter bars or larger dots as appropriate. `'page'` is the
   * oversized step intended for a full-screen overlay (see
   * {@link PageSpinnerComponent}). Overridden by {@link customSize}.
   */
  readonly size = input<SpinnerSize>('default');
  /**
   * Exact pixel size, applied inline and taking precedence over {@link size}. Use it when the spinner
   * must match a specific control's height: the ring and pulse are that wide and high, bars that high
   * and a fifth as wide, and each dot two fifths of it. `null` keeps the preset.
   */
  readonly customSize = input<number | null>(null);
  /**
   * Animation style: `'ring'` a spinning arc, `'dots'` three bouncing dots,
   * `'bars'` five staggered bars, `'pulse'` a single pulsing disc. Ignored
   * entirely when custom content is projected — the projected loader is then
   * rendered instead.
   */
  readonly variant = input<SpinnerVariant>('ring');
  /** Accessible name announced by assistive technology (applies to every variant). Set it to say what is loading; unset, it is the locale's `loading`. */
  readonly label = input<string>();
  /** Locale dictionary or registry key for the default accessible name. Falls back to `UI_LOCALE_ID` when not set. */
  readonly locale = input<LocaleInput<SpinnerLocale>>();
  private readonly t = createLocaleSelector(this.locale, SPINNER_LOCALES);
  /** The accessible name every variant renders: {@link label}, else the locale's. */
  protected readonly resolvedLabel = computed(() => this.label() ?? this.t().loading);

  readonly contentWrapper = viewChild<ElementRef>('contentWrapper');

  private readonly _hasCustomContent = signal(false);
  readonly hasCustomContent = this._hasCustomContent.asReadonly();

  /*
   * The dots', bars' and pulse's timing, inline so it beats the `--motion`
   * scaling of `animate-bounce` / `animate-pulse`. A spinner is a loading
   * indicator: it keeps its normal speed at every `--motion` level, reduced
   * motion included, because one that stops no longer says work is pending
   * (WCAG 2.3.3 treats progress indicators as essential). The ring's
   * `animate-spin` is left unscaled by the stylesheet for the same reason.
   */
  readonly dotTimings = ['-0.3s', '-0.15s', '0s'].map(delay => ({ 'animation-duration': '1s', 'animation-delay': delay }));
  readonly barTimings = ['0s', '0.1s', '0.2s', '0.3s', '0.4s'].map(delay => ({ 'animation-duration': '2s', 'animation-delay': delay }));
  readonly pulseTiming = { 'animation-duration': '2s' };

  protected readonly cn = cn;

  // Observed outside Angular: a zone.js app answers every callback with another pass, which never
  // ends when the watched template rebuilds its nodes on every pass.
  private readonly zone = inject(NgZone);
  private contentObserver: MutationObserver | null = null;

  ngAfterViewInit(): void {
    const wrapper = this.contentWrapper()?.nativeElement as HTMLElement | undefined;
    if (!wrapper) return;
    // Elements only: bare text is a caption beside the spinner, not a loader of its own.
    const detect = (): void => this._hasCustomContent.set(wrapper.children.length > 0);
    detect();
    this.zone.runOutsideAngular(() => {
      this.contentObserver = createMutationObserver(detect);
      this.contentObserver?.observe(wrapper, { childList: true });
    });
  }

  ngOnDestroy(): void {
    this.contentObserver?.disconnect();
  }

  readonly classes = computed(() => {
    const customSizeValue = this.customSize();

    if (customSizeValue) {
      return cn('animate-spin', this.class());
    }

    return cn('animate-spin', RING_SIZE_MAP[this.size()], this.class());
  });

  readonly customStyles = computed(() => {
    const customSizeValue = this.customSize();
    if (customSizeValue) {
      return `width: ${customSizeValue}px; height: ${customSizeValue}px;`;
    }
    return '';
  });

  /** {@link customSize} scaled for one part of a variant, or `null` to leave the preset class in charge. */
  protected customPixels(ratio: number): number | null {
    const size = this.customSize();
    return size ? size * ratio : null;
  }

  readonly dotClass = computed(() => DOT_SIZE_MAP[this.size()]);

  readonly barClass = computed(() => BAR_SIZE_MAP[this.size()]);

  readonly pulseClass = computed(() => PULSE_SIZE_MAP[this.size()]);
}
