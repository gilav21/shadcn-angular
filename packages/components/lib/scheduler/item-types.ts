/**
 * Item types: a shift, a class, an exam, a meeting… each with its own form,
 * defaults, colour and creation rules. The adapter's `type` accessor picks
 * the type of each item.
 */
import { newItemId } from './adapter';
import type { SchedulerAdapter, SchedulerDraft, SchedulerNewItem } from './adapter';
import { devWarn } from './dev';

/** Values of an item type's form, keyed by field key. */
export type SchedulerFormValue = Readonly<Record<string, unknown>>;

/** One kind of item and how the scheduler creates, edits and shows it. */
export interface SchedulerItemType<T> {
    id: string;
    label: string;
    /** A CSS colour, e.g. `var(--chart-2)`. */
    color?: string;
    icon?: string;
    /**
     * The editor's form: a `FormSchema` from the form renderer, one page or
     * steps. Typed `unknown` so the scheduler library carries no form-schema
     * import yet; the editing spec's task 1 narrows it.
     */
    form?: unknown;
    /** Property values for a new item of this type, given its draft. */
    defaults?: (draft: SchedulerDraft<T>) => Partial<T>;
    /** Length of a new item, in minutes. Default 60. */
    defaultDuration?: number;
    /** Whether users may create items of this type. Default true. */
    creatable?: boolean;
    /** Whether users may edit items of this type. Default true. */
    editable?: boolean | ((item: T) => boolean);
    /** Ids of rules that apply only to items of the types that list them. */
    rules?: readonly string[];
    /** Form values for an item; by default each field reads the property of its key. */
    toFormValue?: (item: T) => Record<string, unknown>;
    /** Property values from form values; by default each field writes the property of its key. */
    fromFormValue?: (values: SchedulerFormValue, item?: T) => Partial<T>;
}

const MINUTE = 60_000;
/** Minutes a timed item lasts when nothing gives it a length: a new item of no type, or one dragged out of the all-day row. */
export const DEFAULT_DURATION = 60;

/**
 * The type of `item`: the one whose id the adapter's `type` accessor reads.
 * An item with no type, or with an id none of `types` has, gets the first
 * type (the latter with a dev-mode warning). No types: `undefined`.
 *
 * @example resolveItemType(appt, apptAdapter, [firstVisit, followUp])?.id // 'follow-up'
 */
export function resolveItemType<T>(item: T, adapter: SchedulerAdapter<T>, types: readonly SchedulerItemType<T>[]): SchedulerItemType<T> | undefined {
    if (types.length === 0) return undefined;
    const first = types[0];
    const id = adapter.type(item);
    if (id === undefined) return first;
    const found = types.find(type => type.id === id);
    if (found) return found;
    devWarn(`Item "${adapter.id(item)}" has the unknown type "${id}"; it is shown as "${first.id}"`);
    return first;
}

/** How deep a form nests: deeper is no designer's form, and the walk would overflow the stack. */
const MAX_FORM_DEPTH = 64;

function collectKeys(node: unknown, keys: string[], depth: number): void {
    if (typeof node !== 'object' || node === null || depth > MAX_FORM_DEPTH) return;
    const record = node as Record<string, unknown>;
    if (record['kind'] === 'field' && typeof record['key'] === 'string') keys.push(record['key']);
    // A stepped form keeps its fields under `steps[].nodes`: a walk that skips steps finds no keys and lets every value through.
    for (const children of [record['steps'], record['nodes'], record['children']]) {
        if (Array.isArray(children)) for (const child of children) collectKeys(child, keys, depth + 1);
    }
}

/**
 * The field keys of a form schema, in document order, from its `steps`,
 * `nodes` and nested `children` (sections, columns).
 *
 * @example formFieldKeys({ version: 1, nodes: [{ kind: 'field', key: 'role' }] }) // ['role']
 */
export function formFieldKeys(form: unknown): string[] {
    const keys: string[] = [];
    collectKeys(form, keys, 1);
    return keys;
}

/**
 * The form values to edit `item` with: the type's `toFormValue`, or else each
 * form field reads the property of its key.
 */
export function itemFormValue<T>(item: T, type: SchedulerItemType<T> | undefined): Record<string, unknown> {
    if (type?.toFormValue) return type.toFormValue(item);
    const record = item as Record<string, unknown>;
    return Object.fromEntries(formFieldKeys(type?.form).map(key => [key, propertyOf(record, key)]));
}

