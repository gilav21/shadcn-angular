/**
 * A form described as plain, versioned JSON — fields, layout, validation and
 * conditional rules — plus the pure functions that check a schema, validate a
 * value against it and decide which fields are visible.
 *
 * `<ui-form-renderer>` renders it; `<ui-form-builder>` edits it; a server can
 * import this file unchanged to validate the same submission. Conditional
 * rules are `QueryGroup`s evaluated by `lib/query.ts`, so a form and a
 * query builder share one evaluator. No runtime import from Angular: the only
 * Angular reference is the `Type` in {@link FormFieldTypeDefinition}, which
 * is erased at compile time.
 */
import type { Type } from '@angular/core';
import { compileQuery, toQueryDay, type QueryField, type QueryGroup, type QueryRule } from './query';

/** The only schema version this module reads. */
export const FORM_SCHEMA_VERSION = 1;

/** Every type the renderer draws with a built-in control. */
export const BUILT_IN_FIELD_TYPES = [
    'text', 'email', 'url', 'password', 'textarea', 'number', 'currency', 'phone',
    'date', 'time', 'duration', 'select', 'radio', 'checkbox', 'switch', 'checkboxes',
    'tags', 'slider', 'rating', 'color', 'otp', 'signature', 'file', 'toggle-group',
] as const;

export type BuiltInFormFieldType = (typeof BUILT_IN_FIELD_TYPES)[number];

/** A built-in type, or the `type` of a registered {@link FormFieldTypeDefinition}. */
export type FormFieldType = BuiltInFormFieldType | (string & {});

/** A string for every language, or one string per BCP-47 language (`{ en: 'Name', he: 'שם' }`). */
export type LocalizedText = string | Readonly<Record<string, string>>;

/** One choice of a `select`, `radio`, `checkboxes` or `toggle-group` field. */
export interface FormFieldOption {
    readonly value: string | number;
    readonly label: LocalizedText;
    readonly disabled?: boolean;
}

interface ValidatorBase {
    /** Replaces the locale's default message for this one check. `{placeholders}` are interpolated. */
    readonly message?: LocalizedText;
}

/** Validation, as data. `custom` names a function supplied at run time through `validators`. */
export type FormValidatorSpec =
    | (ValidatorBase & { readonly kind: 'required' })
    | (ValidatorBase & { readonly kind: 'email' | 'url' })
    | (ValidatorBase & { readonly kind: 'minLength' | 'maxLength' | 'minItems' | 'maxItems'; readonly value: number })
    /** A number for numeric fields; an ISO `YYYY-MM-DD` (or `HH:mm`) string for date (time) fields. */
    | (ValidatorBase & { readonly kind: 'min' | 'max'; readonly value: number | string })
    /** The whole value must match, as Angular's `Validators.pattern` does with a string. */
    | (ValidatorBase & { readonly kind: 'pattern'; readonly value: string; readonly flags?: string })
    | (ValidatorBase & { readonly kind: 'custom'; readonly name: string; readonly params?: Readonly<Record<string, unknown>> });

export type FormValidatorKind = FormValidatorSpec['kind'];

/** A field: one value in the form's value, keyed by `key`. */
export interface FormFieldNode {
    readonly kind: 'field';
    /** The value key. Opaque: dots and any Unicode are part of the name, never a path. */
    readonly key: string;
    readonly type: FormFieldType;
    readonly label: LocalizedText;
    readonly description?: LocalizedText;
    readonly placeholder?: LocalizedText;
    readonly defaultValue?: unknown;
    readonly options?: readonly FormFieldOption[];
    /** Extra inputs for the control: `{ currency: 'EUR' }`, `{ min: 0, max: 10 }`, `{ rows: 6 }`… */
    readonly props?: Readonly<Record<string, unknown>>;
    readonly validators?: readonly FormValidatorSpec[];
    /** Columns this field covers inside its section's grid (default 1). */
    readonly span?: 1 | 2 | 3 | 4;
    /** Shown only while this matches the form's value. Hidden fields are not validated. */
    readonly visibleWhen?: QueryGroup;
    /** Editable only while this matches. A disabled field is not validated. */
    readonly enabledWhen?: QueryGroup;
    /** Required while this matches, in addition to a `required` validator. */
    readonly requiredWhen?: QueryGroup;
}

/** A titled group of nodes laid out on a 1–4 column grid. */
export interface FormSectionNode {
    readonly kind: 'section';
    readonly title?: LocalizedText;
    readonly description?: LocalizedText;
    readonly columns?: 1 | 2 | 3 | 4;
    readonly nodes: readonly FormNode[];
}

