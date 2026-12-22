import {
    ChangeDetectionStrategy,
    Component,
    OnDestroy,
    computed,
    effect,
    inject,
    input,
    signal,
} from '@angular/core';
import { cn } from '../../lib/utils';
import { motionScale } from '../../lib/media';
import { UI_LOCALE_ID } from '../../lib/i18n';
import { NumberTickerDigitComponent } from './sub/number-ticker-digit.component';
export { NumberTickerDigitComponent };

@Component({
    selector: 'ui-number-ticker',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NumberTickerDigitComponent],
    templateUrl: './number-ticker.component.html',
    host: { dir: 'ltr' }
})
export class NumberTickerComponent implements OnDestroy {
    /**
     * Target number. Every change restarts the tween from whatever value is
     * currently on screen, so rapid updates chase the latest value rather than
     * queueing. The first run counts up from 0.
     */
    value = input.required<number>();
    /** Intended count direction. The tween always eases from the current value to {@link value}, so this only matters for presentation — a lower target counts down regardless. */
    direction = input<'up' | 'down'>('up');
    /** Seconds to wait before the tween starts, applied on every {@link value} change. Useful for staggering a row of tickers. */
    delay = input<number>(0);
    /** Tween length in seconds, eased with `easeOutCubic` so most of the movement happens up front. Ignored when the user prefers reduced motion — the value then snaps. */
    duration = input<number>(1);
    /** Fixed number of decimals shown, passed to `Intl.NumberFormat` as both the min and max fraction digits so the width never jitters mid-count. */
    decimalPlaces = input<number>(0);
    /**
     * Extra classes merged onto the host. The default includes literal
     * `text-foreground` rather than a theme token, so pass a
     * `text-*` utility here when the ticker must follow the theme.
     */
    class = input<string>('');
    /**
     * BCP-47 locale tag passed straight to `Intl.NumberFormat` for the
     * displayed digits (controls grouping + decimal separator). Falls
     * back to the app-wide `UI_LOCALE_ID` (default `'en'`).
     */
    locale = input<string>();
    private readonly globalLocale = inject(UI_LOCALE_ID);
    /** Effective locale id used for Intl.NumberFormat. */
    readonly resolvedLocale = computed(() => this.locale() ?? this.globalLocale());

    classes = computed(() => cn('relative inline-block tabular-nums tracking-wider text-foreground', this.class()));

    displayValue = signal<string>('0');
    /**
     * The target number as text, for assistive technology. The visible digit
     * cells are decorative and aria-hidden: every cell stacks the previous and
     * the current digit, so reading them gives each digit twice, and mid-count
     * they hold intermediate numbers. Empty while the value is NaN,
     * undefined or null (still loading), so nothing is announced instead of "NaN".
     */
    readonly accessibleValue = computed(() => {
        const value = this.value();
        if (Number.isNaN(Number(value ?? Number.NaN))) return '';
        try {
            return this.format(value);
        } catch {
            // Intl rejects a negative or out-of-range `decimalPlaces` and a malformed
            // `locale`. The count reports that from its own effect and frames; the
            // template must still render.
            return String(value);
        }
    });
    displayDigits = computed(() => this.displayValue().split(''));
    /**
     * The `--motion` scale for the current count, read once when it starts and
     * handed to every digit: a count re-renders its digits each frame, and the
     * read is a computed-style lookup.
     */
    protected readonly runMotionScale = signal(1);

    private _animationFrameId: number | null = null;
    private _delayTimeoutId: ReturnType<typeof setTimeout> | null = null;
    private _startTime: number | null = null;
    private _startValue: number = 0;
    private _endValue: number = 0;
    private _currentValue: number = 0;

    constructor() {
        effect(() => {
            const v = this.value();
            const d = this.delay();
            this._setupAnimation(v, d);
        });
    }

    private _setupAnimation(value: number, delay: number): void {
        this._stopAnimation();

        this._endValue = value;
        // A non-finite number (a value still loading arrives as NaN) is shown as-is,
        // but must not become the start of every later count, which would stay NaN.
        this._startValue = Number.isFinite(this._currentValue) ? this._currentValue : 0;

        const scale = motionScale();
        this.runMotionScale.set(scale);
        if (scale === 0) {
            this._currentValue = value;
            this._startValue = value;
            this.displayValue.set(this.format(value));
            return;
        }

        const delayMs = delay * 1000;

        this._delayTimeoutId = setTimeout(() => {
            this._delayTimeoutId = null;
            this._startTime = null;
            this._animationFrameId = requestAnimationFrame(this._animate);
        }, delayMs);
    }

    private readonly _animate = (timestamp: number): void => {
        this._startTime ??= timestamp;

        const durationMs = this.duration() * 1000;
        const runtime = timestamp - this._startTime;
        const relativeProgress = runtime / durationMs;

        const progress = Math.min(relativeProgress, 1);

        const easeOutCubic = (x: number): number => {
            return 1 - Math.pow(1 - x, 3);
        };

        const easedProgress = easeOutCubic(progress);

        this._currentValue = this._startValue + (this._endValue - this._startValue) * easedProgress;

        this.displayValue.set(this.format(this._currentValue));

        if (progress < 1) {
            this._animationFrameId = requestAnimationFrame(this._animate);
        } else {
            this._currentValue = this._endValue;
            this.displayValue.set(this.format(this._endValue));
            this._startValue = this._endValue;
        }
    };

    private format(value: number): string {
        return new Intl.NumberFormat(this.resolvedLocale(), {
            minimumFractionDigits: this.decimalPlaces(),
            maximumFractionDigits: this.decimalPlaces(),
        }).format(value);
    }

    private _stopAnimation(): void {
        if (this._delayTimeoutId !== null) {
            clearTimeout(this._delayTimeoutId);
            this._delayTimeoutId = null;
        }
        if (this._animationFrameId) {
            cancelAnimationFrame(this._animationFrameId);
            this._animationFrameId = null;
        }
    }

    ngOnDestroy(): void {
        this._stopAnimation();
    }
}
