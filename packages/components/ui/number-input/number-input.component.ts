import {
    Component,
    ChangeDetectionStrategy,
    input,
    model,
    computed,
    signal,
    untracked,
    forwardRef,
    viewChild,
    effect,
    DestroyRef,
    inject,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR, FormsModule } from '@angular/forms';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import { UI_LOCALE_ID } from '../../lib/i18n';
import { InputComponent } from '../input';
import { UI_INPUT_GROUP } from '../../lib/input-group.token';
import { stepFrom } from '../../lib/numeric-step';
import { isImeKey } from '../../lib/ime';

const numberInputWrapperVariants = cva(
    'relative flex items-center border-input bg-transparent transition-colors focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px] aria-disabled:pointer-events-none aria-disabled:opacity-50',
    {
        variants: {
            variant: {
                outline: 'dark:bg-input/30 rounded-lg border',
                underline: 'rounded-none border-b border-t-0 border-x-0 focus-within:ring-0 shadow-none',
                ghost: 'border-none shadow-none focus-within:ring-0',
            },
        },
        defaultVariants: {
            variant: 'outline',
        },
    }
);

export type NumberInputVariant = 'outline' | 'underline' | 'ghost';

/**
 * A number field with steppers and bounds.
 *
 * ### Focus is watched on the wrapper, not the field
 *
 * The bubbling focusout event is used rather than blur. The inner field is
 * inside `ui-input`, which declares no outputs, so a blur binding on it
 * attached the native DOM event to the host element — and blur does not
 * bubble, so a blur raised on the real field never arrived. Clamping
 * therefore never ran for a real user: typing 250 into a field bounded at 100
 * and clicking away left 250. Every test missed it by calling the handler
 * directly instead of blurring anything.
 */
@Component({
    selector: 'ui-number-input',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [InputComponent, FormsModule],
    providers: [
        {
            provide: NG_VALUE_ACCESSOR,
            useExisting: forwardRef(() => NumberInputComponent),
            multi: true,
        },
        {
            provide: UI_INPUT_GROUP,
            useExisting: forwardRef(() => NumberInputComponent),
        },
    ],
    templateUrl: './number-input.component.html',
    styleUrl: './number-input.component.css',
    host: { class: 'contents' },
})
export class NumberInputComponent implements ControlValueAccessor {
    /**
     * The value, as a two-way `model()`. A write from outside overwrites the
     * current value, so it acts as a controlled value rather than just an
     * initial one; `null` shows the placeholder.
     *
     * Being a `ModelSignal` is what makes this component a valid Signal Forms
     * `FormValueControl`, and it doubles as the `valueChange` output: Angular
     * derives the output from the model, so there is no separate declaration.
     * A write from outside stays silent; only a user edit emits. Note that
     * after a `writeValue` from a reactive form this still reads the pre-write
     * value — the rendered value is {@link displayValue}.
     */
    readonly value = model<number | null>(null);
    /** Lower bound applied by the steppers, arrow keys and wheel, and enforced on a typed number when the edit ends (blur or Enter). Typing below it is allowed until then; a value written in by a form is not clamped. */
    readonly min = input<number | undefined>(undefined);
    /** Upper bound applied by the steppers, arrow keys and wheel, and enforced on a typed number when the edit ends (blur or Enter). Typing above it is allowed until then; a value written in by a form is not clamped. */
    readonly max = input<number | undefined>(undefined);
    /**
     * Grid spacing for {@link increment}/{@link decrement}, the arrow keys and
     * the wheel. Steps follow native `<input type=number>` `stepUp`/`stepDown`:
     * the grid is `min + k·step` (based at 0 when {@link min} is unset), an
     * off-grid value moves to the next grid point in that direction
     * (`2.4` ↑ `3`, `2.4` ↓ `2`), an on-grid one moves a whole step, and
     * results are exact decimals at the precision of `min` and `step` — no
     * `0.30000000000000004`. Typed text is never snapped. One deviation from
     * native: stepping from an out-of-range typed value clamps into range.
     */
    readonly step = input<number>(1);
    /**
     * Disables the control. OR-ed with the state pushed by
     * {@link setDisabledState}, so a reactive-forms `disable()` also wins.
     */
    readonly disabled = input<boolean>(false);
    /** Placeholder shown while the value is `null`. */
    readonly placeholder = input<string>('0');
    /** Accessible name of the field. Unset, name it with an external `<label for>` via {@link elementId}. */
    readonly ariaLabel = input<string | undefined>(undefined);
    /** Id of the inner `<input>`, so a `<label for>` outside the component reaches it; an `id` on the host does not. */
    readonly elementId = input<string | undefined>(undefined);
    /** Extra classes merged onto the wrapper that frames the field and the stepper buttons, not onto the inner `<input>`. */
    readonly class = input('');
    /** Border/shape treatment of the wrapper. The inner `ui-input` renders borderless because this component itself provides `UI_INPUT_GROUP`. */
    readonly variant = input<NumberInputVariant>('outline');
    /**
     * BCP-47 locale tag used by the input's `lang` attribute so browsers
     * apply locale-appropriate number-pad layout and grouping for
     * accessibility tools. Falls back to the app-wide `UI_LOCALE_ID`.
     * The internal parse/format remains locale-neutral (JS Number) —
     * a fully locale-aware parse/format is a follow-up task.
     */
    readonly locale = input<string>();
    private readonly globalLocale = inject(UI_LOCALE_ID);
    /** Effective locale tag — explicit input wins; otherwise UI_LOCALE_ID. */
    readonly resolvedLocale = computed(() => this.locale() ?? this.globalLocale());


