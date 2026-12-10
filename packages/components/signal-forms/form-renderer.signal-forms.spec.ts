/**
 * T-9 — `ui-form-renderer` as a Signal Forms control (UC-8).
 *
 * The renderer is a `FormValueControl` structurally (a `value` model) and never
 * imports `@angular/forms/signals`; this test does, which is why it lives here
 * and not in the component's folder (see `angular20-safety.spec.ts`).
 */
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { form, FormField, validate, type ValidationError } from '@angular/forms/signals';
import { afterEach, describe, expect, it } from 'vitest';

import { validateFormValue, type FormErrors, type FormValue } from '../lib/form-schema';
import { FormRendererComponent } from '../ui/form-renderer';
import { JOB_APPLICATION } from '../ui/form-renderer/__fixtures__/job-application';

/** The consumer-side adapter the docs show: schema errors as Signal Forms errors. */
function schemaErrors(errors: FormErrors): ValidationError[] {
    return Object.entries(errors).flatMap(([key, list]) => list.map((error) => ({ kind: `${key}.${error.code}`, message: error.message })));
}

@Component({
    imports: [FormRendererComponent, FormField],
    template: `<ui-form-renderer [formField]="profileForm.profile" [schema]="schema" />`,
})
class SignalFormsHost {
    readonly schema = JOB_APPLICATION;
    readonly model = signal<{ profile: FormValue }>({ profile: { firstName: 'Ada' } });
    readonly profileForm = form(this.model, (path) => {
        validate(path.profile, ({ value }) => schemaErrors(validateFormValue(JOB_APPLICATION, value())));
    });
}

let fixture: ComponentFixture<SignalFormsHost>;

async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

const input = (key: string): HTMLInputElement =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-key="${key}"] input`) as HTMLInputElement;

afterEach(() => TestBed.resetTestingModule());

describe('T-9 Signal Forms', () => {
    it('[formField] round-trips the value and schema errors surface through validate()', async () => {
        fixture = TestBed.createComponent(SignalFormsHost);
        await settle();
        const host = fixture.componentInstance;
        expect(input('firstName').value).toBe('Ada');
        expect(host.profileForm.profile().valid()).toBe(false);
        expect(host.profileForm.profile().errors().map((error) => error.kind)).toEqual(['lastName.required', 'email.required', 'cv.required', 'skills.minItems']);

        input('lastName').value = 'Lovelace';
        input('lastName').dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect(host.model().profile['lastName']).toBe('Lovelace');
        expect(host.model().profile['firstName']).toBe('Ada');

        host.model.set({ profile: { ...host.model().profile, firstName: 'Grace', email: 'grace@navy.mil', cv: [new File(['x'], 'cv.pdf')], skills: ['angular', 'css'] } });
        await settle();
        expect(input('firstName').value).toBe('Grace');
        expect(host.profileForm.profile().valid()).toBe(true);
    });
});
