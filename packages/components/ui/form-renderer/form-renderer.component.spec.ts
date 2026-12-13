import { Component, computed, input, output, signal, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { formSchemaValidator } from '../../lib/form-schema-reactive';
import { defaultFormValue, pruneHiddenValues, validateFormValue, type BuiltInFormFieldType, type FormNode, type FormCustomValidator, type FormFieldTypeDefinition, type FormSchema, type FormValue } from '../../lib/form-schema';
import { CheckboxComponent } from '../checkbox';
import { ChipListComponent } from '../chip-list';
import { ColorPickerComponent } from '../color-picker';
import { CurrencyInputComponent } from '../currency-input';
import { DatePickerComponent } from '../date-picker';
import { DurationInputComponent } from '../duration-input';
import { FileUploadComponent } from '../file-upload';
import { InputComponent } from '../input';
import { InputOTPComponent } from '../input-otp';
import { NumberInputComponent } from '../number-input';
import { PhoneInputComponent } from '../phone-input';
import { RadioGroupComponent } from '../radio-group';
import { RatingComponent } from '../rating';
import { SelectComponent } from '../select';
import { SeparatorComponent } from '../separator';
import { SignaturePadComponent } from '../signature-pad';
import { SliderComponent } from '../slider';
import { SwitchComponent } from '../switch';
import { TextareaComponent } from '../textarea';
import { TimePickerComponent } from '../time-picker';
import { ToggleGroupComponent } from '../toggle-group';
import { FORM_BUILT_IN_BINDINGS } from './form-renderer.bindings';
import { FormRendererComponent } from './form-renderer.component';
import { FormFieldTemplateDirective } from './form-renderer.directives';
import { FORM_RENDERER_LOCALES, type FormRendererLocale } from './form-renderer.locales';
import type { LocaleInput } from '../../lib/i18n';
import { FormRendererActionsComponent } from './sub/form-renderer-actions.component';
import { INSURANCE_CLAIM } from './__fixtures__/insurance-claim';
import { JOB_APPLICATION } from './__fixtures__/job-application';

@Component({
    imports: [FormRendererComponent],
    template: `
        <ui-form-renderer
            [schema]="schema()"
            [(value)]="value"
            [fieldTypes]="fieldTypes()"
            [keepHiddenValues]="keepHiddenValues()"
            [validators]="validators()"
            (formSubmit)="submitted.push($event)"
        />
    `,
})
class Host {
    readonly schema = signal<FormSchema>(JOB_APPLICATION);
    readonly fieldTypes = signal<readonly FormFieldTypeDefinition[]>([]);
    readonly validators = signal<Readonly<Record<string, FormCustomValidator>>>({});
    readonly value = signal<FormValue>({});
    readonly keepHiddenValues = signal(false);
    readonly submitted: FormValue[] = [];
}

/** The fixture the helpers read; any host component. */
let fixture: ComponentFixture<unknown>;

async function render(schema: FormSchema = JOB_APPLICATION, value: FormValue = {}): Promise<Host> {
    const created = TestBed.createComponent(Host);
    fixture = created;
    created.componentInstance.schema.set(schema);
    created.componentInstance.value.set(value);
    await settle();
    return created.componentInstance;
}

async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
const renderer = (): FormRendererComponent => fixture.debugElement.query(By.directive(FormRendererComponent)).componentInstance as FormRendererComponent;
const fieldOf = (key: string): HTMLElement | null => root().querySelector(`[data-slot="form-renderer-field"][data-key="${CSS.escape(key)}"]`);
const controlIn = <T>(key: string, type: Type<T>): T[] =>
    fixture.debugElement.queryAll(By.directive(type))
        .filter((debug) => debug.nativeElement.closest('[data-slot="form-renderer-field"]') === fieldOf(key))
        .map((debug) => debug.componentInstance as T);
const labelText = (key: string): string => fieldOf(key)?.querySelector(':is([data-slot="field-label"], [data-slot="field-legend"])')?.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '';
const nativeIn = (key: string, selector = 'input'): HTMLInputElement => fieldOf(key)?.querySelector(selector) as HTMLInputElement;

/** The accessible name by accname precedence: `aria-labelledby`, then `aria-label`, then the `<label>`s. */
function accessibleName(element: HTMLElement): string {
    const ids = element.getAttribute('aria-labelledby');
    const ariaLabel = element.getAttribute('aria-label');
    let name: string;
    if (ids) name = ids.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    else if (ariaLabel) name = ariaLabel;
    else name = Array.from((element as HTMLInputElement).labels ?? []).map((label) => label.textContent ?? '').join(' ');
    return name.replaceAll(/\s+/g, ' ').trim();
}

/**
 * The field's `<label for>` names an element inside its control; that element's
 * accessible name is the field label; and it says required: by `aria-required`
 * where its role takes it, else in its name.
 */
function labelNamesRequiredControl(key: string): boolean {
    const label = fieldOf(key)?.querySelector('label');
    const target = label?.htmlFor ? document.getElementById(label.htmlFor) : null;
    if (!target?.closest(`[data-slot="form-renderer-field"][data-key="${key}"] [data-slot="form-renderer-control"]`)) return false;
    const name = accessibleName(target);
    if (name.split(' ')[0] !== key) return false;
    return FORM_BUILT_IN_BINDINGS[key as BuiltInFormFieldType].ariaRequired
        ? target.getAttribute('aria-required') === 'true'
        : !target.hasAttribute('aria-required') && name.includes('(required)');
}

async function type(key: string, text: string, selector = 'input'): Promise<void> {
    const input = nativeIn(key, selector);
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
}

async function blur(key: string): Promise<void> {
    fieldOf(key)?.querySelector('input, textarea, button')?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await settle();
}

afterEach(() => TestBed.resetTestingModule());

describe('T-1 rendering', () => {
    it('job application renders every field with the mapped control, label, description, placeholder, default', async () => {
        await render();
        const expected: [string, Type<unknown>][] = [
            ['firstName', InputComponent], ['lastName', InputComponent], ['email', InputComponent], ['phone', PhoneInputComponent],
            ['dateOfBirth', DatePickerComponent], ['yearsExperience', NumberInputComponent], ['cv', FileUploadComponent],
            ['skills', CheckboxComponent], ['portfolio', InputComponent], ['coverLetter', TextareaComponent], ['needsVisa', SwitchComponent],
        ];
        for (const [key, control] of expected) {
            expect(controlIn(key, control).length, key).toBeGreaterThan(0);
        }
        expect(fieldOf('visaType')).toBeNull();
        expect(controlIn('skills', CheckboxComponent).map((box) => box.checked())).toEqual([true, false, false, false]);

        expect(labelText('firstName')).toBe('First name *');
        expect(labelText('portfolio')).toBe('Portfolio');
        expect(fieldOf('email')?.querySelector('[data-slot="field-description"]')?.textContent?.trim()).toBe('We only use it to contact you about this role.');
        expect(nativeIn('firstName').placeholder).toBe('Ada');
        expect(nativeIn('yearsExperience').value).toBe('3');

        const section = root().querySelector('[data-slot="form-renderer-section"]');
        expect(section?.querySelector('[data-slot="field-legend"]')?.textContent?.trim()).toBe('Personal details');
        expect(section?.querySelectorAll('[data-slot="form-renderer-field"]')).toHaveLength(6);
        expect(root().querySelector('[data-slot="form-renderer-heading"]')?.textContent?.trim()).toBe('Your experience');
        expect(fixture.debugElement.queryAll(By.directive(SeparatorComponent))).toHaveLength(1);
        expect(root().querySelector('[data-slot="form-renderer-title"]')?.textContent?.trim()).toBe('Apply: Senior Frontend Engineer');
    });

    it('every built-in type maps to its control', async () => {
        const options = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }];
        const types: [string, Type<unknown>][] = [
            ['text', InputComponent], ['email', InputComponent], ['url', InputComponent], ['password', InputComponent],
            ['textarea', TextareaComponent], ['number', NumberInputComponent], ['currency', CurrencyInputComponent],
            ['phone', PhoneInputComponent], ['date', DatePickerComponent], ['time', TimePickerComponent],
            ['duration', DurationInputComponent], ['select', SelectComponent], ['radio', RadioGroupComponent],
            ['checkbox', CheckboxComponent], ['switch', SwitchComponent], ['checkboxes', CheckboxComponent],
            ['tags', ChipListComponent], ['slider', SliderComponent], ['rating', RatingComponent], ['color', ColorPickerComponent],
            ['otp', InputOTPComponent], ['signature', SignaturePadComponent], ['file', FileUploadComponent], ['toggle-group', ToggleGroupComponent],
        ];
        const everyType: FormSchema = {
            version: 1,
            description: 'Every built-in type, each required.',
            nodes: [
                { kind: 'text', text: 'Fill in every field.' },
                ...types.map(([fieldType]): FormNode => ({ kind: 'field', key: fieldType, type: fieldType, label: fieldType, options, validators: [{ kind: 'required' }] })),
            ],
        };
        const host = await render(everyType);
        for (const [key, control] of types) {
            expect(controlIn(key, control).length, key).toBeGreaterThan(0);
        }
        // No control writes a value of its own on first render: a picker's starting colour would pass `required` untouched.
        expect(host.value()).toEqual(defaultFormValue(everyType));
        controlIn('color', ColorPickerComponent)[0].colorChange.emit('#ff0000');
        await settle();
        expect(host.value()['color']).toBe('#ff0000');
        expect(controlIn('checkboxes', CheckboxComponent)).toHaveLength(2);
        expect(['email', 'url', 'password'].map((key) => controlIn(key, InputComponent)[0].type())).toEqual(['email', 'url', 'password']);
        expect(root().querySelector('[data-slot="form-renderer-text"]')?.textContent?.trim()).toBe('Fill in every field.');
        expect(root().querySelector('[data-slot="form-renderer-description"]')?.textContent?.trim()).toBe('Every built-in type, each required.');

        const labelled = types.map(([key]) => key).filter((key) => FORM_BUILT_IN_BINDINGS[key as BuiltInFormFieldType].labelling !== 'group');
        expect(labelled.filter((key) => !labelNamesRequiredControl(key))).toEqual([]);
        // A reset rebuilds every control; the new elements must be wired again.
        renderer().reset();
        await settle();
        expect(labelled.filter((key) => !labelNamesRequiredControl(key))).toEqual([]);
        // A colour the field already holds is the one its picker shows, so the next drag starts from it.
        const palette = await render({ version: 1, nodes: [
            { kind: 'field', key: 'brand', type: 'color', label: 'Brand', defaultValue: '#ff0000' },
            { kind: 'field', key: 'born', type: 'date', label: 'Born', defaultValue: '1985-06-01' },
        ] });
        expect(controlIn('brand', ColorPickerComponent)[0].currentColor()).toBe('#ff0000');
        // A picker's button shows the value: its name says the label and then the value.
        const buttonName = (key: string): string => accessibleName(nativeIn(key, '[data-slot="form-renderer-control"] button'));
        expect(buttonName('brand')).toBe('Brand #ff0000');
        expect(buttonName('born')).toMatch(/^Born \S.*1985/);
        // Cleared while focus is in it, the picker (which keeps showing a colour it is told is '') is rebuilt without it.
        nativeIn('brand', '[data-slot="form-renderer-control"] button').focus();
        palette.value.set({ ...palette.value(), brand: '' });
        await settle();
        expect([palette.value()['brand'], controlIn('brand', ColorPickerComponent)[0].currentColor()]).toEqual(['', '#000000']);
    });

    it('an empty schema renders no fields and a valid form', async () => {
        // Even bound to null (data not loaded yet), its value is a record.
        const host = await render({ version: 1, nodes: [] }, null as unknown as FormValue);
        expect(root().querySelectorAll('[data-slot="form-renderer-field"]')).toHaveLength(0);
        expect(renderer().valid()).toBe(true);
        expect(host.value()).toEqual({});
    });
});

