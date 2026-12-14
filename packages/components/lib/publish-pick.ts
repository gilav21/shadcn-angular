import type { ModelSignal } from '@angular/core';

/**
 * Publishes a user's pick through a control's `value` model.
 *
 * A model emits only when its value changes, and a control that keeps silent on
 * form writes can be showing something else than the model holds: the form reset
 * it, or wrote another value, and the model still has the very value the user is
 * now picking. It is cleared first then, so the pick is heard.
 *
 * @param shown What the control showed before the pick.
 */
export function publishPick<T>(model: ModelSignal<T | undefined>, picked: T, shown: unknown): void {
    if (Object.is(model(), picked) && !Object.is(shown, picked)) model.set(undefined);
    model.set(picked);
}
