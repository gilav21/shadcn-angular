import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NumberTickerComponent, NumberTickerDigitComponent } from './number-ticker.component';

type RafCb = (timestamp: number) => void;

interface FakeAnimation {
    onfinish: (() => void) | null;
    finish: () => void;
    cancel: () => void;
    duration?: number | CSSNumericValue | string;
}

let rafQueue: RafCb[] = [];
let rafById = new Map<number, RafCb>();
let rafIdSeq = 0;
let cancelledIds: number[] = [];
let animations: FakeAnimation[] = [];
let originalAnimate: unknown;

/** Reduced motion as the stylesheet expresses it: OS `reduce` sets `--motion: 0` on the root. */
function setReducedMotion(): void {
    document.documentElement.style.setProperty('--motion', '0');
}

/**
 * A recording `Element.prototype.animate`, and deliberately
 * NOT the frame globals.
 *
 * A suite that only needs to observe the animations a component creates should
 * leave `requestAnimationFrame` alone. Stubbing it to merely enqueue means
 * Angular's scheduler loses its frame leg, so change detection advances only
 * when the test pumps a frame by hand — and every assertion then rides on how
 * the scheduler interleaves that pumping with its timer leg. That is a bet a
 * loaded run loses: the effect that creates the animation lands after the wait
 * gives up, and the suite reports zero animations.
 */
function installAnimateStubs(): void {
    animations = [];

    const proto = Element.prototype as unknown as { animate?: unknown };
    originalAnimate = proto.animate;
    proto.animate = function (...[, options]: [unknown, KeyframeAnimationOptions | undefined]): FakeAnimation {
        const anim: FakeAnimation = {
            onfinish: null,
            finish: () => undefined,
            cancel: () => undefined,
            duration: options?.duration,
        };
        animations.push(anim);
        return anim;
    };
}

/**
 * Record the animations the digit component creates by spying on the container
 * element itself, rather than relying on the `Element.prototype.animate` patch.
 *
 * A prototype patch is process-wide shared state: any other spec file that
 * patches or restores `Element.prototype.animate` while this suite is mid-test
 * silently removes the recorder, and the suite then waits for an animation that
 * is created but never recorded — reported as "expected [] to have a length of
 * 1". An own-property spy on the single element under test cannot be clobbered
 * by another file.
 *
 * Safe because the digit column lives inside `@if (isDigit())`: it survives
 * every digit → digit change, which is all the animating tests perform.
 */
function recordContainerAnimations(fixture: ComponentFixture<unknown>): void {
    const container = fixture.nativeElement.querySelector('[data-slot="number-ticker-digit-column"]') as HTMLElement;
    vi.spyOn(container, 'animate').mockImplementation((() => {
        const anim: FakeAnimation = {
            onfinish: null,
            finish: () => undefined,
            cancel: () => undefined,
        };
        animations.push(anim);
        return anim;
    }) as unknown as HTMLElement['animate']);
}

/**
 * The animate stubs plus hand-driven frames, for the suites that assert on
 * frame *timing* (coalescing, cancellation) and therefore have to own the clock.
 */
function installStubs(): void {
    rafQueue = [];
    rafById = new Map();
    rafIdSeq = 0;
    cancelledIds = [];

    installAnimateStubs();

    vi.stubGlobal('requestAnimationFrame', (cb: RafCb): number => {
        rafQueue.push(cb);
        rafById.set(++rafIdSeq, cb);
        return rafIdSeq;
    });

    // A cancelled frame really does not run, as in the browser.
    vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
        cancelledIds.push(id);
        const cb = rafById.get(id);
        rafQueue = rafQueue.filter((queued) => queued !== cb);
    });
}

function restoreStubs(): void {
    vi.unstubAllGlobals();
    document.documentElement.style.removeProperty('--motion');
    const proto = Element.prototype as unknown as { animate?: unknown };
    if (originalAnimate === undefined) {
        delete proto.animate;
    } else {
        proto.animate = originalAnimate;
    }
}

