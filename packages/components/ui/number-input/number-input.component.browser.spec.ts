// Typing into the number field needs a real `<input type="number">`: what it
// reports for a half-typed number, and what a write does to the text, are the
// browser's own.
import { describe, it, expect, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Component, viewChild } from '@angular/core';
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

/** Puts 5 back whenever 6 is typed, until `allow` is set. */
@Component({
    imports: [NumberInputComponent],
    template: `<ui-number-input [value]="5" (valueChange)="reject($event)" />`,
})
class RejectingHostComponent {
    readonly field = viewChild.required(NumberInputComponent);
    allow = false;

    reject(value: number | null): void {
        if (value === 6 && !this.allow) this.field().value.set(5);
    }
}

describe('NumberInputComponent (browser)', () => {
    it.each(['(valueChange)', 'a form subscriber'])('shows the number %s put back, then the one stepped to', async path => {
        const viaForm = path === 'a form subscriber';
        const fixture = TestBed.createComponent<unknown>(viaForm ? HostComponent : RejectingHostComponent);
        const settle = async (): Promise<void> => {
            fixture.detectChanges();
            await fixture.whenStable();
        };
        let allow = false;
        const control = viaForm ? (fixture.componentInstance as HostComponent).control : null;
        control?.valueChanges.subscribe(value => {
            if (value === 6 && !allow) control.setValue(5, { emitEvent: false });
        });
        control?.setValue(5);
        await settle();
        const field: HTMLInputElement = fixture.nativeElement.querySelector('input');
        await vi.waitFor(() => expect(field.value).toBe('5'));

        field.focus();
        field.select();
        await userEvent.keyboard('6');
        await settle();
        await vi.waitFor(() => expect(field.value).toBe('5'));

        // 6 is now the number the field last saw typed, and it is allowed.
        allow = true;
        if (!control) (fixture.componentInstance as RejectingHostComponent).allow = true;
        await userEvent.keyboard('{ArrowUp}');
        await settle();
        await vi.waitFor(() => expect(field.value).toBe('6'));
        fixture.destroy();
    });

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