describe('T-2 value', () => {
    it('value is typed per field type and external writes update controls', async () => {
        const host = await render();
        expect(host.value()).toMatchObject({ firstName: '', yearsExperience: 3, skills: ['angular'], needsVisa: false, cv: [], dateOfBirth: null });

        await type('firstName', 'Ada');
        await type('yearsExperience', '12');
        controlIn('dateOfBirth', DatePickerComponent)[0].dateChange.emit(new Date(1990, 11, 10));
        controlIn('skills', CheckboxComponent)[1].checked.set(true);
        controlIn('needsVisa', SwitchComponent)[0].checked.set(true);
        await settle();
        expect(host.value()).toMatchObject({ firstName: 'Ada', yearsExperience: 12, dateOfBirth: '1990-12-10', skills: ['angular', 'typescript'], needsVisa: true });
        expect(typeof host.value()['yearsExperience']).toBe('number');

        const cv = new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' });
        controlIn('cv', FileUploadComponent)[0].filesChange.emit([{ file: cv, id: '1', progress: 0, status: 'pending' }]);
        await settle();
        expect(host.value()['cv']).toEqual([cv]);

        host.value.set({ ...host.value(), firstName: 'Grace', yearsExperience: 7, dateOfBirth: '1985-06-01', skills: ['css'], needsVisa: false });
        await settle();
        expect(nativeIn('firstName').value).toBe('Grace');
        expect(nativeIn('yearsExperience').value).toBe('7');
        expect(controlIn('dateOfBirth', DatePickerComponent)[0].date()).toEqual(new Date(1985, 5, 1));
        // A year before 1000 (an archive's dates) keeps its own four digits both ways.
        const early = new Date(2000, 0, 1);
        early.setFullYear(999, 5, 5);
        controlIn('dateOfBirth', DatePickerComponent)[0].dateChange.emit(early);
        await settle();
        expect(host.value()['dateOfBirth']).toBe('0999-06-05');
        host.value.set({ ...host.value(), dateOfBirth: '0050-03-01' });
        await settle();
        expect(controlIn('dateOfBirth', DatePickerComponent)[0].date()?.getFullYear()).toBe(50);
        // A day that does not exist (a stale answer) shows no date, not the day it would roll over to.
        host.value.set({ ...host.value(), dateOfBirth: '2026-02-31' });
        await settle();
        expect(controlIn('dateOfBirth', DatePickerComponent)[0].date()).toBeNull();
        expect(controlIn('skills', CheckboxComponent).map((box) => box.checked())).toEqual([false, false, true, false]);
        expect(controlIn('needsVisa', SwitchComponent)[0].checked()).toBe(false);

        // An equal copy, as a store or a spreading valueChange handler hands back, keeps the controls (and focus).
        const firstName = controlIn('firstName', InputComponent)[0];
        const skills = controlIn('skills', CheckboxComponent)[0];
        host.value.set({ ...host.value() });
        await settle();
        expect(controlIn('firstName', InputComponent)[0]).toBe(firstName);
        // A deep copy (a store that clones) rebuilds only what it changed, its copied CV: the field being typed in keeps its control.
        host.value.set(structuredClone(host.value()));
        await settle();
        expect([controlIn('firstName', InputComponent)[0], controlIn('skills', CheckboxComponent)[0]]).toEqual([firstName, skills]);
        // A parent that filters what is typed, answering each keystroke in its valueChange handler before the next render.
        const filtered = (name: unknown): unknown => {
            if (name === '') return null;
            return typeof name === 'string' ? name.replaceAll('!', '').toUpperCase() : name;
        };
        const filter = renderer().value.subscribe((value) => {
            const kept = filtered(value['firstName']);
            if (kept !== value['firstName']) host.value.set({ ...value, firstName: kept });
        });
        const typeName = (text: string, caret: number): void => {
            const input = nativeIn('firstName');
            input.value = text;
            input.setSelectionRange(caret, caret);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        nativeIn('firstName').focus();
        // Rewritten (uppercased), the value reaches the control through its binding: the control, with its focus, stays.
        typeName('Grace h', 7);
        await settle();
        expect([controlIn('firstName', InputComponent)[0] === firstName, document.activeElement === nativeIn('firstName'), nativeIn('firstName').value])
            .toEqual([true, true, 'GRACE H']);
        // A later outside write back to the value before that keystroke rejects nothing: the binding shows it too.
        host.value.set({ ...host.value(), firstName: 'Grace' });
        await settle();
        expect([controlIn('firstName', InputComponent)[0] === firstName, nativeIn('firstName').value]).toEqual([true, 'Grace']);
        typeName('GRACE H', 7);
        await settle();
        // Once that keystroke is rendered, a write back to the value before it rejects nothing either.
        host.value.set({ ...host.value(), firstName: 'Grace' });
        await settle();
        expect([controlIn('firstName', InputComponent)[0] === firstName, nativeIn('firstName').value]).toEqual([true, 'Grace']);
        typeName('GRACE H', 7);
        await settle();
        // Rejected, the value is the one the control was bound to: only a new control shows it, and focus and caret go back to it.
        typeName('GRACE! H', 6);
        await settle();
        const typedIn = nativeIn('firstName');
        expect([typedIn.value, document.activeElement === typedIn, typedIn.selectionStart]).toEqual(['GRACE H', true, 6]);
        // Emptied, and stored as null: the control already shows nothing, so it stays, with its undo history.
        const emptied = controlIn('firstName', InputComponent)[0];
        typeName('', 0);
        await settle();
        filter.unsubscribe();
        expect([host.value()['firstName'], controlIn('firstName', InputComponent)[0] === emptied, document.activeElement === nativeIn('firstName')])
            .toEqual([null, true, true]);
        // On the server (no HTMLElement, no focus) an outside write still rebuilds what it changed.
        vi.stubGlobal('HTMLElement', undefined);
        host.value.set({ ...host.value(), firstName: 'Ada' });
        await settle();
        vi.unstubAllGlobals();
        expect([controlIn('firstName', InputComponent)[0] === firstName, nativeIn('firstName').value]).toEqual([false, 'Ada']);
    });

    it('option values keep their type, and an outside write reaches radio, select, toggle group, tags and file controls', async () => {
        const host = await render({
            version: 1,
            nodes: [
                { kind: 'field', key: 'teamSize', type: 'radio', label: 'Team size', options: [{ value: 5, label: 'Five' }, { value: 10, label: 'Ten' }] },
                { kind: 'field', key: 'level', type: 'select', label: 'Level', options: [{ value: 1, label: 'Junior' }, { value: 2, label: 'Senior' }] },
                { kind: 'field', key: 'days', type: 'toggle-group', label: 'Office days', props: { type: 'multiple' }, options: [{ value: 1, label: 'Mon' }, { value: 2, label: 'Tue' }] },
                { kind: 'field', key: 'keywords', type: 'tags', label: 'Keywords' },
                { kind: 'field', key: 'cv', type: 'file', label: 'CV' },
            ],
        });
        controlIn('teamSize', RadioGroupComponent)[0].value.set('10');
        controlIn('level', SelectComponent)[0].value.set(2);
        controlIn('days', ToggleGroupComponent)[0].value.set(['1', '2']);
        controlIn('keywords', ChipListComponent)[0].addChip('angular');
        const cv = new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' });
        controlIn('cv', FileUploadComponent)[0].addFiles([cv]);
        await settle();
        expect(host.value()).toEqual({ teamSize: 10, level: 2, days: [1, 2], keywords: ['angular'], cv: [cv] });

        // A restored draft: its file is listed although the user never picked it here.
        const letter = new File(['%PDF'], 'cover-letter.pdf', { type: 'application/pdf' });
        host.value.set({ teamSize: 5, level: 1, days: [2], keywords: ['css', 'html'], cv: [letter] });
        await settle();
        expect(controlIn('teamSize', RadioGroupComponent)[0].value()).toBe('5');
        // A chip the parent rejects later (a server check) is gone, and focus is back in the chip input, not on the
        // remove button that took its place.
        const chipInput = (): HTMLElement | null | undefined => fieldOf('keywords')?.querySelector<HTMLElement>('input');
        chipInput()?.focus();
        controlIn('keywords', ChipListComponent)[0].addChip('xml');
        await settle();
        host.value.set({ ...host.value(), keywords: ['css', 'html'] });
        await settle();
        expect([controlIn('keywords', ChipListComponent)[0].chips(), chipInput()?.matches(':focus')]).toEqual([['css', 'html'], true]);
        // Cleared from outside, the radio (which cannot clear itself) is rebuilt with no choice, though focus is in it.
        fieldOf('teamSize')?.querySelector<HTMLElement>('button, input')?.focus();
        host.value.set({ ...host.value(), teamSize: null });
        await settle();
        expect(controlIn('teamSize', RadioGroupComponent)[0].internalValue()).toBeNull();
        // So is a select, which ignores a cleared value too.
        fieldOf('level')?.querySelector<HTMLElement>('button')?.focus();
        host.value.set({ ...host.value(), level: null });
        await settle();
        expect(controlIn('level', SelectComponent)[0].internalValue()).toBeUndefined();
        host.value.set({ ...host.value(), teamSize: 5 });
        await settle();
        // The same when the write lacks keys and comes with new field types, so the schema effect fills it first.
        host.fieldTypes.set([]);
        host.value.set({ teamSize: null, days: [2], keywords: ['css', 'html'], cv: [letter] });
        await settle();
        expect(controlIn('teamSize', RadioGroupComponent)[0].internalValue()).toBeNull();
        host.value.set({ ...host.value(), teamSize: 5, level: 1 });
        await settle();
        expect(controlIn('level', SelectComponent)[0].value()).toBe(1);
        expect(controlIn('days', ToggleGroupComponent)[0].value()).toEqual(['2']);
        expect(controlIn('keywords', ChipListComponent)[0].chips()).toEqual(['css', 'html']);
        expect(controlIn('cv', FileUploadComponent)[0].files().map((item) => item.file)).toEqual([letter]);

        // A new schema keeps the files and drops tags it no longer allows; each control shows what the value holds.
        const allowed = [{ value: 'react', label: 'React' }];
        host.schema.set({ ...host.schema(), nodes: host.schema().nodes?.map((node) => (node.kind === 'field' && node.key === 'keywords' ? { ...node, options: allowed } : node)) });
        await settle();
        expect(host.value()).toMatchObject({ keywords: [], cv: [letter] });
        expect(controlIn('keywords', ChipListComponent)[0].chips()).toEqual([]);
        expect(controlIn('cv', FileUploadComponent)[0].files().map((item) => item.file)).toEqual([letter]);
        // The next respondent: schema and value replaced together. The radio, kept by its key, shows no choice from the last one.
        host.schema.set({ ...host.schema(), title: 'Second round' });
        host.value.set({});
        await settle();
        expect(host.value()).toMatchObject({ teamSize: null });
        expect(controlIn('teamSize', RadioGroupComponent)[0].internalValue()).toBeNull();
        // The same with a complete value, which leaves nothing to fill in: the radio shows the new respondent's (no) answer.
        controlIn('teamSize', RadioGroupComponent)[0].value.set('10');
        await settle();
        host.schema.set({ ...host.schema(), title: 'Third round' });
        host.value.set({ ...host.value(), teamSize: null });
        await settle();
        expect([host.value()['teamSize'], controlIn('teamSize', RadioGroupComponent)[0].internalValue()]).toEqual([null, null]);

        // With repeats allowed, removing one copy removes the one the user chose, and the order they built stays.
        const trip = await render({ version: 1, nodes: [{ kind: 'field', key: 'route', type: 'tags', label: 'Route', props: { allowDuplicates: true } }] }, { route: ['Haifa', 'Acre', 'Haifa'] });
        controlIn('route', ChipListComponent)[0].removeChip(0, new Event('click'));
        await settle();
        expect(trip.value()).toEqual({ route: ['Acre', 'Haifa'] });
        expect(controlIn('route', ChipListComponent)[0].chips()).toEqual(['Acre', 'Haifa']);
    });

    it('a value missing keys, at creation or written later, is filled from defaults; keys the schema lacks are dropped once on a schema switch', async () => {
        // yearsExperience held as undefined, as a Partial<T> model holds it, is missing too.
        const host = await render(JOB_APPLICATION, { firstName: 'Ada', yearsExperience: undefined, legacy: 'x' });
        expect(host.value()).toMatchObject({ firstName: 'Ada', yearsExperience: 3, legacy: 'x' });
        const emissions: FormValue[] = [];
        renderer().value.subscribe((value) => emissions.push(value));
        // yearsExperience turns from a number into a choice of ranges: 3 is none of them, so it starts empty, as the select shows it.
        const ranges = [{ value: '0-2', label: '0–2 years' }, { value: '3+', label: '3 years or more' }];
        host.schema.set({ version: 1, nodes: [
            { kind: 'field', key: 'firstName', type: 'text', label: 'First name' },
            { kind: 'field', key: 'age', type: 'number', label: 'Age', defaultValue: 30 },
            { kind: 'field', key: 'yearsExperience', type: 'select', label: 'Experience', options: ranges },
        ] });
        await settle();
        expect(host.value()).toEqual({ firstName: 'Ada', age: 30, yearsExperience: null });
        expect(emissions).toEqual([{ firstName: 'Ada', age: 30, yearsExperience: null }]);

        host.value.set({ firstName: 'Grace' });
        await settle();
        expect(host.value()).toEqual({ firstName: 'Grace', age: 30, yearsExperience: null });

        // Before the defaults are filled in, a missing key reads as empty, even one Object.prototype names.
        host.schema.set({ version: 1, nodes: [{ kind: 'field', key: 'toString', type: 'text', label: 'Note', validators: [{ kind: 'required' }] }] });
        await settle();
        renderer().value.set({});
        expect(Object.keys(renderer().errors())).toEqual(['toString']);

        // A binding that hands over null (data not loaded yet) is an empty form, filled from defaults, at creation and later.
        renderer().value.set(null as unknown as FormValue);
        await settle();
        expect(host.value()).toEqual({ toString: '' });
        const loading = await render(JOB_APPLICATION, null as unknown as FormValue);
        expect(loading.value()).toEqual(defaultFormValue(JOB_APPLICATION));
    });
});

@Component({
    imports: [FormRendererComponent],
    template: `<ui-form-renderer [schema]="schema()" [locale]="locale()" />`,
})
class LocaleHost {
    readonly schema = signal<FormSchema>(JOB_APPLICATION);
    readonly locale = signal<LocaleInput<FormRendererLocale>>('en');
}

async function renderLocalized(schema: FormSchema, locale: string): Promise<void> {
    const created = TestBed.createComponent(LocaleHost);
    fixture = created;
    created.componentInstance.schema.set(schema);
    created.componentInstance.locale.set(locale);
    await settle();
}

describe('T-4 validation display', () => {
    it('errors appear after touch/submit only, aria-invalid set, valid()/errors() match validateFormValue', async () => {
        const host = await render();
        expect(renderer().valid()).toBe(false);
        expect(root().querySelectorAll('[data-slot="field-error"]')).toHaveLength(0);
        expect(nativeIn('firstName').getAttribute('aria-invalid')).toBe('false');

        await blur('firstName');
        expect(fieldOf('firstName')?.querySelector('[data-slot="field-error"]')?.textContent?.trim()).toBe('This field is required');
        expect(nativeIn('firstName').getAttribute('aria-invalid')).toBe('true');
        expect(fieldOf('lastName')?.querySelector('[data-slot="field-error"]')).toBeNull();

        await type('email', 'ada@');
        await blur('email');
        expect(fieldOf('email')?.querySelector('[data-slot="field-error"]')?.textContent?.trim()).toBe('Enter a valid email address');

        expect(renderer().errors()).toEqual(validateFormValue(JOB_APPLICATION, host.value()));

        renderer().markAllTouched();
        await settle();
        expect(root().querySelectorAll('[data-slot="field-error"]')).toHaveLength(Object.keys(renderer().errors()).length);
    });

    it('a field revealed after a failed submit shows its error without being touched', async () => {
        await render();
        renderer().submit();
        await settle();
        controlIn('needsVisa', SwitchComponent)[0].checked.set(true);
        await settle();
        expect(fieldOf('visaType')?.querySelector('[data-slot="field-error"]')?.textContent?.trim()).toBe('This field is required');
    });

    it('a locale shows its field messages, and counts errors in its own plural forms', async () => {
        await renderLocalized(JOB_APPLICATION, 'he');
        renderer().markAllTouched();
        await settle();
        expect(fieldOf('firstName')?.querySelector('[data-slot="field-error"]')?.textContent?.trim()).toBe('שדה חובה');

        // Five fields: Russian's "many" form, which English rules would never pick.
        (fixture.componentInstance as LocaleHost).locale.set('ru');
        await settle();
        renderer().submit();
        await settle();
        expect(summaryText()).toBe('Нужно исправить 5 полей');

        // A stored value its control could not produce (a plan no longer offered) is explained in the form's language too.
        await renderLocalized({ version: 1, nodes: [{ kind: 'field', key: 'plan', type: 'select', label: 'תוכנית', options: [{ value: 'free', label: 'חינם' }] }] }, 'he');
        renderer().value.set({ plan: 'enterprise' });
        renderer().markAllTouched();
        await settle();
        expect(fieldOf('plan')?.querySelector('[data-slot="field-error"]')?.textContent?.trim()).toBe('הערך אינו מתאים לשדה');
    });
});

describe('T-5 conditional fields', () => {
    it('visa type appears only when visa needed; hidden values excluded unless keepHiddenValues; requiredWhen toggles required', async () => {
        const host = await render();
        expect(fieldOf('visaType')).toBeNull();
        expect(host.value()['visaType']).toBeNull();
        expect(Object.keys(renderer().errors())).not.toContain('visaType');
        controlIn('needsVisa', SwitchComponent)[0].checked.set(true);
        await settle();
        expect(fieldOf('visaType')).not.toBeNull();
        expect(Object.keys(renderer().errors())).toContain('visaType');
        expect(controlIn('visaType', SelectComponent)).toHaveLength(1);

        host.value.update((value) => ({ ...value, visaType: 'skilled' }));
        await settle();
        controlIn('needsVisa', SwitchComponent)[0].checked.set(false);
        await settle();
        expect(fieldOf('visaType')).toBeNull();
        expect(host.value()['visaType']).toBe('skilled');

        renderer().submit();
        await settle();
        expect(host.submitted).toEqual([]);
        expect(Object.keys(renderer().errors())).not.toContain('visaType');

        const filled = { ...host.value(), firstName: 'Ada', lastName: 'Lovelace', email: 'ada@ada.dev', cv: [new File(['x'], 'cv.pdf')], skills: ['angular', 'css'] };
        host.value.set(filled);
        await settle();
        renderer().submit();
        expect(host.submitted).toHaveLength(1);
        expect(host.submitted[0]).toEqual(pruneHiddenValues(JOB_APPLICATION, filled));
        expect(host.submitted[0]).not.toHaveProperty('visaType');

        host.keepHiddenValues.set(true);
        await settle();
        renderer().submit();
        expect(host.submitted[1]).toHaveProperty('visaType', 'skilled');

        await render({
            version: 1,
            nodes: [
                { kind: 'field', key: 'company', type: 'switch', label: 'Registered company' },
                { kind: 'field', key: 'vat', type: 'text', label: 'VAT number', requiredWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'company', operator: 'isTrue' }] } },
                { kind: 'field', key: 'companyName', type: 'text', label: 'Company name', enabledWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'company', operator: 'isTrue' }] } },
            ],
        });
        expect(nativeIn('vat').getAttribute('aria-required')).toBe('false');
        expect(labelText('vat')).toBe('VAT number');
        expect(nativeIn('companyName').disabled).toBe(true);
        controlIn('company', SwitchComponent)[0].checked.set(true);
        await settle();
        expect(nativeIn('vat').getAttribute('aria-required')).toBe('true');
        expect(labelText('vat')).toBe('VAT number *');
        expect(nativeIn('companyName').disabled).toBe(false);
    });
});

