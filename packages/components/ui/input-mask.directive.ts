
import {
    AfterViewInit,
    computed,
    Directive,
    effect,
    ElementRef,
    forwardRef,
    inject,
    Injector,
    input,
    OnDestroy,
    output,
    Renderer2,
    signal,
    untracked,
} from '@angular/core';
import { AbstractControl, NG_VALIDATORS, NgControl, ValidationErrors, Validator } from '@angular/forms';
import { InputComponent } from './input';

/** Everything after this character in a mask may be left empty: `(999) 999-9999? x99999`. */
const OPTIONAL_MARK = '?';

/** A masked value with where each slot of the mask sits in it. */
interface Rendered {
    text: string;
    /** One entry per slot: the character in it, or `''` while it is empty. */
    slots: readonly string[];
    /** Index in {@link text} of each slot that is shown, filled or not. */
    positions: readonly number[];
}

@Directive({
    selector: '[uiInputMask]',
    exportAs: 'uiInputMask',
    providers: [{ provide: NG_VALIDATORS, useExisting: forwardRef(() => InputMaskDirective), multi: true }],
})
export class InputMaskDirective implements AfterViewInit, OnDestroy, Validator {
    /**
     * The mask pattern, where `9` (or `0`) accepts a digit, `a` a letter and `*` either — for example
     * `(999) 999-9999`. Every other character is a literal. A `?` ends the required part: what follows
     * it may be left empty (`(999) 999-9999? x99999`).
     */
    readonly mask = input('', { alias: 'uiInputMask' });
    /**
     * Placeholder character shown for a slot that has not been filled yet. Use one the slots do not
     * accept: a `0` on a digit mask reads back as a typed zero.
     */
    readonly slotChar = input('_');
    /**
     * Keep the whole mask visible while typing, rather than revealing it as it fills:
     * every unfilled slot shows {@link slotChar} and every literal is kept, so
     * `(000) 000-0000` with `123` typed reads `(123) ___-____`.
     */
    readonly showMaskTyped = input(false);
    /**
     * Make the control invalid (`maskIncomplete`) while the field holds some input but not every
     * required slot is filled. An empty field stays valid: that is for `required` to judge.
     */
    readonly requireComplete = input(false);
    /** Emits the characters typed into the slots, without the literals, each time they change. */
    readonly unmaskedChange = output<string>();

    private readonly el = inject(ElementRef);
    private readonly renderer = inject(Renderer2);
    private readonly injector = inject(Injector);
    /**
     * Looked up once the view is up: the form directive asks for this directive's validator, so
     * injecting it at construction would be a circular dependency.
     */
    private ngControl: NgControl | null = null;
    private readonly uiInput = inject(InputComponent, { optional: true, self: true });

    /** What the field holds, kept as text so the slots follow a mask that changes under it. */
    private readonly field = signal({ text: '', afterDeletion: false });
    private readonly slots = computed(() => this.fill(this.field().text, this.field().afterDeletion));
    /** The data in the field without its literals: `5551234567` for `(555) 123-4567`. */
    readonly unmaskedValue = computed(() => this.slots().join(''));
    /** Whether every required slot of the mask is filled. */
    readonly complete = computed(() => this.isComplete(this.slots()));

    private readonly layout = computed(() => {
        const mask = this.mask();
        const written = [...mask];
        const marker = written.indexOf(OPTIONAL_MARK);
        const chars = marker < 0 ? written : written.slice(0, marker).concat(written.slice(marker + 1));
        const required = marker < 0 ? Infinity : written.slice(0, marker).filter(char => char in this.definitions).length;
        // Where the optional part begins in `chars`: its literals appear only once it holds data.
        const optionalAt = marker < 0 ? Infinity : marker;
        return { chars, required, optionalAt, matchers: chars.flatMap(char => this.definitions[char] ?? []) };
    });

    private inputElement!: HTMLInputElement;
    /** What the field held when the last user edit was settled: the control echoing it back is not a write to format. */
    private userText: string | null = null;
    private validatorChanged: () => void = () => { };
    private wasEnforced = false;
    /** False until the first format is done: `unmaskedChange` must not fire from inside the view's first check. */
    private ready = false;
    private readonly destroyValues: (() => void)[] = [];

    // Map of mask definitions
    private readonly definitions: Record<string, RegExp | undefined> = {
        '0': /\d/,
        '9': /\d/,
        'a': /[a-zA-Z]/,
        '*': /[a-zA-Z0-9]/
    };

