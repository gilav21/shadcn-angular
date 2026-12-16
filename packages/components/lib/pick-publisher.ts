import { OutputEmitterRef, untracked, type ModelSignal } from '@angular/core';

/**
 * Publishes a user's pick through the `value` model of a control that keeps silent on form writes.
 *
 * `model()` emits only when its value changes, and such a control can be showing something else than
 * its model holds: the form reset it, and the model still holds the very value the user now picks. That
 * pick changes nothing and must still be heard, so whoever subscribes to the model hears it too.
 *
 * Call it in the field initializer straight after the model, before anyone can subscribe.
 *
 * @returns the publisher. `shown` is what the control showed before the pick.
 */
export function pickPublisher<T>(value: ModelSignal<T>): (picked: T, shown: unknown) => void {
    const repeated = new OutputEmitterRef<T>();
    const subscribe = value.subscribe.bind(value);
    value.subscribe = (listener) => {
        const changes = subscribe(listener);
        const repeats = repeated.subscribe(listener);
        return {
            unsubscribe: () => {
                changes.unsubscribe();
                repeats.unsubscribe();
            },
        };
    };
    return (picked, shown) => {
        if (!Object.is(untracked(value), picked)) value.set(picked);
        else if (!Object.is(shown, picked)) repeated.emit(picked);
    };
}