    readonly inputRef = viewChild.required<InputComponent>('inputRef');
    /** The same field, readable before the view exists. */
    private readonly field = viewChild<InputComponent>('inputRef');

    private readonly _currentValue = signal<number | null>(null);
    /**
     * The text as typed, until editing ends. Writing the parsed number back
     * mid-typing loses characters: `-0` parses to a zero that prints as `0`.
     */
    private readonly _typed = signal<string | null>(null);
    private readonly _formDisabled = signal(false);
    /** The last `value` this component published or followed; only another one is a write from outside. */
    private followed: number | null = null;
    /**
     * Whether the value is one the person typed. Clamping settles an edit; a value
     * that was written in, or one tabbed through, must be left as it is, so a write
     * from outside ends the edit.
     */
    private edited = false;

    readonly isDisabled = computed(() => this.disabled() || this._formDisabled());

    readonly displayValue = computed(() => {
        const typed = this._typed();
        if (typed !== null) return typed;
        const v = this._currentValue();
        return v === null ? '' : String(v);
    });

    readonly wrapperClasses = computed(() =>
        cn(numberInputWrapperVariants({ variant: this.variant() }), this.class())
    );

    private readonly destroyRef = inject(DestroyRef);
    private onChange: (value: number | null) => void = () => { };
    private onTouched: () => void = () => { };

    constructor() {
        // The default `null` is not applied at creation: that would overwrite what a form
        // wrote before this first ran.
        effect(() => {
            const next = this.value();
            if (Object.is(next, this.followed)) return;
            this.followed = next;
            untracked(() => this.show(next));
        });
        effect(() => {
            const nativeInput = this.inputRef().inputRef()?.nativeElement;
            if (!nativeInput) return;
            const handler = (e: WheelEvent): void => {
                if (globalThis.document.activeElement !== nativeInput) return;
                e.preventDefault();
                if (e.deltaY < 0) this.increment();
                else if (e.deltaY > 0) this.decrement();
            };
            nativeInput.addEventListener('wheel', handler, { passive: false });
            this.destroyRef.onDestroy(() => nativeInput.removeEventListener('wheel', handler));
        });
    }

    /** Parses raw typed text (empty or unparsable becomes `null`) and publishes it. Deliberately does not clamp — {@link onBlur} does that once editing ends. */
    onInputChange(raw: string): void {
        this.edited = true;
        this._typed.set(raw);
        this.commit(this.parseValue(raw));
    }

    /** Clamps a value the person typed into {@link min}/{@link max}, emitting only if that actually changed it, then marks the control touched. A value that was written in and not edited is left as it is. */
    onBlur(): void {
        this._typed.set(null);
        this.settle();
        this.onTouched();
    }

