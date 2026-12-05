/**
 * How cell flash tells a changed cell from a re-fetched one.
 *
 * A cell is unchanged only if it holds the same primitive (a Date or a wrapper counts by its primitive
 * `valueOf`), or a plain object, array, Set or Map of equal content; any other object is equal only to
 * itself.
 */

/** A snapshot of an object's content: a string no later mutation of the object can reach. */
class CellContent {
    constructor(readonly key: string) {}
}

const identities = new WeakMap<object, number>();
let lastIdentity = 0;

/** What a cell holds, to be kept and compared with {@link isSameCellContent}. */
export function toCellContent(value: unknown): unknown {
    const held = unwrap(value);
    if (!isReference(held)) return held;
    try {
        return new CellContent(referenceKey(held, new Set()));
    } catch {
        // A cycle, or content that cannot be read: only another reference can be told apart.
        return new CellContent(identityKey(held));
    }
}

export function isSameCellContent(before: unknown, after: unknown): boolean {
    if (before instanceof CellContent) return after instanceof CellContent && before.key === after.key;
    return before === after || Object.is(before, after);
}

/** The number a snapshot holds, or `NaN`: `null`, a blank and a boolean are no numbers. */
export function toCellNumber(value: unknown): number {
    const numeric = typeof value === 'number' || typeof value === 'bigint'
        || (typeof value === 'string' && value.trim() !== '');
    return numeric ? Number(value) : Number.NaN;
}

function isReference(value: unknown): value is object {
    return value !== null && (typeof value === 'object' || typeof value === 'function');
}

/** A Date or a wrapper object as the primitive its `valueOf` gives; anything else as it is. */
function unwrap(value: unknown): unknown {
    if (!isReference(value)) return value;
    try {
        const primitive: unknown = value.valueOf();
        return isReference(primitive) ? value : primitive;
    } catch {
        // Temporal objects refuse to become a primitive, and a prototype-less object has no `valueOf`.
        return value;
    }
}

function contentKey(item: unknown, ancestors: Set<object>): string {
    const value = unwrap(item);
    if (isReference(value)) return referenceKey(value, ancestors);
    // Quoted, so that a string cannot pose as a number, `null` or a container.
    if (typeof value === 'string') return JSON.stringify(value);
    return typeof value === 'bigint' ? `${value}n` : String(value);
}

function referenceKey(value: object, ancestors: Set<object>): string {
    if (ancestors.has(value)) throw new RangeError('cyclic cell value');
    ancestors.add(value);
    const key = containerKey(value, (item) => contentKey(item, ancestors)) ?? identityKey(value);
    ancestors.delete(value);
    return key;
}

/** `null` for an object whose content cannot be seen from outside: a class instance, a function. */
function containerKey(value: object, keyOf: (item: unknown) => string): string | null {
    if (Array.isArray(value)) return `[${Array.from(value, keyOf).join()}]`;
    if (value instanceof Set) return `Set(${unordered(Array.from(value, keyOf))})`;
    if (value instanceof Map) {
        const entries = Array.from(value, ([key, item]: [unknown, unknown]) => `${keyOf(key)}:${keyOf(item)}`);
        return `Map(${unordered(entries)})`;
    }
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== null && Object.getPrototypeOf(prototype) !== null) return null;
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record).map((key) => `${JSON.stringify(key)}:${keyOf(record[key])}`);
    return `{${unordered(entries)}}`;
}

/** The parts in one order whatever order they came in. By code unit: a locale calls some distinct strings equal. */
function unordered(parts: string[]): string {
    parts.sort((a, b) => Number(a > b) - Number(a < b));
    return parts.join();
}

function identityKey(value: object): string {
    let identity = identities.get(value);
    if (identity === undefined) {
        identity = ++lastIdentity;
        identities.set(value, identity);
    }
    return `#${identity}`;
}
