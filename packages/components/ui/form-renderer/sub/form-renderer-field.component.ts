import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    input,
    reflectComponentType,
    untracked,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { cn } from '../../../lib/utils';
import { isBuiltInFieldType, resolveLocalizedText, type FormFieldOption } from '../../../lib/form-schema';
import { CheckboxComponent } from '../../checkbox';
import { ChipListComponent } from '../../chip-list';
import { ColorPickerComponent } from '../../color-picker';
import { CurrencyInputComponent } from '../../currency-input';
import { DatePickerComponent } from '../../date-picker';
import {
    FieldComponent,
    FieldDescriptionComponent,
    FieldErrorComponent,
    FieldLabelComponent,
    FieldLegendComponent,
    FieldSetComponent,
} from '../../field';
import { DurationInputComponent, type DurationUnit } from '../../duration-input';
import { FileUploadComponent, type FileUploadItem } from '../../file-upload';
import { InputComponent } from '../../input';
import { InputOTPComponent } from '../../input-otp';
import { NumberInputComponent } from '../../number-input';
import { PhoneInputComponent } from '../../phone-input';
import { RadioGroupComponent } from '../../radio-group';
import { RatingComponent } from '../../rating';
import { SelectComponent } from '../../select';
import { SignaturePadComponent } from '../../signature-pad';
import { SliderComponent } from '../../slider';
import { SwitchComponent } from '../../switch';
import { TextareaComponent } from '../../textarea';
import { TimePickerComponent } from '../../time-picker';
import { ToggleGroupComponent, type ToggleGroupItem } from '../../toggle-group';
import { UiComponentOutletDirective } from '../../component-outlet.directive';
import {
    dateToIsoDay,
    FORM_BUILT_IN_BINDINGS,
    FORM_CUSTOM_BINDING,
    isoDayToDate,
    maxFiles,
    optionFromKey,
    optionKey,
    type FormBuiltInBinding,
} from '../form-renderer.bindings';
import { FORM_RENDERER, type FormFieldModel } from '../form-renderer.context';
import type { FormFieldTemplateContext } from '../form-renderer.directives';

/**
 * A field drawn by the consumer's template: labelled by `<label for>` on
 * `ctx.id`, wired by the template itself, and "required" said in the label
 * text, because the renderer cannot know the template's role.
 */
const TEMPLATE_BINDING: FormBuiltInBinding = { labelling: 'label', target: '', ariaRequired: false };

/**
 * One field of `<ui-form-renderer>`: its label, control, description and
 * errors, wired for assistive technology. Rendered by the form; not used on
 * its own.
 */
@Component({
    selector: 'ui-form-renderer-field',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        CheckboxComponent, ChipListComponent, ColorPickerComponent, CurrencyInputComponent, DatePickerComponent,
        DurationInputComponent, FileUploadComponent, InputComponent, InputOTPComponent, NumberInputComponent,
        PhoneInputComponent, RadioGroupComponent, RatingComponent, SelectComponent, SignaturePadComponent,
        SliderComponent, SwitchComponent, TextareaComponent, TimePickerComponent, ToggleGroupComponent,
        UiComponentOutletDirective, NgTemplateOutlet, FieldComponent, FieldDescriptionComponent, FieldErrorComponent,
        FieldLabelComponent, FieldLegendComponent, FieldSetComponent,
    ],
    templateUrl: './form-renderer-field.component.html',
    styleUrl: './form-renderer-field.component.css',
    host: {
        'data-slot': 'form-renderer-field',
        '[attr.data-key]': 'model().key',
        '[attr.data-span]': 'model().field.node.span ?? 1',
        '[attr.data-invalid]': 'showErrors() ? "" : null',
        '[class]': 'classes()',
        '(focusin)': 'onFocusIn()',
        '(focusout)': 'onFocusOut($event)',
    },
})
export class FormRendererFieldComponent {
    /** The field's live state, built by the form. */
    readonly model = input.required<FormFieldModel>();
    /** Extra classes for the field's box. */
    readonly class = input('');

