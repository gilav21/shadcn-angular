import { output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { pickableValue } from './publish-pick';

function make() {
    const bound = signal('a');
    const value = pickableValue(bound, TestBed.runInInjectionContext(() => output<string>()));
    const heard: string[] = [];
    value.subscribe((next) => heard.push(next));
    return { bound, value, heard };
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
});