/** Content with no value: a heading, a paragraph, or a rule. */
export interface FormStaticNode {
    readonly kind: 'heading' | 'text' | 'divider';
    readonly text?: LocalizedText;
}

export type FormNode = FormFieldNode | FormSectionNode | FormStaticNode;

/** One page of a multi-step form. */
export interface FormStep {
    readonly title: LocalizedText;
    readonly description?: LocalizedText;
    readonly nodes: readonly FormNode[];
}

/** The whole form. Exactly one of `nodes` (a single page) and `steps` (a wizard). */
export interface FormSchema {
    readonly version: 1;
    readonly title?: LocalizedText;
    readonly description?: LocalizedText;
    readonly nodes?: readonly FormNode[];
    readonly steps?: readonly FormStep[];
}

/** The form's value: one entry per field key. */
export type FormValue = Record<string, unknown>;

/** One failed check on one field. */
export interface FormFieldError {
    /** The validator kind (`required`, `minLength`…) or the custom validator's name. */
    readonly code: string;
    /** The resolved, interpolated message to show. */
    readonly message: string;
    /** The values the message interpolates (`{ requiredLength: 8, actualLength: 3 }`). */
    readonly params: Readonly<Record<string, string | number>>;
}

/** The failing fields only; a valid form has no keys. */
export type FormErrors = Record<string, FormFieldError[]>;

/** What a custom validator sees besides the field's own value. */
export interface FormValidatorContext {
    readonly field: FormFieldNode;
    /** The whole form value, for cross-field checks. */
    readonly value: FormValue;
    readonly params: Readonly<Record<string, unknown>>;
}

/**
 * A named check supplied at run time (`validators: { isbn: isbnCheck }`).
 * Returns `null` when the value passes, otherwise the error message; the
 * schema's `message`, when set, wins over the returned one.
 */
export type FormCustomValidator = (value: unknown, context: FormValidatorContext) => string | null;

/** How a control's value is read and written: the input it takes and the output it emits. */
export interface FormValueBinding {
    /** Default `'value'`. */
    readonly input?: string;
    /** Default `'valueChange'`. */
    readonly output?: string;
    /** Form value → control input, when the two differ in shape. */
    readonly toControl?: (value: unknown) => unknown;
    /** Control output → form value. */
    readonly fromControl?: (value: unknown) => unknown;
}

/** How `query.ts` should compare a field's value in a rule. */
export type FormRuleValueType = 'text' | 'number' | 'date' | 'boolean' | 'select' | 'multiselect';

/** A field type the consumer adds, rendered through `UiComponentOutletDirective`. */
export interface FormFieldTypeDefinition {
    readonly type: string;
    readonly component: Type<unknown>;
    readonly valueBinding?: FormValueBinding;
    /** The value a new form starts with when the field sets no `defaultValue`. Default `null`. */
    readonly defaultValue?: unknown;
    /** How rules compare this field's value. Default `'text'`. */
    readonly ruleType?: FormRuleValueType;
}

/** A schema mistake, located by a path such as `steps[1].nodes[3].key`. */
export interface FormSchemaIssue {
    readonly path: string;
    readonly code: FormSchemaIssueCode;
    /** An English explanation with the fix, for the dev panel and logs. */
    readonly message: string;
}

export type FormSchemaIssueCode =
    | 'unsupportedVersion'
    | 'nodesOrSteps'
    | 'unknownNodeKind'
    | 'missingKey'
    | 'duplicateKey'
    | 'unknownType'
    | 'unknownValidator'
    | 'unknownRuleField'
    | 'ruleCycle'
    | 'minAboveMax'
    | 'invalidPattern'
    | 'invalidDefault'
    | 'invalidLayout';

/** Options shared by the checking functions. */
export interface FormSchemaOptions {
    /** The custom field types the schema may use. */
    readonly fieldTypes?: readonly FormFieldTypeDefinition[];
}

export interface FormSchemaCheckOptions extends FormSchemaOptions {
    /** When given, a `custom` validator naming none of these is reported. */
    readonly validators?: Readonly<Record<string, FormCustomValidator>>;
}

export interface FormValidateOptions extends FormSchemaOptions {
    readonly validators?: Readonly<Record<string, FormCustomValidator>>;
    /** Message templates by error code, overriding the English defaults (a schema `message` still wins). */
    readonly messages?: Readonly<Partial<Record<string, string>>>;
    /** Resolves `LocalizedText` messages. Default `'en'`. */
    readonly locale?: string;
}

// ── Text ──

/**
 * The string for `locale`: its exact key, then its language (`he-IL` → `he`),
 * then `en`, then the first key — so a form never shows a blank label just
 * because one translation is missing.
 */