    private readonly form = inject(FORM_RENDERER);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly chipList = viewChild(ChipListComponent);
    private readonly fileUpload = viewChild(FileUploadComponent);

    protected readonly node = computed(() => this.model().field.node);
    protected readonly type = computed(() => this.node().type);
    protected readonly generation = computed(() => this.form.generationOf(this.model().key));
    /** The one generation shown, as a list for the template to key the controls on. */
    protected readonly generations = computed(() => [this.generation()]);
    /** The generation whose control holds focus: a rebuild removes that control, and its focus loss is not the user leaving. */
    private focusedGeneration: string | null = null;
    protected readonly customType = computed(() => this.form.fieldTypes().find((definition) => definition.type === this.type()));
    /** The consumer's `uiFormField` template for this type, which replaces the control. */
    protected readonly template = computed(() => this.form.fieldTemplates().get(this.type()));
    private readonly binding = computed<FormBuiltInBinding>(() => {
        const type = this.type();
        if (this.template()) return TEMPLATE_BINDING;
        return isBuiltInFieldType(type) ? FORM_BUILT_IN_BINDINGS[type] : FORM_CUSTOM_BINDING;
    });
    protected readonly labelling = computed(() => this.binding().labelling);

    protected readonly id = computed(() => `${this.form.idPrefix}-field-${this.model().index}`);
    protected readonly labelId = computed(() => `${this.id()}-label`);
    protected readonly descriptionId = computed(() => `${this.id()}-description`);
    protected readonly errorId = computed(() => `${this.id()}-error`);

    private readonly text = (value: Parameters<typeof resolveLocalizedText>[0]): string => resolveLocalizedText(value, this.form.textLocale());
    protected readonly label = computed(() => this.text(this.node().label));
    protected readonly description = computed(() => this.text(this.node().description));
    protected readonly placeholder = computed(() => this.text(this.node().placeholder));

    protected readonly classes = computed(() => cn(this.class()));
    protected readonly strings = this.form.strings;
    /** Whether "required" must be spoken from the label text, because the control cannot carry `aria-required`. */
    protected readonly requiredInText = computed(() => this.required() && !this.binding().ariaRequired);
    protected readonly required = computed(() => this.model().state().required);
    protected readonly disabled = computed(() => this.form.formDisabled() || !this.model().state().enabled);
    protected readonly errors = computed(() => this.model().errors());
    /** A submit touches every field, hidden ones too, so a field revealed after it shows its errors at once. */
    protected readonly showErrors = computed(() => this.model().touched() && this.errors().length > 0);
    protected readonly describedBy = computed(() => {
        const ids = [this.description() ? this.descriptionId() : '', this.showErrors() ? this.errorId() : ''].filter(Boolean);
        return ids.length > 0 ? ids.join(' ') : null;
    });

    protected readonly value = computed(() => this.model().value());
    protected readonly templateContext = computed<FormFieldTemplateContext>(() => ({
        $implicit: {
            value: this.value(),
            setValue: this.setValue,
            errors: this.errors(),
            invalid: this.showErrors(),
            id: this.id(),
            describedBy: this.describedBy(),
            required: this.required(),
            disabled: this.disabled(),
            field: this.node(),
        },
    }));
    private readonly setValue = (value: unknown): void => this.set(value);
    protected readonly textValue = computed(() => {
        const value = this.value();
        return typeof value === 'string' ? value : '';
    });
    protected readonly number = computed(() => {
        const value = this.value();
        return typeof value === 'number' ? value : null;
    });
    protected readonly checked = computed(() => this.value() === true);
    protected readonly list = computed<readonly unknown[]>(() => {
        const value = this.value();
        return Array.isArray(value) ? value : [];
    });
    protected readonly date = computed(() => isoDayToDate(this.value()));
    protected readonly nullableText = computed(() => {
        const value = this.value();
        return typeof value === 'string' ? value : null;
    });

