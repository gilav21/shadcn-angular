import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { validateFormValue, withFormDefaults, type FormSchema, type FormValidateOptions } from './form-schema';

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
        const value = withFormDefaults(schema, control.value, options.fieldTypes);
        const errors = validateFormValue(schema, value, options);
        return Object.keys(errors).length > 0 ? { formSchema: errors } : null;
    };
}
