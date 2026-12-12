import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { InputMaskDirective } from './input-mask.directive';
import { InputComponent } from './input';

@Component({
    template: `
        <input data-testid="native" uiInputMask="(999) 999-9999" [formControl]="native" (ngModelChange)="published = $event" />
        <ui-input uiInputMask="(999) 999-9999" [formControl]="wrapped" />
        <input data-testid="slots" uiInputMask="(999) 999-9999" [showMaskTyped]="true" />
        <input data-testid="on-blur" uiInputMask="(999) 999-9999" [formControl]="onBlur" />
        <input data-testid="zeros" uiInputMask="99:99" slotChar="0" [showMaskTyped]="true" />
    `,
    imports: [InputMaskDirective, InputComponent, ReactiveFormsModule],
})
class ErasingHost {
    readonly native = new FormControl('', Validators.required);
    readonly wrapped = new FormControl('', Validators.required);
    readonly onBlur = new FormControl('', { updateOn: 'blur' });
    published: string | null = null;
}

describe('InputMaskDirective erasing with a real keyboard', () => {
    let fixture: ComponentFixture<ErasingHost>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [ErasingHost] }).compileComponents();
        fixture = TestBed.createComponent(ErasingHost);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    const fields = (): HTMLInputElement[] => Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('input'));
    const press = async (key: string, times: number): Promise<void> => {
        await userEvent.keyboard(key.repeat(times));
        fixture.detectChanges();
    };

    it('publishes what the field shows, and a control that updates on blur only gets it on blur', async () => {
        const [native, , , onBlur] = fields();
        const { native: control, onBlur: deferred } = fixture.componentInstance;

        await userEvent.click(native);
        await press('5', 1);
        expect(native.value).toBe('(5');
        expect(control.value).toBe('(5');
        expect(fixture.componentInstance.published).toBe('(5');

        await userEvent.click(onBlur);
        await press('5', 2);
        expect(onBlur.value).toBe('(55');
        expect(deferred.value).toBe('');
        await userEvent.click(native);
        expect(deferred.value).toBe('(55');
    });

    it('walks back over the literals with Backspace until the field and its control are empty', async () => {
        const [native, wrapped] = fields();
        for (const [field, control] of [[native, fixture.componentInstance.native], [wrapped, fixture.componentInstance.wrapped]] as const) {
            await userEvent.click(field);
            await press('5', 4);
            expect(field.value).toBe('(555) 5');

            await press('{Backspace}', 2);
            expect(field.value).toBe('(555)');
            expect(control.value).toBe('(555)');

            await press('{Backspace}', 5);
            expect(field.value).toBe('');
            expect(control.hasError('required')).toBe(true);
        }
    });

    it('tells the listeners of a native field that a deletion emptied it, except while a control waits for blur', async () => {
        const [native, , , onBlur] = fields();
        const { native: control, onBlur: deferred } = fixture.componentInstance;
        const emitted: (string | null)[] = [];
        const deferredEmitted: (string | null)[] = [];
        control.valueChanges.subscribe(value => emitted.push(value));
        deferred.valueChanges.subscribe(value => deferredEmitted.push(value));

        await userEvent.click(native);
        await press('5', 1);
        await press('{Backspace}', 1);
        expect(native.value).toBe('');
        expect(emitted.at(-1)).toBe('');
        expect(fixture.componentInstance.published).toBe('');

        await userEvent.click(onBlur);
        await press('5', 1);
        await press('{Backspace}', 1);
        expect(deferredEmitted).toEqual([]);
    });

    it('formats a value a listener writes when the field is emptied, on a native input and a ui-input', async () => {
        const [native, wrapped] = fields();
        const { native: nativeControl, wrapped: wrappedControl } = fixture.componentInstance;

        for (const [field, control] of [[native, nativeControl], [wrapped, wrappedControl]] as const) {
            control.valueChanges.subscribe(value => {
                if (value === '') control.setValue('9999999999');
            });
            await userEvent.click(field);
            await press('5', 1);
            await press('{Backspace}', 1);

            expect(field.value).toBe('(999) 999-9999');
            expect(control.value).toBe('(999) 999-9999');
            expect(field.selectionStart).toBe('(999) 999-9999'.length);
        }
        expect(fixture.componentInstance.published).toBe('(999) 999-9999');
    });

    it('lets Backspace and Delete get past a literal in the middle of the value', async () => {
        const [native] = fields();
        await userEvent.click(native);
        await press('1', 3);
        await press('2', 3);
        expect(native.value).toBe('(111) 222-');

        native.setSelectionRange(6, 6);
        await press('{Backspace}', 2);
        expect(native.value).toBe('(112) 22');

        native.setSelectionRange(4, 4);
        await press('{Delete}', 2);
        expect(native.value).toBe('(112) 2');
    });

    it('treats a placeholder character the slots accept as data, not as an empty slot', async () => {
        const zeros = fields()[4];
        await userEvent.click(zeros);
        await press('0', 1);
        await press('5', 1);
        expect(zeros.value).toBe('05:00');

        zeros.setSelectionRange(5, 5);
        await press('{Backspace}', 1);
        expect(zeros.value).toBe('05:00');
    });

    it('keeps the caret with the data when the whole mask is shown', async () => {
        const slots = fields()[2];
        await userEvent.click(slots);
        await press('1', 1);
        await press('2', 1);
        await press('3', 1);
        await press('4', 1);
        expect(slots.value).toBe('(123) 4__-____');
        expect(slots.selectionStart).toBe(7);

        await press('{Backspace}', 2);
        expect(slots.value).toBe('(12_) ___-____');

        await press('{Backspace}', 2);
        expect(slots.value).toBe('');
    });
});
