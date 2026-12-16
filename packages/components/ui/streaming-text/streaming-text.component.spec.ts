import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { StreamingTextComponent } from './streaming-text.component';

describe('StreamingTextComponent', () => {
    let component: StreamingTextComponent;
    let fixture: ComponentFixture<StreamingTextComponent>;
    let destroyed: boolean;

    function create(): void {
        fixture = TestBed.createComponent(StreamingTextComponent);
        component = fixture.componentInstance;
    }

    function destroy(): void {
        if (fixture && !destroyed) {
            destroyed = true;
            fixture.destroy();
        }
    }

    beforeEach(() => {
        destroyed = false;
        vi.useFakeTimers();
    });

    afterEach(() => {
        destroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        vi.unstubAllGlobals();
        document.documentElement.style.removeProperty('--motion');
    });

    it('reveals text char-by-char and marks typing while active', () => {
        create();
        fixture.componentRef.setInput('text', 'Hi');
        fixture.componentRef.setInput('speed', 10);
        fixture.detectChanges();

        expect(component.displayedText()).toBe('');
        expect(component.isTyping()).toBe(true);

        vi.advanceTimersByTime(10);
        expect(component.displayedText()).toBe('H');

        vi.advanceTimersByTime(10);
        expect(component.displayedText()).toBe('Hi');
        expect(component.isTyping()).toBe(true);
    });

    it('stops typing and emits complete after the full text is revealed', () => {
        const done = vi.fn();
        create();
        component.complete.subscribe(() => done());
        fixture.componentRef.setInput('text', 'Hi');
        fixture.componentRef.setInput('speed', 5);
        fixture.detectChanges();

        vi.advanceTimersByTime(5 * 3);
        expect(component.displayedText()).toBe('Hi');
        expect(component.isTyping()).toBe(false);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('shows the blinking cursor while typing and hides it once done', () => {
        create();
        fixture.componentRef.setInput('text', 'Hi');
        fixture.componentRef.setInput('speed', 5);
        fixture.detectChanges();

        const cursorWhileTyping = fixture.debugElement.query(By.css('.animate-pulse'));
        expect(cursorWhileTyping).not.toBeNull();

        vi.advanceTimersByTime(5 * 3);
        fixture.detectChanges();
        const cursorAfter = fixture.debugElement.query(By.css('.animate-pulse'));
        expect(cursorAfter).toBeNull();
    });

    it('never shows the cursor when showCursor is false', () => {
        create();
        fixture.componentRef.setInput('text', 'Hi');
        fixture.componentRef.setInput('showCursor', false);
        fixture.detectChanges();

        const cursor = fixture.debugElement.query(By.css('.animate-pulse'));
        expect(cursor).toBeNull();
    });

    it('reveals full text instantly and emits complete at --motion 0 (which reduced motion sets)', () => {
        document.documentElement.style.setProperty('--motion', '0');
        const done = vi.fn();
        create();
        component.complete.subscribe(() => done());
        fixture.componentRef.setInput('text', 'Instant');
        fixture.detectChanges();

        expect(component.displayedText()).toBe('Instant');
        expect(component.isTyping()).toBe(false);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('does not restart the interval when text is appended mid-stream', () => {
        create();
        fixture.componentRef.setInput('text', 'Hel');
        fixture.componentRef.setInput('speed', 10);
        fixture.detectChanges();

        vi.advanceTimersByTime(10);
        expect(component.displayedText()).toBe('H');

        fixture.componentRef.setInput('text', 'Hello');
        fixture.detectChanges();

        vi.advanceTimersByTime(10 * 4);
        expect(component.displayedText()).toBe('Hello');
    });

    it('resets displayed text when a completely new message replaces the old one', () => {
        create();
        fixture.componentRef.setInput('text', 'Hello');
        fixture.componentRef.setInput('speed', 10);
        fixture.detectChanges();

        vi.advanceTimersByTime(10 * 5);
        expect(component.displayedText()).toBe('Hello');

        fixture.componentRef.setInput('text', 'World');
        fixture.detectChanges();
        expect(component.displayedText()).toBe('');

        vi.advanceTimersByTime(10 * 5);
        expect(component.displayedText()).toBe('World');
    });

    it('does not report completion for empty text, before a stream or when one is cleared', () => {
        const done = vi.fn();
        create();
        component.complete.subscribe(() => done());
        fixture.componentRef.setInput('speed', 5);
        fixture.detectChanges();
        vi.advanceTimersByTime(50);

        fixture.componentRef.setInput('text', 'Hello');
        fixture.detectChanges();
        vi.advanceTimersByTime(10);
        fixture.componentRef.setInput('text', '');
        fixture.detectChanges();
        vi.advanceTimersByTime(50);

        expect(component.displayedText()).toBe('');
        expect(component.isTyping()).toBe(false);
        expect(done).not.toHaveBeenCalled();
    });

    it('offers screen readers only what a pause in the stream has added, never the part read before', () => {
        create();
        const host = fixture.nativeElement as HTMLElement;
        const stream = (text: string, ms: number) => {
            fixture.componentRef.setInput('text', text);
            fixture.detectChanges();
            vi.advanceTimersByTime(ms);
            fixture.detectChanges();
        };
        const read = () => Array.from(host.querySelectorAll('[data-slot="streaming-text"] > :not([aria-hidden])'));
        fixture.componentRef.setInput('speed', 5);
        expect(host.getAttribute('aria-live')).toBe('polite');

        stream('Hi', 15);
        expect(read()).toEqual([]);
        // More text before the pause is over: still nothing announced.
        stream('Hi there', 1000);
        expect(read()).toEqual([]);
        stream('Hi there', 100);
        const [first] = read();

        stream('Hi there, you', 2000);
        expect(read().map(part => part.textContent)).toEqual(['Hi there', ', you']);
        expect(read()[0]).toBe(first);
        expect(host.textContent!.trim()).toBe('Hi there, you');

        stream('Bye', 2000);
        expect(read().map(part => part.textContent)).toEqual(['Bye']);
    });

    it('types a character outside the Basic Multilingual Plane in one step', () => {
        create();
        fixture.componentRef.setInput('text', '👍!');
        fixture.componentRef.setInput('speed', 5);
        fixture.detectChanges();

        vi.advanceTimersByTime(5);
        expect(component.displayedText()).toBe('👍');
    });

    it('does not emit complete again when only speed changes after a run', () => {
        const done = vi.fn();
        create();
        component.complete.subscribe(() => done());
        fixture.componentRef.setInput('text', 'Hi');
        fixture.componentRef.setInput('speed', 5);
        fixture.detectChanges();
        vi.advanceTimersByTime(5 * 3);

        fixture.componentRef.setInput('speed', 8);
        fixture.detectChanges();
        vi.advanceTimersByTime(8 * 3);

        expect(done).toHaveBeenCalledTimes(1);
    });

    it('applies a custom class alongside the base classes', () => {
        create();
        fixture.componentRef.setInput('class', 'text-red-500');
        fixture.detectChanges();

        expect(component.classes()).toContain('text-red-500');
        expect(component.classes()).toContain('whitespace-pre-wrap');
    });

    it('clears the interval on destroy while still typing', () => {
        create();
        fixture.componentRef.setInput('text', 'Long text here');
        fixture.componentRef.setInput('speed', 10);
        fixture.detectChanges();

        vi.advanceTimersByTime(30);
        const typed = component.displayedText();
        expect(typed.length).toBeGreaterThan(0);
        destroy();

        vi.advanceTimersByTime(500);
        expect(component.displayedText()).toBe(typed);
        expect(vi.getTimerCount()).toBe(0);
    });
});
