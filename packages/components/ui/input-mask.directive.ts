
import {
    Directive,
    ElementRef,
    input,
    OnDestroy,
    inject,
    AfterViewInit,
    Renderer2
} from '@angular/core';
import { NgControl } from '@angular/forms';
import { InputComponent } from './input';

@Directive({
    selector: '[uiInputMask]',
})
export class InputMaskDirective implements AfterViewInit, OnDestroy {
    /** The mask pattern, where `9` accepts a digit, `a` a letter and `*` either — for example `(999) 999-9999`. */
    readonly mask = input('', { alias: 'uiInputMask' });
    /** Placeholder character shown for a slot that has not been filled yet. */
    readonly slotChar = input('_');
    /**
     * Keep the whole mask visible while typing, rather than revealing it as it fills:
     * every unfilled slot shows {@link slotChar} and every literal is kept, so
     * `(000) 000-0000` with `123` typed reads `(123) ___-____`.
     */
    readonly showMaskTyped = input(false);

    private readonly el = inject(ElementRef);
    private readonly renderer = inject(Renderer2);
    private readonly ngControl = inject(NgControl, { optional: true, self: true });
    private readonly uiInput = inject(InputComponent, { optional: true, self: true });

    private inputElement!: HTMLInputElement;
    /** True from the capture phase of an `input` event until `handleInput` has re-masked it. */
    private userEditing = false;
    private readonly destroyValues: (() => void)[] = [];

    // Map of mask definitions
    private readonly definitions: { [key: string]: RegExp } = {
        '0': /\d/,
        '9': /\d/,
        'a': /[a-zA-Z]/,
        '*': /[a-zA-Z0-9]/
    };

    ngAfterViewInit(): void {
        if (this.uiInput) {
            this.inputElement = this.uiInput.inputRef()?.nativeElement ?? this.el.nativeElement;
        } else {
            // If used on native input, assume host is the input
            this.inputElement = this.el.nativeElement;
        }

        this.setupListeners();
        // Initial formatting if value exists
        if (this.inputElement.value) {
            this.handleInput();
        }
    }

    ngOnDestroy(): void {
        this.destroyValues.forEach(fn => fn());
    }

    private setupListeners(): void {
        // The form's own `input` listener is registered before ours and pushes the raw text through
        // `valueChanges`; capture runs first at the target, so it can tell that write from a programmatic one.
        const onInputStart = (): void => { this.userEditing = true; };
        this.inputElement.addEventListener('input', onInputStart, { capture: true });
        this.destroyValues.push(() => this.inputElement.removeEventListener('input', onInputStart, { capture: true }));
        const onInput = this.renderer.listen(this.inputElement, 'input', (event: Event) =>
            this.handleInput((event as Partial<InputEvent>).inputType));
        const onKeyDown = this.renderer.listen(this.inputElement, 'keydown', () => this.handleKeyDown());
        const onPaste = this.renderer.listen(this.inputElement, 'paste', () => this.handlePaste());
        const onBlur = this.renderer.listen(this.inputElement, 'blur', () => this.handleBlur());

        this.destroyValues.push(onInput, onKeyDown, onPaste, onBlur);

        // A value a form writes in (ngModel's first write lands a microtask after the view
        // init, `FormControl.setValue`) never raises an `input` event, so it would stay raw.
        const modelChanges = this.ngControl?.valueChanges?.subscribe(() => this.formatModelValue());
        if (modelChanges) {
            this.destroyValues.push(() => modelChanges.unsubscribe());
        }
    }

    private formatModelValue(): void {
        const current: unknown = this.ngControl?.value;
        // Re-masking here would run before `handleInput` and throw the caret to the end of the field.
        if (this.userEditing || typeof current !== 'string' || current === '') return;
        const masked = this.applyMask(this.unmask(current));
        if (masked === current) return;
        this.inputElement.value = masked;
        // Silent on purpose: formatting a programmatic write is not a user edit, so the control must not turn dirty.
        this.ngControl?.control?.setValue(masked, { emitEvent: false, emitModelToViewChange: false, emitViewToModelChange: false });
        this.uiInput?.value.set(masked);
    }

    private handleInput(inputType = ''): void {
        try {
            this.remask(inputType);
        } finally {
            this.userEditing = false;
        }
    }

    private remask(inputType: string): void {
        const input = this.inputElement;
        const value = input.value;
        const oldCursorPos = input.selectionStart ?? 0;
        const deleted = inputType.startsWith('delete');
        const maskedValue = deleted ? this.maskAfterDeletion(value) : this.applyMask(this.unmask(value));
        // An emptied field ends the edit before it is published, so a value a listener writes in
        // answer is formatted like any other write.
        if (deleted && maskedValue === '') this.userEditing = false;

        if (value === maskedValue) {
            this.updateModel(maskedValue);
        } else {
            input.value = maskedValue;
            this.updateModel(maskedValue);
            // A listener told of an emptied field may have written its own value: leave its caret.
            if (input.value !== maskedValue) return;

            const newCursorPos = deleted && !inputType.endsWith('Forward')
                ? this.caretAfterData(oldCursorPos, value, maskedValue)
                : this.caretOnNextSlot(oldCursorPos, value, maskedValue);
            input.setSelectionRange(newCursorPos, newCursorPos);
            if (deleted && maskedValue === '') this.publishEmptied();
        }
    }

    /**
     * A deletion is never typed back: literals it removed stay removed (re-adding them would make
     * Backspace a no-op), and with no data left the field is empty.
     */
    private maskAfterDeletion(value: string): string {
        const raw = this.unmask(value);
        if (!raw.replaceAll(this.emptySlotChar(), '')) return '';

        const masked = this.applyMask(raw);
        // The whole mask stays visible in slot mode, so nothing is left removed there.
        return !this.fillsEmptySlots() && masked.startsWith(value) ? value : masked;
    }