    constructor() {
        // Only a mask that is enforced can change what is valid; refreshing otherwise would re-run every
        // subscriber of the control for nothing each time a country switches the mask.
        effect(() => {
            const enforced = this.requireComplete();
            if (enforced) this.layout();
            untracked(() => {
                if (enforced || this.wasEnforced) this.validatorChanged();
                this.wasEnforced = enforced;
            });
        });
    }

    ngAfterViewInit(): void {
        this.ngControl = this.injector.get(NgControl, null, { self: true, optional: true });
        if (this.uiInput) {
            this.inputElement = this.uiInput.inputRef()?.nativeElement ?? this.el.nativeElement;
        } else {
            // If used on native input, assume host is the input
            this.inputElement = this.el.nativeElement;
        }

        this.setupListeners();
        this.formatInitialValue();
        this.ready = true;
    }

    ngOnDestroy(): void {
        this.destroyValues.forEach(fn => fn());
    }

    validate(control: AbstractControl): ValidationErrors | null {
        const value: unknown = control.value;
        if (!this.requireComplete() || typeof value !== 'string') return null;
        const slots = this.fill(value, false);
        if (!slots.some(Boolean)) return null;
        return this.isComplete(slots) ? null : { maskIncomplete: true };
    }

    registerOnValidatorChange(fn: () => void): void {
        this.validatorChanged = fn;
    }

    private setupListeners(): void {
        // Capture runs before the form's own `input` listener at the target, so the text it publishes
        // is the masked one: the control, `ngModelChange` and `updateOn: 'blur'` all see what the field shows.
        const onInput = (event: Event): void => {
            this.remask((event as Partial<InputEvent>).inputType);
            this.userText = this.inputElement.value;
        };
        this.inputElement.addEventListener('input', onInput, { capture: true });
        this.destroyValues.push(
            () => this.inputElement.removeEventListener('input', onInput, { capture: true }),
            this.renderer.listen(this.inputElement, 'blur', () => this.updateTouched()),
        );

        // A value a form writes in (ngModel's first write lands a microtask after the view
        // init, `FormControl.setValue`) never raises an `input` event, so it would stay raw.
        const modelChanges = this.ngControl?.valueChanges?.subscribe(() => this.formatModelValue());
        if (modelChanges) {
            this.destroyValues.push(() => modelChanges.unsubscribe());
        }
    }

    private formatInitialValue(): void {
        if (typeof this.ngControl?.value === 'string' && this.ngControl.value !== '') {
            this.formatModelValue();
        } else if (this.inputElement.value) {
            this.show(this.render(this.fill(this.inputElement.value, false)));
        }
    }

    private formatModelValue(): void {
        const current: unknown = this.ngControl?.value;
        if (this.userText !== null && current === this.userText) return;
        // Any other write is the form's: an echo is only the one that follows a user edit.
        this.userText = null;
        if (current === '' || current === null || current === undefined) {
            this.record('', false);
            return;
        }
        if (typeof current !== 'string') return;
        const rendered = this.render(this.fill(current, false));
        this.record(rendered.text, false);
        if (rendered.text === current) return;
        this.inputElement.value = rendered.text;
        // Silent on purpose: formatting a programmatic write is not a user edit, so the control must not turn dirty.
        this.ngControl?.control?.setValue(rendered.text, { emitEvent: false, emitModelToViewChange: false, emitViewToModelChange: false });
        this.uiInput?.value.set(rendered.text);
    }

    private show(rendered: Rendered): void {
        this.record(rendered.text, false);
        this.inputElement.value = rendered.text;
    }

    private remask(inputType = ''): void {
        const input = this.inputElement;
        const value = input.value;
        const deleted = inputType.startsWith('delete');
        const slots = this.fill(value, deleted);
        const rendered = this.render(slots);
        this.record(value, deleted);

        // A deletion is never typed back: literals it removed stay removed (re-adding them would make
        // Backspace a no-op), and with no data left the field is empty.
        if (deleted && !slots.some(Boolean)) {
            input.value = '';
            return;
        }
        if (deleted && !this.fillsEmptySlots() && rendered.text.startsWith(value)) return;
        if (value === rendered.text) return;

        const oldCursorPos = input.selectionStart ?? 0;
        input.value = rendered.text;
        const dataBefore = this.fill(value.slice(0, oldCursorPos), deleted).filter(Boolean).length;
        const caret = deleted && !inputType.endsWith('Forward')
            ? this.caretAfterData(rendered, dataBefore)
            : this.caretOnNextSlot(rendered, dataBefore, !this.fillsEmptySlots() && oldCursorPos >= value.length);
        input.setSelectionRange(caret, caret);
    }

