import { FormControl } from '@angular/forms';
import { describe, expect, it } from 'vitest';
import { formSchemaValidator } from './form-schema-reactive';
import type { FormSchema } from './form-schema';

const SIGN_UP: FormSchema = {
    version: 1,
    nodes: [
        { kind: 'field', key: 'email', type: 'email', label: 'Email', validators: [{ kind: 'required' }, { kind: 'email' }] },
        { kind: 'field', key: 'seats', type: 'number', label: 'Seats', defaultValue: 1, validators: [{ kind: 'min', value: 1 }] },
        { kind: 'field', key: 'code', type: 'text', label: 'Promo code', validators: [{ kind: 'custom', name: 'isPromo' }] },
    ],
};

describe('formSchemaValidator', () => {
    it('reports the schema errors under formSchema, judging missing keys by their defaults, and passes a valid value', () => {
        const control = new FormControl<Record<string, unknown> | null>({ email: 'ada@' }, formSchemaValidator(SIGN_UP));
        // `seats` is missing: its default (1) is what the renderer shows, so it is valid.
        expect(control.errors).toEqual({ formSchema: { email: [{ code: 'email', message: 'Enter a valid email address', params: {} }] } });

        control.setValue({ email: 'ada@lovelace.dev', seats: 0 });
        expect(Object.keys(control.errors?.['formSchema'] ?? {})).toEqual(['seats']);

        control.setValue({ email: 'ada@lovelace.dev' });
        expect(control.valid).toBe(true);

        // A null value (a reset FormControl) is an empty form, not a crash.
        control.setValue(null);
        expect(Object.keys(control.errors?.['formSchema'] ?? {})).toEqual(['email']);
    });

    it('a broken schema, which the renderer reports invalid, makes the control invalid with its issues', () => {
        const duplicated: FormSchema = { version: 1, nodes: [...(SIGN_UP.nodes ?? []), { kind: 'field', key: 'email', type: 'text', label: 'Backup email' }] };
        const control = new FormControl({ email: 'ada@lovelace.dev' }, formSchemaValidator(duplicated));
        expect(control.errors?.['formSchemaIssues']).toEqual([expect.objectContaining({ code: 'duplicateKey' })]);
    });

    it('passes the validate options through: custom validators and messages', () => {
        const isPromo = (value: unknown): string | null => (value === '' || value === 'SPRING' ? null : 'Unknown code');
        const control = new FormControl({ email: 'ada@lovelace.dev', code: 'WINTER' }, formSchemaValidator(SIGN_UP, { validators: { isPromo } }));
        expect(control.errors).toEqual({ formSchema: { code: [{ code: 'isPromo', message: 'Unknown code', params: {} }] } });
    });
});