/** `record[key]`, but a name `Object.prototype` defines (`constructor`) only when the item owns it: a class item's own getters still read. */
const propertyOf = (record: Record<string, unknown>, key: string): unknown =>
    key in Object.prototype && !Object.hasOwn(record, key) ? undefined : record[key];

/**
 * Property values from form values: the type's `fromFormValue`, or the values
 * of the form's own fields. Only a type with no form at all takes every value;
 * a form with no fields (headings only) writes none.
 */
function fromForm<T>(values: SchedulerFormValue, type: SchedulerItemType<T> | undefined, item?: T): Partial<T> {
    if (type?.fromFormValue) return type.fromFormValue(values, item);
    // A form stored as JSON says "none" with null: that is no form, not a form with no fields.
    if (type?.form === undefined || type.form === null) return { ...values } as Partial<T>;
    const keys = formFieldKeys(type.form);
    return Object.fromEntries(keys.filter(key => Object.hasOwn(values, key)).map(key => [key, values[key]])) as Partial<T>;
}

/**
 * Writes edited form values back into a copy of `item` through the adapter
 * (properties by default, or `patch()`). Keys that are not fields of the
 * type's form are ignored.
 *
 * @example applyFormValue(shift, { workerId: 'w09', breakMin: 15 }, shiftType, shiftAdapter)
 */
export function applyFormValue<T>(item: T, values: SchedulerFormValue, type: SchedulerItemType<T> | undefined, adapter: SchedulerAdapter<T>, zone?: string): T {
    return adapter.write(item, { values: fromForm(values, type, item) }, zone);
}

/** A new item as the editor collects it: form values instead of property values. */
export type SchedulerNewItemInput<T> = Omit<SchedulerNewItem<T>, 'values'> & { values?: SchedulerFormValue };

/**
 * Builds a new item of `type`: the type's default duration when no end is
 * given, its `defaults(draft)` under the user's form values, then the
 * adapter's `create` (or property writes).
 *
 * @example createItem(shiftAdapter, shiftType, { start, dimensions: { worker: ['w02'] }, values: { role: 'nurse' } }, 'Europe/Berlin')
 */
export function createItem<T>(adapter: SchedulerAdapter<T>, type: SchedulerItemType<T> | undefined, input: SchedulerNewItemInput<T>, zone?: string): T {
    // An all-day item without an end gets the adapter's whole day: a type's length is for timed items.
    const length = input.allDay ? undefined : type?.defaultDuration ?? DEFAULT_DURATION;
    const end = input.end ?? (length === undefined ? undefined : input.start + length * MINUTE);
    const values = fromForm(input.values ?? {}, type);
    const newItem: SchedulerNewItem<T> = { ...input, id: input.id ?? newItemId(), end, type: input.type ?? type?.id, values };
    const defaults = withoutGivenDimensions(type?.defaults?.(adapter.draft(newItem, zone)) ?? {}, adapter, input.dimensions);
    return adapter.create({ ...newItem, values: { ...defaults, ...values } }, zone);
}

/** A type's defaults never replace the keys the item was created on (the row it was dropped in). */
function withoutGivenDimensions<T>(defaults: SchedulerFormValue, adapter: SchedulerAdapter<T>, dimensions: SchedulerNewItem<T>['dimensions']): SchedulerFormValue {
    const given = new Set<unknown>(Object.keys(dimensions ?? {}).map(name => adapter.config.dimensions?.[name]));
    return Object.fromEntries(Object.entries(defaults).filter(([key]) => !given.has(key)));
}

/**
 * Whether users may create items of `type` (default true; no type: true).
 *
 * @example isCreatable(examType) // false when examType.creatable is false
 */
export function isCreatable<T>(type: SchedulerItemType<T> | undefined): boolean {
    return type?.creatable ?? true;
}

/**
 * Whether users may edit `item`: the adapter's `editable` and the type's
 * `editable` (a flag or a function of the item) must both allow it.
 *
 * @example isEditable(shift, shiftAdapter, shiftType)
 */
export function isEditable<T>(item: T, adapter: SchedulerAdapter<T>, type: SchedulerItemType<T> | undefined): boolean {
    if (!adapter.editable(item)) return false;
    const rule = type?.editable ?? true;
    return typeof rule === 'function' ? rule(item) : rule;
}