describe('T-13 accessibility wiring', () => {
    it('label for/id, aria-describedby lists description + error ids, aria-required, error summary live region', async () => {
        await render();
        const email = nativeIn('email');
        const label = fieldOf('email')?.querySelector('label') as HTMLLabelElement;
        expect(email.id).not.toBe('');
        expect(label.htmlFor).toBe(email.id);
        expect(email.getAttribute('aria-required')).toBe('true');

        const description = fieldOf('email')?.querySelector('[data-slot="field-description"]') as HTMLElement;
        expect(email.getAttribute('aria-describedby')).toBe(description.id);

        await blur('email');
        const error = fieldOf('email')?.querySelector('[data-slot="field-error"]') as HTMLElement;
        expect(email.getAttribute('aria-describedby')?.split(' ')).toEqual([description.id, error.id]);

        renderer().submit();
        await settle();
        const summary = root().querySelector('[data-slot="form-renderer-summary"]');
        expect(summary?.getAttribute('aria-live')).toBe('polite');
        expect(summary?.textContent?.trim()).toBe(`${Object.keys(renderer().errors()).length} fields need attention`);
    });

    it('a group field is a fieldset whose legend says required and which reports invalid; focus moving inside a field does not touch it', async () => {
        await render();
        const legend = fieldOf('skills')?.querySelector('legend');
        expect(fieldOf('skills')?.querySelector('fieldset')).not.toBeNull();
        expect(legend?.textContent?.trim()).toBe('Skills');

        const boxes = fieldOf('skills')?.querySelectorAll('input') ?? [];
        boxes[0]?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: boxes[1] }));
        await settle();
        expect(fieldOf('skills')?.querySelector('[data-slot="field-error"]')).toBeNull();

        const cvGroup = fieldOf('cv')?.querySelector('fieldset') as HTMLFieldSetElement;
        expect(cvGroup.querySelector('legend')?.textContent?.replaceAll(/\s+/g, ' ').trim()).toBe('CV * (required)');
        expect(cvGroup.getAttribute('aria-invalid')).toBe('false');
        await blur('cv');
        const cvError = fieldOf('cv')?.querySelector('[data-slot="field-error"]') as HTMLElement;
        expect(cvGroup.getAttribute('aria-invalid')).toBe('true');
        expect(cvGroup.getAttribute('aria-describedby')?.split(' ')).toContain(cvError.id);
    });

    it('two renderers on a page never share a control id', async () => {
        @Component({ imports: [FormRendererComponent], template: `<ui-form-renderer [schema]="schema" /><ui-form-renderer [schema]="schema" />` })
        class TwoHost {
            readonly schema = JOB_APPLICATION;
        }
        const two = TestBed.createComponent(TwoHost);
        two.detectChanges();
        await two.whenStable();
        const ids = [...(two.nativeElement as HTMLElement).querySelectorAll('[data-key="email"] input')].map((input) => input.id);
        expect(ids).toHaveLength(2);
        expect(ids[0]).not.toBe(ids[1]);
    });
});

