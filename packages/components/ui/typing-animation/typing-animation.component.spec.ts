import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TypingAnimationComponent } from './typing-animation.component';

let reducedMotion = false;

/** Reduced motion as the stylesheet expresses it: OS `reduce` sets `--motion: 0` on the root. */
function applyMotion(): void {
    if (reducedMotion) document.documentElement.style.setProperty('--motion', '0');
}

function clearMotion(): void {
    document.documentElement.style.removeProperty('--motion');
}

function getComp(fixture: ComponentFixture<unknown>): TypingAnimationComponent {
    return fixture.debugElement.query(By.directive(TypingAnimationComponent))
        .componentInstance as TypingAnimationComponent;
}

@Component({
    template: `
        <ui-typing-animation
            [strings]="strings()"
            [typeSpeed]="typeSpeed()"
            [deleteSpeed]="deleteSpeed()"
            [pauseDuration]="pauseDuration()"
            [loop]="loop()"
            [cursor]="cursor()"
            [class]="cls()"
            (complete)="onComplete()"
        />
    `,
    imports: [TypingAnimationComponent],
})
class TestHostComponent {
    strings = signal<string[]>(['Hello', 'World']);
    typeSpeed = signal(50);
    deleteSpeed = signal(30);
    pauseDuration = signal(1500);
    loop = signal(true);
    cursor = signal(true);
    cls = signal('');
    completeCount = 0;
    onComplete(): void {
        this.completeCount++;
    }
}

describe('TypingAnimationComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;

    beforeEach(async () => {
        reducedMotion = false;
        applyMotion();
        vi.useFakeTimers();

        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        clearMotion();
    });

    it('should type additional characters after each typeSpeed interval', () => {
        fixture.destroy();
        fixture = TestBed.createComponent(TestHostComponent);
        fixture.componentInstance.typeSpeed.set(120);
        fixture.detectChanges();
        const comp = getComp(fixture);
        expect(comp.displayText()).toBe('H');

        vi.advanceTimersByTime(119);
        expect(comp.displayText()).toBe('H');
        vi.advanceTimersByTime(1);
        fixture.detectChanges();
        expect(comp.displayText()).toBe('He');
    });

    it('types and deletes an emoji whole, never half a surrogate pair', () => {
        fixture.destroy();
        fixture = TestBed.createComponent(TestHostComponent);
        fixture.componentInstance.strings.set(['A\u{1F44B}']);
        fixture.detectChanges();
        const seen = new Set<string>();
        for (let elapsed = 0; elapsed < 2500; elapsed += 10) {
            seen.add(getComp(fixture).displayText());
            vi.advanceTimersByTime(10);
        }
        expect([...seen].sort((a, b) => a.localeCompare(b))).toEqual(['', 'A', 'A\u{1F44B}']);
    });

    it('should keep typing when the strings list shrinks below the running index', () => {
        host.strings.set(['Hello', 'World', 'Third']);
        fixture.detectChanges();
        const comp = getComp(fixture);
        // Hello and World take 2200ms each; at 4800ms the run is pausing on Third (index 2).
        vi.advanceTimersByTime(4800);
        host.strings.set(['Only']);
        fixture.detectChanges();
        expect(() => vi.advanceTimersByTime(10_000)).not.toThrow();
        fixture.detectChanges();
        expect(comp.displayText()).toMatch(/^(O(n(l(y)?)?)?)?$/);
    });

    it('should start typing again when an emptied list, or a list that began empty, is filled', () => {
        const comp = getComp(fixture);
        vi.advanceTimersByTime(200);
        host.strings.set([]);
        fixture.detectChanges();
        vi.advanceTimersByTime(5000);
        expect(comp.displayText()).toBe('');

        host.strings.set(['Cat']);
        fixture.detectChanges();
        vi.advanceTimersByTime(500);
        expect(comp.displayText()).toBe('Cat');

        fixture.destroy();
        fixture = TestBed.createComponent(TestHostComponent);
        fixture.componentInstance.strings.set([]);
        fixture.detectChanges();
        fixture.componentInstance.strings.set(['Dog']);
        fixture.detectChanges();
        vi.advanceTimersByTime(500);
        expect(getComp(fixture).displayText()).toBe('Dog');
    });

    it('should render the cursor span when cursor input is true', () => {
        host.cursor.set(true);
        fixture.detectChanges();

        const cursorEl = fixture.debugElement.query(By.css(String.raw`.inline-block.w-\[2px\]`));
        expect(cursorEl).toBeTruthy();
    });

    it('should not render cursor span when cursor input is false', () => {
        host.cursor.set(false);
        fixture.detectChanges();

        const cursorEl = fixture.debugElement.query(By.css(String.raw`.inline-block.w-\[2px\]`));
        expect(cursorEl).toBeFalsy();
    });

    it('should render the display text in a nested span', () => {
        vi.advanceTimersByTime(50 * 4);
        fixture.detectChanges();

        const textSpan = fixture.debugElement.query(
            By.css('[data-slot="typing-animation"] span[aria-hidden="true"]'),
        );
        expect(textSpan.nativeElement.textContent).toBe('Hello');
    });

    it('should expose all phrases as accessible text', () => {
        expect(getComp(fixture).accessibleText()).toBe('Hello, World');
    });

    it('should apply custom class', () => {
        host.cls.set('text-xl');
        fixture.detectChanges();

        const el = fixture.debugElement.query(By.css('[data-slot="typing-animation"]'));
        expect((el.nativeElement as HTMLElement).className).toContain('text-xl');
    });

    it('should expose blink class only while pausing or waiting', () => {
        const comp = getComp(fixture);
        expect(comp.blinkClass()).toBe('');

        vi.advanceTimersByTime(50 * 5);
        fixture.detectChanges();
        expect(comp.blinkClass()).toBe('cursor-blink');
    });

    it('should cycle to the next string after deleting completes', () => {
        const comp = getComp(fixture);
        vi.advanceTimersByTime(50 * 4);
        expect(comp.displayText()).toBe('Hello');

        vi.advanceTimersByTime(50 + 1500 + 30 * 5 + 300);
        fixture.detectChanges();

        expect(comp.displayText()).toBe('W');
    });
});