export function resolveLocalizedText(text: LocalizedText | undefined, locale = 'en'): string {
    if (text === undefined) return '';
    if (typeof text === 'string') return text;
    const language = locale.split(/[-_]/)[0];
    for (const key of [locale, language, 'en']) {
        if (Object.hasOwn(text, key)) return text[key];
    }
    return Object.values(text)[0] ?? '';
}

/** `{name}` → `values.name`; unknown placeholders stay visible. Local so this file needs no Angular import. */
function interpolate(template: string, values: Readonly<Record<string, string | number>>): string {
    return template.replaceAll(/\{([^}]{1,64})\}/g, (match, name: string) => (Object.hasOwn(values, name) ? String(values[name]) : match));
}

// ── Walking the schema ──

const isFieldNode = (node: FormNode): node is FormFieldNode => node.kind === 'field';

/** Every field among `nodes`, sections included, in document order. */
export function collectFields(nodes: readonly FormNode[]): FormFieldNode[] {
    return nodes.flatMap((node) => {
        if (isFieldNode(node)) return [node];
        return node.kind === 'section' ? collectFields(node.nodes) : [];
    });
}

/** The node lists of a form — one per step, or the single page — with their paths. */
function pagesOf(schema: FormSchema): { readonly nodes: readonly FormNode[]; readonly path: string }[] {
    if (schema.steps) return schema.steps.map((step, index) => ({ nodes: step.nodes, path: `steps[${index}].nodes` }));
    return [{ nodes: schema.nodes ?? [], path: 'nodes' }];
}

/** Every field of the form, all steps included, in document order. */
export function formFields(schema: FormSchema): FormFieldNode[] {
    return pagesOf(schema).flatMap((page) => collectFields(page.nodes));
}

// ── Types: defaults, value shapes, rule types ──

type ValueShape = 'string' | 'number' | 'boolean' | 'list' | 'date' | 'time' | 'option';

const SHAPES: Readonly<Record<BuiltInFormFieldType, ValueShape>> = {
    text: 'string', email: 'string', url: 'string', password: 'string', textarea: 'string', phone: 'string',
    color: 'string', otp: 'string', signature: 'string',
    number: 'number', currency: 'number', slider: 'number', rating: 'number', duration: 'number',
    checkbox: 'boolean', switch: 'boolean',
    checkboxes: 'list', tags: 'list', file: 'list',
    date: 'date', time: 'time',
    select: 'option', radio: 'option', 'toggle-group': 'option',
};

/** Types whose empty value is `''` rather than `null`, matching their control's model. */
const EMPTY_STRING_TYPES: ReadonlySet<string> = new Set(['text', 'email', 'url', 'password', 'textarea', 'color', 'otp']);

const RULE_TYPES: Readonly<Record<ValueShape, FormRuleValueType>> = {
    string: 'text', number: 'number', boolean: 'boolean', list: 'multiselect', date: 'date', time: 'text', option: 'select',
};

export function isBuiltInFieldType(type: string): type is BuiltInFormFieldType {
    return Object.hasOwn(SHAPES, type);
}

/** A `toggle-group` with `props.type: 'multiple'` holds a list, as its control does. */
function shapeOf(field: FormFieldNode): ValueShape | null {
    if (!isBuiltInFieldType(field.type)) return null;
    if (field.type === 'toggle-group' && field.props?.['type'] === 'multiple') return 'list';
    return SHAPES[field.type];
}

function customType(field: FormFieldNode, fieldTypes: readonly FormFieldTypeDefinition[]): FormFieldTypeDefinition | undefined {
    return fieldTypes.find((definition) => definition.type === field.type);
}

/** The value a field starts with when the schema gives it no `defaultValue`. */
function emptyValue(field: FormFieldNode, fieldTypes: readonly FormFieldTypeDefinition[]): unknown {
    const shape = shapeOf(field);
    if (shape === null) return structuredCloneIfObject(customType(field, fieldTypes)?.defaultValue ?? null);
    if (shape === 'list') return [];
    if (shape === 'boolean') return false;
    if (field.type === 'slider') return typeof field.props?.['min'] === 'number' ? field.props['min'] : 0;
    return EMPTY_STRING_TYPES.has(field.type) ? '' : null;
}

/** Defaults are copied, so two forms built from one schema never share an array. */
function structuredCloneIfObject(value: unknown): unknown {
    return typeof value === 'object' && value !== null ? structuredClone(value) : value;
}

/** A fresh value with every field at its default. */
export function defaultFormValue(schema: FormSchema, fieldTypes: readonly FormFieldTypeDefinition[] = []): FormValue {
    const value: FormValue = {};
    for (const field of formFields(schema)) {
        value[field.key] = field.defaultValue === undefined ? emptyValue(field, fieldTypes) : structuredCloneIfObject(field.defaultValue);
    }
    return value;
}

