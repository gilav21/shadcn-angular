import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { SpinnerComponent } from './spinner.component';
import { PageSpinnerComponent } from './sub/page-spinner.component';

/** Browser-only: preset sizes, the spin animation and the page overlay asserted as rendered layout. */
describe('Spinner layout (real browser)', () => {
    it.each([
        { variant: 'ring', size: 'default', part: 'svg', width: 20, height: 20 },
        { variant: 'ring', size: 'lg', part: 'svg', width: 24, height: 24 },
        { variant: 'dots', size: 'sm', part: '[data-slot="spinner"] > div', width: 6, height: 6 },
        { variant: 'bars', size: 'lg', part: '[data-slot="spinner"] > div', width: 6, height: 24 },
        { variant: 'pulse', size: 'xl', part: '[data-slot="spinner"]', width: 32, height: 32 },
    ])('renders $variant at size $size as $width x $height', async ({ variant, size, part, width, height }) => {
        await TestBed.configureTestingModule({ imports: [SpinnerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(SpinnerComponent);
        fixture.componentRef.setInput('variant', variant);
        fixture.componentRef.setInput('size', size);
        fixture.detectChanges();

        const rect = (fixture.nativeElement as HTMLElement).querySelector(part)!.getBoundingClientRect();
        expect(rect.width).toBeCloseTo(width, 0);
        expect(rect.height).toBeCloseTo(height, 0);
    });

    it.each([
        { variant: 'ring', part: 'svg', root: 'svg', width: 48, height: 48 },
        { variant: 'dots', part: '[data-slot="spinner"] > div', root: '[data-slot="spinner"]', width: 19.2, height: 19.2 },
        { variant: 'bars', part: '[data-slot="spinner"] > div', root: '[data-slot="spinner"]', width: 9.6, height: 48 },
        { variant: 'pulse', part: '[data-slot="spinner"]', root: '[data-slot="spinner"]', width: 48, height: 48 },
    ])('applies class and customSize to the $variant variant', async ({ variant, part, root, width, height }) => {
        await TestBed.configureTestingModule({ imports: [SpinnerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(SpinnerComponent);
        fixture.componentRef.setInput('variant', variant);
        fixture.componentRef.setInput('customSize', 48);
        fixture.componentRef.setInput('class', 'opacity-50');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;

        // Computed, not the rendered box: the animations scale and move it.
        const style = getComputedStyle(host.querySelector(part)!);
        expect([Number.parseFloat(style.width), Number.parseFloat(style.height)])
            .toEqual([expect.closeTo(width, 1), expect.closeTo(height, 1)]);
        // The pulse animates its own opacity, so read the utility, not the frame it happens to be on.
        const painted = host.querySelector(root)!;
        painted.getAnimations().forEach(animation => animation.cancel());
        expect(getComputedStyle(painted).opacity).toBe('0.5');
    });

    it('spins the ring', async () => {
        await TestBed.configureTestingModule({ imports: [SpinnerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(SpinnerComponent);
        fixture.detectChanges();

        const svg = (fixture.nativeElement as HTMLElement).querySelector('svg')!;
        expect(getComputedStyle(svg).animationName).not.toBe('none');
    });

    it('keeps every variant moving at its normal speed and stagger at --motion 0', async () => {
        await TestBed.configureTestingModule({ imports: [SpinnerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(SpinnerComponent);
        const timings = (variant: string, part: string): string[][] => {
            fixture.componentRef.setInput('variant', variant);
            fixture.detectChanges();
            return [...(fixture.nativeElement as HTMLElement).querySelectorAll(part)].map(el => {
                const style = getComputedStyle(el);
                return [style.animationDuration, style.animationDelay];
            });
        };
        const root = document.documentElement.style;
        root.setProperty('--motion', '0');
        try {
            expect(timings('ring', 'svg')).toEqual([['1s', '0s']]);
            expect(timings('dots', '[data-slot="spinner"] > div'))
                .toEqual([['1s', '-0.3s'], ['1s', '-0.15s'], ['1s', '0s']]);
            expect(timings('bars', '[data-slot="spinner"] > div'))
                .toEqual([['2s', '0s'], ['2s', '0.1s'], ['2s', '0.2s'], ['2s', '0.3s'], ['2s', '0.4s']]);
            expect(timings('pulse', '[data-slot="spinner"]')).toEqual([['2s', '0s']]);
        } finally {
            root.removeProperty('--motion');
        }
    });

    it('covers the whole viewport with the page overlay', async () => {
        await TestBed.configureTestingModule({ imports: [PageSpinnerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(PageSpinnerComponent);
        fixture.detectChanges();

        const rect = (fixture.nativeElement as HTMLElement).querySelector('[data-slot="page-spinner"]')!.getBoundingClientRect();
        expect([rect.left, rect.top, rect.width, rect.height])
            .toEqual([0, 0, document.documentElement.clientWidth, document.documentElement.clientHeight]);
    });
});