    protected readonly options = computed<readonly FormFieldOption[]>(() => this.node().options ?? []);
    protected readonly optionValues = computed(() => this.options().map((option) => option.value));
    protected readonly optionKeys = computed(() => this.options().map((option) => optionKey(option.value)));
    protected readonly toggleItems = computed<ToggleGroupItem[]>(() =>
        this.options().map((option) => ({ value: optionKey(option.value), label: this.text(option.label), disabled: option.disabled })),
    );
    protected readonly optionLabel = (value: unknown): string => {
        const option = this.options().find((candidate) => candidate.value === value || optionKey(candidate.value) === value);
        return option ? this.text(option.label) : String(value);
    };
    protected readonly optionDisabled = (value: unknown): boolean =>
        this.options().some((option) => (option.value === value || optionKey(option.value) === value) && option.disabled === true);
    protected readonly selectedKey = computed<string | undefined>(() => (this.value() === null || this.value() === undefined ? undefined : optionKey(this.value())));
    protected readonly toggleValue = computed<string | string[] | undefined>(() => {
        const value = this.value();
        return Array.isArray(value) ? value.map(optionKey) : this.selectedKey();
    });
    protected readonly multipleToggle = computed(() => this.prop('type') === 'multiple');
    protected readonly maxFiles = computed(() => maxFiles(this.node()));

    /** The custom type's inputs: the value under its binding's name, then the schema's `props` the component declares. */
    protected readonly customInputs = computed<Record<string, unknown>>(() => {
        const definition = this.customType();
        if (!definition) return {};
        const declared = new Set(reflectComponentType(definition.component)?.inputs.map((entry) => entry.templateName) ?? []);
        const binding = definition.valueBinding ?? {};
        const inputs: Record<string, unknown> = {};
        for (const [name, value] of Object.entries(this.node().props ?? {})) {
            if (declared.has(name)) inputs[name] = value;
        }
        if (declared.has('disabled')) inputs['disabled'] = this.disabled();
        inputs[binding.input ?? 'value'] = binding.toControl ? binding.toControl(this.value()) : this.value();
        return inputs;
    });
    protected readonly customOutputs = computed<Record<string, (value: never) => void>>(() => {
        const binding = this.customType()?.valueBinding ?? {};
        return { [binding.output ?? 'valueChange']: (value: unknown) => this.set(binding.fromControl ? binding.fromControl(value) : value) };
    });

    /** The chip list is ControlValueAccessor-only: it has no input for its chips. */
    protected readonly writeChips = effect(() => {
        const chips = this.chipList();
        if (chips) chips.writeValue(this.list().map(String));
    });
    /** The file upload has no input for its files either: it lists the value's own, so what it shows is what the form submits. */
    protected readonly writeFiles = effect(() => {
        const upload = this.fileUpload();
        if (!upload) return;
        const held = this.list().filter((item): item is File => item instanceof File);
        untracked(() => {
            const shown = upload.files().map((item) => item.file);
            // The files the user just picked are already listed, with their progress and preview: leave them.
            if (shown.length === held.length && shown.every((file, index) => file === held[index])) return;
            upload.files.set(held.map((file, index): FileUploadItem => ({ file, id: `${this.id()}-file-${index}`, progress: 0, status: 'pending' })));
        });
    });
    /**
     * The controls do not all take an id or ARIA inputs, so the field writes them
     * onto the element the label names, again after every rebuild.
     */
    protected readonly wireControl = afterRenderEffect({
        write: () => {
            this.generation();
            this.wireTarget();
        },
    });

    /** A schema `props` entry, for the controls' optional inputs. */
    protected prop(name: string): unknown {
        return this.node().props?.[name];
    }

    protected numberProp(name: string): number | undefined {
        const value = this.prop(name);
        return typeof value === 'number' ? value : undefined;
    }

    protected textProp(name: string): string | undefined {
        const value = this.prop(name);
        return typeof value === 'string' ? value : undefined;
    }

    protected flagProp(name: string): boolean {
        return this.prop(name) === true;
    }

