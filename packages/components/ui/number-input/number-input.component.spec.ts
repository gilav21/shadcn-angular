import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { ReactiveFormsModule, FormControl, FormGroup } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { NumberInputComponent } from './number-input.component';
import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('NumberInputComponent', () => {
    let component: NumberInputComponent;
    let fixture: ComponentFixture<NumberInputComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [NumberInputComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(NumberInputComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should have data-slot="number-input"', () => {
        const el = fixture.nativeElement.querySelector('[data-slot="number-input"]');
        expect(el).toBeTruthy();
    });

    it('should render an input of type number', () => {
        const input = fixture.nativeElement.querySelector('input');
        expect(input).toBeTruthy();
        expect(input.type).toBe('number');
    });

    it('can be named by an aria-label, and by a label outside it that points at elementId', () => {
        fixture.componentRef.setInput('ariaLabel', 'Quantity');
        fixture.componentRef.setInput('elementId', 'qty');
        fixture.detectChanges();
        const outside = document.createElement('label');
        outside.htmlFor = 'qty';
        outside.textContent = 'How many';
        document.body.append(fixture.nativeElement, outside);

        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        expect(input.getAttribute('aria-label')).toBe('Quantity');
        expect(Array.from(input.labels ?? [], label => label.textContent)).toEqual(['How many']);
        outside.remove();
    });

    it('should clamp increment at max, and stay silent because nothing changed', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 10);
        fixture.componentRef.setInput('max', 10);
        fixture.detectChanges();

        component.increment();
        fixture.detectChanges();

        expect(component.displayValue()).toBe('10');
        expect(emitted).toEqual([]);
    });

    it('should clamp decrement at min, and stay silent because nothing changed', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 0);
        fixture.componentRef.setInput('min', 0);
        fixture.detectChanges();

        component.decrement();
        fixture.detectChanges();

        expect(component.displayValue()).toBe('0');
        expect(emitted).toEqual([]);
    });

    // The two ways a correction arrives: a `(valueChange)` handler setting the model
    // back, and a `valueChanges` subscriber writing through the form.
    it.each<[string, (control: NumberInputComponent) => void]>([
        ['the two-way value', control => {
            control.value.subscribe(value => { if (value === 250) control.value.set(5); });
        }],
        ['a form write', control => {
            control.registerOnChange(value => { if (value === 250) control.writeValue(5); });
        }],
    ])('keeps a correction made through %s while the typed value is being published', async (...[, rejectTooBig]) => {
        fixture.componentRef.setInput('value', 5);
        fixture.detectChanges();
        rejectTooBig(component);

        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = '250';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.displayValue()).toBe('5');
    });

    it('should parse empty string as null', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        const input = fixture.nativeElement.querySelector('input');
        input.value = '42';
        input.dispatchEvent(new Event('input'));
        input.value = '';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();

        expect(emitted).toEqual([42, null]);
    });

    it('should parse valid number from input', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        const input = fixture.nativeElement.querySelector('input');
        input.value = '42.5';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();

        expect(emitted[0]).toBe(42.5);
    });

    it('should emit null for invalid text', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        const input = fixture.nativeElement.querySelector('input');
        input.value = '42';
        input.dispatchEvent(new Event('input'));
        input.value = 'abc';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();

        expect(emitted).toEqual([42, null]);
    });

    it('should use custom step', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 0);
        fixture.componentRef.setInput('step', 5);
        fixture.detectChanges();

        component.increment();

        expect(emitted[0]).toBe(5);
    });

    it('should apply disabled state to input', async () => {
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('input');
        expect(input.disabled).toBe(true);
    });

    it('should support ArrowUp key to increment', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 3);
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('input');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        fixture.detectChanges();

        expect(emitted[0]).toBe(4);
    });

    it('should support ArrowDown key to decrement', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 3);
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('input');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        fixture.detectChanges();

        expect(emitted[0]).toBe(2);
    });

    /**
     * A REAL blur, not `component.onBlur()`.
     *
     * Every other blur test here calls the method directly, which is why none
     * of them noticed that the binding never fired: `blur` does not bubble,
     * and `ui-input` has no `blur` output, so clamping never ran for a user.
     */
    it('clamps on a real blur, not just when onBlur is called', async () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        fixture.componentRef.setInput('max', 100);
        fixture.detectChanges();

        input.value = '250';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        input.focus();
        input.blur();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.value()).toBe(100);
    });

    it('settles on Enter, as leaving the field does, and shows what it settled on', async () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        fixture.componentRef.setInput('max', 100);
        fixture.detectChanges();

        input.value = '250';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component.value()).toBe(250);

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.value()).toBe(100);
        expect(input.value).toBe('100');
    });

    it('shows the number Enter settled on, not the text that was typed', async () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = '007';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.value()).toBe(7);
        expect(input.value).toBe('7');
    });

    it('leaves Enter that confirms an input method candidate alone, and a value written in while editing', async () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        fixture.componentRef.setInput('max', 100);
        fixture.detectChanges();
        input.value = '250';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...ime, bubbles: true }));
            fixture.detectChanges();
            expect(component.value()).toBe(250);
        }

        component.writeValue(500);
        fixture.detectChanges();
        input.focus();
        input.blur();
        fixture.detectChanges();
        await fixture.whenStable();
        // Nothing was settled: the 250 that was typed is the last thing published, and 500 is what is shown.
        expect(emitted).toEqual([250]);
        expect(component.displayValue()).toBe('500');
    });

    it('leaves a value that was written in alone when the field is only tabbed through', async () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));
        fixture.componentRef.setInput('max', 100);
        component.writeValue(500);
        fixture.detectChanges();

        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.focus();
        input.blur();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.displayValue()).toBe('500');
        expect(emitted).toEqual([]);
    });

    it('should prevent default on ArrowUp/ArrowDown', () => {
        fixture.componentRef.setInput('value', 3);
        fixture.detectChanges();

        const upEvent = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
        const downEvent = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });

        vi.spyOn(upEvent, 'preventDefault');
        vi.spyOn(downEvent, 'preventDefault');

        component.onKeydown(upEvent);
        component.onKeydown(downEvent);

        expect(upEvent.preventDefault).toHaveBeenCalled();
        expect(downEvent.preventDefault).toHaveBeenCalled();
    });

    it('should ignore other keys in onKeydown', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));
        fixture.componentRef.setInput('value', 3);
        fixture.detectChanges();

        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        input.dispatchEvent(enterEvent);
        fixture.detectChanges();

        expect(emitted).toEqual([]);
        expect(component.displayValue()).toBe('3');
        expect(enterEvent.defaultPrevented).toBe(false);
    });

    it('should increment from null current value using 0 fallback', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        component.writeValue(null);
        fixture.detectChanges();

        component.increment();

        expect(emitted[0]).toBe(1);
    });

    it('should decrement from null current value using 0 fallback', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        component.writeValue(null);
        fixture.detectChanges();

        component.decrement();

        expect(emitted[0]).toBe(-1);
    });

    it('should keep value null on blur when current value is null', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));
        // A min makes clamp non-identity, so only the null guard keeps the field empty.
        fixture.componentRef.setInput('min', 5);
        component.writeValue(null);
        fixture.detectChanges();

        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.focus();
        input.blur();
        fixture.detectChanges();

        expect(emitted).toEqual([]);
        expect(component.displayValue()).toBe('');
    });

    it('should call onTouched on blur', () => {
        const touched = vi.fn();
        component.registerOnTouched(touched);

        component.onBlur();

        expect(touched).toHaveBeenCalled();
    });

    it('should focus the underlying input', () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');

        component.focus();

        expect(document.activeElement).toBe(input);
    });

    it('should increment on wheel scroll up when input is focused', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 5);
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
        input.focus();

        const wheelEvent = new WheelEvent('wheel', { deltaY: -1, cancelable: true });
        vi.spyOn(wheelEvent, 'preventDefault');
        input.dispatchEvent(wheelEvent);

        expect(wheelEvent.preventDefault).toHaveBeenCalled();
        expect(emitted[emitted.length - 1]).toBe(6);
    });

    it('should decrement on wheel scroll down when input is focused', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 5);
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
        input.focus();

        const wheelEvent = new WheelEvent('wheel', { deltaY: 1, cancelable: true });
        input.dispatchEvent(wheelEvent);

        expect(emitted[emitted.length - 1]).toBe(4);
    });

    it('should not change value when wheel deltaY is 0', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 5);
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
        input.focus();

        const wheelEvent = new WheelEvent('wheel', { deltaY: 0, cancelable: true });
        vi.spyOn(wheelEvent, 'preventDefault');
        input.dispatchEvent(wheelEvent);

        expect(wheelEvent.preventDefault).toHaveBeenCalled();
        expect(emitted).toHaveLength(0);
    });

    /**
     * Native `<input type=number>` `stepUp`/`stepDown` semantics, the values
     * Chromium gives for the same attributes: an off-grid value steps to the
     * next grid point (based at `min`, or 0) in that direction, an on-grid
     * value moves one step, and nothing drifts.
     */
    it('steppers snap to the grid based at min', () => {
        type Bounds = Readonly<{ min?: number; max?: number; step?: number }>;
        const stepped = (from: number | null, bounds: Bounds, direction: 'up' | 'down' | 'ArrowUp'): string => {
            const f = TestBed.createComponent(NumberInputComponent);
            for (const [name, value] of Object.entries(bounds)) f.componentRef.setInput(name, value);
            f.componentRef.setInput('value', from);
            f.detectChanges();
            if (direction === 'up') f.componentInstance.increment();
            else if (direction === 'down') f.componentInstance.decrement();
            else f.nativeElement.querySelector('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
            f.detectChanges();
            const shown = f.componentInstance.displayValue();
            f.destroy();
            return shown;
        };

        expect([
            stepped(2.4, {}, 'up'),
            stepped(2.4, {}, 'down'),
            stepped(2.5, {}, 'ArrowUp'),
            stepped(0.2, { step: 0.1 }, 'up'),
            stepped(2, { min: 1, step: 2 }, 'up'),
            stepped(0, { min: -0.5, step: 1 }, 'up'),
            stepped(0.5, { step: 1e-7 }, 'up'),
            stepped(9, { min: 1, step: 2, max: 10 }, 'up'),
            stepped(null, {}, 'up'),
            stepped(null, { min: 5 }, 'up'),
        ]).toEqual(['3', '2', '3', '0.3', '3', '0.5', '0.5000001', '9', '1', '5']);
    });

    it('should ignore wheel when the input is not the active element', () => {
        const emitted: (number | null)[] = [];
        component.value.subscribe((v: number | null) => emitted.push(v));

        fixture.componentRef.setInput('value', 5);
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
        input.blur();

        const wheelEvent = new WheelEvent('wheel', { deltaY: -1, cancelable: true });
        vi.spyOn(wheelEvent, 'preventDefault');
        input.dispatchEvent(wheelEvent);

        expect(wheelEvent.preventDefault).not.toHaveBeenCalled();
        expect(emitted).toHaveLength(0);
    });
});

