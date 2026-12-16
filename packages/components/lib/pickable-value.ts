import {
    DestroyRef,
    inject,
    linkedSignal,
    untracked,
    type ModelSignal,
    type OutputEmitterRef,
    type Signal,
} from '@angular/core';

/** A control's `value`: it reads, writes and subscribes as a `model()` does. */
export type PickableValue<T> = ModelSignal<T> & {
    /**
     * A user's pick, announced even when it is the value already held but not the one on screen.
     *
     * @param shown What the control showed before the pick.
     */
    pick(picked: T, shown: unknown): void;
};

/**
 * The `value` of a control that keeps silent on form writes: what `[value]` binds, until the user picks
 * or code writes something else; `valueChange` is its output.
 *
 * `model()` emits only when its value changes, and such a control can be showing something else than it
 * holds: the form reset it, and the value still is the very one the user now picks. That pick changes
 * nothing and must still be heard, so input and output are declared apart and joined here.
 *
 * Call it where `model()` could be called: a field initializer.
 */
export function pickableValue<T>(bound: Signal<T>, valueChange: OutputEmitterRef<T>): PickableValue<T> {
    const value = linkedSignal(() => bound());
    const write = value.set.bind(value);
    const set = (next: T): void => {
        if (Object.is(untracked(value), next)) return;
        write(next);
        valueChange.emit(next);
    };
    // A `ModelSignal` differs from this only in brands that exist in its type alone.
    return Object.assign(value, {
        set,
        update: (change: (current: T) => T): void => set(change(untracked(value))),
        subscribe: valueChange.subscribe.bind(valueChange),
        // What `outputToObservable` completes on; a model carries it, a linked signal does not.
        destroyRef: inject(DestroyRef),
        pick: (picked: T, shown: unknown): void => {
            if (!Object.is(untracked(value), picked)) set(picked);
            else if (!Object.is(shown, picked)) valueChange.emit(picked);
        },
    }) as unknown as PickableValue<T>;
}
