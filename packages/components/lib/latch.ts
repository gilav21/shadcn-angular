import { computed, type Signal } from '@angular/core';

/**
 * True from the first read where `present` is true, and from then on. For choosing between projected content
 * and a default rendering: a consumer's content can arrive late (an `@if`, an `@for` over loading data) and
 * can empty again, and the default must not then replace their own loading or empty placeholder.
 */
export function latched(present: () => boolean): Signal<boolean> {
    let seen = false;
    // Once seen, nothing is read, so there is nothing left to recompute it.
    return computed(() => (seen ||= present()));
}