describe('TypingAnimationComponent completion (no loop)', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;

    beforeEach(async () => {
        reducedMotion = false;
        applyMotion();
        vi.useFakeTimers();

        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
        host.strings.set(['Hi', 'Yo']);
        host.loop.set(false);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        clearMotion();
    });

    it('should emit complete once the last string is fully typed', () => {
        const comp = getComp(fixture);
        vi.advanceTimersByTime(50 * 2);
        expect(comp.displayText()).toBe('Hi');
        expect(host.completeCount).toBe(0);

        // pause 1500, delete 2 x 30, wait 300, type 2 x 50, then the final check.
        vi.advanceTimersByTime(1500 + 30 * 3 + 300 + 50 * 3);
        fixture.detectChanges();
        expect(comp.displayText()).toBe('Yo');
        expect(host.completeCount).toBe(1);

        vi.advanceTimersByTime(10_000);
        expect(host.completeCount).toBe(1);
    });
});

describe('TypingAnimationComponent reduced motion', () => {
    let fixture: ComponentFixture<TestHostComponent>;

    beforeEach(async () => {
        reducedMotion = true;
        applyMotion();
        vi.useFakeTimers();

        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        clearMotion();
    });

    it('should jump straight to the first full string', () => {
        const comp = getComp(fixture);
        expect(comp.displayText()).toBe('Hello');

        vi.advanceTimersByTime(1000);
        expect(comp.displayText()).toBe('Hello');
    });
});

describe('TypingAnimationComponent with empty strings', () => {
    @Component({
        template: `<ui-typing-animation [strings]="[]" />`,
        imports: [TypingAnimationComponent],
    })
    class EmptyStringsHostComponent {}

    let fixture: ComponentFixture<EmptyStringsHostComponent>;

    beforeEach(async () => {
        applyMotion();
        await TestBed.configureTestingModule({
            imports: [EmptyStringsHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(EmptyStringsHostComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        clearMotion();
    });

    it('should have empty display text when strings array is empty', () => {
        expect(getComp(fixture).displayText()).toBe('');
    });
});
