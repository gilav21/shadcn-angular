import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { describe, it, expect } from 'vitest';
import { PhoneInputComponent } from './phone-input.component';
import { DEFAULT_COUNTRIES } from './phone-input-data';

@Component({
    imports: [PhoneInputComponent, ReactiveFormsModule],
    template: `<ui-phone-input [formControl]="control" [defaultCountry]="defaultCountry()" [countries]="countries()" />`,
})
class FormHostComponent {
    readonly phone = viewChild.required(PhoneInputComponent);
    readonly control = new FormControl<string | null>('');
    readonly defaultCountry = signal('US');
    readonly countries = signal(DEFAULT_COUNTRIES);
}

@Component({
    imports: [PhoneInputComponent],
    template: `<ui-phone-input [(value)]="value" [defaultCountry]="defaultCountry()" />`,
})
class ModelHostComponent {
    readonly phone = viewChild.required(PhoneInputComponent);
    readonly value = signal<string | null>(null);
    readonly defaultCountry = signal('US');
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

function numberField(fixture: ComponentFixture<unknown>): HTMLInputElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type="tel"]')!;
}

async function typeInto(fixture: ComponentFixture<unknown>, text: string): Promise<HTMLInputElement> {
    const field = numberField(fixture);
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(fixture);
    return field;
}

async function formHost(initial: string | null = ''): Promise<ComponentFixture<FormHostComponent>> {
    await TestBed.configureTestingModule({ imports: [FormHostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(FormHostComponent);
    fixture.componentInstance.control.setValue(initial);
    await settle(fixture);
    return fixture;
}

describe('PhoneInputComponent — a whole international number', () => {
    it('is placed with its own country when pasted or autofilled, whatever the country shown', async () => {
        const fixture = await formHost();
        const { control, phone } = fixture.componentInstance;

        const field = await typeInto(fixture, '+1 (555) 123-4567');
        expect(control.value).toBe('+15551234567');
        expect(field.value).toBe('(555) 123-4567');

        await typeInto(fixture, '+44 7911 123456');
        expect(control.value).toBe('+447911123456');
        expect(phone().selectedCountry().code).toBe('GB');
        expect(numberField(fixture).value).toBe('07911 123456');

        // A number pasted before digits already in the field is the whole number, not a prefix of them.
        field.value = '+33 (0)6 12 34 56 78(555) 12';
        field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: '+33 (0)6 12 34 56 78' }));
        await settle(fixture);
        expect(control.value).toBe('+33612345678');
        expect(numberField(fixture).value).toBe('06 12 34 56 78');

        await typeInto(fixture, '+44 7911 123456');

        // The number already shown, pasted again, is formatted again.
        await typeInto(fixture, '+44 7911 123456');
        expect(numberField(fixture).value).toBe('07911 123456');

        // A dial code no country has is just digits typed into the country shown.
        await typeInto(fixture, '+999 123');
        expect(phone().selectedCountry().code).toBe('GB');
        expect(control.value).toBe('+44999123');
    });

    it('is not what a plus keyed in front of digits makes', async () => {
        const fixture = await formHost();
        const { control, phone } = fixture.componentInstance;
        await typeInto(fixture, '4155550123');

        const field = numberField(fixture);
        field.value = '+4155550123';
        field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '+' }));
        await settle(fixture);

        expect(phone().selectedCountry().code).toBe('US');
        expect(control.value).toBe('+14155550123');
    });
});

describe('PhoneInputComponent — the national trunk prefix', () => {
    it('is left out of the value, put back when a value is shown, and kept where it belongs to the number', async () => {
        const fixture = await formHost();
        const { control, phone } = fixture.componentInstance;
        const country = (code: string) => DEFAULT_COUNTRIES.find(c => c.code === code)!;

        phone().selectCountry(country('FR'));
        await settle(fixture);
        await typeInto(fixture, '06 12 34 56 78');
        expect(control.value).toBe('+33612345678');

        control.setValue('+33698765432');
        await settle(fixture);
        expect(numberField(fixture).value).toBe('06 98 76 54 32');

        phone().selectCountry(country('GB'));
        await settle(fixture);
        await typeInto(fixture, '07911 123456');
        expect(control.value).toBe('+447911123456');

        // The longest Austrian numbers have no room for the zero and are shown without it, not cut.
        phone().selectCountry(country('AT'));
        await settle(fixture);
        control.setValue('+4367612345678');
        await settle(fixture);
        expect(numberField(fixture).value).toBe('6761 2345678');

        // A dial code alone holds no number, so no stray zero is shown for it.
        control.setValue('+33');
        await settle(fixture);
        expect(phone().nationalNumber()).toBe('');

        phone().selectCountry(country('IT'));
        await settle(fixture);
        await typeInto(fixture, '0612345678');
        expect(control.value).toBe('+390612345678');
    });
});

