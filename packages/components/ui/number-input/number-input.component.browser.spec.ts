// Typing into the number field needs a real `<input type="number">`: what it
// reports for a half-typed number, and what a write does to the text, are the
// browser's own.
import { describe, it, expect, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NumberInputComponent } from './number-input.component';

@Component({
    imports: [NumberInputComponent, ReactiveFormsModule],
    template: `<ui-number-input [formControl]="control" />`,
})
class HostComponent {
    readonly control = new FormControl<number | null>(null);
}

describe('NumberInputComponent (browser)', () => {
    it('leaves the typed text alone until blur, so a minus before a zero survives', async () => {
        const fixture = TestBed.createComponent(HostComponent);
        const settle = async (): Promise<void> => {
            fixture.detectChanges();
            await fixture.whenStable();
        };
        await settle();
        const field: HTMLInputElement = fixture.nativeElement.querySelector('input');
        const type = async (text: string): Promise<[string, number | null]> => {
            fixture.componentInstance.control.reset();
            await settle();
            field.focus();
            for (const key of text.match(/\{\w+\}|./g) ?? []) {
                await userEvent.keyboard(key);
                await settle();
            }
            const typed: [string, number | null] = [field.value, fixture.componentInstance.control.value];
            field.blur();
            await settle();
            return typed;
        };

        expect(await type('-0.5')).toEqual(['-0.5', -0.5]);
        expect(await type('1e3')).toEqual(['1e3', 1000]);

        // Blur and stepping end the edit, and the field shows the number again.
        expect(await type('007')).toEqual(['007', 7]);
        await vi.waitFor(() => expect(field.value).toBe('7'));
        expect(await type('007{ArrowUp}')).toEqual(['8', 8]);

        fixture.destroy();
    });
});