/** How rules compare a field's value. */
export function ruleTypeOf(field: FormFieldNode, fieldTypes: readonly FormFieldTypeDefinition[] = []): FormRuleValueType {
    const shape = shapeOf(field);
    if (shape === null) return customType(field, fieldTypes)?.ruleType ?? 'text';
    return RULE_TYPES[shape];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}(?::\d{2})?$/;

function matchesShape(value: unknown, shape: ValueShape, field: FormFieldNode): boolean {
    if (value === null) return shape !== 'boolean' && shape !== 'list';
    switch (shape) {
        case 'string': return typeof value === 'string';
        case 'number': return typeof value === 'number' && Number.isFinite(value);
        case 'boolean': return typeof value === 'boolean';
        case 'list': return Array.isArray(value);
        case 'date': return typeof value === 'string' && DAY.test(value) && toQueryDay(value) === value;
        case 'time': return typeof value === 'string' && TIME.test(value);
        case 'option': return isOptionValue(value, field);
    }
}

function isOptionValue(value: unknown, field: FormFieldNode): boolean {
    if (!field.options) return typeof value === 'string' || typeof value === 'number';
    return field.options.some((option) => option.value === value);
}

// ── Rules ──

/** Reads one field's value; a hidden field reads as `undefined`. */
export type FormValueReader = (key: string) => unknown;

/** A compiled `visibleWhen` / `enabledWhen` / `requiredWhen`. */
export type FormRulePredicate = (read: FormValueReader) => boolean;

/** A field with its rules compiled once, for evaluating many values. */
export interface CompiledFormField {
    readonly node: FormFieldNode;
    readonly ruleType: FormRuleValueType;
    readonly visibleWhen: FormRulePredicate | null;
    readonly enabledWhen: FormRulePredicate | null;
    readonly requiredWhen: FormRulePredicate | null;
    /** Whether a `required` validator is declared. */
    readonly required: boolean;
}

export interface CompiledFormSchema {
    readonly schema: FormSchema;
    /** One entry per distinct key, in document order; a duplicate key keeps its first field. */
    readonly fields: readonly CompiledFormField[];
    readonly byKey: ReadonlyMap<string, CompiledFormField>;
}

/** The field keys a rule reads, nested groups included. */
export function ruleDependencies(group: QueryGroup | undefined): string[] {
    if (!group) return [];
    const keys = new Set<string>();
    const visit = (rules: readonly QueryRule[]): void => {
        for (const rule of rules) {
            if (rule.type === 'group') visit(rule.rules);
            else keys.add(rule.field);
        }
    };
    visit(group.rules);
    return [...keys];
}

/** Compiles every field's rules against the form's field types, once per schema. */
export function compileFormSchema(schema: FormSchema, fieldTypes: readonly FormFieldTypeDefinition[] = []): CompiledFormSchema {
    const unique = new Map<string, FormFieldNode>();
    for (const field of formFields(schema)) {
        if (!unique.has(field.key)) unique.set(field.key, field);
    }
    const queryFields: QueryField[] = [...unique.values()].map((field) => ({
        name: field.key,
        label: field.key,
        type: ruleTypeOf(field, fieldTypes),
        options: field.options?.map((option) => ({ value: option.value, label: String(option.value) })),
    }));
    const compile = (group: QueryGroup | undefined): FormRulePredicate | null =>
        group ? compileQuery<FormValueReader>(group, queryFields, { getValue: (read, key) => read(key) }) : null;
    const fields = [...unique.values()].map((node): CompiledFormField => ({
        node,
        ruleType: ruleTypeOf(node, fieldTypes),
        visibleWhen: compile(node.visibleWhen),
        enabledWhen: compile(node.enabledWhen),
        requiredWhen: compile(node.requiredWhen),
        required: node.validators?.some((spec) => spec.kind === 'required') ?? false,
    }));
    return { schema, fields, byKey: new Map(fields.map((field) => [field.node.key, field])) };
}

/** A field's rule-driven state for one form value. */
export interface FormFieldState {
    readonly visible: boolean;
    readonly enabled: boolean;
    readonly required: boolean;
}

/**
 * Each field's visibility, enabled and required state for `value`.
 *
 * Visibility is resolved on demand, depth first: a rule reads its fields
 * through `read`, which reports a hidden field as `undefined`, so hiding one
 * field collapses every rule that depends on it ("employed" off hides
 * "remote", which hides "country", whatever "remote" still holds). A cycle —
 * which `validateFormSchema` reports — fails open: the field being resolved
 * counts as visible instead of recursing forever.
 */