    protected listProp<T>(name: string): T[] | undefined {
        const value = this.prop(name);
        return Array.isArray(value) ? (value as T[]) : undefined;
    }

    /** Memoized: a fresh default list on every check would re-run everything the control derives from it. */
    protected readonly presets = computed(() => this.listProp<string>('presets') ?? []);
    protected readonly durationUnits = computed<readonly DurationUnit[]>(() => this.listProp<DurationUnit>('units') ?? ['hours', 'minutes']);

    protected set(value: unknown): void {
        this.form.setFieldValue(this.model().key, value);
    }

    protected setDate(date: Date | null): void {
        this.set(dateToIsoDay(date));
    }

    protected setNumber(value: number | null | undefined): void {
        this.set(typeof value === 'number' && !Number.isNaN(value) ? value : null);
    }

    protected setOption(key: unknown): void {
        this.set(optionFromKey(this.node(), key)?.value ?? null);
    }

    protected setOptions(keys: string | string[] | undefined): void {
        if (Array.isArray(keys)) {
            this.set(keys.map((key) => optionFromKey(this.node(), key)?.value ?? key));
        } else {
            this.setOption(keys);
        }
    }

    protected toggleItem(value: unknown, on: boolean): void {
        const others = this.list().filter((item) => item !== value);
        // Keep the options' order, whatever order the boxes were ticked in.
        const next = on ? this.optionValues().filter((option) => option === value || others.includes(option)) : others;
        this.set(next);
    }

    protected isTicked(value: unknown): boolean {
        return this.list().includes(value);
    }

    protected setChips(chips: readonly string[]): void {
        this.set([...chips]);
    }

    /**
     * The chip list has already added or removed the chip, at the place the user chose: the value copies its list.
     * Rebuilding it from the chip's text would drop another copy of a repeated chip.
     */
    protected syncChips(): void {
        const chips = this.chipList()?.chips();
        if (chips) this.setChips(chips);
    }

    protected setFiles(items: readonly FileUploadItem[]): void {
        this.set(items.map((item) => item.file));
    }

    protected onFocusIn(): void {
        this.focusedGeneration = this.generation();
    }

    /** Touched when focus leaves the field, not when it moves between the field's own parts (checkboxes, segments, a popover). */
    protected onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        if (next instanceof Node && this.host.nativeElement.contains(next)) return;
        const removed = this.focusedGeneration !== null && this.focusedGeneration !== this.generation();
        this.focusedGeneration = null;
        if (removed) return;
        this.form.touchField(this.model().key);
    }

    /**
     * A group's description and error describe its `<fieldset>`; a labelled
     * control takes the id its `<label for>` names and is described itself.
     * Either way the element that holds the value reports invalid and required.
     */
    private wireTarget(): void {
        const root = this.host.nativeElement;
        const group = this.labelling() === 'group' ? root.querySelector('fieldset') : null;
        if (group) {
            setAttribute(group, 'aria-describedby', this.describedBy());
            group.setAttribute('aria-invalid', String(this.showErrors()));
        }
        const selector = this.binding().target;
        const element = selector ? root.querySelector<HTMLElement>(`[data-slot="form-renderer-control"] :is(${selector})`) : null;
        if (!element) return;
        if (!group) {
            element.id = this.id();
            // A control that names itself (a placeholder, "Amount") would hide the label: labelledby outranks aria-label.
            // A button's text is its value (a date, a hex), which labelledby would replace: it names itself after the label.
            element.setAttribute('aria-labelledby', element.tagName === 'BUTTON' ? `${this.labelId()} ${this.id()}` : this.labelId());
            setAttribute(element, 'aria-describedby', this.describedBy());
        }
        element.setAttribute('aria-invalid', String(this.showErrors()));
        if (this.binding().ariaRequired) element.setAttribute('aria-required', String(this.required()));
    }
}

function setAttribute(element: HTMLElement, name: string, value: string | null): void {
    if (value === null) element.removeAttribute(name);
    else element.setAttribute(name, value);
}