const button = (slot: string): HTMLButtonElement | null => root().querySelector<HTMLButtonElement>(`[data-slot="${slot}"] button`);
const stepStatus = (): string => root().querySelector('[data-slot="form-renderer-step-status"]')?.textContent?.trim() ?? '';
const summaryText = (): string => root().querySelector('[data-slot="form-renderer-summary"]')?.textContent?.trim() ?? '';
const shownErrors = (): number => root().querySelectorAll('[data-slot="field-error"]').length;

async function press(slot: string): Promise<void> {
    button(slot)?.click();
    await settle();
}

describe('T-7 steps', () => {
    it('3-step claim blocks Next on invalid step and submits on the last', async () => {
        const host = await render(INSURANCE_CLAIM);
        const titles = [...root().querySelectorAll('[data-slot="stepper-title"]')].map((title) => title.textContent?.trim());
        expect(titles).toEqual(['Policy', 'Details', 'Declaration']);
        expect(fieldOf('policyNumber')).not.toBeNull();
        expect(fieldOf('amount')).toBeNull();
        expect(button('form-renderer-back')).toBeNull();
        expect(button('form-renderer-submit')).toBeNull();

        await press('form-renderer-next');
        expect(fieldOf('amount')).toBeNull();
        expect(fieldOf('policyNumber')?.querySelector('[data-slot="field-error"]')?.textContent?.trim()).toBe('This field is required');
        expect(document.activeElement).toBe(nativeIn('policyNumber'));
        expect(summaryText()).toBe('2 fields need attention');

        await type('policyNumber', 'hm-123456');
        host.value.update((value) => ({ ...value, incidentDate: '2026-03-02' }));
        await settle();
        await press('form-renderer-next');
        expect(fieldOf('policyNumber')).toBeNull();
        expect(fieldOf('amount')).not.toBeNull();
        // Checking a step touches only its own fields.
        expect(shownErrors()).toBe(0);
        // The step change is announced, and focus moves into the new step: the button pressed may be gone.
        expect(stepStatus()).toBe('Step 2 of 3: Details');
        expect(summaryText()).toBe('');
        expect(document.activeElement?.closest<HTMLElement>('[data-slot="form-renderer-field"]')?.dataset['key']).toBe('amount');

        await press('form-renderer-back');
        expect(nativeIn('policyNumber').value).toBe('hm-123456');
        expect(stepStatus()).toBe('Step 1 of 3: Policy');
        expect(document.activeElement).toBe(nativeIn('policyNumber'));
        renderer().previousStep();
        await settle();
        expect(fieldOf('policyNumber')).not.toBeNull();
        await press('form-renderer-next');
        // A completed step's trigger goes back to it; a later one is out of reach until Next passes.
        const triggers = (): HTMLButtonElement[] => [...root().querySelectorAll<HTMLButtonElement>('[data-slot="stepper-trigger"]')];
        expect(triggers()[2].disabled).toBe(true);
        triggers()[0].click();
        await settle();
        expect(fieldOf('policyNumber')).not.toBeNull();
        await press('form-renderer-next');

        host.value.update((value) => ({ ...value, amount: 1200, description: 'A pipe burst in the kitchen overnight.' }));
        await settle();
        await press('form-renderer-next');
        expect(fieldOf('signature')).not.toBeNull();
        expect(button('form-renderer-next')).toBeNull();
        expect(document.activeElement?.closest('[data-slot="form-renderer-nodes"]')).not.toBeNull();

        host.value.update((value) => ({ ...value, signature: 'data:image/png;base64,iVBORw0KGgo=', agree: true }));
        await settle();
        // There is no step after the last, even when it is valid.
        expect(renderer().nextStep()).toBe(false);
        await settle();
        expect(fieldOf('signature')).not.toBeNull();
        await press('form-renderer-submit');
        expect(host.submitted).toHaveLength(1);
        expect(host.submitted[0]).toMatchObject({ policyNumber: 'hm-123456', claimType: 'home', incidentDate: '2026-03-02', amount: 1200, agree: true });
        expect(host.submitted[0]).not.toHaveProperty('carRegistration');
    });

    it('submit() from an early step moves to the first step with an error; reset and a schema switch return to the first step', async () => {
        const host = await render(INSURANCE_CLAIM, { policyNumber: 'hm-123456', incidentDate: '2026-03-02' });
        renderer().submit();
        await settle();
        expect(host.submitted).toEqual([]);
        expect(fieldOf('amount')).not.toBeNull();
        expect(document.activeElement?.closest<HTMLElement>('[data-slot="form-renderer-field"]')?.dataset['key']).toBe('amount');
        // amount and description here, signature and agree on the last step.
        expect(stepStatus()).toBe('Step 2 of 3: Details');
        expect(summaryText()).toBe('4 fields need attention');

        renderer().reset();
        await settle();
        expect(fieldOf('policyNumber')).not.toBeNull();
        expect(stepStatus()).toBe('');

        renderer().submit();
        await settle();
        expect(fieldOf('policyNumber')).not.toBeNull();
        host.value.update((value) => ({ ...value, policyNumber: 'hm-123456', incidentDate: '2026-03-02' }));
        await settle();
        renderer().submit();
        await settle();
        expect(renderer().activeStep()).toBe(1);
        host.schema.set({ version: 1, steps: [{ title: 'Only', nodes: [{ kind: 'field', key: 'note', type: 'text', label: 'Note' }] }] });
        await settle();
        expect(fieldOf('note')).not.toBeNull();
        expect(stepStatus()).toBe('');
        // The last form's message is not the new one's.
        expect(summaryText()).toBe('');

        // A key named after an Object.prototype member (here on a valid step) is not an error: submit goes to the step that has one.
        await render({ version: 1, steps: [
            { title: 'Builder', nodes: [{ kind: 'field', key: 'constructor', type: 'text', label: 'Builder' }] },
            { title: 'Budget', nodes: [{ kind: 'field', key: 'budget', type: 'number', label: 'Budget', validators: [{ kind: 'required' }] }] },
        ] });
        renderer().submit();
        await settle();
        expect(renderer().activeStep()).toBe(1);
    });

    it('each step has its own controls: what one step shows never shows on the next', async () => {
        const host = await render({ version: 1, steps: [
            { title: 'Identity', nodes: [{ kind: 'field', key: 'passport', type: 'file', label: 'Passport scan' }] },
            { title: 'Address', nodes: [{ kind: 'field', key: 'utilityBill', type: 'file', label: 'Utility bill' }] },
        ] });
        const scan = new File(['%PDF'], 'passport.pdf', { type: 'application/pdf' });
        controlIn('passport', FileUploadComponent)[0].addFiles([scan]);
        await settle();
        await press('form-renderer-next');
        expect(host.value()).toEqual({ passport: [scan], utilityBill: [] });
        expect(controlIn('utilityBill', FileUploadComponent)[0].files()).toEqual([]);
    });

    it('a step with nothing to focus takes focus itself, so focus never falls to the page', async () => {
        const host = await render({
            version: 1,
            steps: [
                // A key named after an Object.prototype member is a field like any other: it does not block the step.
                { title: 'Name', nodes: [{ kind: 'field', key: 'constructor', type: 'text', label: 'Name' }] },
                { title: 'Done', nodes: [{ kind: 'text', text: 'Review and send.' }] },
            ],
        });
        await press('form-renderer-next');
        expect(document.activeElement).toBe(root().querySelector('[data-slot="form-renderer-nodes"]'));
        renderer().submit();
        await settle();
        expect(host.submitted).toHaveLength(1);
    });
});