@Component({
    selector: 'app-test-reactive',
    imports: [NumberInputComponent, ReactiveFormsModule],
    template: `<ui-number-input [formControl]="control" />`,
})
class TestReactiveComponent {
    readonly control = new FormControl<number | null>(null);
}

describe('NumberInputComponent with ReactiveFormsModule', () => {
    let fixture: ComponentFixture<TestReactiveComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestReactiveComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(TestReactiveComponent);
        fixture.detectChanges();
    });

    it('should disable input when control is disabled', async () => {
        fixture.componentInstance.control.disable();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('input');
        expect(input.disabled).toBe(true);
    });
});

describe('NumberInputComponent — i18n integration', () => {
    async function setup(opts: { locale?: string; providerLocale?: string } = {}) {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [NumberInputComponent],
            providers: opts.providerLocale ? [provideUiLocale(opts.providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(NumberInputComponent);
        if (opts.locale) fixture.componentRef.setInput('locale', opts.locale);
        fixture.detectChanges();
        return fixture;
    }

    function nativeLang(fixture: ComponentFixture<NumberInputComponent>): string | null {
        return (fixture.nativeElement.querySelector('input') as HTMLInputElement).getAttribute('lang');
    }

    it('sets the native input lang to "en" by default', async () => {
        const fixture = await setup();
        expect(nativeLang(fixture)).toBe('en');
    });

    it('sets the native input lang from the per-instance locale, over UI_LOCALE_ID', async () => {
        const fixture = await setup({ locale: 'de', providerLocale: 'fr' });
        expect(nativeLang(fixture)).toBe('de');
    });

    it('falls back to UI_LOCALE_ID for the native input lang when no locale input is set', async () => {
        const fixture = await setup({ providerLocale: 'fr' });
        expect(nativeLang(fixture)).toBe('fr');
    });
});

@Component({
    template: `<ui-number-input [(value)]="amount" (valueChange)="emissions.push($event)" />`,
    imports: [NumberInputComponent],
})
class TwoWayNumberHost {
    readonly amount = signal<number | null>(null);
    readonly emissions: (number | null)[] = [];
}

@Component({
    template: `
        <form [formGroup]="form">
            <ui-number-input formControlName="qty" (valueChange)="emissions.push($event)" />
        </form>
    `,
    imports: [NumberInputComponent, ReactiveFormsModule],
})
class FormGroupNumberHost {
    readonly form = new FormGroup({ qty: new FormControl<number | null>(null) });
    readonly emissions: (number | null)[] = [];
}

@Component({
    template: `<ui-number-input [max]="100" (valueChange)="emissions.push($event)" />`,
    imports: [NumberInputComponent],
})
class ClampedNumberHost {
    readonly emissions: (number | null)[] = [];
}

/** The reference harness from the signal-forms readiness spec, applied to `number-input`. */
describe('NumberInputComponent — signal-forms readiness', () => {
    const nativeInput = (fixture: ComponentFixture<unknown>): HTMLInputElement =>
        fixture.debugElement.query(By.css('input')).nativeElement;

    /**
     * What the template renders. The DOM value is two `ngModel` hops away — this
     * component binds `displayValue()` into `ui-input`, whose own CVA then binds
     * it into the native element — so the rest of this file asserts the computed
     * rather than racing both hops, and so do the view tests below.
     */
    const rendered = (fixture: ComponentFixture<unknown>): string =>
        (fixture.debugElement.query(By.directive(NumberInputComponent)).componentInstance as NumberInputComponent).displayValue();

    const type = (fixture: ComponentFixture<unknown>, text: string): void => {
        const el = nativeInput(fixture);
        el.value = text;
        el.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };

    it('T-1: two-way [(value)] updates the model on user input', () => {
        const fixture = TestBed.createComponent(TwoWayNumberHost);
        fixture.detectChanges();

        type(fixture, '42');

        expect(fixture.componentInstance.amount()).toBe(42);
    });

    it('T-2: two-way [(value)] updates the view when the model changes', async () => {
        const fixture = TestBed.createComponent(TwoWayNumberHost);
        fixture.detectChanges();

        fixture.componentInstance.amount.set(7);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(rendered(fixture)).toBe('7');
    });

    it('T-3: works with formControlName and reports value to the form group', () => {
        const fixture = TestBed.createComponent(FormGroupNumberHost);
        fixture.detectChanges();

        type(fixture, '13');

        expect(fixture.componentInstance.form.value.qty).toBe(13);
    });

    it('T-4: shows the value the form starts with, and each one written later', async () => {
        const fixture = TestBed.createComponent(FormGroupNumberHost);
        fixture.componentInstance.form.setValue({ qty: 3 });
        fixture.detectChanges();
        await fixture.whenStable();

        expect(rendered(fixture)).toBe('3');

        fixture.componentInstance.form.setValue({ qty: 5 });
        fixture.detectChanges();
        await fixture.whenStable();

        expect(rendered(fixture)).toBe('5');
    });

    it('T-9: emits valueChange exactly once per user input', () => {
        const fixture = TestBed.createComponent(TwoWayNumberHost);
        fixture.detectChanges();

        type(fixture, '42');

        expect(fixture.componentInstance.emissions).toEqual([42]);
    });

    it('T-10: does not re-emit when writeValue is called with the current value', () => {
        const fixture = TestBed.createComponent(TwoWayNumberHost);
        fixture.detectChanges();
        const numberInput: NumberInputComponent = fixture.debugElement
            .query(By.directive(NumberInputComponent)).componentInstance;
        type(fixture, '42');
        fixture.componentInstance.emissions.length = 0;

        numberInput.writeValue(42);
        fixture.detectChanges();

        expect(fixture.componentInstance.emissions).toEqual([]);
    });

    it('stays silent when the form writes a value the user did not type', () => {
        const fixture = TestBed.createComponent(FormGroupNumberHost);
        fixture.detectChanges();

        fixture.componentInstance.form.setValue({ qty: 9 });
        fixture.detectChanges();

        expect(fixture.componentInstance.emissions).toEqual([]);
    });

    it('emits the clamped value on blur, once, on top of the typed one', () => {
        const fixture = TestBed.createComponent(ClampedNumberHost);
        fixture.detectChanges();
        const numberInput: NumberInputComponent = fixture.debugElement
            .query(By.directive(NumberInputComponent)).componentInstance;

        type(fixture, '500');
        numberInput.onBlur();
        fixture.detectChanges();

        expect(fixture.componentInstance.emissions).toEqual([500, 100]);
    });
});
