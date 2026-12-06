import {
    Component,
    ChangeDetectionStrategy,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    input,
    model,
    computed,
    signal,
    effect,
    forwardRef,
    inject,
    untracked,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR, FormsModule } from '@angular/forms';
import { cn } from '../../lib/utils';
import { createLocaleBindings, type LocaleInput } from '../../lib/i18n';
import { PHONE_INPUT_LOCALES, type PhoneInputLocale } from './phone-input.locales';
import { InputComponent } from '../input';
import { InputGroupComponent, InputGroupAddonComponent } from '../input-group';
import { PopoverComponent, PopoverTriggerComponent, PopoverContentComponent } from '../popover';
import { UI_INPUT_GROUP } from '../../lib/input-group.token';
import { InputMaskDirective } from '../input-mask.directive';
import { PhoneCountry, DEFAULT_COUNTRIES } from './phone-input-data';

export type { PhoneCountry };

export type PhoneInputVariant = 'outline' | 'underline' | 'ghost';

/**
 * International phone number input built on `ui-input-group`.
 *
 * The country selector (flag + dial code) is a popover trigger; the inner
 * `ui-input` is wrapped by `InputMaskDirective` with the selected country's
 * mask, so the user physically cannot type characters that don't fit the
 * format. The component emits an E.164 string (`+15551234567`) via
 * `valueChange` and `ControlValueAccessor`.
 *
 * @example Basic usage with two-way binding
 * ```html
 * <ui-phone-input [(ngModel)]="phone" />
 * ```
 *
 * @example With a default country and reactive form
 * ```html
 * <ui-phone-input defaultCountry="GB" [formControl]="phoneCtrl" />
 * ```
 */

/** `digits` without the trunk prefix of `country`: E.164 never carries it, even where a person writes it (`+33 (0)6 12 34 56 78`). */
function withoutTrunk(country: PhoneCountry, digits: string): string {
    const trunk = country.trunkPrefix;
    return trunk && digits.startsWith(trunk) ? digits.slice(trunk.length) : digits;
}

function buildE164(country: PhoneCountry, masked: string): string {
    const digits = withoutTrunk(country, masked.replaceAll(/\D/g, ''));
    return digits ? `${country.dialCode}${digits}` : '';
}

/**
 * The digits as a person types them inside `country`: with its trunk prefix, which E.164 leaves
 * out, unless the mask has no room for it (the longest numbers are shown as they are, never cut).
 */
function toNationalDigits(country: PhoneCountry, internationalDigits: string): string {
    const digits = withoutTrunk(country, internationalDigits);
    if (!digits) return '';
    const withTrunk = `${country.trunkPrefix ?? ''}${digits}`;
    // The slots of `InputMaskDirective`: digits (`0`, `9`), letters (`a`) and either (`*`).
    const room = [...country.mask].filter(ch => '09a*'.includes(ch)).length;
    return withTrunk.length <= room ? withTrunk : digits;
}

function findCountryByLongestDialCode(value: string, countries: PhoneCountry[]): PhoneCountry | undefined {
    let bestMatch: PhoneCountry | undefined;
    let bestLen = 0;
    for (const c of countries) {
        if (value.startsWith(c.dialCode) && c.dialCode.length > bestLen) {
            bestLen = c.dialCode.length;
            bestMatch = c;
        }
    }
    return bestMatch;
}

/** Splits `+<dial code><digits>` at the longest dial code `countries` knows; `null` for anything else. */
function splitE164(value: string, countries: PhoneCountry[]): { dialCode: string; digits: string } | null {
    if (!value.startsWith('+')) return null;
    const match = findCountryByLongestDialCode(value, countries);
    return match ? { dialCode: match.dialCode, digits: value.slice(match.dialCode.length) } : null;
}

/** `+<digits>` of whatever a person pasted or autofilled (`+1 (555) 123-4567`), or `null` when it does not start with a plus. */
function internationalForm(text: string): string | null {
    const trimmed = text.trimStart();
    return trimmed.startsWith('+') ? `+${trimmed.replaceAll(/\D/g, '')}` : null;
}