describe('T-8 submit, reset, focus', () => {
    it('submit with errors (Enter in a text input) focuses the first invalid field and announces the count of fields', async () => {
        const host = await render();
        nativeIn('lastName').focus();
        await userEvent.keyboard('{Enter}');
        await settle();
        expect(host.submitted).toEqual([]);
        expect(document.activeElement).toBe(nativeIn('firstName'));
        // firstName, lastName, email, cv and skills (one of the two it needs).
        expect(summaryText()).toBe('5 fields need attention');
        expect(fieldOf('lastName')?.querySelector('[data-slot="field-error"]')).not.toBeNull();

        await render({
            version: 1,
            nodes: [{ kind: 'field', key: 'code', type: 'text', label: 'Code', validators: [{ kind: 'minLength', value: 5 }, { kind: 'pattern', value: String.raw`\d+` }] }],
        }, { code: 'ab' });
        renderer().submit();
        await settle();
        expect(renderer().errors()['code']).toHaveLength(2);
        expect(summaryText()).toBe('1 field needs attention');
    });

    it('markAllTouched shows every error silently; a valid submit emits the value; reset restores defaults and hides errors', async () => {
        const host = await render();
        renderer().markAllTouched();
        await settle();
        expect(shownErrors()).toBe(Object.keys(renderer().errors()).length);
        expect(summaryText()).toBe('');
        // New validators (a check loaded later) keep the fields as the user left them: the compiled schema is cached per
        // schema and field types, so the field models are not rebuilt and the errors stay shown.
        const shown = shownErrors();
        host.validators.set({ unused: () => null });
        await settle();
        expect([shown > 0, shownErrors()]).toEqual([true, shown]);

        const filled = { ...host.value(), firstName: 'Ada', lastName: 'Lovelace', email: 'ada@ada.dev', cv: [new File(['x'], 'cv.pdf')], skills: ['angular', 'css'] };
        host.value.set(filled);
        await settle();
        await press('form-renderer-submit');
        expect(host.submitted).toEqual([pruneHiddenValues(JOB_APPLICATION, filled)]);
        expect(summaryText()).toBe('Form submitted');

        renderer().reset();
        await settle();
        expect(host.value()).toEqual(defaultFormValue(JOB_APPLICATION));
        expect(nativeIn('firstName').value).toBe('');
        expect(shownErrors()).toBe(0);
        expect(summaryText()).toBe('');
    });
});

