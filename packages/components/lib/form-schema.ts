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
import { compileQuery, queryShapeProblem, toQueryDay, validateQuery, type QueryField, type QueryGroup, type QueryRule } from './query';

/** The only schema version this module reads. */
export const FORM_SCHEMA_VERSION = 1;

/** Where `validateFormValue` reports a broken schema: no field has this key, since every key is non-empty. */
export const FORM_SCHEMA_ISSUES_KEY = '';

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
    /** A number for numeric fields; an ISO `YYYY-MM-DD` (or `HH:mm` / `HH:mm:ss`) string for date (time) fields. */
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
    /**
     * The form value for cross-field checks, without hidden fields — the same
     * view the rules have, so a hidden field's leftover value never satisfies
     * "phone or email".
     */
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
    | 'reservedKey'
    | 'shadowedType'
    | 'unknownType'
    | 'unknownValidator'
    | 'unknownRuleField'
    | 'ruleCycle'
    | 'minAboveMax'
    | 'invalidPattern'
    | 'invalidDefault'
    | 'invalidLayout'
    | 'invalidShape'
    | 'invalidRule'
    | 'invalidBound'
    | 'validatorNotApplicable';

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

const NO_FIELD_TYPES: readonly FormFieldTypeDefinition[] = [];

/** A schema arrives as JSON from storage: every object is checked before it is read. */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// ── Text ──

/**
 * The string for `locale`, its key matched case-insensitively: the exact tag,
 * then the tag shorter by a subtag at a time (`zh-Hant-TW` → `zh-Hant` →
 * `zh`), then another region of its language (`pt-PT` → `pt-BR`), then `en`
 * the same way, then the first key — so a form never shows a blank label just
 * because one translation is missing.
 */
export function resolveLocalizedText(text: LocalizedText | undefined, locale = 'en'): string {
    if (typeof text === 'string') return text;
    // Not a map either (undefined, or a stored schema's null): nothing to show, never a throw.
    if (!isRecord(text)) return '';
    const keys = new Map(Object.keys(text).map(key => [languageTag(key), key]));
    const found = lookupTag(keys, languageTag(locale)) ?? lookupTag(keys, 'en');
    return found === undefined ? (Object.values(text)[0] ?? '') : text[found];
}

/** A language tag in one spelling: tags are case-insensitive (BCP 47), and `_` is a common `-`. */
const languageTag = (tag: string): string => tag.toLowerCase().replaceAll('_', '-');

/** The key for `wanted`: the tag, then shorter by a subtag at a time (RFC 4647 lookup), then another region of its language. */
function lookupTag(keys: ReadonlyMap<string, string>, wanted: string): string | undefined {
    for (let tag = wanted; tag !== ''; tag = tag.slice(0, Math.max(tag.lastIndexOf('-'), 0))) {
        const found = keys.get(tag);
        if (found !== undefined) return found;
    }
    const language = `${wanted.split('-')[0]}-`;
    return [...keys].find(([key]) => key.startsWith(language))?.[1];
}

/** `{name}` → `values.name`; unknown placeholders stay visible. Local so this file needs no Angular import. */
function interpolate(template: string, values: Readonly<Record<string, string | number>>): string {
    return template.replaceAll(/\{([^}]{1,64})\}/g, (match, name: string) => (Object.hasOwn(values, name) ? String(values[name]) : match));
}

// ── Walking the schema ──

const isFieldNode = (node: FormNode): node is FormFieldNode => node.kind === 'field';

/** How deep sections may nest: deeper is no designer's form, and a walk would overflow the stack before it was read. */
const MAX_SECTION_DEPTH = 32;

/**
 * Every field among `nodes`, sections included, in document order. A schema
 * from storage may be any JSON, so what is not a node (`null`, a section
 * without a `nodes` list, sections nested past `MAX_SECTION_DEPTH`) holds no
 * fields rather than throwing: the walkers built on this one
 * (`defaultFormValue`, `withFormDefaults`) never throw on a schema
 * `validateFormSchema` reports.
 */
export function collectFields(nodes: readonly FormNode[]): FormFieldNode[] {
    return fieldsIn(nodes, 1);
}

function fieldsIn(nodes: readonly FormNode[], depth: number): FormFieldNode[] {
    if (!Array.isArray(nodes) || depth > MAX_SECTION_DEPTH) return [];
    return nodes.flatMap((node: unknown) => {
        if (!isRecord(node)) return [];
        const typed = node as unknown as FormNode;
        if (isFieldNode(typed)) return [typed];
        return typed.kind === 'section' ? fieldsIn(typed.nodes, depth + 1) : [];
    });
}

