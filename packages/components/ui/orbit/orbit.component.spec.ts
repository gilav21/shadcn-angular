import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { OrbitComponent } from './orbit.component';

@Component({
    template: `
        <ui-orbit
            [radius]="radius()"
            [duration]="duration()"
            [delay]="delay()"
            [reverse]="reverse()"
            [class]="cls()"
        >
            <span>Orbiting</span>
        </ui-orbit>
    `,
    imports: [OrbitComponent],
})
class TestHostComponent {
    readonly radius = signal(100);
    readonly duration = signal(10);
    readonly delay = signal(0);
    readonly reverse = signal(false);
    readonly cls = signal('');
}

@Component({
    template: `<ui-orbit [radius]="150" [duration]="20" [delay]="2" [reverse]="true"><span>Rev</span></ui-orbit>`,
    imports: [OrbitComponent],
})
class ReverseHostComponent {}

type AnimateProp = { animate?: unknown };

describe('OrbitComponent', () => {
    let animateMock: ReturnType<typeof vi.fn>;
    let cancelMock: ReturnType<typeof vi.fn>;
    let originalAnimate: PropertyDescriptor | undefined;

    /** Set the root `--motion` token, as the stylesheet does (OS `reduce` sets it to 0). */
    function setMotion(value: string): void {
        document.documentElement.style.setProperty('--motion', value);
    }

    beforeEach(() => {
        cancelMock = vi.fn();
        animateMock = vi.fn(
            () => ({ cancel: cancelMock, onfinish: null }) as unknown as Animation
        );
        originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
        Object.defineProperty(HTMLElement.prototype, 'animate', {
            value: animateMock,
            configurable: true,
            writable: true,
        });
    });

    afterEach(() => {
        if (originalAnimate) {
            Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate);
        } else {
            delete (HTMLElement.prototype as unknown as AnimateProp).animate;
        }

        document.documentElement.style.removeProperty('--motion');
    });

    describe('default configuration', () => {
        let fixture: ComponentFixture<TestHostComponent>;
        let host: TestHostComponent;

        beforeEach(async () => {
            await TestBed.configureTestingModule({
                imports: [TestHostComponent],
            }).compileComponents();

            fixture = TestBed.createComponent(TestHostComponent);
            host = fixture.componentInstance;
            fixture.detectChanges();
        });

        afterEach(() => {
            fixture.destroy();
        });

        it('should render the host with data-slot attribute', () => {
            const hostEl = fixture.debugElement.query(By.directive(OrbitComponent));
            expect((hostEl.nativeElement as HTMLElement).dataset['slot']).toBe('orbit');
        });

        it('should render the orbit-item element with projected content', () => {
            const item = fixture.debugElement.query(By.css('.orbit-item'));
            expect(item).toBeTruthy();
            expect((item.nativeElement as HTMLElement).textContent?.trim()).toBe('Orbiting');
        });

        it('should call element.animate() with rotation keyframes', () => {
            expect(animateMock).toHaveBeenCalledWith(
                [
                    { transform: 'rotate(0deg)' },
                    { transform: 'rotate(360deg)' },
                ],
                expect.objectContaining({
                    duration: 10000,
                    iterations: Infinity,
                    easing: 'linear',
                    direction: 'normal',
                    delay: 0,
                })
            );
        });

        it('should update itemStyles transform when radius changes', () => {
            host.radius.set(200);
            fixture.detectChanges();

            const comp = fixture.debugElement.query(By.directive(OrbitComponent)).componentInstance as OrbitComponent;
            expect(comp.itemStyles().transform).toContain('translateX(200px)');
        });

        it('should apply the custom class input to the host', () => {
            host.cls.set('custom-orbit-class');
            fixture.detectChanges();

            const comp = fixture.debugElement.query(By.directive(OrbitComponent)).componentInstance as OrbitComponent;
            expect(comp.hostClasses()).toContain('custom-orbit-class');
        });

        it('should cancel animation on destroy', () => {
            fixture.destroy();
            expect(cancelMock).toHaveBeenCalled();
        });
    });

    describe('reverse configuration', () => {
        let fixture: ComponentFixture<ReverseHostComponent>;

        beforeEach(async () => {
            setMotion('1.5');
            await TestBed.configureTestingModule({
                imports: [ReverseHostComponent],
            }).compileComponents();

            fixture = TestBed.createComponent(ReverseHostComponent);
            fixture.detectChanges();
        });

        afterEach(() => {
            fixture.destroy();
        });

        it('should use reverse direction and custom duration/delay, scaled by --motion', () => {
            expect(animateMock).toHaveBeenCalledWith(
                [
                    { transform: 'rotate(0deg)' },
                    { transform: 'rotate(360deg)' },
                ],
                expect.objectContaining({
                    duration: 30000,
                    direction: 'reverse',
                    delay: 3000,
                })
            );
        });
    });

    describe('reduced motion', () => {
        it('should not start the rotation animation at --motion 0 (which reduced motion sets)', async () => {
            setMotion('0');

            await TestBed.configureTestingModule({
                imports: [TestHostComponent],
            }).compileComponents();

            const fixture = TestBed.createComponent(TestHostComponent);
            fixture.detectChanges();

            expect(animateMock).not.toHaveBeenCalled();

            fixture.destroy();
            expect(cancelMock).not.toHaveBeenCalled();
        });
    });
});