@Component({
    imports: [FormRendererComponent, ReactiveFormsModule],
    template: `<ui-form-renderer [formControl]="control" [schema]="schema()" />`,
})
class ReactiveHost {
    readonly schema = signal<FormSchema>(JOB_APPLICATION);
    readonly control = new FormControl<FormValue | null>({ firstName: 'Ada' }, formSchemaValidator(JOB_APPLICATION));
}

async function renderReactive(): Promise<FormControl<FormValue | null>> {
    const reactive = TestBed.createComponent(ReactiveHost);
    fixture = reactive;
    await settle();
    return reactive.componentInstance.control;
}

const GRACE_CV = new File(['x'], 'cv.pdf');
const GRACE: FormValue = { firstName: 'Grace', lastName: 'Hopper', email: 'grace@navy.mil', cv: [GRACE_CV], skills: ['angular', 'css'] };

describe('T-11 Reactive Forms', () => {
    it('missing keys show their defaults without dirtying the control, and formSchemaValidator judges them the same way', async () => {
        const control = await renderReactive();
        expect(nativeIn('firstName').value).toBe('Ada');
        expect(nativeIn('yearsExperience').value).toBe('3');
        expect(control.pristine).toBe(true);
        expect(Object.keys(control.errors?.['formSchema'] ?? {})).toEqual(['lastName', 'email', 'cv', 'skills']);

        control.setValue(GRACE);
        await settle();
        expect(nativeIn('firstName').value).toBe('Grace');
        expect(control.valid).toBe(true);
        // Another file of the same size, type and date is a new value, not an echo to ignore.
        const letter = new File(['y'], 'letter.pdf', { lastModified: GRACE_CV.lastModified });
        control.setValue({ ...GRACE, cv: [letter] });
        await settle();
        expect((renderer().value()['cv'] as unknown[])[0]).toBe(letter);
    });

    it('an edit reaches the control once and dirties it; blur and a failed submit touch it', async () => {
        const control = await renderReactive();
        const seen: unknown[] = [];
        control.valueChanges.subscribe((value) => seen.push(value));
        await type('lastName', 'Lovelace');
        expect(seen).toHaveLength(1);
        expect(control.value).toMatchObject({ firstName: 'Ada', lastName: 'Lovelace', yearsExperience: 3 });
        expect(control.dirty).toBe(true);
        expect(control.touched).toBe(false);
        await blur('lastName');
        expect(control.touched).toBe(true);

        control.markAsUntouched();
        renderer().submit();
        await settle();
        expect(control.touched).toBe(true);
    });

    it('disable() disables every control and enable() restores them', async () => {
        const control = await renderReactive();
        control.disable();
        await settle();
        expect(nativeIn('firstName').disabled).toBe(true);
        control.enable();
        await settle();
        expect(nativeIn('firstName').disabled).toBe(false);
    });

    it("a reset control shows a fresh form: defaults, no errors, no summary; the renderer's own reset is an edit the control receives", async () => {
        const control = await renderReactive();
        renderer().submit();
        await settle();
        expect(shownErrors()).toBeGreaterThan(0);
        expect(summaryText()).not.toBe('');
        const years = nativeIn('yearsExperience');
        control.reset();
        await settle();
        expect(nativeIn('firstName').value).toBe('');
        expect(nativeIn('yearsExperience').value).toBe('3');
        // Every control is new, its value changed or not: none keeps a draft outside the value.
        expect(nativeIn('yearsExperience')).not.toBe(years);
        expect(shownErrors()).toBe(0);
        expect(summaryText()).toBe('');

        await type('firstName', 'Ada');
        control.markAsPristine();
        renderer().reset();
        await settle();
        expect(control.value).toEqual(defaultFormValue(JOB_APPLICATION));
        expect(control.dirty).toBe(true);
    });

    it("replacing the schema reports the new value and dirties the control, so it never holds the old schema's keys", async () => {
        const control = await renderReactive();
        (fixture.componentInstance as ReactiveHost).schema.set(INSURANCE_CLAIM);
        await settle();
        expect(control.value).toEqual(defaultFormValue(INSURANCE_CLAIM));
        expect(control.dirty).toBe(true);
    });

    it('a reset control returns a stepped form to its first step; a disabled one stays on its step', async () => {
        const control = await renderReactive();
        (fixture.componentInstance as ReactiveHost).schema.set(INSURANCE_CLAIM);
        await settle();
        control.setValue({ policyNumber: 'hm-123456', incidentDate: '2026-03-02' });
        await settle();
        expect(renderer().nextStep()).toBe(true);
        await settle();
        expect(renderer().activeStep()).toBe(1);
        // Disabled, the stepper does not go back either: every way to move is off.
        control.disable();
        await settle();
        root().querySelector<HTMLButtonElement>('[data-slot="stepper-trigger"]')?.click();
        await settle();
        expect([renderer().activeStep(), stepStatus()]).toEqual([1, 'Step 2 of 3: Details']);
        control.enable();
        await settle();
        control.reset();
        await settle();
        expect(renderer().activeStep()).toBe(0);
        expect(stepStatus()).toBe('');
    });
});