/** The node lists of a form — one per step, or the single page — with their paths. Anything but an object (`null`) has none. */
function pagesOf(schema: FormSchema): { readonly nodes: readonly FormNode[]; readonly path: string }[] {
    if (!isRecord(schema)) return [];
    if (Array.isArray(schema.steps)) {
        return schema.steps.map((step: unknown, index) => ({ nodes: isRecord(step) ? (step['nodes'] as readonly FormNode[]) : [], path: `steps[${index}].nodes` }));
    }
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
export function defaultFormValue(schema: FormSchema, fieldTypes: readonly FormFieldTypeDefinition[] = NO_FIELD_TYPES): FormValue {
    const value: FormValue = {};
    for (const field of formFields(schema)) {
        value[field.key] = field.defaultValue === undefined ? emptyValue(field, fieldTypes) : structuredCloneIfObject(field.defaultValue);
    }
    return value;
}

/**
 * `value` with every key it lacks, or holds as `undefined` (a `Partial<T>`
 * model), at its default: what a renderer shows for a value a parent form
 * handed it. Anything but a plain object (`null` from a reset control, a
 * string, an array) is an empty form.
 */
export function withFormDefaults(schema: FormSchema, value: unknown, fieldTypes: readonly FormFieldTypeDefinition[] = NO_FIELD_TYPES): FormValue {
    const given = isRecord(value) ? Object.entries(value).filter(([, each]) => each !== undefined) : [];
    return { ...defaultFormValue(schema, fieldTypes), ...Object.fromEntries(given) };
}

/** How rules compare a field's value. */
export function ruleTypeOf(field: FormFieldNode, fieldTypes: readonly FormFieldTypeDefinition[] = NO_FIELD_TYPES): FormRuleValueType {
    const shape = shapeOf(field);
    if (shape === null) return customType(field, fieldTypes)?.ruleType ?? 'text';
    return RULE_TYPES[shape];
}

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

/** A day the calendar has, written exactly `YYYY-MM-DD` (`toQueryDay` would also read a date-time). */
const isIsoDay = (value: unknown): boolean => typeof value === 'string' && toQueryDay(value) === value;

const SHAPE_TESTS: Readonly<Record<ValueShape, (value: unknown, field: FormFieldNode) => boolean>> = {
    string: (value) => typeof value === 'string',
    number: (value) => typeof value === 'number' && Number.isFinite(value),
    boolean: (value) => typeof value === 'boolean',
    list: (value, field) => Array.isArray(value) && value.every((item) => item !== null && isListItem(item, field)),
    date: isIsoDay,
    time: (value) => typeof value === 'string' && TIME.test(value),
    option: (value, field) => isOptionValue(value, field),
};

/** Whether `value` can be this field's value; `null` ("no value") suits every shape but a box and a list. */
function matchesShape(value: unknown, shape: ValueShape, field: FormFieldNode): boolean {
    if (value === null) return shape !== 'boolean' && shape !== 'list';
    return SHAPE_TESTS[shape](value, field);
}

/**
 * Whether `value` has the shape `field`'s control produces and shows (a number for `number`, one of the
 * options for `select`, a `YYYY-MM-DD` day for `date`); `null` suits a field that can be empty. A
 * custom type's value is not checked.
 */
export function suitsFormField(field: FormFieldNode, value: unknown): boolean {
    const shape = shapeOf(field);
    return shape === null || matchesShape(value, shape, field);
}

/** A file field's list holds the `File`s its upload lists (never JSON, so a stored default is `[]`); any other list holds option values. */
function isListItem(item: unknown, field: FormFieldNode): boolean {
    return field.type === 'file' ? item instanceof File : isOptionValue(item, field);
}

function isOptionValue(value: unknown, field: FormFieldNode): boolean {
    if (!Array.isArray(field.options)) return typeof value === 'string' || typeof value === 'number';
    return field.options.some((option: unknown) => isRecord(option) && option['value'] === value);
}

// ── Rules ──

const RULE_PROPERTIES = ['visibleWhen', 'enabledWhen', 'requiredWhen'] as const;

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
    /** Every field key the three rules read: what this field's state can change with. */
    readonly dependencies: readonly string[];
}