    private updateTouched(): void {
        if (this.ngControl) {
            this.ngControl.control?.markAsTouched();
        }
        if (this.uiInput) {
            this.uiInput.onTouched();
        }
    }

    private record(text: string, afterDeletion: boolean): void {
        const before = this.unmaskedValue();
        this.field.set({ text, afterDeletion });
        const after = this.unmaskedValue();
        if (this.ready && after !== before) this.unmaskedChange.emit(after);
    }

    private isComplete(slots: readonly string[]): boolean {
        const { required, matchers } = this.layout();
        const need = Math.min(required, matchers.length);
        return matchers.length > 0 && slots.length >= need && slots.slice(0, need).every(Boolean);
    }

    /**
     * Pours `text` into the slots of the mask, one entry per slot (`''` while empty). A literal is
     * recognised by where it stands, not by its character: it is skipped only when the text has it at
     * that point of the mask, so a typed `1` is data in `+1 (999)` once the prefix is in place. A
     * character a slot does not accept is dropped, except after a deletion: the characters behind it
     * moved left, so one that fits only a later slot (`aaa-999`, the first letter deleted) leaves the
     * slots it passes empty instead of being lost.
     */
    private fill(text: string, afterDeletion: boolean): string[] {
        const slots: string[] = [];
        let at = 0;
        for (const maskChar of this.layout().chars) {
            if (!(maskChar in this.definitions)) {
                if (text[at] === maskChar) at++;
                continue;
            }
            const taken = this.takeForSlot(text, at, slots.length, afterDeletion);
            slots.push(taken.char);
            at = taken.at;
        }
        return slots;
    }

    private takeForSlot(text: string, from: number, slot: number, afterDeletion: boolean): { char: string; at: number } {
        const { matchers } = this.layout();
        let at = from;
        while (at < text.length) {
            const char = text[at];
            if (matchers[slot].test(char)) return { char, at: at + 1 };
            if (afterDeletion && matchers.slice(slot + 1).some(matcher => matcher.test(char))) return { char: '', at };
            at++;
        }
        return { char: '', at };
    }

    /** The masked text for these slots: literals up to the next unfilled slot, or the whole mask when {@link fillsEmptySlots}. */
    private render(slots: readonly string[]): Rendered {
        const fills = this.fillsEmptySlots();
        const lastFilled = slots.reduce((last, char, index) => (char ? index : last), -1);
        const positions: number[] = [];
        let text = '';
        const { chars, optionalAt } = this.layout();
        for (const [index, maskChar] of chars.entries()) {
            // The optional part starts to show (its literals included) with its first character.
            if (!fills && index >= optionalAt && positions.length > lastFilled) break;
            if (!(maskChar in this.definitions)) {
                text += maskChar;
                continue;
            }
            // Out of input: stop at the first empty slot unless the whole mask is to be shown.
            if (!fills && positions.length > lastFilled) break;
            positions.push(text.length);
            text += slots[positions.length - 1] || (fills ? this.slotChar() : '');
        }
        return { text, slots, positions };
    }

    /** Whether unfilled slots render as {@link slotChar} (with the literals after them) instead of ending the value. */
    private fillsEmptySlots(): boolean {
        return this.showMaskTyped() && this.slotChar() !== '';
    }

    /** Caret after typing or a forward deletion: on the slot that follows the data before it. */
    private caretOnNextSlot(rendered: Rendered, dataBefore: number, atEnd: boolean): number {
        // At the end, stay at the end: but with the whole mask shown, the end is not where the data is.
        if (atEnd) return rendered.text.length;
        return rendered.positions[this.slotAfterData(rendered, dataBefore)] ?? rendered.text.length;
    }

    /** Caret after a backward deletion: behind the data it followed, so the next press reaches that character. */
    private caretAfterData(rendered: Rendered, dataBefore: number): number {
        if (dataBefore === 0) return rendered.positions[0] ?? rendered.text.length;
        const position = rendered.positions.at(this.slotAfterData(rendered, dataBefore) - 1);
        return position === undefined ? rendered.text.length : position + 1;
    }

    /** Index of the slot behind the first `dataBefore` filled ones. */
    private slotAfterData(rendered: Rendered, dataBefore: number): number {
        if (dataBefore === 0) return 0;
        const filled = rendered.slots.flatMap((char, index) => (char ? [index] : []));
        return (filled[dataBefore - 1] ?? rendered.slots.length) + 1;
    }
}
