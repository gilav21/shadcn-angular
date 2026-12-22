// `currency-input` — `specs/form-controls-small-spec.md` T-1.
//
// The conformance half of these tests (T-value-model, T-cva-roundtrip,
// T-no-feedback-loop) is the contract every control in this bundle is born
// with; the rest is money.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Component, signal, type ModelSignal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { CurrencyInputComponent } from './currency-input.component';

@Component({
    standalone: true,
    imports: [CurrencyInputComponent],
    template: `
    <ui-currency-input
      [(value)]="amount"
      [currency]="currency()"
      [locale]="locale()"
      [min]="min()"
      [max]="max()"
      [disabled]="disabled()"
    />
  `,
})
class HostComponent {
    readonly amount = signal<number | null>(null);
    readonly currency = signal('USD');
    readonly locale = signal('en-US');
    readonly min = signal<number | undefined>(undefined);
    readonly max = signal<number | undefined>(undefined);
    readonly disabled = signal(false);
}

@Component({
    standalone: true,
    imports: [CurrencyInputComponent, ReactiveFormsModule],
    template: `<ui-currency-input [formControl]="control" />`,
})
class ReactiveHostComponent {
    readonly control = new FormControl<number | null>(null);
}

describe('CurrencyInputComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;

    function field(): HTMLInputElement {
        return fixture.nativeElement.querySelector('input');
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    /**
     * Type into the field the way a person does: focus, input, blur.
     *
     * Real `focus()`/`blur()` rather than dispatched `FocusEvent`s — those do
     * not bubble, so a synthetic one never reaches the wrapper that listens.
     */
    async function focusField(): Promise<void> {
        field().focus();
        field().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        await settle();
    }

    async function blurField(): Promise<void> {
        field().blur();
        field().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        await settle();
    }

    async function type(text: string, { blur = true } = {}): Promise<void> {
        await focusField();
        field().value = text;
        field().dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        if (blur) await blurField();
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        await settle();
    });

    afterEach(() => fixture.destroy());

    describe('the conformance contract', () => {
        /**
         * A `ModelSignal` named `value` is what makes this a valid Signal
         * Forms `FormValueControl`. Asserted structurally because the type
         * test cannot fail at runtime.
         */
        it('exposes value as a model signal', () => {
            const editor = fixture.debugElement.children[0]
                .componentInstance as CurrencyInputComponent;
            const value: ModelSignal<number | null> = editor.value;

            expect(typeof value).toBe('function');
            expect(typeof value.set).toBe('function');
            expect(typeof value.subscribe).toBe('function');
        });

        it('emits through the two-way binding on a user edit', async () => {
            await type('12.34');
            expect(host.amount()).toBeCloseTo(12.34, 9);
        });

        /**
         * Risk R-3. A form writing in must not look like a user typing, or the
         * control and the form push each other back and forth forever.
         */
        it('does NOT emit when a value is written in from outside', async () => {
            const editor = fixture.debugElement.children[0]
                .componentInstance as CurrencyInputComponent;
            let emissions = 0;
            editor.value.subscribe(() => emissions++);

            editor.writeValue(99);
            await settle();

            expect(emissions).toBe(0);
        });
    });

    describe('a reactive form', () => {
        let reactive: ComponentFixture<ReactiveHostComponent>;

        async function reactiveSettle(): Promise<void> {
            reactive.detectChanges();
            await reactive.whenStable();
            reactive.detectChanges();
        }

        beforeEach(async () => {
            await TestBed.resetTestingModule();
            await TestBed.configureTestingModule({
                imports: [ReactiveHostComponent],
            }).compileComponents();
            reactive = TestBed.createComponent(ReactiveHostComponent);
            await reactiveSettle();
        });

        afterEach(() => reactive.destroy());

        it('renders what the control already holds when the field is created', async () => {
            const preset = TestBed.createComponent(ReactiveHostComponent);
            preset.componentInstance.control.setValue(1234.5);
            preset.autoDetectChanges();

            // Two `ngModel` layers write on their own ticks before the native field has it.
            await vi.waitFor(() => expect(preset.nativeElement.querySelector('input').value).toBe('$1,234.50'));
            preset.destroy();
        });

        it('keeps a correction written back while the typed value is being published', async () => {
            const { control } = reactive.componentInstance;
            control.valueChanges.subscribe(value => {
                if (value === 250) control.setValue(100, { emitEvent: false });
            });
            const field: HTMLInputElement = reactive.nativeElement.querySelector('input');

            field.dispatchEvent(new Event('focusin', { bubbles: true }));
            field.value = '250';
            field.dispatchEvent(new Event('input', { bubbles: true }));
            await reactiveSettle();
            field.dispatchEvent(new Event('focusout', { bubbles: true }));
            await reactiveSettle();

            await vi.waitFor(() => expect(field.value).toBe('$100.00'));
        });

        it('renders what the control holds', async () => {
            reactive.componentInstance.control.setValue(42);
            await reactiveSettle();

            expect(reactive.nativeElement.querySelector('input').value).toBe('$42.00');
        });

        it('writes a user edit back into the control', async () => {
            const input = reactive.nativeElement.querySelector('input') as HTMLInputElement;
            input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
            await reactiveSettle();
            input.value = '7.50';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await reactiveSettle();

            expect(reactive.componentInstance.control.value).toBeCloseTo(7.5, 9);
        });

        /** `disable()` after first render has to reach the field. */
        it('disables the field when the form disables the control', async () => {
            reactive.componentInstance.control.disable();
            await reactiveSettle();

            expect(reactive.nativeElement.querySelector('input').disabled).toBe(true);
        });
    });

    describe('money', () => {
        it('formats at rest with the currency symbol', async () => {
            host.amount.set(1234.5);
            await settle();
            expect(field().value).toBe('$1,234.50');
        });

        /** Reformatting mid-keystroke moves the caret out from under a typist. */
        it('shows a plain number while the field has focus', async () => {
            host.amount.set(1234.5);
            await settle();

            await focusField();

            expect(field().value).toBe('1234.5');
        });

        it('lets a half-typed decimal survive until blur', async () => {
            await type('12.', { blur: false });
            expect(field().value).toBe('12.');
        });

        it('rounds to the currency scale on blur, not before', async () => {
            await type('12.345', { blur: false });
            expect(host.amount()).toBeCloseTo(12.345, 9);

            await blurField();
            expect(host.amount()).toBeCloseTo(12.35, 10);
        });

        it('rounds a whole yen for a zero-decimal currency', async () => {
            host.currency.set('JPY');
            host.locale.set('ja-JP');
            await settle();

            await type('1234.6');
            expect(host.amount()).toBe(1235);
        });

        it('reads a German amount where dot and comma swap roles', async () => {
            host.locale.set('de-DE');
            host.currency.set('EUR');
            await settle();

            await type('1.234,56');
            expect(host.amount()).toBeCloseTo(1234.56, 9);
        });

        it('reports the amount in minor units', async () => {
            host.amount.set(12.34);
            await settle();

            const editor = fixture.debugElement.children[0]
                .componentInstance as CurrencyInputComponent;
            expect(editor.minorUnits()).toBe(1234);
        });

        it('clears to null when the field is emptied', async () => {
            host.amount.set(5);
            await settle();
            await type('');

            expect(host.amount()).toBeNull();
        });
    });

    describe('bounds', () => {
        it('clamps up to the minimum on blur', async () => {
            host.min.set(10);
            await settle();
            await type('3');

            expect(host.amount()).toBe(10);
        });

        it('clamps down to the maximum on blur', async () => {
            host.max.set(100);
            await settle();
            await type('250');

            expect(host.amount()).toBe(100);
        });

        /** A form submitted by Enter reads the value before any blur: it must already be the settled one. */
        it('settles on Enter, as leaving the field does, and shows what it settled on', async () => {
            host.max.set(100);
            await settle();
            await type('250', { blur: false });
            expect(host.amount()).toBe(250);

            // Another key, even with the amount out of range, settles nothing.
            field().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
            await settle();
            expect(host.amount()).toBe(250);

            field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            await settle();

            expect(host.amount()).toBe(100);
            expect(field().value).toBe('100');
        });

        it('keeps the edit when a form writes back the value the field already holds', async () => {
            host.max.set(100);
            await settle();
            await type('250', { blur: false });

            const control = fixture.debugElement.children[0].componentInstance as CurrencyInputComponent;
            control.writeValue(250);
            await blurField();

            expect(host.amount()).toBe(100);
        });

        it('leaves a value written in while the field is being edited alone when it is left', async () => {
            host.max.set(100);
            await settle();
            await type('1.234', { blur: false });

            host.amount.set(500);
            await settle();
            await blurField();

            expect(host.amount()).toBe(500);
        });

        it('leaves Enter that confirms an input method candidate to the input method', async () => {
            host.max.set(100);
            await settle();
            await type('250', { blur: false });

            for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
                field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...ime, bubbles: true }));
                await settle();
                expect(host.amount()).toBe(250);
            }
        });

        it('leaves text that is no amount to its owner when Enter is pressed', async () => {
            host.max.set(100);
            await settle();
            await type('abc', { blur: false });
            field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            await settle();
            expect(field().value).toBe('abc');
        });

        it('leaves a value that was written in alone when the field is only tabbed through', async () => {
            host.max.set(100);
            host.amount.set(1.005);
            await settle();
            await focusField();
            await blurField();
            expect(host.amount()).toBeCloseTo(1.005, 9);

            host.amount.set(500);
            await settle();
            await focusField();
            await blurField();
            expect(host.amount()).toBe(500);
        });

        /** Typing past a bound has to be allowed, or `250` is unreachable via `2`, `5`, `0`. */
        it('allows a value outside the bounds while still typing', async () => {
            host.max.set(100);
            await settle();
            await type('250', { blur: false });

            expect(host.amount()).toBe(250);
        });
    });

    describe('edge cases the readiness spec named', () => {
        it('starts empty for a null value', () => {
            expect(field().value).toBe('');
        });

        it('is disabled by the input before first render', async () => {
            host.disabled.set(true);
            await settle();
            expect(field().disabled).toBe(true);
        });

        /**
         * A programmatic write while someone is typing must not yank the
         * visible text out from under them.
         */
        it('does not rewrite the field while it has focus', async () => {
            await focusField();
            field().value = '12';
            field().dispatchEvent(new Event('input', { bubbles: true }));
            await settle();

            host.amount.set(999);
            await settle();

            expect(field().value).toBe('12');
        });
    });

    describe('accessibility', () => {
        it('names the field', () => {
            expect(field().getAttribute('aria-label')).toBe('Amount');
        });

        /**
         * `type="number"` would refuse a comma — the decimal separator across
         * most of Europe — so the keypad has to come from `inputmode`.
         */
        it('asks for a numeric keypad without being a number field', () => {
            expect(field().getAttribute('type')).toBe('text');
            expect(field().getAttribute('inputmode')).toBe('decimal');
        });

        it('tags the field with its locale', () => {
            expect(field().getAttribute('lang')).toBe('en-US');
        });

        it('moves focus into the field when focus() is called on the control', () => {
            const control = fixture.debugElement.children[0]
                .componentInstance as CurrencyInputComponent;
            control.focus();

            expect(document.activeElement).toBe(field());
        });

        /*
         * Axe is deliberately not imported here.
         *
         * No spec in `portable-tests.json` imports `axe-core`, and for good
         * reason: these specs ship to consumers via `add --include-tests`, and
         * a consumer's project has no axe. The accessibility pass for this
         * control runs over its Storybook stories instead, which is where the
         * rest of the library's axe coverage lives.
         */
    });
});
