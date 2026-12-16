import { createEnvironmentInjector, Directive, EnvironmentInjector, model, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { pickPublisher } from './pick-publisher';

/** A control as the four components declare one. */
@Directive()
class Control {
    readonly value = model('a');
    readonly publishPick = pickPublisher(this.value);
}

function make() {
    const owner = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const control = runInInjectionContext(owner, () => new Control());
    const heard: string[] = [];
    const listener = control.value.subscribe((next) => heard.push(next));
    return { control, heard, listener };
}

describe('pickPublisher', () => {
    it('announces a new pick, and a pick of the value held only when something else was on screen', () => {
        const { control, heard } = make();

        control.publishPick('a', 'a');
        control.publishPick('a', 'z');
        control.publishPick('b', 'a');

        expect(heard).toEqual(['a', 'b']);
        expect(control.value()).toBe('b');
    });

    it('leaves a listener that unsubscribed alone', () => {
        const { control, heard, listener } = make();

        listener.unsubscribe();
        control.publishPick('a', 'z');
        control.publishPick('b', 'a');

        expect(heard).toEqual([]);
    });
});