export function evaluateFormState(compiled: CompiledFormSchema, value: FormValue): ReadonlyMap<string, FormFieldState> {
    const visible = new Map<string, boolean>();
    const resolving = new Set<string>();
    const isVisible = (key: string): boolean => {
        const known = visible.get(key);
        if (known !== undefined) return known;
        const field = compiled.byKey.get(key);
        if (!field?.visibleWhen || resolving.has(key)) return true;
        resolving.add(key);
        const result = field.visibleWhen(read);
        resolving.delete(key);
        visible.set(key, result);
        return result;
    };
    const read: FormValueReader = (key) => (isVisible(key) ? value[key] : undefined);
    const states = new Map<string, FormFieldState>();
    for (const field of compiled.fields) {
        states.set(field.node.key, {
            visible: isVisible(field.node.key),
            enabled: field.enabledWhen ? field.enabledWhen(read) : true,
            required: field.required || (field.requiredWhen?.(read) ?? false),
        });
    }
    return states;
}

/** The keys of the fields `value` shows, in document order. */
export function visibleFieldKeys(schema: FormSchema, value: FormValue, fieldTypes: readonly FormFieldTypeDefinition[] = []): ReadonlySet<string> {
    const states = evaluateFormState(compileFormSchema(schema, fieldTypes), value);
    return new Set([...states].filter(([, state]) => state.visible).map(([key]) => key));
}

/** `value` with only the keys of visible fields — what a form submits unless it keeps hidden values. */
export function pruneHiddenValues(schema: FormSchema, value: FormValue, fieldTypes: readonly FormFieldTypeDefinition[] = []): FormValue {
    const keep = visibleFieldKeys(schema, value, fieldTypes);
    return Object.fromEntries(Object.entries(value).filter(([key]) => keep.has(key)));
}

// ── Value validation ──

type BuiltInErrorCode = Exclude<FormValidatorKind, 'custom'>;

const DEFAULT_MESSAGES: Readonly<Record<BuiltInErrorCode, string>> = {
    required: 'This field is required',
    minLength: 'Minimum {requiredLength} characters',
    maxLength: 'Maximum {requiredLength} characters',
    min: 'Must be at least {min}',
    max: 'Must be at most {max}',
    email: 'Enter a valid email address',
    url: 'Enter a valid web address',
    pattern: 'Invalid format',
    minItems: 'Select at least {requiredCount}',
    maxItems: 'Select at most {requiredCount}',
};

type Params = Readonly<Record<string, string | number>>;

/** A validator with a limit or a pattern in `value`. */
type ValueSpec = Extract<FormValidatorSpec, { readonly value: number | string }>;
type BoundKind = Exclude<ValueSpec['kind'], 'pattern'>;
type CheckedSpec = Exclude<FormValidatorSpec, { readonly kind: 'required' | 'custom' }>;

/** Empty: nothing, blank text, an empty list, `NaN`, or an unticked box (`required` on a checkbox means "ticked"). */
export function isEmptyFormValue(value: unknown): boolean {
    if (value === null || value === undefined || value === false) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    return typeof value === 'number' && Number.isNaN(value);
}

/**
 * Numbers compare as numbers; ISO days and `HH:mm` times compare as text,
 * which orders them correctly. Anything else is not comparable (`null`).
 */
function compareBound(value: unknown, bound: number | string): number | null {
    if (typeof value === 'number' && typeof bound === 'number') return value - bound;
    if (typeof value === 'string' && typeof bound === 'string') return compareText(value, bound);
    return null;
}

/** Code-unit order, which is calendar order for ISO days and times; never locale-sensitive. */
function compareText(left: string, right: string): number {
    return Number(left > right) - Number(left < right);
}

const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

function isWebAddress(text: string): boolean {
    try {
        const url = new URL(text);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        // Not parseable as an absolute URL, which is exactly what this check rejects.
        return false;
    }
}

const patternCache = new WeakMap<FormValidatorSpec, RegExp>();

/** Anchored to the whole value; `g` / `y` are dropped because they make `test` stateful. */
function patternOf(spec: FormValidatorSpec & { readonly kind: 'pattern' }): RegExp {
    let regex = patternCache.get(spec);
    if (!regex) {
        regex = new RegExp(`^(?:${spec.value})$`, (spec.flags ?? '').replaceAll(/[gy]/g, ''));
        patternCache.set(spec, regex);
    }
    return regex;
}

/** A length of the value's own kind: characters of text, items of a list; `null` for any other value. */
function sizeOf(value: unknown, kind: 'text' | 'list'): number | null {
    if (kind === 'text') return typeof value === 'string' ? value.length : null;
    return Array.isArray(value) ? value.length : null;
}

/** `actual` breaks `bound` when it is on the wrong side of it: below a minimum or above a maximum. */
const breaks = (actual: number, bound: number, minimum: boolean): boolean => (minimum ? actual < bound : actual > bound);