@Component({
    selector: 'ui-phone-input',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        FormsModule,
        InputComponent,
        InputGroupComponent,
        InputGroupAddonComponent,
        PopoverComponent,
        PopoverTriggerComponent,
        PopoverContentComponent,
        InputMaskDirective,
    ],
    providers: [
        {
            provide: NG_VALUE_ACCESSOR,
            useExisting: forwardRef(() => PhoneInputComponent),
            multi: true,
        },
        {
            provide: UI_INPUT_GROUP,
            useExisting: forwardRef(() => PhoneInputComponent),
        },
    ],
    templateUrl: './phone-input.component.html',
    host: { class: 'contents' },
})
export class PhoneInputComponent implements ControlValueAccessor {
    /** ISO 3166-1 alpha-2 code of the initially selected country. Defaults to `'US'`. */
    readonly defaultCountry = input<string>('US');
    /** Disables both the country selector and the number input. */
    readonly disabled = input<boolean>(false);
    /** Overrides the country's example placeholder. */
    readonly placeholder = input<string | undefined>(undefined);
    /** Extra CSS classes for the outer wrapper (the `ui-input-group`). */
    readonly class = input('');
    /** Visual style of the wrapping `ui-input-group`. */
    readonly variant = input<PhoneInputVariant>('outline');
    /** Country list shown in the dropdown. Defaults to {@link DEFAULT_COUNTRIES}. */
    readonly countries = input<PhoneCountry[]>(DEFAULT_COUNTRIES);
    /** `id` of the number field, so an external `<label for>` can reach it. */
    readonly elementId = input<string | undefined>(undefined);
    /** Accessible name of the number field, for use without a visible label. */
    readonly ariaLabel = input<string | undefined>(undefined);
    /**
     * The phone number as an E.164 string, as a two-way `model()`. Use it for
     * binding without forms.
     *
     * Being a `ModelSignal` is what makes this component a valid Signal Forms
     * `FormValueControl`, and it doubles as the `valueChange` output: Angular
     * derives the output from the model, so there is no separate declaration.
     * A write from outside stays silent; only a user edit emits. Note that
     * after a `writeValue` from a reactive form this still reads the pre-write
     * value — the rendered state is {@link selectedCountry} +
     * {@link nationalNumber}.
     */
    readonly value = model<string | null>(null);

