import type { BuiltInFormFieldType, FormFieldNode, FormFieldOption } from '../../lib/form-schema';

/**
 * How a field's label reaches its control:
 * - `label` — a `<label for>` above a single focusable element;
 * - `inline` — the same, beside a box (checkbox, switch);
 * - `group` — a `<fieldset>` + `<legend>` around a set of choices or a
 *   multi-part widget, which no single `for` could name.
 */
export type FormFieldLabelling = 'label' | 'inline' | 'group';

/**
 * A built-in type's control contract, as the field template uses it. `target`
 * selects, inside the control, the element that receives the field's `id`,
 * `aria-describedby`, `aria-invalid` and `aria-required` — the controls do not
 * all take them as inputs, so the field writes them onto the element itself.
 */
export interface FormBuiltInBinding {
    readonly labelling: FormFieldLabelling;
    readonly target: string;
}

const TEXT_INPUT: FormBuiltInBinding = { labelling: 'label', target: 'input' };

/** One entry per built-in type; the template's `@switch` renders the control itself. */
export const FORM_BUILT_IN_BINDINGS: Readonly<Record<BuiltInFormFieldType, FormBuiltInBinding>> = {
    text: TEXT_INPUT,
    email: TEXT_INPUT,
    url: TEXT_INPUT,
    password: TEXT_INPUT,
    textarea: { labelling: 'label', target: 'textarea' },
    number: TEXT_INPUT,
    currency: TEXT_INPUT,
    phone: { labelling: 'label', target: 'input[type="tel"]' },
    date: { labelling: 'label', target: 'button' },
    time: { labelling: 'group', target: '' },
    duration: { labelling: 'group', target: '' },
    select: { labelling: 'label', target: '[role="combobox"]' },
    radio: { labelling: 'group', target: '[role="radiogroup"]' },
    checkbox: { labelling: 'inline', target: 'input' },
    switch: { labelling: 'inline', target: '[role="switch"]' },
    checkboxes: { labelling: 'group', target: '' },
    tags: TEXT_INPUT,
    slider: TEXT_INPUT,
    rating: { labelling: 'group', target: '' },
    color: { labelling: 'label', target: 'button' },
    otp: { labelling: 'group', target: '' },
    signature: { labelling: 'group', target: 'canvas' },
    file: { labelling: 'group', target: '' },
    'toggle-group': { labelling: 'group', target: '' },
};

/** A custom type renders through the outlet: a `<label for>` naming the first focusable element it draws. */
export const FORM_CUSTOM_BINDING: FormBuiltInBinding = {
    labelling: 'label',
    target: 'input, textarea, select, button, [tabindex]:not([tabindex="-1"])',
};

const pad = (n: number): string => String(n).padStart(2, '0');

/** A form's date value (`YYYY-MM-DD`) as the local-midnight `Date` the date picker shows. */
export function isoDayToDate(value: unknown): Date | null {
    if (typeof value !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/** The date picker's local `Date` as the form's `YYYY-MM-DD` value — the calendar day the user picked. */
export function dateToIsoDay(date: Date | null): string | null {
    if (!date || Number.isNaN(date.getTime())) return null;
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The control-side key of an option: the radio and toggle groups hold strings. */
export const optionKey = (value: unknown): string => String(value);

/** The option whose control-side key is `key`, so a numeric option value round-trips as a number. */
export function optionFromKey(field: FormFieldNode, key: unknown): FormFieldOption | undefined {
    return field.options?.find((option) => optionKey(option.value) === key);
}

/** The largest number of files a `file` field accepts, from its `maxItems` validator; `null` for no limit. */
export function maxFiles(field: FormFieldNode): number | null {
    const spec = field.validators?.find((candidate) => candidate.kind === 'maxItems');
    return spec && 'value' in spec && typeof spec.value === 'number' ? spec.value : null;
}