function sizeParams(kind: 'text' | 'list', bound: number, actual: number): Params {
    return kind === 'text' ? { requiredLength: bound, actualLength: actual } : { requiredCount: bound, actualCount: actual };
}

/**
 * A check passes a value of the wrong type (a number given to `minLength`):
 * that is a typing mistake the controls never make, not a user error the
 * form could explain, so it is left to the consumer's own typing.
 */
function boundFailure(value: unknown, kind: BoundKind, bound: number | string): Params | null {
    const minimum = kind.startsWith('min');
    if (kind === 'min' || kind === 'max') {
        const order = compareBound(value, bound);
        return order !== null && breaks(order, 0, minimum) ? { [kind]: bound } : null;
    }
    const size = kind.endsWith('Length') ? 'text' : 'list';
    const actual = sizeOf(value, size);
    return actual !== null && breaks(actual, Number(bound), minimum) ? sizeParams(size, Number(bound), actual) : null;
}

/** `null` when `value` passes, else the values the message interpolates. */
function checkFailure(value: unknown, spec: CheckedSpec): Params | null {
    if (typeof value !== 'string' && (spec.kind === 'email' || spec.kind === 'url' || spec.kind === 'pattern')) return null;
    switch (spec.kind) {
        case 'email': return EMAIL.test(String(value)) ? null : {};
        case 'url': return isWebAddress(String(value)) ? null : {};
        case 'pattern': return patternOf(spec).test(String(value)) ? null : {};
        default: return boundFailure(value, spec.kind, spec.value);
    }
}

interface FieldCheckContext {
    readonly field: FormFieldNode;
    readonly form: FormValue;
    readonly options: FormValidateOptions;
}

function makeError(code: string, params: Params, schemaMessage: LocalizedText | undefined, fallback: string, options: FormValidateOptions): FormFieldError {
    const template = schemaMessage === undefined ? fallback : resolveLocalizedText(schemaMessage, options.locale);
    return { code, message: interpolate(template, params), params };
}

function builtInMessage(code: BuiltInErrorCode, options: FormValidateOptions): string {
    return options.messages?.[code] ?? DEFAULT_MESSAGES[code];
}

function runValidator(value: unknown, spec: FormValidatorSpec, context: FieldCheckContext): FormFieldError | null {
    const { options } = context;
    if (spec.kind === 'required') return null;
    if (spec.kind === 'custom') {
        const validate = options.validators?.[spec.name];
        const failure = validate?.(value, { field: context.field, value: context.form, params: spec.params ?? {} }) ?? null;
        return failure === null ? null : makeError(spec.name, {}, spec.message, failure, options);
    }
    const params = checkFailure(value, spec);
    return params ? makeError(spec.kind, params, spec.message, builtInMessage(spec.kind, options), options) : null;
}

/**
 * One field's errors. An empty value fails only `required`; every other
 * check passes it, as Angular's validators do, so an optional field may be
 * left blank.
 */
export function validateFieldValue(field: CompiledFormField, state: FormFieldState, form: FormValue, options: FormValidateOptions = {}): FormFieldError[] {
    if (!state.visible || !state.enabled) return [];
    const value = form[field.node.key];
    const specs = field.node.validators ?? [];
    if (isEmptyFormValue(value)) {
        if (!state.required) return [];
        const declared = specs.find((spec) => spec.kind === 'required');
        return [makeError('required', {}, declared?.message, builtInMessage('required', options), options)];
    }
    const context: FieldCheckContext = { field: field.node, form, options };
    return specs.map((spec) => runValidator(value, spec, context)).filter((error): error is FormFieldError => error !== null);
}

/**
 * Every failing visible, enabled field of `value`. Hidden and disabled fields
 * are skipped, as Angular skips disabled controls. A valid value gives `{}`.
 */
export function validateFormValue(schema: FormSchema, value: FormValue, options: FormValidateOptions = {}): FormErrors {
    const compiled = compileFormSchema(schema, options.fieldTypes);
    const states = evaluateFormState(compiled, value);
    const errors: FormErrors = {};
    for (const field of compiled.fields) {
        const list = validateFieldValue(field, states.get(field.node.key) as FormFieldState, value, options);
        if (list.length > 0) errors[field.node.key] = list;
    }
    return errors;
}

// ── Schema validation ──

interface Located<T> {
    readonly node: T;
    readonly path: string;
}

type IssueSink = (path: string, code: FormSchemaIssueCode, message: string) => void;

