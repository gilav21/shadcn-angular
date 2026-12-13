import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { validateFormSchema, validateFormValue, withFormDefaults, type FormSchema, type FormValidateOptions } from './form-schema';

/**
 * A Reactive Forms validator for a `FormControl` bound to `<ui-form-renderer>`:
 * the control is invalid while the schema finds errors, and they are reported
 * as `{ formSchema: FormErrors }`. A broken schema, which the renderer shows as
 * its dev panel and reports invalid, is reported as `{ formSchemaIssues }`.
 *
 * A key the value lacks is judged by its default, because that is what the
 * renderer shows for it; `null` (a reset control) is an empty form. Imports
 * `@angular/forms` only, never the Angular-21-only signals entrypoint.
 *
 * The schema is fixed when the validator is made: when the renderer's schema is
 * replaced, replace the validator too (`control.setValidators(...)`, then
 * `control.updateValueAndValidity()`).
 */
export function formSchemaValidator(schema: FormSchema, options: FormValidateOptions = {}): ValidatorFn {
    // Checked as the renderer checks it, so the two agree on which schemas are broken.
    const issues = validateFormSchema(schema, { fieldTypes: options.fieldTypes, validators: options.validators ?? {} });
    return (control: AbstractControl): ValidationErrors | null => {
        if (issues.length > 0) return { formSchemaIssues: issues };
        const value = withFormDefaults(schema, control.value, options.fieldTypes);
        const errors = validateFormValue(schema, value, options);
        return Object.keys(errors).length > 0 ? { formSchema: errors } : null;
    };
}
