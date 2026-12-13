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
    /**
     * Whether the target's role takes `aria-required` (textbox, combobox,
     * checkbox, radiogroup…). A button, a range or a canvas does not: such a
     * field says "required" in its label text instead, as a group does.
     */
    readonly ariaRequired: boolean;
}

const TEXT_INPUT: FormBuiltInBinding = { labelling: 'label', target: 'input', ariaRequired: true };
const GROUP: FormBuiltInBinding = { labelling: 'group', target: '', ariaRequired: false };

/** One entry per built-in type; the template's `@switch` renders the control itself. */
export const FORM_BUILT_IN_BINDINGS: Readonly<Record<BuiltInFormFieldType, FormBuiltInBinding>> = {
    text: TEXT_INPUT,
    email: TEXT_INPUT,
    url: TEXT_INPUT,
    password: TEXT_INPUT,
    textarea: { labelling: 'label', target: 'textarea', ariaRequired: true },
    number: TEXT_INPUT,
    currency: TEXT_INPUT,
    phone: { labelling: 'label', target: 'input[type="tel"]', ariaRequired: true },
    date: { labelling: 'label', target: 'button', ariaRequired: false },
    time: GROUP,
    duration: GROUP,
    select: { labelling: 'label', target: '[role="combobox"]', ariaRequired: true },
    radio: { labelling: 'group', target: '[role="radiogroup"]', ariaRequired: true },
    checkbox: { labelling: 'inline', target: 'input', ariaRequired: true },
    switch: { labelling: 'inline', target: '[role="switch"]', ariaRequired: true },
    checkboxes: GROUP,
    tags: TEXT_INPUT,
    slider: { labelling: 'label', target: 'input', ariaRequired: false },
    rating: GROUP,
    color: { labelling: 'label', target: 'button', ariaRequired: false },
    otp: GROUP,
    signature: { labelling: 'group', target: 'canvas', ariaRequired: false },
    file: GROUP,
    'toggle-group': GROUP,
};

/** A custom type renders through the outlet: a `<label for>` naming the first focusable element it draws. */
export const FORM_CUSTOM_BINDING: FormBuiltInBinding = {
    labelling: 'label',
    target: 'input, textarea, select, button, [tabindex]:not([tabindex="-1"])',
    ariaRequired: false,
};

const pad = (n: number): string => String(n).padStart(2, '0');

/** A form's date value (`YYYY-MM-DD`) as the local-midnight `Date` the date picker shows. */
export function isoDayToDate(value: unknown): Date | null {
    if (typeof value !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
    // setFullYear, not the constructor: new Date(50, …) means 1950.
    const date = new Date(2000, 0, 1);
    date.setFullYear(year, month, day);
    // A day that does not exist (31 February, a 13th month) is no date: rolled over, it lands in another month.
    return date.getMonth() === month ? date : null;
}

/** The date picker's local `Date` as the form's `YYYY-MM-DD` value — the calendar day the user picked. */
export function dateToIsoDay(date: Date | null): string | null {
    if (!date || Number.isNaN(date.getTime())) return null;
    return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The control-side key of an option: the radio and toggle groups hold strings. */
export const optionKey: (value: unknown) => string = String;

/** The option whose control-side key is `key`, so a numeric option value round-trips as a number. */
export function optionFromKey(field: FormFieldNode, key: unknown): FormFieldOption | undefined {
    return field.options?.find((option) => optionKey(option.value) === key);
}

/** The largest number of files a `file` field accepts, from its `maxItems` validator; `null` for no limit. */
export function maxFiles(field: FormFieldNode): number | null {
    const spec = field.validators?.find((candidate) => candidate.kind === 'maxItems');
    return spec && 'value' in spec && typeof spec.value === 'number' ? spec.value : null;
}
