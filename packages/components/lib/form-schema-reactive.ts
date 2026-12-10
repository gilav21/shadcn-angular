import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { validateFormValue, type FormSchema, type FormValidateOptions, type FormValue } from './form-schema';

/**
 * A Reactive Forms validator for a `FormControl` bound to `<ui-form-renderer>`:
 * the control is invalid while the schema finds errors, and they are reported
 * as `{ formSchema: FormErrors }`.
 *
 * A key the value lacks is judged by its default, because that is what the
 * renderer shows for it; `null` (a reset control) is an empty form. Imports
 * `@angular/forms` only, never the Angular-21-only signals entrypoint.
 */
export function formSchemaValidator(schema: FormSchema, options: FormValidateOptions = {}): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
        const given: unknown = control.value;
        const errors = validateFormValue(schema, isRecord(given) ? given : {}, options);
        return Object.keys(errors).length > 0 ? { formSchema: errors } : null;
    };
}

function isRecord(value: unknown): value is FormValue {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
