import { createEnvironmentInjector, Directive, EnvironmentInjector, output, runInInjectionContext, signal } from '@angular/core';
import { outputToObservable } from '@angular/core/rxjs-interop';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { pickableValue } from './pickable-value';

/** A control as the four components declare one. */
@Directive()
class Control {
    readonly bound = signal('a');
    readonly valueChange = output<string>();
    readonly value = pickableValue(this.bound, this.valueChange);
}

function make() {
    const owner = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const { bound, value } = runInInjectionContext(owner, () => new Control());
    const heard: string[] = [];
    value.subscribe((next) => heard.push(next));
    return { bound, value, heard, owner };
}

describe('pickableValue', () => {
    it('reads what is bound until it is written, and follows a later binding', () => {
        const { bound, value, heard } = make();
        expect(value()).toBe('a');

        value.set('b');
        expect(value()).toBe('b');
        bound.set('c');

        expect(value()).toBe('c');
        expect(heard).toEqual(['b']);
    });

    it('announces a write only when it changes the value, as a model does', () => {
        const { value, heard } = make();

        value.set('a');
        value.update((current) => `${current}!`);

        expect(heard).toEqual(['a!']);
    });

    it('announces a pick of the value it holds only when something else was on screen', () => {
        const { value, heard } = make();

        value.pick('a', 'a');
        value.pick('a', 'z');
        value.pick('b', 'a');

        expect(heard).toEqual(['a', 'b']);
    });

    it('completes an observable of it when its owner is destroyed, as a model does', () => {
        const { value, owner } = make();
        let completed = false;
        outputToObservable(value).subscribe({ complete: () => (completed = true) });

        owner.destroy();

        expect(completed).toBe(true);
    });
});