describe('PhoneInputComponent — which country a number is shown with', () => {
    it('keeps the dial code of a number a form holds at creation, over defaultCountry', async () => {
        const fixture = await formHost('+447911123456');
        const { control, phone } = fixture.componentInstance;

        expect(phone().selectedCountry().code).toBe('GB');
        expect(numberField(fixture).value).toBe('07911 123456');

        await typeInto(fixture, '7911 12345');
        expect(control.value).toBe('+44791112345');
    });

    it('follows a number written after the user typed another, and a correction the form writes back', async () => {
        const fixture = await formHost();
        const { control, phone } = fixture.componentInstance;

        await typeInto(fixture, '5551234567');
        control.setValue('+447911123456');
        await settle(fixture);
        expect(phone().selectedCountry().code).toBe('GB');
        expect(numberField(fixture).value).toBe('07911 123456');

        control.setValue('', { emitEvent: false });
        phone().writeValue('');
        const subscription = control.valueChanges.subscribe((value) => {
            if (value === '+447911000000') control.setValue('+447911999999', { emitEvent: false });
        });
        await typeInto(fixture, '7911 000000');
        subscription.unsubscribe();
        expect(numberField(fixture).value).toBe('07911 999999');
    });

    it('lets a number choose among the countries sharing its dial code by defaultCountry and the pick', async () => {
        const fixture = await formHost('+15551234567');
        const { control, phone, defaultCountry } = fixture.componentInstance;
        expect(phone().selectedCountry().code).toBe('US');

        defaultCountry.set('CA');
        await settle(fixture);
        expect(phone().selectedCountry().code).toBe('CA');
        expect(control.value).toBe('+15551234567');

        // A default no country of this dial code has leaves the one shown where it is.
        defaultCountry.set('DE');
        await settle(fixture);
        expect(phone().selectedCountry().code).toBe('CA');

        const us = DEFAULT_COUNTRIES.find(c => c.code === 'US')!;
        phone().selectCountry(us);
        await settle(fixture);
        defaultCountry.set('CA');
        control.setValue('+15557654321');
        await settle(fixture);
        expect(phone().selectedCountry().code).toBe('US');
    });

    it('ignores a late defaultCountry for a number being typed, and applies it to an empty field', async () => {
        const fixture = await formHost();
        const { phone, defaultCountry } = fixture.componentInstance;

        await typeInto(fixture, '5551234567');
        defaultCountry.set('GB');
        await settle(fixture);
        expect(phone().selectedCountry().code).toBe('US');

        await typeInto(fixture, '');
        expect(phone().selectedCountry().code).toBe('US');
        defaultCountry.set('FR');
        await settle(fixture);
        expect(phone().selectedCountry().code).toBe('FR');
    });

    it('takes the object of the picked country from a replaced list without moving the selection', async () => {
        const fixture = await formHost();
        const { phone, countries } = fixture.componentInstance;
        phone().selectCountry(DEFAULT_COUNTRIES.find(c => c.code === 'DE')!);
        await settle(fixture);

        const relabelled = DEFAULT_COUNTRIES.map(c => ({ ...c, name: `${c.name} (new)` }));
        countries.set(relabelled);
        await settle(fixture);

        expect(phone().selectedCountry()).toBe(relabelled.find(c => c.code === 'DE'));
    });
});

describe('PhoneInputComponent — the value binding', () => {
    it('picks the country of a new number with the new default when both change together, and clears on null', async () => {
        await TestBed.configureTestingModule({ imports: [ModelHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ModelHostComponent);
        const { phone, value, defaultCountry } = fixture.componentInstance;
        value.set('+15551234567');
        await settle(fixture);
        expect(phone().selectedCountry().code).toBe('US');

        defaultCountry.set('CA');
        value.set('+15557654321');
        await settle(fixture);
        expect(phone().selectedCountry().code).toBe('CA');
        expect(numberField(fixture).value).toBe('(555) 765-4321');

        value.set(null);
        await settle(fixture);
        expect(numberField(fixture).value).toBe('');

        // The number the user typed, set again after a reset, is a write like any other.
        await typeInto(fixture, '(555) 111-2222');
        expect(value()).toBe('+15551112222');
        value.set(null);
        await settle(fixture);
        value.set('+15551112222');
        await settle(fixture);
        expect(numberField(fixture).value).toBe('(555) 111-2222');
    });
});

describe('PhoneInputComponent — the country picker and focus', () => {
    it('closes when a country is picked', async () => {
        const fixture = await formHost();
        const { phone } = fixture.componentInstance;
        const host = fixture.nativeElement as HTMLElement;

        host.querySelector<HTMLButtonElement>('button[type="button"]')!.click();
        await settle(fixture);
        expect(phone().countryPickerOpen()).toBe(true);

        const row = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.includes('France'))!;
        row.click();
        await settle(fixture);
        expect(phone().countryPickerOpen()).toBe(false);
        expect(phone().selectedCountry().code).toBe('FR');
    });

    it('marks the control touched when focus leaves the component, not when it moves from the country button to the number', async () => {
        const fixture = await formHost();
        const { control } = fixture.componentInstance;
        const host = fixture.nativeElement as HTMLElement;
        const trigger = host.querySelector<HTMLButtonElement>('button[type="button"]')!;
        const outside = document.createElement('button');
        document.body.append(outside);

        trigger.focus();
        numberField(fixture).focus();
        await settle(fixture);
        expect(control.touched).toBe(false);

        outside.focus();
        await settle(fixture);
        expect(control.touched).toBe(true);
        outside.remove();
    });

    it('lets an outside label reach the number field, and names the country search', async () => {
        await TestBed.configureTestingModule({ imports: [PhoneInputComponent] }).compileComponents();
        const fixture = TestBed.createComponent(PhoneInputComponent);
        fixture.componentRef.setInput('elementId', 'work-phone');
        fixture.componentRef.setInput('ariaLabel', 'Work phone');
        await settle(fixture);
        const host = fixture.nativeElement as HTMLElement;

        expect(numberField(fixture).id).toBe('work-phone');
        expect(numberField(fixture).getAttribute('aria-label')).toBe('Work phone');

        host.querySelector<HTMLButtonElement>('button[type="button"]')!.click();
        await settle(fixture);
        expect(host.querySelector('input[type="text"]')!.getAttribute('aria-label')).toBe('Search country...');
    });
});
