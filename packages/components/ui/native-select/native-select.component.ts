import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  signal,
  forwardRef,
  inject,
  ElementRef,
  ViewChild,
  AfterContentChecked,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { cn } from '../../lib/utils';

/**
 * NativeSelect - Styled native select element
 * 
 * Usage:
 * <ui-native-select>
 *   <option value="">Select an option</option>
 *   <option value="1">Option 1</option>
 *   <option value="2">Option 2</option>
 * </ui-native-select>
 */
@Component({
  selector: 'ui-native-select',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => NativeSelectComponent),
      multi: true,
    },
  ],
  templateUrl: './native-select.component.html',
  styleUrl: './native-select.component.css',
  host: {
    class: 'contents',
    '[attr.aria-label]': 'null',
  },
})
export class NativeSelectComponent implements ControlValueAccessor, AfterContentChecked {
  @ViewChild('select') selectEl!: ElementRef<HTMLSelectElement>;

  /** Extra classes merged onto the inner `<select>`, not onto the positioning wrapper that holds the chevron. */
  class = input('');
  /** Accessible name, camelCase form: `[ariaLabel]="'Country'"`. */
  readonly ariaLabel = input<string | undefined>(undefined);
  /**
   * An accessible name written the native way — `aria-label="Country"`. The host is
   * a `display: contents` wrapper, so an aria-label left on it never reaches the
   * inner `<select>`, which stayed nameless (axe `select-name`). Read off the host
   * here and moved to the real control (the host binding above strips it).
   */
  private readonly hostAriaLabel =
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.getAttribute('aria-label') ?? undefined;
  /** The name actually applied to the inner `<select>`, from either spelling. */
  readonly resolvedAriaLabel = computed(() => this.ariaLabel() ?? this.hostAriaLabel);
  /** Control height, applied as `data-size` on the `<select>` and styled from the component stylesheet. */
  size = input<'sm' | 'default'>('default');
  /**
   * Disables the select. OR-ed with the state pushed by
   * {@link setDisabledState}, so a reactive-forms `disable()` also wins; the
   * wrapper is dimmed either way.
   */
  disabled = input(false);
  /** Marks the control invalid: adds the destructive ring/border and sets `aria-invalid` (omitted entirely when `false`). */
  invalid = input(false);

  protected innerValue = signal('');
  /**
   * True while the value the form last wrote is still the one to show: set by
   * {@link writeValue}, cleared by the user's own pick. A pick is already on
   * screen and a one-way binding (`[ngModel]="''"`) never echoes it back, so
   * re-applying it later would resurrect a choice the host has since discarded.
   * The cost: options re-created after a pick are not re-selected for it, which
   * is how a select behaved before this flag existed.
   */
  private applyWritten = false;

  private readonly formDisabled = signal(false);
  isDisabled = computed(() => this.disabled() || this.formDisabled());
  onChange: (value: string) => void = () => { };
  onTouched: () => void = () => { };

  classes = computed(() => cn(
    'border-input placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground',
    'w-full min-w-0 appearance-none rounded-md border bg-transparent text-sm shadow-xs',
    'transition-[color,box-shadow] outline-none',
    'disabled:pointer-events-none disabled:cursor-not-allowed',
    'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
    this.invalid() && 'ring-destructive/20 border-destructive',
    this.class()
  ));

  /**
   * The `[value]` binding only runs when the stored value changes, but the
   * projected `<option>`s can arrive later or be re-rendered (an `@for` over
   * data still loading or refetched). A value written before its option exists
   * matches nothing, and the browser then selects the first option once the
   * options land, so the select would show one choice while the form holds
   * another. Re-applying the written value after a content check keeps the two
   * in step. It does nothing while no option carries the value: forcing it
   * would blank the select (`selectedIndex = -1`) after the picked option was
   * removed and the browser fell back to its first option. The select then
   * shows that fallback while the form keeps the old value, which is a gap the
   * owner of the options has to close by writing the form value.
   */
  ngAfterContentChecked(): void {
    const el = this.selectEl?.nativeElement;
    const value = this.innerValue();
    if (!this.applyWritten || !el || el.value === value) return;
    // Array.from, not for-of: HTMLOptionsCollection is only iterable with the dom.iterable lib, which a consumer's tsconfig may not include.
    if (Array.from(el.options).some(option => option.value === value)) el.value = value;
  }

  /**
   * A pick can start before `change` fires (some browsers move the value on
   * arrow keys), and a content check in between must not snap it back to the
   * written value. The form is still notified from {@link onSelectChange}.
   */
  onSelectInput(): void {
    this.applyWritten = false;
  }

  /** Reads the newly picked option's value off the native `change` event, stores it and notifies the form. Touched is raised separately on blur. */
  onSelectChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.applyWritten = false;
    this.innerValue.set(value);
    this.onChange(value);
  }

  /** Pushes a form value into the `<select>`, coercing `null`/`undefined` to `''` so it falls back to the empty/placeholder option. */
  writeValue(value: string): void {
    this.applyWritten = true;
    this.innerValue.set(String(value ?? ''));
  }

  /** Stores the form's change callback, invoked from {@link onSelectChange}. */
  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  /** Stores the form's touched callback, which the template invokes on the `<select>`'s blur. */
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  /** Records the form's disabled state separately from the {@link disabled} input; either one disables the select. */
  setDisabledState(isDisabled: boolean): void {
    this.formDisabled.set(isDisabled);
  }
}
