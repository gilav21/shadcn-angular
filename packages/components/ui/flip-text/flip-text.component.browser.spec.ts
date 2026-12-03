import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { FlipTextComponent } from './flip-text.component';

/** Real-browser check: the timings resolve through calc() and --motion, which jsdom does not compute. */
describe('FlipTextComponent timing (browser)', () => {
    it('staggers each character by delay and runs it for duration, both scaled by --motion', () => {
        TestBed.configureTestingModule({ imports: [FlipTextComponent] });
        const fixture = TestBed.createComponent(FlipTextComponent);
        fixture.componentRef.setInput('text', 'ABC');
        fixture.componentRef.setInput('delay', 100);
        fixture.componentRef.setInput('duration', 800);
        fixture.detectChanges();

        const spans = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('[data-slot="flip-text"] span'));
        const timings = () => spans.map(span => {
            const style = getComputedStyle(span);
            return [style.animationDelay, style.animationDuration];
        });
        expect(timings()).toEqual([['0s', '0.8s'], ['0.1s', '0.8s'], ['0.2s', '0.8s']]);

        const root = document.documentElement.style;
        root.setProperty('--motion', '1.5');
        try {
            expect(timings()).toEqual([['0s', '1.2s'], ['0.15s', '1.2s'], ['0.3s', '1.2s']]);
        } finally {
            root.removeProperty('--motion');
        }
    });
});