const RULE_PROPERTIES = ['visibleWhen', 'enabledWhen', 'requiredWhen'] as const;
const LAYOUT_SIZES: ReadonlySet<unknown> = new Set([1, 2, 3, 4]);
const VALIDATOR_KINDS: ReadonlySet<string> = new Set(['required', 'email', 'url', 'minLength', 'maxLength', 'minItems', 'maxItems', 'min', 'max', 'pattern', 'custom']);
const BOUND_PAIRS: readonly (readonly [FormValidatorKind, FormValidatorKind])[] = [['min', 'max'], ['minLength', 'maxLength'], ['minItems', 'maxItems']];

/** Walks nodes with their paths, reporting structural mistakes, and returns the fields found. */
function walkNodes(nodes: readonly FormNode[], prefix: string, report: IssueSink, out: Located<FormFieldNode>[]): void {
    nodes.forEach((node, index) => {
        const path = `${prefix}[${index}]`;
        if (node.kind === 'field') {
            out.push({ node, path });
        } else if (node.kind === 'section') {
            if (node.columns !== undefined && !LAYOUT_SIZES.has(node.columns)) {
                report(`${path}.columns`, 'invalidLayout', `Section columns must be 1, 2, 3 or 4, not ${String(node.columns)}.`);
            }
            walkNodes(node.nodes, `${path}.nodes`, report, out);
        } else if (!['heading', 'text', 'divider'].includes(node.kind)) {
            report(`${path}.kind`, 'unknownNodeKind', `Unknown node kind "${String(node.kind)}" — use field, section, heading, text or divider.`);
        }
    });
}

/** The fields of `schema` with paths, plus every structural issue. */
function locateFields(schema: FormSchema, report: IssueSink): Located<FormFieldNode>[] {
    const out: Located<FormFieldNode>[] = [];
    for (const page of pagesOf(schema)) walkNodes(page.nodes, page.path, report, out);
    return out;
}

/** Every key reachable from `start` by following `deps`; `start` itself only through a cycle. */
function reachableFrom(start: string, deps: ReadonlyMap<string, readonly string[]>): ReadonlySet<string> {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length > 0) {
        for (const next of deps.get(stack.pop() as string) ?? []) {
            if (seen.has(next)) continue;
            seen.add(next);
            stack.push(next);
        }
    }
    return seen;
}

/**
 * The first key (in document order) of each loop of `visibleWhen` rules
 * through other fields, so a loop is reported once. A rule on its own field is
 * reported by {@link checkRules}, for every rule property.
 */
function visibilityCycles(fields: readonly Located<FormFieldNode>[]): ReadonlySet<string> {
    const deps = new Map(fields.map(({ node }) => [node.key, ruleDependencies(node.visibleWhen).filter((key) => key !== node.key)]));
    const reach = new Map([...deps.keys()].map((key) => [key, reachableFrom(key, deps)]));
    const reported = new Set<string>();
    const covered = new Set<string>();
    for (const [key, reachable] of reach) {
        if (covered.has(key) || !reachable.has(key)) continue;
        reported.add(key);
        for (const other of reachable) {
            if (reach.get(other)?.has(key)) covered.add(other);
        }
    }
    return reported;
}

interface FieldCheckEnv {
    readonly keys: ReadonlySet<string>;
    readonly cycles: ReadonlySet<string>;
    readonly options: FormSchemaCheckOptions;
    readonly report: IssueSink;
}

function checkRules({ node, path }: Located<FormFieldNode>, env: FieldCheckEnv): void {
    for (const property of RULE_PROPERTIES) {
        const dependencies = ruleDependencies(node[property]);
        const unknown = dependencies.filter((key) => !env.keys.has(key));
        if (unknown.length > 0) {
            const names = unknown.map((key) => JSON.stringify(key)).join(', ');
            env.report(`${path}.${property}`, 'unknownRuleField', `${property} refers to ${names}, which no field declares.`);
        } else if (dependencies.includes(node.key) || (property === 'visibleWhen' && env.cycles.has(node.key))) {
            env.report(`${path}.${property}`, 'ruleCycle', `${property} of "${node.key}" depends on itself — a rule must read other fields only, without a loop.`);
        }
    }
}

function checkValidatorSpec(spec: FormValidatorSpec, path: string, env: FieldCheckEnv): void {
    if (!VALIDATOR_KINDS.has(spec.kind)) {
        env.report(`${path}.kind`, 'unknownValidator', `Unknown validator kind "${String(spec.kind)}".`);
    } else if (spec.kind === 'pattern') {
        try {
            patternOf(spec);
        } catch {
            // The renderer would throw on this pattern; report it instead.
            env.report(`${path}.value`, 'invalidPattern', `Pattern "${spec.value}" with flags "${spec.flags ?? ''}" is not a valid regular expression.`);
        }
    } else if (spec.kind === 'custom' && env.options.validators && !Object.hasOwn(env.options.validators, spec.name)) {
        env.report(`${path}.name`, 'unknownValidator', `No validator named "${spec.name}" was supplied — pass it in validators.`);
    }
}