export interface CompiledFormSchema {
    readonly schema: FormSchema;
    /** The fields as `lib/query.ts` sees them, typed for rule evaluation. */
    readonly queryFields: readonly QueryField[];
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

/** The first field of each key, in document order. */
function uniqueFields(fields: readonly FormFieldNode[]): FormFieldNode[] {
    const unique = new Map<string, FormFieldNode>();
    for (const field of fields) {
        if (!unique.has(field.key)) unique.set(field.key, field);
    }
    return [...unique.values()];
}

/** An option as the renderer reads it: a text or number value and a label. */
const isOption = (option: unknown): option is FormFieldOption =>
    isRecord(option) && (typeof option['value'] === 'string' || typeof option['value'] === 'number') && isLocalizedText(option['label']);

function toQueryFields(fields: readonly FormFieldNode[], fieldTypes: readonly FormFieldTypeDefinition[]): QueryField[] {
    return fields.map((field) => ({
        name: field.key,
        label: field.key,
        type: ruleTypeOf(field, fieldTypes),
        options: Array.isArray(field.options) ? field.options.filter(isOption).map((option) => ({ value: option.value, label: String(option.value) })) : undefined,
    }));
}

const compiledCache = new WeakMap<FormSchema, WeakMap<readonly FormFieldTypeDefinition[], CompiledFormSchema>>();

/**
 * Compiles every field's rules against the form's field types. Cached per
 * schema object and `fieldTypes` array, so `validateFormValue` — called on
 * every change by `formSchemaValidator` and Signal Forms `validate()` —
 * compiles a schema once. Schemas are treated as immutable: edit by copying.
 */
export function compileFormSchema(schema: FormSchema, fieldTypes: readonly FormFieldTypeDefinition[] = NO_FIELD_TYPES): CompiledFormSchema {
    let bySchema = compiledCache.get(schema);
    if (!bySchema) {
        bySchema = new WeakMap();
        compiledCache.set(schema, bySchema);
    }
    let compiled = bySchema.get(fieldTypes);
    if (!compiled) {
        compiled = compileUncached(schema, fieldTypes);
        bySchema.set(fieldTypes, compiled);
    }
    return compiled;
}

function compileUncached(schema: FormSchema, fieldTypes: readonly FormFieldTypeDefinition[]): CompiledFormSchema {
    const unique = uniqueFields(formFields(schema));
    const queryFields = toQueryFields(unique, fieldTypes);
    const compile = (group: QueryGroup | undefined): FormRulePredicate | null =>
        group ? compileQuery<FormValueReader>(group, queryFields, { getValue: (read, key) => read(key) }) : null;
    const fields = unique.map((node): CompiledFormField => ({
        node,
        ruleType: ruleTypeOf(node, fieldTypes),
        visibleWhen: compile(node.visibleWhen),
        enabledWhen: compile(node.enabledWhen),
        requiredWhen: compile(node.requiredWhen),
        required: node.validators?.some((spec) => spec.kind === 'required') ?? false,
        dependencies: [...new Set(RULE_PROPERTIES.flatMap((property) => ruleDependencies(node[property])))],
    }));
    return { schema, queryFields, fields, byKey: new Map(fields.map((field) => [field.node.key, field])) };
}

/** A field's rule-driven state for one form value. */
export interface FormFieldState {
    readonly visible: boolean;
    readonly enabled: boolean;
    readonly required: boolean;
}

/**
 * `value[key]`, except that a name `Object.prototype` defines (`constructor`,
 * `toString`) reads as `undefined` unless the record owns it: a missing field
 * is never an inherited function, which no check would call empty.
 */
export function formFieldValue(value: Readonly<Record<string, unknown>>, key: string): unknown {
    return key in Object.prototype && !Object.hasOwn(value, key) ? undefined : value[key];
}

/**
 * The reader every rule evaluates through: a field's value while it is
 * visible, `undefined` while it is hidden. Exported so a renderer building one
 * `computed()` per field uses the very same rule as {@link evaluateFormState}.
 */
export function visibleValueReader(isVisible: (key: string) => boolean, raw: FormValueReader): FormValueReader {
    return (key) => (isVisible(key) ? raw(key) : undefined);
}

/** One field's enabled and required state, its rules read through `read` (see {@link visibleValueReader}). */
export function fieldRuleState(field: CompiledFormField, visible: boolean, read: FormValueReader): FormFieldState {
    return {
        visible,
        enabled: field.enabledWhen ? field.enabledWhen(read) : true,
        required: field.required || (field.requiredWhen?.(read) ?? false),
    };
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
    const read = visibleValueReader(isVisible, (key) => formFieldValue(value, key));
    const states = new Map<string, FormFieldState>();
    for (const field of compiled.fields) {
        states.set(field.node.key, fieldRuleState(field, isVisible(field.node.key), read));
    }
    return states;
}

const issuesCache = new WeakMap<object, WeakMap<readonly FormFieldTypeDefinition[], readonly FormSchemaIssue[]>>();

/**
 * `validateFormSchema`'s issues for `schema`, cached per schema object and
 * field types as compiling is: the functions that compile a stored schema
 * check it first, because compiling assumes the shape that check verifies.
 */
function schemaIssues(schema: FormSchema, fieldTypes: readonly FormFieldTypeDefinition[]): readonly FormSchemaIssue[] {
    if (!isRecord(schema)) return validateFormSchema(schema);
    let byTypes = issuesCache.get(schema);
    if (!byTypes) {
        byTypes = new WeakMap();
        issuesCache.set(schema, byTypes);
    }
    let issues = byTypes.get(fieldTypes);
    if (!issues) {
        issues = validateFormSchema(schema, { fieldTypes });
        byTypes.set(fieldTypes, issues);
    }
    return issues;
}

/**
 * The keys of the fields `value` shows, in document order. A schema with any
 * issue hides nothing: every key of `value`, as the renderer refuses to render
 * it rather than guess.
 */
export function visibleFieldKeys(schema: FormSchema, value: unknown, fieldTypes: readonly FormFieldTypeDefinition[] = NO_FIELD_TYPES): ReadonlySet<string> {
    const record = recordOf(value);
    if (schemaIssues(schema, fieldTypes).length > 0) return new Set(Object.keys(record));
    const states = evaluateFormState(compileFormSchema(schema, fieldTypes), record);
    return new Set([...states].filter(([, state]) => state.visible).map(([key]) => key));
}

/** `value` with only the keys of visible fields — what a form submits unless it keeps hidden values. */
export function pruneHiddenValues(schema: FormSchema, value: unknown, fieldTypes: readonly FormFieldTypeDefinition[] = NO_FIELD_TYPES): FormValue {
    const keep = visibleFieldKeys(schema, value, fieldTypes);
    return Object.fromEntries(Object.entries(recordOf(value)).filter(([key]) => keep.has(key)));
}

/** A posted body that is no object (null, an array, text) holds no answers: it is checked as an empty form, never read as one. */
function recordOf(value: unknown): FormValue {
    return isRecord(value) ? value : {};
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

/** The validator kinds that check against a `value`. */
const VALUE_KINDS: ReadonlySet<string> = new Set<ValueSpec['kind']>(['minLength', 'maxLength', 'minItems', 'maxItems', 'min', 'max', 'pattern']);
type CheckedSpec = Exclude<FormValidatorSpec, { readonly kind: 'required' | 'custom' }>;

/** Empty: nothing, blank text, an empty list, `NaN`, or an unticked box (`required` on a checkbox means "ticked"). */
export function isEmptyFormValue(value: unknown): boolean {
    if (value === null || value === undefined || value === false) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    return typeof value === 'number' && Number.isNaN(value);
}

/** A time with seconds: `HH:mm` and `HH:mm:ss` name the same instant at `:00`, so both sides compare in one form. */
const withSeconds = (text: string): string => (TIME.test(text) && text.length === 5 ? `${text}:00` : text);

/**
 * Numbers compare as numbers; ISO days and times compare as text, which
 * orders them correctly once a time without seconds reads as `:00` (as text,
 * `17:00` sorts before `17:00:00`). Anything else is not comparable (`null`).
 */
function compareBound(value: unknown, bound: number | string): number | null {
    if (typeof value === 'number' && typeof bound === 'number') return value - bound;
    if (typeof value === 'string' && typeof bound === 'string') return compareText(withSeconds(value), withSeconds(bound));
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

/** Anchored to the whole value: `m` is dropped because it lets `^` / `$` match at a line break, `g` / `y` because they make `test` stateful. */
function patternOf(spec: FormValidatorSpec & { readonly kind: 'pattern' }): RegExp {
    let regex = patternCache.get(spec);
    if (!regex) {
        const flags = (spec.flags ?? '').replaceAll(/[gmy]/g, '');
        // Compiled alone first: `a)|(b` balances only inside the wrapper, and would then escape its anchors.
        regex = new RegExp(`^(?:${new RegExp(spec.value, flags).source})$`, flags);
        patternCache.set(spec, regex);
    }
    return regex;
}

/** A length of the value's own kind: characters of text, items of a list; `null` for any other value. */
function sizeOf(value: unknown, kind: 'text' | 'list'): number | null {
    if (kind === 'text') return typeof value === 'string' ? value.length : null;
    return Array.isArray(value) ? value.length : null;
}


function sizeParams(kind: 'text' | 'list', bound: number, actual: number): Params {
    return kind === 'text' ? { requiredLength: bound, actualLength: actual } : { requiredCount: bound, actualCount: actual };
}

/** How a value breaks a bound of `kind`: on its wrong side, below a minimum or above a maximum. */
function breaksBound(kind: BoundKind): (actual: number, limit: number) => boolean {
    return kind.startsWith('min') ? (actual, limit) => actual < limit : (actual, limit) => actual > limit;
}

/**
 * A check passes a value of the wrong type (a number given to `minLength`):
 * `validateFieldValue` reports that as `invalidValue` before any check runs.
 */
function boundFailure(value: unknown, kind: BoundKind, bound: number | string): Params | null {
    const breaks = breaksBound(kind);
    if (kind === 'min' || kind === 'max') {
        const order = compareBound(value, bound);
        return order !== null && breaks(order, 0) ? { [kind]: bound } : null;
    }
    const size = kind.endsWith('Length') ? 'text' : 'list';
    const actual = sizeOf(value, size);
    return actual !== null && breaks(actual, Number(bound)) ? sizeParams(size, Number(bound), actual) : null;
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
    readonly form: () => FormValue;
    readonly options: FormValidateOptions;
}

function makeError(code: string, params: Params, schemaMessage: LocalizedText | undefined, fallback: string, options: FormValidateOptions): FormFieldError {
    const template = schemaMessage === undefined ? fallback : resolveLocalizedText(schemaMessage, options.locale);
    return { code, message: interpolate(template, params), params };
}

function builtInMessage(code: BuiltInErrorCode, options: FormValidateOptions): string {
    return options.messages?.[code] ?? DEFAULT_MESSAGES[code];
}

/** The text and number entries of a custom validator's `params`: what its schema `message` can interpolate. */
function scalarParams(params: Readonly<Record<string, unknown>> | undefined): Params {
    return Object.fromEntries(Object.entries(params ?? {}).filter((entry): entry is [string, string | number] => typeof entry[1] === 'string' || typeof entry[1] === 'number'));
}

/** The function `validators` holds for `name`: an own entry that is a function, so a key left `undefined` counts as not supplied. */
function suppliedValidator(validators: Readonly<Record<string, FormCustomValidator>> | undefined, name: string): FormCustomValidator | undefined {
    const validate: unknown = validators !== undefined && Object.hasOwn(validators, name) ? validators[name] : undefined;
    return typeof validate === 'function' ? (validate as FormCustomValidator) : undefined;
}

function runValidator(value: unknown, spec: FormValidatorSpec, context: FieldCheckContext): FormFieldError | null {
    const { options } = context;
    if (spec.kind === 'required') return null;
    if (spec.kind === 'custom') {
        // A check that cannot run never reads as a pass: a renamed or missing validator fails its field. Its schema
        // message describes the check, not the missing function, so the diagnostic is what the field shows.
        const validate = suppliedValidator(options.validators, spec.name);
        if (validate === undefined) {
            const template = options.messages?.['missingValidator'] ?? 'No validator named "{name}" was supplied';
            return makeError(spec.name, scalarParams(spec.params), undefined, template.replaceAll('{name}', spec.name), options);
        }
        const failure = validate(value, { field: context.field, value: context.form(), params: spec.params ?? {} });
        return failure === null ? null : makeError(spec.name, scalarParams(spec.params), spec.message, failure, options);
    }
    const params = checkFailure(value, spec);
    return params ? makeError(spec.kind, params, spec.message, builtInMessage(spec.kind, options), options) : null;
}

/** What one field is validated against. */
export interface FormFieldValidationInput {
    /** The field's own value. */
    readonly value: unknown;
    /**
     * The whole form value, read only when a custom validator runs — so a
     * renderer's per-field `computed()` tracks the whole form only for fields
     * that have a cross-field check.
     */
    readonly form: () => FormValue;
}

/** A value `field`'s control could not have given, empty ones too (`[]` for a date, `'  '` for a number): only "no value" (null, a missing key) suits every field. */
const unsuitable = (field: FormFieldNode, value: unknown): boolean => value !== null && value !== undefined && !suitsFormField(field, value);

/** `ui-rating` holds `0` until the user picks, so for a rating `0` is "not rated". */
function isEmptyFor(field: FormFieldNode, value: unknown): boolean {
    return isEmptyFormValue(value) || (field.type === 'rating' && value === 0);
}

/**
 * One field's errors. An empty value fails `required` and passes every other
 * built-in check, as Angular's built-in validators do, so an optional field
 * may be left blank. Custom validators run on empty values too, as Angular
 * runs every validator — "fill in A or B" must be able to fail on a blank A.
 * A hidden or disabled field has none.
 */
export function validateFieldValue(field: CompiledFormField, state: FormFieldState, input: FormFieldValidationInput, options: FormValidateOptions = {}): FormFieldError[] {
    if (!state.visible || !state.enabled) return [];
    const { value } = input;
    const specs = field.node.validators ?? [];
    const empty = isEmptyFor(field.node, value);
    const errors: FormFieldError[] = [];
    if (empty && state.required) {
        const declared = specs.find((spec) => spec.kind === 'required');
        errors.push(makeError('required', {}, declared?.message, builtInMessage('required', options), options));
    }
    // A value its control could not have produced (a server judging a posted record) fails before any check: those pass a value of the wrong kind.
    if (unsuitable(field.node, value)) {
        const template = options.messages?.['invalidValue'] ?? 'This value does not suit the field';
        return [makeError('invalidValue', {}, undefined, template, options)];
    }
    const context: FieldCheckContext = { field: field.node, form: input.form, options };
    for (const spec of empty ? specs.filter((candidate) => candidate.kind === 'custom') : specs) {
        const error = runValidator(value, spec, context);
        if (error) errors.push(error);
    }
    return errors;
}

/**
 * Every failing visible, enabled field of `value`. Hidden and disabled fields
 * are skipped, as Angular skips disabled controls. A valid value gives `{}`.
 * The value is judged as given: a missing key is empty, never its default, so
 * a server checking a stored record sees exactly what was stored. A bridge to
 * a parent form that holds no defaults adds them first
 * (`withFormDefaults`).
 *
 * A broken schema (any `validateFormSchema` issue), which the renderer shows
 * as its dev panel, is never valid: its one error is under
 * {@link FORM_SCHEMA_ISSUES_KEY}, code `formSchemaIssues`, and no field is
 * judged.
 */
export function validateFormValue(schema: FormSchema, posted: unknown, options: FormValidateOptions = {}): FormErrors {
    const issues = schemaIssues(schema, options.fieldTypes ?? NO_FIELD_TYPES);
    if (issues.length > 0) {
        const template = options.messages?.['formSchemaIssues'] ?? 'This form cannot be checked: its schema has {count} problem(s)';
        return { [FORM_SCHEMA_ISSUES_KEY]: [makeError('formSchemaIssues', { count: issues.length }, undefined, template, options)] };
    }
    const value = recordOf(posted);
    const compiled = compileFormSchema(schema, options.fieldTypes);
    const states = evaluateFormState(compiled, value);
    const errors: FormErrors = {};
    let visibleOnly: FormValue | undefined;
    const form = (): FormValue => {
        visibleOnly ??= Object.fromEntries(Object.entries(value).filter(([key]) => states.get(key)?.visible !== false));
        return visibleOnly;
    };
    for (const field of compiled.fields) {
        const list = validateFieldValue(field, states.get(field.node.key) as FormFieldState, { value: formFieldValue(value, field.node.key), form }, options);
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

const LAYOUT_SIZES: ReadonlySet<unknown> = new Set([1, 2, 3, 4]);
const STATIC_KINDS: ReadonlySet<unknown> = new Set(['heading', 'text', 'divider']);
const VALIDATOR_KINDS: ReadonlySet<string> = new Set(['required', 'email', 'url', 'minLength', 'maxLength', 'minItems', 'maxItems', 'min', 'max', 'pattern', 'custom']);
const BOUND_PAIRS: readonly (readonly [FormValidatorKind, FormValidatorKind])[] = [['min', 'max'], ['minLength', 'maxLength'], ['minItems', 'maxItems']];

/** One node of {@link walkNodes}. */
function walkNode(node: unknown, path: string, report: IssueSink, out: Located<FormFieldNode>[], depth: number): void {
    if (!isRecord(node)) {
        report(path, 'invalidShape', `${path} must be a node object, not ${JSON.stringify(node)}.`);
        return;
    }
    const typed = node as unknown as FormNode;
    if (typed.kind === 'field') {
        out.push({ node: typed, path });
    } else if (typed.kind === 'section') {
        checkTexts(node, path, ['title', 'description'], report);
        if (typed.columns !== undefined && !LAYOUT_SIZES.has(typed.columns)) {
            report(`${path}.columns`, 'invalidLayout', `Section columns must be 1, 2, 3 or 4, not ${String(typed.columns)}.`);
        }
        walkNodes(typed.nodes, `${path}.nodes`, report, out, depth + 1);
    } else if (STATIC_KINDS.has(typed.kind)) {
        checkTexts(node, path, ['text'], report);
    } else {
        report(`${path}.kind`, 'unknownNodeKind', `Unknown node kind "${String(typed.kind)}" — use field, section, heading, text or divider.`);
    }
}

function walkStep(step: unknown, path: string, report: IssueSink, out: Located<FormFieldNode>[]): void {
    if (!isRecord(step)) {
        report(path, 'invalidShape', `${path} must be a step object with title and nodes.`);
        return;
    }
    checkTexts(step, path, ['title', 'description'], report, 'title');
    walkNodes(step['nodes'], `${path}.nodes`, report, out, 1);
}

/** Walks nodes with their paths, reporting structural mistakes, and collects the fields found; `depth` counts the section levels. */
function walkNodes(nodes: unknown, prefix: string, report: IssueSink, out: Located<FormFieldNode>[], depth: number): void {
    if (!Array.isArray(nodes)) {
        report(prefix, 'invalidShape', `${prefix} must be an array of nodes.`);
        return;
    }
    if (depth > MAX_SECTION_DEPTH) {
        report(prefix, 'invalidShape', `Sections nest at most ${MAX_SECTION_DEPTH} levels deep.`);
        return;
    }
    nodes.forEach((node, index) => walkNode(node, `${prefix}[${index}]`, report, out, depth));
}

/** The fields of `schema` with paths, plus every structural issue. */
function locateFields(schema: FormSchema, report: IssueSink): Located<FormFieldNode>[] {
    const out: Located<FormFieldNode>[] = [];
    const steps: unknown = schema.steps;
    if (steps === undefined) {
        walkNodes(schema.nodes, 'nodes', report, out, 1);
    } else if (Array.isArray(steps)) {
        steps.forEach((step: unknown, index) => walkStep(step, `steps[${index}]`, report, out));
    } else {
        report('steps', 'invalidShape', 'steps must be an array of { title, nodes }.');
    }
    return out;
}

/**
 * A query `lib/query.ts` can compile, by its own shape check (group types,
 * combinators, `not`, depth): a rule that check refuses would throw when the
 * form compiles, so it is reported instead.
 */
const isWellFormedGroup = (group: unknown): group is QueryGroup => queryShapeProblem(group as QueryGroup) === null;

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
    const readable = (group: unknown): string[] => (isWellFormedGroup(group) ? ruleDependencies(group) : []);
    const deps = new Map<string, string[]>();
    for (const { node } of fields) {
        if (!deps.has(node.key)) deps.set(node.key, readable(node.visibleWhen).filter((key) => key !== node.key));
    }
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
    readonly cycles: ReadonlySet<string>;
    readonly queryFields: readonly QueryField[];
    readonly options: FormSchemaCheckOptions;
    readonly report: IssueSink;
}

/**
 * One rule of a field: its shape, then every condition through
 * `validateQuery` (unknown fields, operators the field's type does not
 * support, missing or unreadable values — the query builder's own checks),
 * then loops.
 */
function checkRule(node: FormFieldNode, property: (typeof RULE_PROPERTIES)[number], path: string, env: FieldCheckEnv): void {
    const group: unknown = node[property];
    if (group === undefined) return;
    const at = `${path}.${property}`;
    if (!isWellFormedGroup(group)) {
        env.report(at, 'invalidRule', `${property} must be a query group: { type: 'group', combinator, rules: [...] }.`);
        return;
    }
    for (const issue of validateQuery(group, env.queryFields)) {
        const code = issue.code === 'unknownField' ? 'unknownRuleField' : 'invalidRule';
        env.report(at, code, `${property}: ${issue.message}.`);
    }
    if (ruleDependencies(group).includes(node.key) || (property === 'visibleWhen' && env.cycles.has(node.key))) {
        env.report(at, 'ruleCycle', `${property} of "${node.key}" depends on itself — a rule must read other fields only, without a loop.`);
    }
}

/** Why a validator's `value` cannot work for this field's value shape, or `null`. */
function boundProblem(spec: ValueSpec, shape: ValueShape | null): string | null {
    const value: unknown = spec.value;
    if (spec.kind === 'pattern') return typeof value === 'string' ? null : 'a pattern is a string';
    if (spec.kind !== 'min' && spec.kind !== 'max') return Number.isInteger(value) && Number(value) >= 0 ? null : `${spec.kind} is a whole number of 0 or more`;
    // Any other shape was already reported as validatorNotApplicable; null is a custom type.
    const ordered = shape === 'number' || shape === 'date' || shape === 'time' ? shape : 'custom';
    return MIN_MAX_PROBLEMS[ordered](value);
}

const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);

const isLocalizedText = (value: unknown): boolean =>
    typeof value === 'string' || (isRecord(value) && Object.values(value).every((text) => typeof text === 'string'));

/** Each of `properties` that is set must be `LocalizedText`; `required` must be set. */
function checkTexts(owner: Record<string, unknown>, path: string, properties: readonly string[], report: IssueSink, required?: string): void {
    for (const property of properties) {
        const text = owner[property];
        if ((property === required || text !== undefined) && !isLocalizedText(text)) {
            const at = path === '' ? property : `${path}.${property}`;
            report(at, 'invalidShape', `${property} is a string or a { [locale]: string } map.`);
        }
    }
}

/** The parts of a field the renderer reads as objects; a wrong shape is reported, never read. */
function checkFieldShape({ node, path }: Located<FormFieldNode>, report: IssueSink): void {
    checkTexts(node as unknown as Record<string, unknown>, path, ['label', 'description', 'placeholder'], report, 'label');
    const options: unknown = node.options;
    if (Array.isArray(options) && options.every(isOption)) {
        // The controls tell options apart by their text (a radio's value attribute): 1 and "1" are one option to them.
        const first = new Map<string, number>();
        const repeated = options.findIndex((option, index) => {
            const key = String(option.value);
            if (first.has(key)) return true;
            first.set(key, index);
            return false;
        });
        if (repeated >= 0) {
            const key = String(options[repeated].value);
            report(`${path}.options[${repeated}].value`, 'invalidShape', `Option value ${JSON.stringify(key)} is already used by options[${first.get(key)}] — give every option its own value.`);
        }
    } else if (options !== undefined) {
        report(`${path}.options`, 'invalidShape', 'options is an array of { value: string | number, label }.');
    }
    const props: unknown = node.props;
    if (props !== undefined && !isRecord(props)) report(`${path}.props`, 'invalidShape', 'props is an object of control inputs.');
}

/** What a `min` / `max` value must be, per value shape; a custom type takes a number or a string. */
const MIN_MAX_PROBLEMS: Readonly<Record<'number' | 'date' | 'time' | 'custom', (value: unknown) => string | null>> = {
    number: (value) => (isNumber(value) ? null : 'a number field takes a number bound'),
    date: (value) => (isIsoDay(value) ? null : 'a date field takes a YYYY-MM-DD bound'),
    time: (value) => (typeof value === 'string' && TIME.test(value) ? null : 'a time field takes an HH:mm or HH:mm:ss bound'),
    custom: (value) => (isNumber(value) || typeof value === 'string' ? null : 'a bound is a number or a string'),
};

/** The value shapes a validator kind can check; `required` and `custom` suit every field. */
const APPLIES_TO: Readonly<Partial<Record<FormValidatorKind, readonly ValueShape[]>>> = {
    minLength: ['string'], maxLength: ['string'], email: ['string'], url: ['string'], pattern: ['string'],
    minItems: ['list'], maxItems: ['list'], min: ['number', 'date', 'time'], max: ['number', 'date', 'time'],
};

/**
 * Whether a validator kind can check `field`'s value — the list a designer
 * offers for a field. `required` and `custom` suit every field; any kind
 * suits a custom type, whose value shape this module cannot know.
 */
export function validatorAppliesTo(kind: FormValidatorKind, field: FormFieldNode): boolean {
    const shape = shapeOf(field);
    const shapes = APPLIES_TO[kind];
    return shape === null || !shapes || shapes.includes(shape);
}

function checkBound(typed: FormValidatorSpec, path: string, shape: ValueShape | null, env: FieldCheckEnv): void {
    if ('value' in typed) {
        const problem = boundProblem(typed, shape);
        if (problem) env.report(`${path}.value`, 'invalidBound', `${JSON.stringify(typed.value)} cannot be used here: ${problem}.`);
    } else {
        // A stored check with no limit would never fail (a length against NaN) or always fail (the pattern "undefined").
        env.report(`${path}.value`, 'invalidBound', `${typed.kind} needs a value: the limit or pattern it checks against.`);
    }
}

function checkValidatorSpec(spec: unknown, path: string, shape: ValueShape | null, env: FieldCheckEnv): void {
    if (!isRecord(spec) || !VALIDATOR_KINDS.has(String(spec['kind']))) {
        env.report(`${path}.kind`, 'unknownValidator', `Unknown validator kind "${String(isRecord(spec) ? spec['kind'] : spec)}".`);
        return;
    }
    const typed = spec as unknown as FormValidatorSpec;
    const shapes = APPLIES_TO[typed.kind];
    if (shape !== null && shapes && !shapes.includes(shape)) {
        env.report(`${path}.kind`, 'validatorNotApplicable', `${typed.kind} cannot check this field's value, so it would never fail — it applies to ${shapes.join(' / ')} values.`);
        return;
    }
    if (typed.message !== undefined && !isLocalizedText(typed.message)) {
        env.report(`${path}.message`, 'invalidShape', 'message is a string or a { [locale]: string } map.');
    }
    // A kind that takes no value (required, email, url) ignores a stray one.
    if (VALUE_KINDS.has(typed.kind)) checkBound(typed, path, shape, env);
    checkValidatorTarget(typed, path, env);
}

/** What a pattern or a custom validator names: a regular expression that compiles, a function that was supplied. */
function checkValidatorTarget(typed: FormValidatorSpec, path: string, env: FieldCheckEnv): void {
    if (typed.kind === 'pattern' && typeof typed.value === 'string') {
        try {
            patternOf(typed);
        } catch {
            // The renderer would throw on this pattern; report it instead.
            env.report(`${path}.value`, 'invalidPattern', `Pattern "${typed.value}" with flags "${typed.flags ?? ''}" is not a valid regular expression.`);
        }
    } else if (typed.kind === 'custom' && (typeof typed.name !== 'string' || typed.name === '')) {
        env.report(`${path}.name`, 'invalidShape', 'A custom validator names the function it runs: name is a non-empty string.');
    } else if (typed.kind === 'custom' && env.options.validators && suppliedValidator(env.options.validators, typed.name) === undefined) {
        env.report(`${path}.name`, 'unknownValidator', `No validator named "${typed.name}" was supplied — pass it in validators.`);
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
    if (custom && isBuiltInFieldType(node.type)) {
        env.report(`${path}.type`, 'shadowedType', `"${node.type}" is a built-in type: register the custom component under a name of its own.`);
    }
    const shape = shapeOf(node);
    if (shape !== null && node.defaultValue !== undefined && !matchesShape(node.defaultValue, shape, node)) {
        env.report(`${path}.defaultValue`, 'invalidDefault', `defaultValue ${JSON.stringify(node.defaultValue)} does not suit a "${node.type}" field.`);
    }
}

function checkValidators({ node, path }: Located<FormFieldNode>, env: FieldCheckEnv): void {
    const specs: unknown = node.validators;
    if (specs === undefined) return;
    if (!Array.isArray(specs)) {
        env.report(`${path}.validators`, 'invalidShape', 'validators must be an array.');
        return;
    }
    specs.forEach((spec, index) => checkValidatorSpec(spec, `${path}.validators[${index}]`, shapeOf(node), env));
    checkBounds(specs.filter(isRecord) as unknown as FormValidatorSpec[], path, env.report);
}

function checkField(located: Located<FormFieldNode>, firstPath: ReadonlyMap<string, string>, env: FieldCheckEnv): void {
    const { node, path } = located;
    checkFieldShape(located, env.report);
    checkValidators(located, env);
    checkType(located, env);
    if (typeof node.key !== 'string' || node.key === '') {
        env.report(`${path}.key`, 'missingKey', 'Every field needs a non-empty key — it names the field in the form value.');
    } else if (node.key === '__proto__') {
        env.report(`${path}.key`, 'reservedKey', 'Key "__proto__" cannot name a field: writing it into an object replaces the prototype instead of storing a value — rename the field.');
    } else if (firstPath.get(node.key) !== path) {
        env.report(`${path}.key`, 'duplicateKey', `Key "${node.key}" is already used by ${firstPath.get(node.key)} — give every field a unique key.`);
    }
    if (node.span !== undefined && !LAYOUT_SIZES.has(node.span)) {
        env.report(`${path}.span`, 'invalidLayout', `span must be 1, 2, 3 or 4, not ${String(node.span)}.`);
    }
    for (const property of RULE_PROPERTIES) checkRule(node, property, path, env);
}

/**
 * Mistakes in `schema` that would make it render wrongly or not at all, each
 * with a path (`steps[1].nodes[3].key`) and an English fix. Never throws: a
 * schema loaded from storage may be any JSON. Checks the version, `nodes` xor
 * `steps`, the shape of every object, node kinds, layout sizes, keys (missing,
 * duplicate), types and their defaults, validators (unknown kinds, bounds that
 * do not suit the field, `min` above `max`, bad patterns, unknown custom names
 * when `validators` is given) and rules (`validateQuery`'s checks, a field
 * depending on itself, visibility loops). An empty list means valid.
 */
export function validateFormSchema(schema: unknown, options: FormSchemaCheckOptions = {}): FormSchemaIssue[] {
    const issues: FormSchemaIssue[] = [];
    const report: IssueSink = (path, code, message) => issues.push({ path, code, message });
    if (!isRecord(schema)) {
        report('', 'invalidShape', 'A form schema is an object: { version: 1, nodes: [...] }.');
        return issues;
    }
    return checkSchema(schema as unknown as FormSchema, options, issues, report);
}

/** {@link validateFormSchema} once `schema` is known to be an object; every nested part is still checked before use. */
function checkSchema(schema: FormSchema, options: FormSchemaCheckOptions, issues: FormSchemaIssue[], report: IssueSink): FormSchemaIssue[] {
    if (schema.version !== FORM_SCHEMA_VERSION) {
        report('version', 'unsupportedVersion', `Schema version ${String(schema.version)} is not supported — this renderer reads version ${FORM_SCHEMA_VERSION}.`);
        return issues;
    }
    if ((schema.nodes === undefined) === (schema.steps === undefined)) {
        report('', 'nodesOrSteps', 'A schema has exactly one of nodes (one page) and steps (a wizard).');
        return issues;
    }
    checkTexts(schema as unknown as Record<string, unknown>, '', ['title', 'description'], report);
    const fields = locateFields(schema, report);
    const firstPath = new Map<string, string>();
    for (const { node, path } of fields) {
        if (!firstPath.has(node.key)) firstPath.set(node.key, path);
    }
    const queryFields = toQueryFields(uniqueFields(fields.map((located) => located.node)), options.fieldTypes ?? NO_FIELD_TYPES);
    const env: FieldCheckEnv = { cycles: visibilityCycles(fields), queryFields, options, report };
    for (const located of fields) checkField(located, firstPath, env);
    return sortByDocumentOrder(issues);
}

/** Structural issues are found while walking, field issues after; report both in document order. */
function sortByDocumentOrder(issues: FormSchemaIssue[]): FormSchemaIssue[] {
    const key = (path: string): string => path.replaceAll(/\d+/g, (digits) => digits.padStart(6, '0'));
    return [...issues].sort((a, b) => compareText(key(a.path), key(b.path)));
}