    /**
     * Maps ArrowUp/ArrowDown to {@link increment}/{@link decrement}, suppressing the browser's own caret movement.
     * Enter settles what was typed, as leaving the field does, so a form it submits holds the clamped number; the
     * key itself is left to the browser.
     */
    onKeydown(event: KeyboardEvent): void {
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            this.increment();
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.decrement();
        } else if (event.key === 'Enter' && !isImeKey(event)) {
            this.settle();
        }
    }

    /** Clamps a typed value into range, publishing it only if that changed it, and shows the number it settled on (`7`, not the `007` that was typed). */
    private settle(): void {
        if (!this.edited) return;
        this.edited = false;
        const current = this._currentValue();
        // Text that is no number stays for its owner to correct.
        if (current === null) return;
        this._typed.set(null);
        const clamped = this.clamp(current);
        if (clamped === current) this.syncField();
        else this.commit(clamped);
    }

    /** Steps up to the next grid point of {@link step} (see there), treating a `null` value as `0`, within {@link min}/{@link max}. Also bound to the wheel and ArrowUp. */
    increment(): void {
        this.stepBy(1);
    }

    /** Steps down to the previous grid point of {@link step} (see there), treating a `null` value as `0`, within {@link min}/{@link max}. Also bound to the wheel and ArrowDown. */
    decrement(): void {
        this.stepBy(-1);
    }

    private stepBy(direction: 1 | -1): void {
        const grid = { min: this.min(), max: this.max(), step: this.step() };
        this._typed.set(null);
        this.updateValue(stepFrom(this._currentValue() ?? 0, direction, 1, grid));
    }

    /** Pushes a form value in as-is — `null` empties the field — without clamping to {@link min}/{@link max} and without emitting {@link valueChange}. */
    writeValue(value: number | null): void {
        this.show(value);
    }

    /** Stores the form's change callback, invoked alongside {@link valueChange} on every user-driven change. */
    registerOnChange(fn: (value: number | null) => void): void {
        this.onChange = fn;
    }

    /** Stores the form's touched callback, raised by {@link onBlur}. */
    registerOnTouched(fn: () => void): void {
        this.onTouched = fn;
    }

    /** Records the form's disabled state separately from the {@link disabled} input; either one disables the field and its steppers. */
    setDisabledState(isDisabled: boolean): void {
        this._formDisabled.set(isDisabled);
    }

    /** Moves focus to the inner text field (not the stepper buttons). */
    focus(): void {
        this.inputRef().focus();
    }

    private parseValue(raw: string): number | null {
        if (raw.trim() === '') return null;
        const parsed = Number.parseFloat(raw);
        return Number.isNaN(parsed) ? null : parsed;
    }

    private clamp(value: number | null): number | null {
        if (value === null) return null;
        const minVal = this.min();
        const maxVal = this.max();
        let result = value;
        if (minVal !== undefined) result = Math.max(result, minVal);
        if (maxVal !== undefined) result = Math.min(result, maxVal);
        return result;
    }

    /** Renders a value from outside. One the field already holds keeps the typed text. */
    private show(value: number | null): void {
        if (Object.is(value, this._currentValue())) return;
        this.edited = false;
        this._typed.set(null);
        this._currentValue.set(value);
        this.syncField();
    }

    /**
     * NgModel skips a text it last saw before a keystroke, so a correction that
     * restores it, or a later step to it, would leave the rejected number on
     * screen. Whatever changes what is shown writes the native field itself.
     */
    private syncField(): void {
        const native = this.field()?.inputRef()?.nativeElement;
        const shown = this.displayValue();
        if (native && native.value !== shown) native.value = shown;
    }

    private updateValue(value: number | null): void {
        this.commit(value);
    }

    /**
     * The one path a user-driven change takes: store it, notify the form, then
     * publish it through the {@link value} model, which emits `valueChange`
     * exactly once.
     */
    private commit(value: number | null): void {
        this._currentValue.set(value);
        this.syncField();
        this.onChange(value);
        this.followed = value;
        this.value.set(value);
    }
}