/** A consumer's own control: a row of star buttons, with a model-style value pair. */
@Component({
    selector: 'ui-test-stars',
    template: `@for (star of stars(); track star) {
        <button type="button" [attr.aria-pressed]="star <= value()" [disabled]="disabled()" (click)="valueChange.emit(star)">{{ star }}</button>
    }`,
})
class StarsControl {
    readonly value = input(0);
    readonly max = input(5);
    readonly disabled = input(false);
    readonly valueChange = output<number>();
    protected readonly stars = computed(() => Array.from({ length: this.max() }, (...[, index]: [unknown, number]) => index + 1));
}

interface Address {
    street: string;
    city: string;
}

/** A consumer's control whose value is an object. */
@Component({
    selector: 'ui-test-address',
    template: `<input [value]="value().street" (input)="valueChange.emit({ street: $any($event.target).value, city: value().city })" />`,
})
class AddressControl {
    readonly value = input<Address>({ street: '', city: '' });
    readonly valueChange = output<Address>();
}

const FEEDBACK: FormSchema = {
    version: 1,
    nodes: [
        { kind: 'field', key: 'name', type: 'text', label: 'Name', placeholder: 'Your name', validators: [{ kind: 'required' }] },
        { kind: 'field', key: 'stars', type: 'stars', label: 'How was it?', props: { max: 3 }, validators: [{ kind: 'min', value: 1 }] },
        { kind: 'field', key: 'comment', type: 'textarea', label: 'Comment' },
    ],
};

@Component({
    imports: [FormRendererComponent, FormFieldTemplateDirective, FormRendererActionsComponent],
    template: `
        <ui-form-renderer [schema]="schema()" [fieldTypes]="fieldTypes" [(value)]="value" [showReset]="true" [disabled]="disabled()" (formSubmit)="submitted.push($event)">
            @if (overrideText()) {
                <ng-template uiFormField="text" let-ctx>
                    <input data-test="own-input" [id]="ctx.id" [value]="ctx.value" [attr.aria-describedby]="ctx.describedBy"
                        [attr.aria-invalid]="ctx.invalid" [attr.aria-required]="ctx.required" [disabled]="ctx.disabled"
                        [attr.data-errors]="ctx.errors.length" [attr.data-placeholder]="ctx.field.placeholder"
                        (input)="ctx.setValue($any($event.target).value)" />
                </ng-template>
            }
            @if (ownActions()) {
                <ui-form-renderer-actions>
                    <button type="submit" data-test="send">Send feedback</button>
                    <button type="reset" data-test="clear">Start over</button>
                </ui-form-renderer-actions>
            }
        </ui-form-renderer>
    `,
})
class CustomHost {
    readonly schema = signal<FormSchema>(FEEDBACK);
    readonly fieldTypes = [{ type: 'stars', component: StarsControl, defaultValue: 0, ruleType: 'number' as const }, { type: 'address', component: AddressControl, defaultValue: { street: '', city: '' } }];
    readonly value = signal<FormValue>({});
    readonly overrideText = signal(false);
    readonly ownActions = signal(false);
    readonly disabled = signal(false);
    readonly submitted: FormValue[] = [];
}

async function renderCustom(options: { overrideText?: boolean; ownActions?: boolean; schema?: FormSchema } = {}): Promise<CustomHost> {
    const created = TestBed.createComponent(CustomHost);
    fixture = created;
    created.componentInstance.overrideText.set(options.overrideText ?? false);
    created.componentInstance.ownActions.set(options.ownActions ?? false);
    if (options.schema) created.componentInstance.schema.set(options.schema);
    await settle();
    return created.componentInstance;
}

const starsPressed = (): number => fieldOf('stars')?.querySelectorAll('button[aria-pressed="true"]').length ?? 0;