function flushFrame(timestamp: number): void {
    const cbs = rafQueue;
    rafQueue = [];
    for (const cb of cbs) cb(timestamp);
}

/**
 * The zoneless change-detection scheduler also enqueues frames through the
 * stubbed `requestAnimationFrame` (via `scheduleCallbackWithRafRace`), so the
 * raw queue mixes CD frames with the ticker's own loop. Filtering by the
 * component's `_animate` reference isolates the animation frames the length
 * assertions actually care about.
 */
function animationFrames(cmp: NumberTickerComponent): RafCb[] {
    const animate = (cmp as unknown as { _animate: RafCb })._animate;
    return rafQueue.filter((cb) => cb === animate);
}


describe('NumberTickerComponent — animation (deterministic frames)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        installStubs();
    });

    // Teardown mirrors setup in reverse. `installStubs` runs while fake timers
    // are installed, so `vi.stubGlobal` records the *fake* `requestAnimationFrame`
    // as the original; unstubbing after `useRealTimers` therefore reinstalls that
    // fake rAF over the native one, and it queues into a clock that no longer
    // exists. Every later file on this worker then inherits an rAF that never
    // fires — a spec awaiting a real frame hangs until its timeout.
    afterEach(() => {
        vi.clearAllTimers();
        restoreStubs();
        vi.useRealTimers();
    });

    async function makeTicker(inputs: Record<string, unknown>): Promise<ComponentFixture<NumberTickerComponent>> {
        await TestBed.configureTestingModule({ imports: [NumberTickerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(NumberTickerComponent);
        for (const [key, val] of Object.entries(inputs)) {
            fixture.componentRef.setInput(key, val);
        }
        fixture.detectChanges();
        return fixture;
    }

    it('counts up to the target across eased frames, rolling digits at the --motion read when the count began', async () => {
        document.documentElement.style.setProperty('--motion', '1.5');
        const fixture = await makeTicker({ value: 100, duration: 1 });
        const cmp = fixture.componentInstance;

        vi.advanceTimersByTime(1);
        flushFrame(0);
        expect(cmp.displayValue()).toBe('0');

        // A change mid-count reaches the next count, not this one's digits.
        document.documentElement.style.setProperty('--motion', '0');
        flushFrame(500);
        fixture.detectChanges();
        const mid = Number(cmp.displayValue());
        expect(mid).toBeGreaterThan(0);
        expect(mid).toBeLessThan(100);
        expect(animations.length).toBeGreaterThan(0);
        expect(animations.map(anim => anim.duration)).toEqual(animations.map(() => 450));

        flushFrame(1000);
        expect(cmp.displayValue()).toBe('100');
    });

    it('renders one digit component per formatted character', async () => {
        const fixture = await makeTicker({ value: 1234, duration: 1 });
        const cmp = fixture.componentInstance;

        vi.advanceTimersByTime(1);
        flushFrame(0);
        flushFrame(1000);
        fixture.detectChanges();

        expect(cmp.displayValue()).toBe('1,234');
        const digits = fixture.debugElement.queryAll(By.directive(NumberTickerDigitComponent));
        expect(digits).toHaveLength(5);
        const span = fixture.debugElement.query(By.css('.tabular-nums'));
        expect(span).toBeTruthy();
    });

    it('names the target number once for assistive technology, mid-count included, and hides the digit cells', async () => {
        const fixture = await makeTicker({ value: 1234, duration: 1, decimalPlaces: 1 });

        vi.advanceTimersByTime(1);
        flushFrame(0);
        flushFrame(500);
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        const label = root.querySelector('.sr-only');
        expect(fixture.componentInstance.displayValue()).not.toBe('1,234.0');
        expect(label?.textContent).toBe('1,234.0');
        expect(label?.closest('[aria-hidden="true"]')).toBeNull();
        const digits = root.querySelectorAll('ui-number-ticker-digit');
        expect(digits.length).toBeGreaterThan(0);
        for (const digit of Array.from(digits)) {
            expect(digit.closest('[aria-hidden="true"]')).not.toBeNull();
        }
    });

    it('lays its digits out directly in the root, so flex and gap classes passed to it still apply', async () => {
        const sheet = document.createElement('style');
        sheet.textContent = '.contents { display: contents; }';
        document.head.append(sheet);
        try {
            const fixture = await makeTicker({ value: 12, class: 'inline-flex gap-1' });
            const root = (fixture.nativeElement as HTMLElement).querySelector('.gap-1');
            let box = root?.querySelector('ui-number-ticker-digit')?.parentElement;
            while (box && getComputedStyle(box).display === 'contents') box = box.parentElement;
            expect(box).toBe(root);
        } finally {
            sheet.remove();
        }
    });

    it('counts a real value from zero after a non-finite one (a number still loading), announcing nothing meanwhile', async () => {
        const fixture = await makeTicker({ value: undefined as unknown as number, duration: 1 });
        const cmp = fixture.componentInstance;
        expect(fixture.nativeElement.querySelector('.sr-only').textContent).toBe('');
        for (const loading of [null, Number.NaN]) {
            fixture.componentRef.setInput('value', loading);
            fixture.detectChanges();
            expect(fixture.nativeElement.querySelector('.sr-only').textContent).toBe('');
        }

        vi.advanceTimersByTime(1);
        flushFrame(0);
        flushFrame(1000);
        expect(cmp.displayValue()).toBe('NaN');

        fixture.componentRef.setInput('value', 50);
        fixture.detectChanges();
        vi.advanceTimersByTime(1);
        flushFrame(0);
        flushFrame(500);
        const mid = Number(cmp.displayValue());
        expect(mid).toBeGreaterThan(0);
        expect(mid).toBeLessThan(50);
        flushFrame(1000);
        expect(cmp.displayValue()).toBe('50');
    });

    it('keeps rendering, with the plain number as its name, when the format options are invalid', async () => {
        const fixture = await makeTicker({ value: 5, decimalPlaces: -1 });

        expect(fixture.nativeElement.querySelector('.sr-only').textContent).toBe('5');
    });

    it('names an infinite value as the visible digits show it', async () => {
        const fixture = await makeTicker({ value: Number.POSITIVE_INFINITY });

        expect(fixture.nativeElement.querySelector('.sr-only').textContent).toBe('∞');
    });

    it('waits for the configured delay before scheduling frames', async () => {
        const fixture = await makeTicker({ value: 50, duration: 1, delay: 2 });
        const cmp = fixture.componentInstance;

        // Frames before the 2s delay must not move the count.
        vi.advanceTimersByTime(1999);
        flushFrame(0);
        flushFrame(1000);
        expect(cmp.displayValue()).toBe('0');

        vi.advanceTimersByTime(1);
        flushFrame(0);
        flushFrame(500);
        const mid = Number(cmp.displayValue());
        expect(mid).toBeGreaterThan(0);
        expect(mid).toBeLessThan(50);
        flushFrame(1000);
        expect(cmp.displayValue()).toBe('50');
    });

    it('formats with the configured decimal places', async () => {
        const fixture = await makeTicker({ value: 12.5, duration: 1, decimalPlaces: 2 });
        const cmp = fixture.componentInstance;

        vi.advanceTimersByTime(1);
        flushFrame(0);
        flushFrame(1000);
        expect(cmp.displayValue()).toBe('12.50');
    });

    it('animates downward when a lower target replaces the current value', async () => {
        const fixture = await makeTicker({ value: 100, duration: 1, direction: 'down' });
        const cmp = fixture.componentInstance;

        vi.advanceTimersByTime(1);
        flushFrame(0);
        flushFrame(1000);
        expect(cmp.displayValue()).toBe('100');

        const cancelledBefore = cancelledIds.length;
        fixture.componentRef.setInput('value', 20);
        fixture.detectChanges();
        expect(cancelledIds.length).toBeGreaterThan(cancelledBefore);

        vi.advanceTimersByTime(1);
        flushFrame(0);
        flushFrame(500);
        const midDown = Number(cmp.displayValue());
        expect(midDown).toBeGreaterThan(20);
        expect(midDown).toBeLessThan(100);

        flushFrame(1000);
        expect(cmp.displayValue()).toBe('20');
    });

    it('jumps straight to the target at --motion 0 (which reduced motion sets)', async () => {
        setReducedMotion();
        const fixture = await makeTicker({ value: 1234, duration: 1 });
        const cmp = fixture.componentInstance;

        expect(cmp.displayValue()).toBe('1,234');
        expect(animationFrames(cmp)).toHaveLength(0);
    });

    it('stops counting once destroyed', async () => {
        const fixture = await makeTicker({ value: 100, duration: 1 });
        const cmp = fixture.componentInstance;

        vi.advanceTimersByTime(1);
        flushFrame(0);
        expect(cmp.displayValue()).toBe('0');

        fixture.destroy();
        flushFrame(500);
        expect(cmp.displayValue()).toBe('0');
    });

    it('cancels a pending delayed start when destroyed or retargeted', async () => {
        const fixture = await makeTicker({ value: 50, duration: 1, delay: 2 });
        const cmp = fixture.componentInstance;

        fixture.componentRef.setInput('value', 80);
        fixture.detectChanges();
        vi.advanceTimersByTime(1999);
        fixture.destroy();
        vi.advanceTimersByTime(5000);
        expect(animationFrames(cmp)).toHaveLength(0);
    });

    it('follows the theme foreground colour by default', async () => {
        const fixture = await makeTicker({ value: 1 });
        expect(fixture.componentInstance.classes()).toContain('text-foreground');
        expect(fixture.componentInstance.classes()).not.toContain('text-black');
    });

    it('merges a custom class into the computed classes', async () => {
        const fixture = await makeTicker({ value: 1, duration: 1, class: 'text-red-500' });
        const cmp = fixture.componentInstance;

        expect(cmp.classes()).toContain('text-red-500');
        expect(cmp.classes()).toContain('tabular-nums');
    });
});

describe('NumberTickerDigitComponent', () => {
    @Component({
        template: `<ui-number-ticker-digit [digit]="digit()" />`,
        imports: [NumberTickerDigitComponent],
    })
    class DigitHostComponent {
        digit = signal('5');
    }

    let fixture: ComponentFixture<DigitHostComponent>;
    let host: DigitHostComponent;

    beforeEach(async () => {
        // Animate stubs only. These tests observe the animations the component
        // creates; they never assert on frame timing, so the scheduler keeps its
        // real frame leg and change detection advances without being pumped.
        installAnimateStubs();
        await TestBed.configureTestingModule({
            imports: [DigitHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(DigitHostComponent);
        host = fixture.componentInstance;
        fixture.detectChanges();
        // Two preconditions must hold before a test may change the digit, and
        // `whenStable` settles both: the effect's first pass has run (it takes
        // the `!_initialized` branch and only seeds prevDigit, so a digit change
        // that beats it initialises straight to the new value and never
        // animates), and the view has rendered the digit column the effect
        // looks for (without it the change takes the silent fallback branch).
        await fixture.whenStable();
        expect(digitInstance().prevDigit()).toBe('5');
        expect(fixture.nativeElement.querySelector('[data-slot="number-ticker-digit-column"]')).not.toBeNull();
        recordContainerAnimations(fixture);
    });

    /**
     * Change the digit and wait for the animation the effect creates.
     *
     * `whenStable` is not enough: under a loaded run (coverage instrumentation,
     * say) the effect that creates the animation can land after it resolves, and
     * the assertion then sees none. Waiting on the animation itself is both
     * deterministic and honest — it either appears or the test fails saying so,
     * with no fixed frame or tick budget to lose.
     */
    async function applyDigit(value: string, expected: number): Promise<void> {
        host.digit.set(value);
        await vi.waitFor(
            () => {
                fixture.detectChanges();
                expect(animations).toHaveLength(expected);
            },
            // The recorder is an own-property spy, so the animation is certain to
            // be recorded once the effect runs — the only thing being waited on
            // is the scheduler getting to it. The default 1s can expire on a
            // loaded full-suite run before that happens.
            { timeout: 5000 },
        );
    }

    afterEach(() => {
        restoreStubs();
    });

    function digitInstance(): NumberTickerDigitComponent {
        return fixture.debugElement.query(By.directive(NumberTickerDigitComponent)).componentInstance as NumberTickerDigitComponent;
    }

    it('renders the digit value', () => {
        const element = fixture.debugElement.query(By.directive(NumberTickerDigitComponent));
        expect(element.nativeElement.textContent).toContain('5');
    });

    it('flags numeric characters as digits and others as not', () => {
        const el = digitInstance();
        expect(el.isDigit()).toBe(true);

        host.digit.set(',');
        fixture.detectChanges();
        expect(el.isDigit()).toBe(false);
        expect(el.prevDigit()).toBe(',');
        expect(animations).toHaveLength(0);
    });

    // The animation is created inside a signal effect. Asserting immediately
    it('animates a digit change and settles prevDigit when the animation finishes', async () => {
        const el = digitInstance();

        await applyDigit('7', 1);

        // The old digit stays on screen until the animation reports finished.
        expect(el.prevDigit()).toBe('5');

        animations[0].onfinish?.();
        expect(el.prevDigit()).toBe('7');
    });

    it('finishes an in-flight animation before starting the next', async () => {
        await applyDigit('7', 1);
        const finishSpy = vi.spyOn(animations[0], 'finish');

        await applyDigit('3', 2);

        expect(finishSpy).toHaveBeenCalled();
    });

    it('keeps tracking the newest animation when a replaced one reports finished late', async () => {
        await applyDigit('7', 1);
        await applyDigit('3', 2);

        // The replaced animation finishing must not drop the handle on the live one.
        animations[0].onfinish?.();
        const finishSpy = vi.spyOn(animations[1], 'finish');
        await applyDigit('9', 3);

        expect(finishSpy).toHaveBeenCalled();
    });

    it('shows a digit that replaces a separator straight away, without animating from the separator', () => {
        host.digit.set(',');
        fixture.detectChanges();
        host.digit.set('8');
        fixture.detectChanges();

        // At rest the column's first slot is the one inside the 1em window.
        const column = fixture.nativeElement.querySelector('[data-slot="number-ticker-digit-column"]') as HTMLElement;
        expect(column.firstElementChild?.textContent?.trim()).toBe('8');
        expect(animations).toHaveLength(0);
    });
});

describe('NumberTickerComponent — i18n integration', () => {
    beforeEach(() => {
        installStubs();
    });

    afterEach(() => {
        restoreStubs();
    });

    async function setup(opts: { locale?: string; providerLocale?: string } = {}): Promise<ComponentFixture<NumberTickerComponent>> {
        setReducedMotion();
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [NumberTickerComponent],
            providers: opts.providerLocale ? [provideUiLocale(opts.providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(NumberTickerComponent);
        fixture.componentRef.setInput('value', 1234);
        fixture.componentRef.setInput('duration', 0);
        if (opts.locale) fixture.componentRef.setInput('locale', opts.locale);
        fixture.detectChanges();
        return fixture;
    }

    it('resolves locale from the per-instance input', async () => {
        const fixture = await setup({ locale: 'de' });
        expect(fixture.componentInstance.resolvedLocale()).toBe('de');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup({ providerLocale: 'fr' });
        expect(fixture.componentInstance.resolvedLocale()).toBe('fr');
    });
});
