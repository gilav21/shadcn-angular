import { computed, type Signal } from '@angular/core';

/**
 * Whether to render projected content instead of the default. Content present at the first render keeps custom
 * mode for good, so the consumer's own loading or empty placeholder shows when it goes. Content that first
 * arrives later (an `@if`, data that has loaded) counts only while it is there, so closing something like an
 * inline editor brings the default back.
 */
export function customMode(present: () => boolean): Signal<boolean> {
    let atFirstRender: boolean | undefined;
    return computed(() => {
        const now = present();
        atFirstRender ??= now;
        return atFirstRender || now;
    });
}