    private handleKeyDown(): void {
        // Default backspace works, but we might want to handle jumping over literals
    }

    private handlePaste(): void {
        // Paste handled by input event usually, but ensuring clean data
    }

    private handleBlur(): void {
        this.updateTouched();
    }

    private updateModel(value: string): void {
        if (this.ngControl) {
            this.ngControl.control?.setValue(value, { emitEvent: false, emitModelToViewChange: false, emitViewToModelChange: true });
        }
        if (this.uiInput) {
            // Provide the value to the ui-input manually if needed,
            // to ensure its internal signal is in sync without triggering a rewrite
            this.uiInput.onValueChange(value);
        }
    }

    /**
     * A native input's accessor has already published the literals that were left in the field, so a
     * deletion that goes on to empty it has to say so. `ui-input` republishes for itself.
     */
    private publishEmptied(): void {
        const control = this.ngControl?.control;
        if (this.uiInput || control?.updateOn !== 'change') return;
        control.setValue('', { emitModelToViewChange: false });
        // Re-read: a listener may have written a new value while being told.
        this.ngControl?.viewToModelUpdate(control.value);
    }

    private updateTouched(): void {
        if (this.ngControl) {
            this.ngControl.control?.markAsTouched();
        }
        if (this.uiInput) {
            this.uiInput.onTouched();
        }
    }

    private unmask(value: string): string {
        const literals = this.getLiterals();

        // Remove literals from value
        return value.split('').filter(c => !literals.has(c)).join('');
    }

    private applyMask(rawValue: string): string {
        let masked = '';
        let rawIndex = 0;
        let maskIndex = 0;

        while (maskIndex < this.mask().length) {
            const maskChar = this.mask()[maskIndex];
            const matcher = this.definitions[maskChar];

            if (!matcher) {
                const result = this.applyLiteral(maskChar, rawValue, rawIndex);
                rawIndex = result.rawIndex;
                masked += maskChar;
                maskIndex++;
                continue;
            }

            const result = this.applyMaskChar(matcher, rawValue, rawIndex);
            masked += result.char;
            // Out of input: stop at the first empty slot unless the whole mask is to be shown.
            if (result.done && !this.fillsEmptySlots()) {
                break;
            }
            rawIndex = result.rawIndex;
            if (result.advanceMask) {
                maskIndex++;
            }
        }

        return masked;
    }

    private applyLiteral(maskChar: string, rawValue: string, rawIndex: number): { rawIndex: number } {
        if (rawIndex < rawValue.length && rawValue[rawIndex] === maskChar) {
            return { rawIndex: rawIndex + 1 };
        }
        return { rawIndex };
    }

    /** Whether unfilled slots render as {@link slotChar} (with the literals after them) instead of ending the value. */
    private fillsEmptySlots(): boolean {
        return this.showMaskTyped() && this.slotChar() !== '';
    }

    private applyMaskChar(matcher: RegExp, rawValue: string, rawIndex: number): { char: string; rawIndex: number; advanceMask: boolean; done: boolean } {
        if (rawIndex >= rawValue.length) {
            const slotFill = this.fillsEmptySlots() ? this.slotChar() : '';
            return { char: slotFill, rawIndex, advanceMask: true, done: true };
        }

        const rawChar = rawValue[rawIndex];
        if (matcher.test(rawChar)) {
            return { char: rawChar, rawIndex: rawIndex + 1, advanceMask: true, done: false };
        }

        return { char: '', rawIndex: rawIndex + 1, advanceMask: false, done: false };
    }

    /** Caret after typing or a forward deletion: on the slot that follows the data before it. */
    private caretOnNextSlot(oldPos: number, oldValue: string, newValue: string): number {
        // At the end, stay at the end: but with the whole mask shown, the end is not where the data is.
        if (!this.fillsEmptySlots() && oldPos >= oldValue.length) return newValue.length;
        return this.slotIndexes(newValue)[this.countData(oldValue.slice(0, oldPos))] ?? newValue.length;
    }

    /** Caret after a backward deletion: behind the data it followed, so the next press reaches that character. */
    private caretAfterData(oldPos: number, oldValue: string, newValue: string): number {
        const slots = this.slotIndexes(newValue);
        const dataBefore = this.countData(oldValue.slice(0, oldPos));
        if (dataBefore === 0) return slots[0] ?? newValue.length;
        const last = slots.at(dataBefore - 1);
        return last === undefined ? newValue.length : last + 1;
    }

    /** Positions in a masked value that hold a slot, filled or not: everything but the literals. */
    private slotIndexes(value: string): number[] {
        const literals = this.getLiterals();
        return Array.from({ length: value.length }, (...[, index]) => index)
            .filter(index => !literals.has(value[index]));
    }

    /** The character that reads as "not filled yet", or `''` when none can: one a slot accepts is data. */
    private emptySlotChar(): string {
        if (!this.fillsEmptySlots()) return '';
        const slotChar = this.slotChar();
        const isData = [...this.mask()].some(char => this.definitions[char]?.test(slotChar));
        return isData ? '' : slotChar;
    }

    private countData(value: string): number {
        const emptySlot = this.emptySlotChar();
        return this.slotIndexes(value).filter(index => value[index] !== emptySlot).length;
    }

    private getLiterals(): Set<string> {
        const literals = new Set<string>();
        for (const char of this.mask()) {
            if (!this.definitions[char]) {
                literals.add(char);
            }
        }
        return literals;
    }
}
