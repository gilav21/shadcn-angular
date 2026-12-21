import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MorphingTextComponent } from './morphing-text.component';

@Component({
    template: `<ui-morphing-text [texts]="texts()" [interval]="interval()" [class]="cls()" />`,
    imports: [MorphingTextComponent],
})
class TestHostComponent {
    texts = signal<string[]>(['Hello', 'World', 'Angular']);
    interval = signal(3000);
    cls = signal('');
}

describe('MorphingTextComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;

    const getComp = (): MorphingTextComponent =>
        fixture.debugElement.query(By.directive(MorphingTextComponent))
            .componentInstance as MorphingTextComponent;

    beforeEach(async () => {
        vi.useFakeTimers();

        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
    });

    afterEach(() => {
        fixture.destroy();
        document.documentElement.style.removeProperty('--motion');
        vi.useRealTimers();
    });

    it('should render next text initially (second text in list)', () => {
        fixture.detectChanges();
        expect(getComp().nextText()).toBe('World');
    });

    it('should return empty strings for current/next when texts is empty', () => {
        host.texts.set([]);
        fixture.detectChanges();

        const comp = getComp();
        expect(comp.currentText()).toBe('');
        expect(comp.nextText()).toBe('');
        expect(comp.longestText()).toBe('');
    });

    it('should render an invisible span with the longest text', () => {
        host.texts.set(['Hi', 'Hello World', 'Bye']);
        fixture.detectChanges();

        const invisibleSpan = fixture.debugElement.query(By.css('.invisible'));
        expect(invisibleSpan).toBeTruthy();
        expect((invisibleSpan.nativeElement as HTMLElement).textContent).toBe('Hello World');
    });

    it('should toggle currentVisible after half the interval', () => {
        fixture.detectChanges();
        const comp = getComp();
        expect(comp.currentVisible()).toBe(true);

        vi.advanceTimersByTime(1500);
        fixture.detectChanges();

        expect(comp.currentVisible()).toBe(false);
    });

    it('should advance to next text after a full interval cycle', () => {
        fixture.detectChanges();
        const comp = getComp();

        vi.advanceTimersByTime(3000);
        fixture.detectChanges();

        expect(comp.currentText()).toBe('World');
    });

    it('should wrap around to the first text after cycling through all', () => {
        fixture.detectChanges();
        const comp = getComp();

        vi.advanceTimersByTime(3000 * 3);
        fixture.detectChanges();

        expect(comp.currentText()).toBe('Hello');
    });

    it('morphs texts that arrive late, and again after the list was emptied', () => {
        const load = (texts: string[]): void => {
            host.texts.set(texts);
            fixture.detectChanges();
        };
        load([]);

        load(['One', 'Two']);
        vi.advanceTimersByTime(3000);
        expect(getComp().currentText()).toBe('Two');

        vi.advanceTimersByTime(1500);
        load([]);
        vi.advanceTimersByTime(6000);
        load(['Three', 'Four']);
        expect(getComp().currentVisible()).toBe(true);
        const before = getComp().currentText();
        vi.advanceTimersByTime(3000);
        expect([before, getComp().currentText()].sort((a, b) => a.localeCompare(b))).toEqual(['Four', 'Three']);
    });

    it('should not start the loop when only one text is provided', () => {
        host.texts.set(['Solo']);
        fixture.detectChanges();
        const comp = getComp();

        vi.advanceTimersByTime(9000);
        fixture.detectChanges();

        expect(comp.currentVisible()).toBe(true);
        expect(comp.currentText()).toBe('Solo');
    });

    it('should not start the loop at --motion 0 (which reduced motion sets)', () => {
        document.documentElement.style.setProperty('--motion', '0');
        fixture.detectChanges();
        const comp = getComp();

        vi.advanceTimersByTime(9000);
        fixture.detectChanges();

        expect(comp.currentVisible()).toBe(true);
        expect(comp.currentText()).toBe('Hello');
    });

    it('should stop toggling after the fixture is destroyed', () => {
        fixture.detectChanges();
        const comp = getComp();

        fixture.destroy();

        expect(() => vi.advanceTimersByTime(9000)).not.toThrow();
        expect(comp.currentVisible()).toBe(true);
    });

    it('should apply custom class to container', () => {
        host.cls.set('text-5xl');
        fixture.detectChanges();

        const container = fixture.debugElement.query(By.css('[data-slot="morphing-text"]'));
        expect((container.nativeElement as HTMLElement).className).toContain('text-5xl');
    });

    it('should cap transition duration at 500ms for long intervals', () => {
        host.interval.set(6000);
        fixture.detectChanges();
        expect(getComp().transitionDuration()).toBe('calc(500ms * var(--motion, 1))');
    });

    it('should use a third of the interval as transition duration for short intervals', () => {
        host.interval.set(900);
        fixture.detectChanges();
        expect(getComp().transitionDuration()).toBe('calc(300ms * var(--motion, 1))');
    });
});