describe('T-15 custom mode', () => {
    it('a custom type renders its component with the schema props, starts at its default and round-trips its value', async () => {
        const host = await renderCustom();
        const stars = fieldOf('stars')!.querySelectorAll<HTMLButtonElement>('button');
        expect(stars).toHaveLength(3);
        expect(host.value()['stars']).toBe(0);
        // The label names the control's first button.
        expect(fieldOf('stars')!.querySelector('label')!.htmlFor).toBe(stars[0].id);

        stars[1].click();
        await settle();
        expect(host.value()['stars']).toBe(2);
        host.value.set({ ...host.value(), stars: 3 });
        await settle();
        expect(starsPressed()).toBe(3);

        // An object value copied by a store that clones is the same value: its control stays, with its focus.
        const withAddress = await renderCustom({ schema: { ...FEEDBACK, nodes: [...(FEEDBACK.nodes ?? []), { kind: 'field', key: 'address', type: 'address', label: 'Address' }] } });
        withAddress.value.set({ ...withAddress.value(), address: { street: 'Herzl 1', city: 'Haifa' } });
        await settle();
        const address = controlIn('address', AddressControl)[0];
        withAddress.value.set(structuredClone(withAddress.value()));
        await settle();
        expect(controlIn('address', AddressControl)[0]).toBe(address);
        // Even when the object refers to itself: a cycle is compared once, not forever.
        const linked: Record<string, unknown> = { street: 'Herzl 1', city: 'Haifa' };
        linked['home'] = linked;
        withAddress.value.set({ ...withAddress.value(), address: linked });
        await settle();
        const looped = controlIn('address', AddressControl)[0];
        withAddress.value.set(structuredClone(withAddress.value()));
        await settle();
        expect(controlIn('address', AddressControl)[0]).toBe(looped);
    });

    it('a uiFormField template replaces every field of its type, wired through ctx; other types stay built in', async () => {
        const host = await renderCustom({ overrideText: true });
        const own = fieldOf('name')!.querySelector<HTMLInputElement>('[data-test="own-input"]')!;
        expect(own).not.toBeNull();
        expect(fieldOf('name')!.querySelector('ui-input')).toBeNull();
        expect(fieldOf('comment')!.querySelector('ui-textarea')).not.toBeNull();
        expect(fieldOf('name')!.querySelector('label')!.htmlFor).toBe(own.id);
        // The renderer cannot know the template's role: the label says required.
        expect(labelText('name')).toContain('(required)');
        expect(own.getAttribute('aria-required')).toBe('true');
        expect(own.dataset['placeholder']).toBe('Your name');
        // The error exists from the start, but is shown only after a submit.
        expect(own.dataset['errors']).toBe('1');
        expect(own.getAttribute('aria-invalid')).toBe('false');
        expect(own.hasAttribute('aria-describedby')).toBe(false);

        renderer().submit();
        await settle();
        expect(own.getAttribute('aria-invalid')).toBe('true');
        const errorId = fieldOf('name')!.querySelector('[data-slot="field-error"]')!.id;
        expect(own.getAttribute('aria-describedby')).toBe(errorId);

        own.value = 'Ada';
        own.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect(host.value()['name']).toBe('Ada');
        expect(own.getAttribute('aria-invalid')).toBe('false');
        expect(own.dataset['errors']).toBe('0');

        host.disabled.set(true);
        await settle();
        expect(own.disabled).toBe(true);
    });

    it('ui-form-renderer-actions replaces submit and reset; its submit button validates and submits the form', async () => {
        const host = await renderCustom({ ownActions: true });
        expect(button('form-renderer-submit')).toBeNull();
        expect(button('form-renderer-reset')).toBeNull();
        const send = root().querySelector<HTMLButtonElement>('[data-slot="form-renderer-actions"] [data-test="send"]')!;
        send.click();
        await settle();
        expect(host.submitted).toHaveLength(0);
        expect(summaryText()).toBe('2 fields need attention');

        host.value.set({ name: 'Ada', stars: 2, comment: '' });
        await settle();
        send.click();
        await settle();
        expect(host.submitted).toEqual([{ name: 'Ada', stars: 2, comment: '' }]);

        // A disabled form refuses the consumer's buttons, which it cannot disable itself.
        host.disabled.set(true);
        await settle();
        send.click();
        root().querySelector<HTMLButtonElement>('[data-test="clear"]')!.click();
        await settle();
        expect(host.submitted).toHaveLength(1);
        expect(host.value()['name']).toBe('Ada');

        host.disabled.set(false);
        await settle();
        root().querySelector<HTMLButtonElement>('[data-test="clear"]')!.click();
        await settle();
        expect(host.value()).toEqual({ name: '', stars: 0, comment: '' });
    });

    it('on a stepped form the custom actions replace submit and reset on the last step only', async () => {
        await renderCustom({ ownActions: true, schema: INSURANCE_CLAIM });
        expect(button('form-renderer-next')).not.toBeNull();
        expect(button('form-renderer-reset')).not.toBeNull();
        expect(root().querySelector('[data-test="send"]')).toBeNull();
        const host = fixture.componentInstance as CustomHost;
        host.value.set({ ...host.value(), policyNumber: 'hm-123456', incidentDate: '2026-03-02', amount: 1200, description: 'A branch fell on the roof during the storm.' });
        await settle();
        expect(renderer().nextStep()).toBe(true);
        await settle();
        expect(renderer().nextStep()).toBe(true);
        await settle();
        expect(button('form-renderer-next')).toBeNull();
        expect(button('form-renderer-reset')).toBeNull();
        expect(root().querySelector('[data-test="send"]')).not.toBeNull();
    });
});

/** No map lists `en` first, so "the first key" and "en" give different answers. */
const LOCALIZED: FormSchema = {
    version: 1,
    title: { he: 'צרו קשר', it: 'Contattaci', en: 'Contact us' },
    nodes: [
        { kind: 'field', key: 'name', type: 'text', label: { he: 'שם', 'pt-BR': 'Seu nome', 'pt-PT': 'O seu nome', en: 'Name' } },
        { kind: 'field', key: 'note', type: 'text', label: { fr: 'Remarque', he: 'הערה' } },
    ],
};

describe('T-14 localized text', () => {
    it('schema text resolves to the requested locale, its language, then en, then the first key', async () => {
        const title = (): string => root().querySelector('[data-slot="form-renderer-title"]')?.textContent?.trim() ?? '';
        const label = (key: string): string => labelText(key);
        await renderLocalized(LOCALIZED, 'he');
        expect([title(), label('name'), label('note')]).toEqual(['צרו קשר', 'שם', 'הערה']);

        const host = fixture.componentInstance as LocaleHost;
        // German: no German text, so en, then the first key.
        host.locale.set('de');
        await settle();
        expect([title(), label('name'), label('note')]).toEqual(['Contact us', 'Name', 'Remarque']);
        // Italian has no word table of its own, but the schema's Italian still shows.
        host.locale.set('it');
        await settle();
        expect(title()).toBe('Contattaci');
        expect(root().querySelector('ui-form-renderer')!.getAttribute('dir')).toBeNull();
        // Persian has no word table either, but it is written right to left; a tag's case is not significant.
        host.locale.set('FA-IR');
        await settle();
        expect(root().querySelector('ui-form-renderer')!.getAttribute('dir')).toBe('rtl');
        // A regional tag picks its own region.
        host.locale.set('pt-PT');
        await settle();
        expect(label('name')).toBe('O seu nome');
        // A word table passed as an object resolves schema text by its code.
        host.locale.set({ ...FORM_RENDERER_LOCALES['en'], code: 'it' });
        await settle();
        expect(title()).toBe('Contattaci');
    });
});

describe('T-12 dev panel', () => {
    it('a schema with one mistake shows the panel instead of the form, counting it in the singular', async () => {
        const duplicated: FormSchema = {
            version: 1,
            nodes: [
                { kind: 'field', key: 'name', type: 'text', label: 'Name' },
                { kind: 'field', key: 'name', type: 'text', label: 'Nickname' },
            ],
        };
        await renderLocalized(duplicated, 'en');
        const panel = root().querySelector('[data-slot="form-renderer-issues"]');
        expect(panel?.querySelector('p')?.textContent?.trim()).toBe('This form cannot be shown: its schema has 1 problem');
        expect(panel?.querySelectorAll('li')).toHaveLength(1);
        expect(fieldOf('name')).toBeNull();
    });

    it('a schema of the wrong shape, as stored JSON may hold, shows the panel and throws nowhere, through a parent form too', async () => {
        const field = { kind: 'field', key: 'isbn', type: 'text', label: 'ISBN' };
        const broken = [
            { version: 1, nodes: [null] },
            { version: 1, nodes: [{ kind: 'section', title: 'Book' }] },
            { version: 1, nodes: [{ ...field, validators: {} }] },
            { version: 1, nodes: [{ ...field, visibleWhen: { type: 'group' } }] },
            // A group lib/query.ts refuses to compile: no combinator.
            { version: 1, nodes: [{ ...field, visibleWhen: { type: 'group', rules: [] } }] },
            // Sections nested past what a designer builds.
            { version: 1, nodes: [Array.from({ length: 5_000 }).reduce<object>((inner) => ({ kind: 'section', nodes: [inner] }), field)] },
            { version: 1, steps: [null] },
            // A custom check the host does not supply cannot run, so it cannot pass.
            { version: 1, nodes: [{ ...field, validators: [{ kind: 'custom', name: 'isbnCheck' }] }] },
            // Nesting no builder makes, deep enough to overflow a recursive walk.
            { version: 1, nodes: [{ ...field, visibleWhen: Array.from({ length: 20_000 }).reduce<object>((rules) => ({ type: 'group', combinator: 'and', rules: [rules] }), { type: 'group', combinator: 'and', rules: [] }) }] },
        ] as unknown as FormSchema[];
        for (const [index, schema] of broken.entries()) {
            const host = await render(schema);
            expect(root().querySelector('[data-slot="form-renderer-issues"]'), `schema ${index}`).not.toBeNull();
            expect([renderer().valid(), renderer().errors(), renderer().submit(), renderer().nextStep()]).toEqual([false, {}, false, false]);
            renderer().writeValue({ isbn: '978' });
            await settle();
            expect(host.value()).toEqual({ isbn: '978' });
        }
        // A broken schema swapped in after a valid wizard moved on: the step left over reads no step of the broken one.
        const host = await render({ version: 1, steps: [{ title: 'One', nodes: [] }, { title: 'Two', nodes: [] }] });
        expect(renderer().nextStep()).toBe(true);
        host.schema.set({ version: 1, steps: [{ title: 'One', nodes: [] }, null] } as unknown as FormSchema);
        await settle();
        renderer().previousStep();
        expect(root().querySelector('[data-slot="form-renderer-issues"]')).not.toBeNull();
    });
});