    /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID` when not set. */
    readonly locale = input<LocaleInput<PhoneInputLocale>>();
    private readonly i18n = createLocaleBindings(this.locale, PHONE_INPUT_LOCALES);
    protected readonly t = this.i18n.t;
    protected readonly dir = this.i18n.dir;


    private readonly _selectedCountry = signal<PhoneCountry>(DEFAULT_COUNTRIES[0]);
    readonly selectedCountry = this._selectedCountry.asReadonly();

    private readonly _nationalNumber = signal<string>('');
    readonly nationalNumber = this._nationalNumber.asReadonly();

    private readonly _formDisabled = signal(false);
    private readonly _userPickedCountry = signal(false);
    private readonly _countryPickerOpen = signal(false);
    readonly countryPickerOpen = this._countryPickerOpen.asReadonly();
    /** The last value this component published, so reading it back through {@link value} is not mistaken for a write from outside. */
    private lastEmitted: string | undefined;
    private isFirstValueRun = true;
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private readonly _searchQuery = signal('');
    readonly searchQuery = this._searchQuery.asReadonly();

    readonly isDisabled = computed(() => this.disabled() || this._formDisabled());

    readonly effectivePlaceholder = computed(
        () => this.placeholder() ?? this.selectedCountry().placeholder ?? this.selectedCountry().mask
    );

    readonly filteredCountries = computed(() => {
        const q = this._searchQuery().toLowerCase();
        if (!q) return this.countries();
        return this.countries().filter(
            c => c.name.toLowerCase().includes(q) || c.dialCode.includes(q)
        );
    });

    readonly triggerClasses = computed(() =>
        cn(
            'flex items-center gap-1.5 px-2 py-1 rounded-s text-sm transition-colors',
            'hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            'disabled:pointer-events-none'
        )
    );

    private onChange: (value: string) => void = () => { };
    private onTouched: () => void = () => { };

    constructor() {
        // The value comes first: when it and `defaultCountry` change in the same tick, the new number
        // picks its country with the new default, and the effect below then finds nothing to move.
        effect(() => {
            const val = this.value();
            const isFirstRun = this.isFirstValueRun;
            this.isFirstValueRun = false;
            if (isFirstRun && val === null) return;
            untracked(() => {
                const isEcho = this.lastEmitted !== undefined && val === this.lastEmitted;
                // An echo is read once: the same value written later is a write from outside.
                this.lastEmitted = undefined;
                if (!isEcho) this.applyExternalValue(val ?? '');
            });
        });

        effect(() => {
            this.defaultCountry();
            this.countries();
            untracked(() => this._selectedCountry.set(this.resolveCountry(this.heldDialCode())));
        });

        // A pasted or autofilled `+` number has to be seen before the mask turns its dial code into digits of the national number.
        const host = this.host.nativeElement;
        host.addEventListener('paste', this.onInternationalPaste, { capture: true });
        host.addEventListener('input', this.onInternationalInput, { capture: true });
        inject(DestroyRef).onDestroy(() => {
            host.removeEventListener('paste', this.onInternationalPaste, { capture: true });
            host.removeEventListener('input', this.onInternationalInput, { capture: true });
        });
    }

    /** Classes for one row of the country dropdown, highlighting the row that matches the current selection so the active country is obvious on open. */
    countryRowClasses(country: PhoneCountry): string {
        return cn(
            'flex w-full items-center gap-2 px-3 py-2 text-start transition-colors',
            'hover:bg-accent focus-visible:bg-accent focus-visible:outline-none',
            country.code === this.selectedCountry().code && 'bg-accent/50'
        );
    }

    /**
     * Picks a country from the dropdown. Clears the national number — a number
     * entered under the old dial code is not valid under the new one — resets the
     * search box, closes the dropdown, and emits the (now empty) value. It also pins
     * the selection, so later {@link defaultCountry} changes no longer override the
     * user's choice.
     */
    selectCountry(country: PhoneCountry): void {
        this._userPickedCountry.set(true);
        this._selectedCountry.set(country);
        this._searchQuery.set('');
        this._countryPickerOpen.set(false);
        this._nationalNumber.set('');
        this.emitValue();
    }

    /** Follows the country dropdown opening and closing, so picking a country can close it. */
    onCountryPickerOpenChange(open: boolean): void {
        this._countryPickerOpen.set(open);
    }

    /** Updates the dropdown filter from the search box; matching is case-insensitive against both country name and dial code. */
    onSearchInput(event: Event): void {
        this._searchQuery.set((event.target as HTMLInputElement).value);
    }

    /** Handles edits to the number field and re-emits the combined E.164 value. Receives the raw (unmasked) digits from the mask directive, not the displayed text. */
    onNationalChange(raw: string): void {
        this._nationalNumber.set(raw);
        this.emitValue();
    }

    /**
     * Marks the control as touched when focus leaves the component, so a `required` validation
     * message appears at the usual time. Moving between the country button and the number field
     * stays inside it and does not count.
     */
    onBlur(event: FocusEvent): void {
        const next = event.relatedTarget;
        if (next instanceof Node && this.host.nativeElement.contains(next)) return;
        this.onTouched();
    }

    /**
     * `ControlValueAccessor` write — accepts an E.164 string and splits it into a
     * country and a national part, switching the selected country to match the
     * dial code. `null` or `''` clears the number but keeps the current country.
     */
    writeValue(value: string | null): void {
        this.applyExternalValue(value ?? '');
    }

    /** `ControlValueAccessor` hook. The registered callback receives the E.164 string (`''` when empty), the same payload as {@link valueChange}. */
    registerOnChange(fn: (value: string) => void): void {
        this.onChange = fn;
    }

    /** `ControlValueAccessor` hook; the registered callback fires on blur of the number field — see {@link onBlur}. */
    registerOnTouched(fn: () => void): void {
        this.onTouched = fn;
    }

    /** `ControlValueAccessor` hook for `FormControl.disable()`. Tracked separately from the {@link disabled} input — either one disables the control. */
    setDisabledState(isDisabled: boolean): void {
        this._formDisabled.set(isDisabled);
    }

    /**
     * The country a number under `dialCode` (any number when `null`) is shown with. One rule for
     * the creation, a later write, a changed `defaultCountry` and a replaced `countries` list:
     * a number keeps its dial code, so only countries sharing it qualify; among them the user's
     * own pick wins, then `defaultCountry`, then the first. The pick is looked up by code in the
     * current list, so a replaced list brings its own country objects without moving the selection.
     */
    private resolveCountry(dialCode: string | null): PhoneCountry {
        const all = this.countries();
        const sharing = dialCode ? all.filter(c => c.dialCode === dialCode) : all;
        const pool = sharing.length > 0 ? sharing : all;
        const current = this._selectedCountry().code;
        const picked = this._userPickedCountry() ? pool.find(c => c.code === current) : undefined;
        // A number under a dial code that the default does not share stays with the country it has.
        const keep = dialCode ? pool.find(c => c.code === current) : undefined;
        return picked ?? pool.find(c => c.code === this.defaultCountry()) ?? keep ?? pool[0] ?? this._selectedCountry();
    }

    /** The dial code the shown number is tied to; none while the field is empty, so an empty field may follow `defaultCountry`. */
    private heldDialCode(): string | null {
        return /\d/.test(this._nationalNumber()) ? this._selectedCountry().dialCode : null;
    }

    private applyExternalValue(value: string): void {
        if (!value) {
            this._nationalNumber.set('');
            return;
        }
        const split = splitE164(value, this.countries());
        if (!split) {
            this._nationalNumber.set(value);
            return;
        }
        const country = this.resolveCountry(split.dialCode);
        if (country.code !== this._selectedCountry().code) this._userPickedCountry.set(false);
        this._selectedCountry.set(country);
        this._nationalNumber.set(toNationalDigits(country, split.digits));
    }

    /**
     * Capture-phase `paste` handler: a `+` number on the clipboard replaces what the field holds
     * and is placed with its own country. The paste is cancelled, so it never reaches the mask as
     * digits of the national number, and what is pasted is read from the clipboard, not guessed
     * from the field it would have been inserted into.
     */
    private readonly onInternationalPaste = (event: ClipboardEvent): void => {
        const field = event.target;
        if (!(field instanceof HTMLInputElement) || field.type !== 'tel') return;
        const e164 = internationalForm(event.clipboardData?.getData('text') ?? '');
        if (!e164 || !splitE164(e164, this.countries())) return;
        event.preventDefault();
        this.placeWholeNumber(field, e164);
    };

    /**
     * Capture-phase `input` handler for a `+` number that arrives without a paste, which is what
     * autofill does. A `+` keyed in front of digits is an edit of the number, and a paste has been
     * dealt with by {@link onInternationalPaste}; both are left to the mask.
     */
    private readonly onInternationalInput = (event: Event): void => {
        const field = event.target;
        if (!(field instanceof HTMLInputElement) || field.type !== 'tel') return;
        const { inputType } = event as Partial<InputEvent>;
        if (inputType === 'insertText' || inputType === 'insertFromPaste' || inputType?.startsWith('delete')) return;
        const e164 = internationalForm(field.value);
        if (!e164 || !splitE164(e164, this.countries())) return;
        event.stopPropagation();
        this.placeWholeNumber(field, e164);
    };

    private placeWholeNumber(field: HTMLInputElement, e164: string): void {
        this.applyExternalValue(e164);
        // Once the new country's mask is rendered, the mask formats the digits and publishes them, even
        // when they are the ones already shown, which the model binding would not rewrite.
        afterNextRender(() => {
            field.value = this._nationalNumber();
            field.dispatchEvent(new Event('input', { bubbles: true }));
        }, { injector: this.injector });
    }

    /**
     * The one path a user-driven change takes: rebuild the E.164 string, notify
     * the form, then publish it through the {@link value} model, which emits
     * `valueChange` exactly once.
     */
    private emitValue(): void {
        const e164 = buildE164(this._selectedCountry(), this._nationalNumber());
        this.lastEmitted = e164;
        this.onChange(e164);
        this.value.set(e164);
    }
}
