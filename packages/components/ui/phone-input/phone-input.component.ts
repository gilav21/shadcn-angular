import {
    Component,
    ChangeDetectionStrategy,
    input,
    model,
    computed,
    signal,
    effect,
    untracked,
    forwardRef,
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

function buildE164(dialCode: string, masked: string): string {
    const digits = masked.replaceAll(/\D/g, '');
    return digits ? `${dialCode}${digits}` : '';
}

function findCountryByCode(countries: PhoneCountry[], code: string): PhoneCountry | undefined {
    return countries.find(c => c.code === code);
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

function parseE164(value: string, countries: PhoneCountry[], currentCountry: PhoneCountry): { country: PhoneCountry; national: string } {
    if (!value.startsWith('+')) {
        return { country: currentCountry, national: value };
    }
    const match = findCountryByLongestDialCode(value, countries);
    if (!match) return { country: currentCountry, national: value };
    if (match.dialCode === currentCountry.dialCode) {
        return { country: currentCountry, national: value.slice(currentCountry.dialCode.length) };
    }
    return { country: match, national: value.slice(match.dialCode.length) };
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
    /**
     * ISO 3166-1 alpha-2 code of the initially selected country. Defaults to `'US'`.
     * A number the field already holds keeps its dial code: a change here is not
     * applied to it, and clearing the number keeps the country it had.
     */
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
    private readonly _searchQuery = signal('');
    readonly searchQuery = this._searchQuery.asReadonly();

    /**
     * The number the field holds, whichever side gave it. {@link value} alone is
     * stale after a form write, and re-applying it would undo that write.
     */
    private number: string | null = null;
    /** An emission a form write replaced while it was being published; its echo is not applied. */
    private overruled: string | null = null;
    /** Dial code carried by that number, or `null` when it carried none. */
    private numberDialCode: string | null = null;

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
        effect(() => {
            if (this._userPickedCountry()) return;
            const found = findCountryByCode(this.countries(), this.defaultCountry()) ?? this.countries()[0];
            // A default picks among the countries sharing a number's dial code; it never changes the code.
            if (this.numberDialCode !== null && found.dialCode !== this.numberDialCode) return;
            this._selectedCountry.set(found);
        });

        // Runs for the component's own emissions too, which turns the mask's
        // formatted text back into digits.
        effect(() => {
            const next = this.value();
            const stale = next === this.overruled;
            this.overruled = null;
            if (next !== null && !stale) {
                untracked(() => this.take(next));
            }
        });

        // A new list carries its own country objects, and may split the same number differently.
        effect(() => {
            const countries = this.countries();
            untracked(() => {
                const same = findCountryByCode(countries, this._selectedCountry().code);
                if (same) this._selectedCountry.set(same);
                if (this.number !== null) this.applyExternalValue(this.number);
            });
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
     * search box, and emits the (now empty) value. It also pins the selection, so
     * later {@link defaultCountry} changes no longer override the user's choice.
     */
    selectCountry(country: PhoneCountry): void {
        this._userPickedCountry.set(true);
        this._selectedCountry.set(country);
        this._searchQuery.set('');
        this._nationalNumber.set('');
        this.emitValue();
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

    /** Marks the control as touched when the number field loses focus, so a `required` validation message appears at the usual time. */
    onBlur(): void {
        this.onTouched();
    }

    /**
     * `ControlValueAccessor` write — accepts an E.164 string and splits it into a
     * country and a national part, switching the selected country to match the
     * dial code. `null` or `''` clears the number but keeps the current country.
     */
    writeValue(value: string | null): void {
        this.take(value ?? '');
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

    private take(number: string): void {
        this.number = number;
        this.applyExternalValue(number);
    }

    private applyExternalValue(value: string): void {
        if (!value) {
            this.numberDialCode = null;
            this._nationalNumber.set('');
            return;
        }
        const { country, national } = parseE164(value, this.countries(), this._selectedCountry());
        this.numberDialCode = value.startsWith(country.dialCode) ? country.dialCode : null;
        this._selectedCountry.set(country);
        this._nationalNumber.set(national);
    }

    /**
     * The one path a user-driven change takes: rebuild the E.164 string, notify
     * the form, then publish it through the {@link value} model, which emits
     * `valueChange` exactly once.
     */
    private emitValue(): void {
        const e164 = buildE164(this._selectedCountry().dialCode, this._nationalNumber());
        this.number = e164;
        this.numberDialCode = e164 ? this._selectedCountry().dialCode : null;
        this.onChange(e164);
        // Only a change of `value` echoes, so only then is there one to skip.
        if (this.number !== e164 && this.value() !== e164) this.overruled = e164;
        this.value.set(e164);
    }
}