function checkBounds(specs: readonly FormValidatorSpec[], path: string, report: IssueSink): void {
    for (const [low, high] of BOUND_PAIRS) {
        const lowIndex = specs.findIndex((spec) => spec.kind === low);
        const lowSpec = specs[lowIndex];
        const highSpec = specs.find((spec) => spec.kind === high);
        if (!lowSpec || !highSpec || !('value' in lowSpec) || !('value' in highSpec)) continue;
        if (Number(compareBound(lowSpec.value, highSpec.value)) > 0) {
            report(`${path}.validators[${lowIndex}]`, 'minAboveMax', `${low} ${lowSpec.value} is above ${high} ${highSpec.value} — no value can pass.`);
        }
    }
}

function checkType({ node, path }: Located<FormFieldNode>, env: FieldCheckEnv): void {
    const custom = customType(node, env.options.fieldTypes ?? []);
    if (!isBuiltInFieldType(node.type) && !custom) {
        env.report(`${path}.type`, 'unknownType', `Unknown field type "${node.type}" — use a built-in type or register it in fieldTypes.`);
        return;
    }
    const shape = shapeOf(node);
    if (shape !== null && node.defaultValue !== undefined && !matchesShape(node.defaultValue, shape, node)) {
        env.report(`${path}.defaultValue`, 'invalidDefault', `defaultValue ${JSON.stringify(node.defaultValue)} does not suit a "${node.type}" field.`);
    }
}

function checkField(located: Located<FormFieldNode>, firstPath: ReadonlyMap<string, string>, env: FieldCheckEnv): void {
    const { node, path } = located;
    const specs = node.validators ?? [];
    checkBounds(specs, path, env.report);
    specs.forEach((spec, index) => checkValidatorSpec(spec, `${path}.validators[${index}]`, env));
    checkType(located, env);
    if (typeof node.key !== 'string' || node.key === '') {
        env.report(`${path}.key`, 'missingKey', 'Every field needs a non-empty key — it names the field in the form value.');
    } else if (firstPath.get(node.key) !== path) {
        env.report(`${path}.key`, 'duplicateKey', `Key "${node.key}" is already used by ${firstPath.get(node.key)} — give every field a unique key.`);
    }
    if (node.span !== undefined && !LAYOUT_SIZES.has(node.span)) {
        env.report(`${path}.span`, 'invalidLayout', `span must be 1, 2, 3 or 4, not ${String(node.span)}.`);
    }
    checkRules(located, env);
}

/**
 * Mistakes in `schema` that would make it render wrongly or not at all, each
 * with a path (`steps[1].nodes[3].key`) and an English fix. Checks the version,
 * `nodes` xor `steps`, node kinds, layout sizes, keys (missing, duplicate),
 * types and their defaults, validators (`min` above `max`, bad patterns,
 * unknown custom names when `validators` is given) and rules (unknown fields,
 * a field depending on itself, visibility cycles). An empty list means valid.
 */
export function validateFormSchema(schema: FormSchema, options: FormSchemaCheckOptions = {}): FormSchemaIssue[] {
    const issues: FormSchemaIssue[] = [];
    const report: IssueSink = (path, code, message) => issues.push({ path, code, message });
    if (schema.version !== FORM_SCHEMA_VERSION) {
        report('version', 'unsupportedVersion', `Schema version ${String(schema.version)} is not supported — this renderer reads version ${FORM_SCHEMA_VERSION}.`);
        return issues;
    }
    if (Array.isArray(schema.nodes) === Array.isArray(schema.steps)) {
        report('', 'nodesOrSteps', 'A schema has exactly one of nodes (one page) and steps (a wizard).');
        return issues;
    }
    const fields = locateFields(schema, report);
    const firstPath = new Map<string, string>();
    for (const { node, path } of fields) {
        if (!firstPath.has(node.key)) firstPath.set(node.key, path);
    }
    const env: FieldCheckEnv = { keys: new Set(firstPath.keys()), cycles: visibilityCycles(fields), options, report };
    for (const located of fields) checkField(located, firstPath, env);
    return sortByDocumentOrder(issues);
}

/** Structural issues are found while walking, field issues after; report both in document order. */
function sortByDocumentOrder(issues: FormSchemaIssue[]): FormSchemaIssue[] {
    const key = (path: string): string => path.replaceAll(/\d+/g, (digits) => digits.padStart(6, '0'));
    return [...issues].sort((a, b) => compareText(key(a.path), key(b.path)));
}
