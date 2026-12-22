import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { UiRippleDirective } from './ripple.directive';

@Component({
    template: `<button uiRipple [uiRippleDisabled]="disabled()" [uiRippleColor]="color()" [uiRippleDuration]="duration()">Click</button>`,
    imports: [UiRippleDirective],
})
class TestHostComponent {
    disabled = signal(false);
    color = signal('color-mix(in srgb, currentColor 35%, transparent)');
    duration = signal(600);
}

@Component({
    template: `<button uiRipple class="floating">Floating</button>`,
    imports: [UiRippleDirective],
})
class FloatingHostComponent {}

interface MockAnimation {
    onfinish: (() => void) | null;
}

function clickAt(button: HTMLButtonElement, clientX: number, clientY: number): void {
    button.dispatchEvent(new MouseEvent('click', { clientX, clientY, bubbles: true }));
}

describe('UiRippleDirective', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;
    let button: HTMLButtonElement;

    let originalAnimate: PropertyDescriptor | undefined;

    beforeEach(async () => {
        // jsdom does not implement the Web Animations API — provide a stub so
        // the directive's `ripple.animate(...)` call (and spies on it) work.
        originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
        Object.defineProperty(HTMLElement.prototype, 'animate', {
            configurable: true,
            writable: true,
            value: (): MockAnimation => ({ onfinish: null }),
        });

        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
        fixture.detectChanges();

        button = (fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement;

        Object.defineProperty(button, 'getBoundingClientRect', {
            value: () => ({ left: 0, top: 0, width: 100, height: 50 }),
            configurable: true,
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();

        if (originalAnimate) {
            Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate);
        } else {
            delete (HTMLElement.prototype as { animate?: unknown }).animate;
        }

        document.documentElement.style.removeProperty('--motion');
    });

    it('should clear the position and overflow it set when disabled', () => {
        expect(button.style.position).toBe('relative');
        expect(button.style.overflow).toBe('hidden');

        host.disabled.set(true);
        fixture.detectChanges();

        expect(button.style.position).toBe('');
        expect(button.style.overflow).toBe('');
    });

    it('should honour a position class that changes between clicks', () => {
        vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue({ onfinish: null } as unknown as Animation);
        const sheet = document.createElement('style');
        sheet.textContent = '.floating { position: fixed; }';
        document.head.append(sheet);

        try {
            button.click();
            expect(button.style.position).toBe('relative');

            // As a `[style.position]` binding writes it, over the directive's own value.
            button.style.position = 'absolute';
            button.click();
            expect(button.style.position).toBe('absolute');
            button.style.position = '';
            button.click();
            expect(button.style.position).toBe('relative');

            // Reduced motion draws no ripple, and must not hold the old position either.
            document.documentElement.style.setProperty('--motion', '0');
            button.classList.add('floating');
            button.click();

            expect(button.style.position).toBe('');
            expect(getComputedStyle(button).position).toBe('fixed');
        } finally {
            sheet.remove();
        }
    });

    it('should make a static host a containing block before any click', () => {
        expect(button.style.position).toBe('relative');
    });

    it('should leave a host the consumer made fixed where it is', () => {
        const position = 'fixed';
        vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue({ onfinish: null } as unknown as Animation);
        const sheet = document.createElement('style');
        sheet.textContent = `.floating { position: ${position}; }`;
        document.head.append(sheet);

        try {
            const floating = TestBed.createComponent(FloatingHostComponent);
            floating.detectChanges();
            const el = (floating.nativeElement as HTMLElement).querySelector('button')!;
            el.click();

            expect(el.style.position).toBe('');
            expect(getComputedStyle(el).position).toBe(position);
        } finally {
            sheet.remove();
        }
    });

    it('should spread from the centre when a keyboard click has no pointer position', () => {
        vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue({ onfinish: null } as unknown as Animation);

        button.click();

        const ripple = button.querySelector('span')!;
        expect(ripple.style.left).toBe('-50px');
        expect(ripple.style.top).toBe('-75px');
    });

    it('should create a ripple span element inside the button on click', () => {
        const mockAnimation: MockAnimation = { onfinish: null };
        vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue(mockAnimation as unknown as Animation);

        clickAt(button, 50, 25);
        fixture.detectChanges();

        const ripple = button.querySelector('span');
        expect(ripple).toBeTruthy();
        expect(ripple!.style.position).toBe('absolute');
        expect(ripple!.style.borderRadius).toBe('50%');
        expect(ripple!.style.pointerEvents).toBe('none');
    });

    it('should position the ripple relative to the click coordinates', () => {
        const mockAnimation: MockAnimation = { onfinish: null };
        vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue(mockAnimation as unknown as Animation);

        clickAt(button, 50, 25);
        fixture.detectChanges();

        const ripple = button.querySelector<HTMLSpanElement>('span')!;
        const diameter = Math.max(100, 50) * 2; // 200
        expect(ripple.style.width).toBe(`${diameter}px`);
        expect(ripple.style.height).toBe(`${diameter}px`);
        expect(ripple.style.left).toBe(`${50 - diameter / 2}px`); // -50px
        expect(ripple.style.top).toBe(`${25 - diameter / 2}px`); // -75px
    });

    it('should remove the ripple span after animation finishes', () => {
        let finishCallback: (() => void) | undefined;
        const mockAnimation = {
            set onfinish(cb: () => void) { finishCallback = cb; },
            get onfinish(): (() => void) | undefined { return finishCallback; },
        };
        vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue(mockAnimation as unknown as Animation);

        clickAt(button, 50, 25);
        fixture.detectChanges();

        expect(button.querySelector('span')).toBeTruthy();

        finishCallback?.();

        expect(button.querySelector('span')).toBeFalsy();
    });

    it('should not create a ripple when disabled input is true', () => {
        host.disabled.set(true);
        fixture.detectChanges();

        const animateSpy = vi.spyOn(HTMLElement.prototype, 'animate');
        clickAt(button, 50, 25);
        fixture.detectChanges();

        expect(button.querySelector('span')).toBeFalsy();
        expect(animateSpy).not.toHaveBeenCalled();
    });

    it('should not create a ripple at --motion 0 (which reduced motion sets)', () => {
        document.documentElement.style.setProperty('--motion', '0');

        const animateSpy = vi.spyOn(HTMLElement.prototype, 'animate');
        clickAt(button, 50, 25);
        fixture.detectChanges();

        expect(button.querySelector('span')).toBeFalsy();
        expect(animateSpy).not.toHaveBeenCalled();
    });

    it('should apply custom ripple color', () => {
        host.color.set('rgba(0, 0, 255, 0.5)');
        fixture.detectChanges();

        const mockAnimation: MockAnimation = { onfinish: null };
        vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue(mockAnimation as unknown as Animation);

        clickAt(button, 50, 25);
        fixture.detectChanges();

        const ripple = button.querySelector<HTMLSpanElement>('span')!;
        expect(ripple.style.backgroundColor).toBe('rgba(0, 0, 255, 0.5)');
    });

    it('should pass custom duration, scaled by --motion, to the animate call', () => {
        host.duration.set(300);
        document.documentElement.style.setProperty('--motion', '1.5');
        fixture.detectChanges();

        const mockAnimation: MockAnimation = { onfinish: null };
        const animateSpy = vi
            .spyOn(HTMLElement.prototype, 'animate')
            .mockReturnValue(mockAnimation as unknown as Animation);

        clickAt(button, 50, 25);
        fixture.detectChanges();

        expect(animateSpy).toHaveBeenCalledWith(
            expect.any(Array),
            expect.objectContaining({ duration: 450 })
        );
    });

    it('should remove active ripples on destroy', () => {
        const mockAnimation: MockAnimation = { onfinish: null };
        vi.spyOn(HTMLElement.prototype, 'animate').mockReturnValue(mockAnimation as unknown as Animation);

        clickAt(button, 50, 25);
        fixture.detectChanges();

        const ripple = button.querySelector<HTMLSpanElement>('span')!;
        expect(ripple).toBeTruthy();
        const removeSpy = vi.spyOn(ripple, 'remove');

        fixture.destroy();

        expect(removeSpy).toHaveBeenCalledTimes(1);
    });
});
