import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { AutocompleteComponent } from './autocomplete.component';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';

interface Fruit {
    name: string;
    value: string;
}

/** Everything the autocomplete's `value` can hold across single and multiple mode. */
type FruitValue = Fruit | Fruit[] | null | undefined;

const fruits: Fruit[] = [
    { name: 'Apple', value: 'apple' },
    { name: 'Banana', value: 'banana' },
    { name: 'Cherry', value: 'cherry' },
    { name: 'Date', value: 'date' },
    { name: 'Elderberry', value: 'elderberry' },
];

@Component({
    template: `
        <ui-autocomplete
            [options]="options"
            [displayWith]="displayWith"
            [placeholder]="placeholder()"
            [multiple]="multiple()"
            [disabled]="disabled()"
        />
    `,
    imports: [AutocompleteComponent]
})
class TestHostComponent {
    options: Fruit[] = fruits;
    displayWith = (opt: Fruit) => opt?.name ?? '';
    placeholder = signal('Select a fruit...');
    multiple = signal(false);
    disabled = signal(false);
}

describe('AutocompleteComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;
    let autocomplete: AutocompleteComponent<Fruit>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
        fixture.detectChanges();
        autocomplete = fixture.debugElement.query(By.directive(AutocompleteComponent)).componentInstance as AutocompleteComponent<Fruit>;
    });

    afterEach(() => {
        if (fixture.nativeElement.parentNode) fixture.nativeElement.remove();
    });

    // --- Existing creation/structure tests ---

    it('should display the placeholder text', () => {
        const input = fixture.debugElement.query(By.css('input'));
        expect(input.nativeElement.placeholder).toBe('Select a fruit...');
    });

    it('should apply disabled state', async () => {
        const container = fixture.debugElement.query(By.css('[data-state]'));
        expect(container.nativeElement.dataset['disabled']).toBeUndefined();

        host.disabled.set(true);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(container.nativeElement.dataset['disabled']).toBe('true');
    });

    // --- ControlValueAccessor tests ---

    describe('ControlValueAccessor', () => {
        it('should set internalValue when writeValue is called with a single value', () => {
            const fruit = fruits[0];
            autocomplete.writeValue(fruit);
            expect(autocomplete.internalValue()).toEqual([fruit]);
        });

        it('should set internalValue when writeValue is called with an array', () => {
            const fruitArray = [fruits[0], fruits[1]];
            autocomplete.writeValue(fruitArray);
            expect(autocomplete.internalValue()).toEqual(fruitArray);
        });

        it('should clear internalValue when writeValue is called with null', () => {
            autocomplete.writeValue(fruits[0]);
            autocomplete.writeValue(null);
            expect(autocomplete.internalValue()).toEqual([]);
        });

        it('should call registered onChange when a selection is made', () => {
            const changeSpy = vi.fn();
            autocomplete.registerOnChange(changeSpy);

            autocomplete.onSelect(fruits[0]);

            expect(changeSpy).toHaveBeenCalledWith(fruits[0]);
        });

        it('should call registered onTouched when a selection is made', () => {
            const touchedSpy = vi.fn();
            autocomplete.registerOnTouched(touchedSpy);

            autocomplete.onSelect(fruits[0]);

            expect(touchedSpy).toHaveBeenCalled();
        });
    });

    // --- Single selection tests ---

    describe('single selection', () => {
        it('selects via a command-item activation (template must bind the renamed selectItem output, not native select)', () => {
            autocomplete.open.set(true);
            fixture.detectChanges();
            const items = fixture.debugElement.queryAll(By.css('ui-command-item'));
            expect(items.length).toBeGreaterThan(0);
            // Activating the item emits `selectItem`; it only reaches onSelect if
            // the template binds (selectItem). The old (select) binding (a native
            // DOM event) would silently fail to select.
            items[0].componentInstance.onClick();
            fixture.detectChanges();
            expect(autocomplete.internalValue()).toEqual([fruits[0]]);
        });

        it('shows the check only on the selected option', () => {
            autocomplete.onSelect(fruits[0]);
            autocomplete.open.set(true);
            fixture.detectChanges();

            const items = fixture.debugElement.queryAll(By.css('ui-command-item'));
            const checks = items.map((i) => (i.nativeElement as HTMLElement).querySelector('svg')?.parentElement as HTMLElement);
            expect(checks[0].classList.contains('opacity-100')).toBe(true);
            expect(checks[1].classList.contains('opacity-100')).toBe(false);
        });

        it('should close the popover after selection', () => {
            autocomplete.open.set(true);
            autocomplete.onSelect(fruits[0]);

            expect(autocomplete.open()).toBe(false);
        });

        it('should clear searchTerm after selection', () => {
            autocomplete.searchTerm.set('App');
            autocomplete.onSelect(fruits[0]);

            expect(autocomplete.searchTerm()).toBe('');
        });

        it('should replace the previous selection with a new one', () => {
            autocomplete.onSelect(fruits[0]);
            expect(autocomplete.internalValue()).toEqual([fruits[0]]);

            autocomplete.onSelect(fruits[1]);
            expect(autocomplete.internalValue()).toEqual([fruits[1]]);
        });
    });

    // --- Multiple selection tests ---

    describe('multiple selection', () => {
        beforeEach(async () => {
            host.multiple.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
        });

        it('should keep popover open after selection in multi mode', () => {
            autocomplete.open.set(true);
            autocomplete.onSelect(fruits[0]);

            expect(autocomplete.open()).toBe(true);
        });

        it('should clear searchTerm after each selection in multi mode', () => {
            autocomplete.searchTerm.set('App');
            autocomplete.onSelect(fruits[0]);

            expect(autocomplete.searchTerm()).toBe('');
        });

        it('should call onChange with the full array in multi mode', () => {
            const changeSpy = vi.fn();
            const valueSpy = vi.fn();
            autocomplete.registerOnChange(changeSpy);
            autocomplete.value.subscribe(valueSpy);

            autocomplete.onSelect(fruits[0]);
            expect(changeSpy).toHaveBeenCalledWith([fruits[0]]);
            expect(valueSpy).toHaveBeenCalledWith([fruits[0]]);

            autocomplete.onSelect(fruits[1]);
            expect(changeSpy).toHaveBeenCalledWith([fruits[0], fruits[1]]);
            expect(valueSpy).toHaveBeenCalledWith([fruits[0], fruits[1]]);
        });
    });

    // --- Toggle selection in multi mode ---

    describe('toggle selection in multi mode', () => {
        beforeEach(async () => {
            host.multiple.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
        });

        it('should toggle only the targeted item without affecting others', () => {
            autocomplete.onSelect(fruits[0]);
            autocomplete.onSelect(fruits[1]);
            autocomplete.onSelect(fruits[2]);
            expect(autocomplete.internalValue()).toEqual([fruits[0], fruits[1], fruits[2]]);

            autocomplete.onSelect(fruits[1]);
            expect(autocomplete.internalValue()).toEqual([fruits[0], fruits[2]]);
        });
    });

    // --- Remove item in multi mode ---

    describe('removeItem in multi mode', () => {
        beforeEach(async () => {
            host.multiple.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
        });

        it('should remove the specified item from internalValue', () => {
            const changeSpy = vi.fn();
            autocomplete.registerOnChange(changeSpy);
            autocomplete.onSelect(fruits[0]);
            autocomplete.onSelect(fruits[1]);
            autocomplete.onSelect(fruits[2]);
            changeSpy.mockClear();

            const mockEvent = new MouseEvent('click');
            autocomplete.removeItem(fruits[1], mockEvent);

            expect(autocomplete.internalValue()).toEqual([fruits[0], fruits[2]]);
            expect(changeSpy).toHaveBeenCalledWith([fruits[0], fruits[2]]);
        });
    });

    // --- Keyboard Escape ---

    describe('keyboard Escape', () => {
        it('should close the popover on Escape keydown', () => {
            autocomplete.open.set(true);
            expect(autocomplete.open()).toBe(true);

            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));

            expect(autocomplete.open()).toBe(false);
        });
    });

    // --- Backspace removes last in multi mode ---

    describe('Backspace removes last item in multi mode', () => {
        beforeEach(async () => {
            host.multiple.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
        });

        it('should remove the last selected item on Backspace when searchTerm is empty', () => {
            autocomplete.onSelect(fruits[0]);
            autocomplete.onSelect(fruits[1]);
            autocomplete.onSelect(fruits[2]);

            autocomplete.searchTerm.set('');
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Backspace' }));

            expect(autocomplete.internalValue()).toEqual([fruits[0], fruits[1]]);
        });

        it('should not remove items on Backspace when searchTerm is non-empty', () => {
            autocomplete.onSelect(fruits[0]);
            autocomplete.onSelect(fruits[1]);

            autocomplete.searchTerm.set('a');
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Backspace' }));

            expect(autocomplete.internalValue()).toEqual([fruits[0], fruits[1]]);
        });

        it('emits nothing on Backspace when no items are selected', () => {
            const changeSpy = vi.fn();
            const valueSpy = vi.fn();
            autocomplete.registerOnChange(changeSpy);
            autocomplete.value.subscribe(valueSpy);

            autocomplete.searchTerm.set('');
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Backspace' }));

            expect(autocomplete.internalValue()).toEqual([]);
            expect(changeSpy).not.toHaveBeenCalled();
            expect(valueSpy).not.toHaveBeenCalled();
        });
    });

    // --- Disabled state ---

    describe('disabled state', () => {
        it('should not process keydown events when disabled', async () => {
            host.disabled.set(true);
            fixture.detectChanges();
            await fixture.whenStable();

            autocomplete.open.set(true);
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));

            expect(autocomplete.open()).toBe(true);
        });
    });

    // --- setDisabledState ---

    describe('setDisabledState', () => {
        it('should clear formDisabled when setDisabledState(false) is called', () => {
            autocomplete.setDisabledState(true);
            expect(autocomplete.isDisabled()).toBe(true);

            autocomplete.setDisabledState(false);
            expect(autocomplete.isDisabled()).toBe(false);
        });
    });

    // --- focus / blur / open ---

    describe('focus, blur and open handling', () => {
        beforeEach(() => {
            document.body.appendChild(fixture.nativeElement);
            fixture.detectChanges();
        });

        it('opens the dropdown on focus', () => {
            autocomplete.onFocus();
            fixture.detectChanges();
            expect(autocomplete.open()).toBe(true);
            expect(['top', 'bottom']).toContain(autocomplete.dropdownSide());
        });

        it('does not open on focus when disabled', async () => {
            host.disabled.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
            autocomplete.onFocus();
            expect(autocomplete.open()).toBe(false);
        });

        it('calls onTouched on blur', () => {
            const spy = vi.fn();
            autocomplete.registerOnTouched(spy);
            autocomplete.onBlur();
            expect(spy).toHaveBeenCalled();
        });

        it('onOpenChange clears the search term when closing', () => {
            autocomplete.searchTerm.set('app');
            autocomplete.onOpenChange(false);
            expect(autocomplete.open()).toBe(false);
            expect(autocomplete.searchTerm()).toBe('');
        });

        it('onOpenChange opens without clearing search', () => {
            autocomplete.searchTerm.set('app');
            autocomplete.onOpenChange(true);
            expect(autocomplete.open()).toBe(true);
            expect(autocomplete.searchTerm()).toBe('app');
        });

        it('onOpenChange is a no-op when disabled', async () => {
            host.disabled.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
            autocomplete.open.set(true);
            autocomplete.onOpenChange(false);
            expect(autocomplete.open()).toBe(true);
        });
    });

    // --- container click ---

    describe('container click', () => {
        beforeEach(() => {
            document.body.appendChild(fixture.nativeElement);
            fixture.detectChanges();
        });

        it('focuses the input on container click', () => {
            const input = fixture.debugElement.query(By.css('input')).nativeElement as HTMLInputElement;
            const container = fixture.nativeElement.querySelector('[data-slot="autocomplete-container"]') as HTMLElement;
            expect(document.activeElement).not.toBe(input);

            container.click();

            expect(document.activeElement).toBe(input);
        });

        it('prevents interaction on container click when disabled', async () => {
            host.disabled.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
            const ev = new MouseEvent('click');
            const prevent = vi.spyOn(ev, 'preventDefault');
            autocomplete.onContainerClick(ev);
            expect(prevent).toHaveBeenCalled();
        });
    });

    // --- input / search ---

    describe('input and search emission', () => {
        beforeEach(() => {
            document.body.appendChild(fixture.nativeElement);
            fixture.detectChanges();
        });

        function inputEvent(value: string): Event {
            const input = fixture.debugElement.query(By.css('input')).nativeElement as HTMLInputElement;
            input.value = value;
            const ev = new Event('input', { bubbles: true });
            Object.defineProperty(ev, 'target', { value: input });
            return ev;
        }

        it('updates searchTerm, emits searchChange and opens on typing', () => {
            const spy = vi.fn();
            autocomplete.searchChange.subscribe(spy);
            autocomplete.onInput(inputEvent('ban'));
            fixture.detectChanges();
            expect(autocomplete.searchTerm()).toBe('ban');
            expect(spy).toHaveBeenCalledWith('ban');
            expect(autocomplete.open()).toBe(true);
        });

    });

    describe('debounced search', () => {
        it('debounces searchChange by the current debounceTime, emitting once after the quiet window', async () => {
            TestBed.resetTestingModule();
            await TestBed.configureTestingModule({
                imports: [AutocompleteComponent],
            }).compileComponents();
            vi.useFakeTimers();
            try {
                const f = TestBed.createComponent(AutocompleteComponent);
                f.componentRef.setInput('debounceTime', 10);
                f.detectChanges();
                const emitted: string[] = [];
                f.componentInstance.searchChange.subscribe(v => emitted.push(v));
                const input = f.nativeElement.querySelector('input') as HTMLInputElement;
                const type = (text: string) => {
                    input.value = text;
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                };

                type('c');
                vi.advanceTimersByTime(5);
                type('ch');
                vi.advanceTimersByTime(9);
                expect(emitted).toEqual([]);
                vi.advanceTimersByTime(1);
                expect(emitted).toEqual(['ch']);

                f.componentRef.setInput('debounceTime', 30);
                f.detectChanges();
                type('che');
                vi.advanceTimersByTime(29);
                expect(emitted).toEqual(['ch']);
                vi.advanceTimersByTime(1);
                expect(emitted).toEqual(['ch', 'che']);
            } finally {
                vi.useRealTimers();
            }
        });
    });

    // --- arrow / enter navigation ---

    describe('keyboard navigation', () => {
        beforeEach(() => {
            document.body.appendChild(fixture.nativeElement);
            fixture.detectChanges();
        });

        it('ArrowDown opens the dropdown when closed', () => {
            expect(autocomplete.open()).toBe(false);
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            expect(autocomplete.open()).toBe(true);
        });

        it('ArrowUp opens the dropdown when closed', () => {
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
            expect(autocomplete.open()).toBe(true);
        });

        it('selects nothing on the Enter that confirms an IME candidate, and keeps the list open on the Escape that cancels one', async () => {
            autocomplete.onFocus();
            fixture.detectChanges();
            await fixture.whenStable();
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229 }));
            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229 }));
            expect(autocomplete.open()).toBe(true);

            autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));
            expect(autocomplete.open()).toBe(false);
        });

        it('renders command items for every option when open', async () => {
            autocomplete.onFocus();
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            const items = [...fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')] as HTMLElement[];
            expect(items.map(i => i.textContent?.trim())).toEqual(fruits.map(f => f.name));
        });
    });

    // --- getDisplayValue fallback ---

    describe('getDisplayValue', () => {
        it('defaults displayWith to String()', async () => {
            TestBed.resetTestingModule();
            await TestBed.configureTestingModule({
                imports: [AutocompleteComponent],
            }).compileComponents();
            const f = TestBed.createComponent(AutocompleteComponent<Fruit>);
            // No displayWith binding → default String()
            f.detectChanges();
            const cmp = f.componentInstance;
            expect(cmp.getDisplayValue({ name: 'X', value: 'x' })).toBe('[object Object]');
        });
    });

    // --- valueChange output ---

    describe('valueChange output', () => {
        it('should emit null when value is cleared in single mode', () => {
            const spy = vi.fn();
            const changeSpy = vi.fn();
            autocomplete.value.subscribe(spy);
            autocomplete.registerOnChange(changeSpy);

            autocomplete.updateValue([]);

            expect(spy).toHaveBeenCalledWith(null);
            expect(changeSpy).toHaveBeenCalledWith(null);
        });
    });

    // --- isSelected ---

    describe('isSelected', () => {
        it('should return true for a selected option', () => {
            autocomplete.onSelect(fruits[0]);
            expect(autocomplete.isSelected(fruits[0])).toBe(true);
            expect(autocomplete.isSelected(fruits[1])).toBe(false);
        });
    });
});

describe('AutocompleteComponent — i18n integration', () => {
    async function setup(locale?: string, providerLocale?: string) {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [AutocompleteComponent],
            providers: providerLocale ? [provideUiLocale(providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(AutocompleteComponent);
        if (locale) fixture.componentRef.setInput('locale', locale);
        fixture.detectChanges();
        return fixture;
    }

    it('defaults the trigger placeholder to English "Select..."', async () => {
        const fixture = await setup();
        const input = fixture.nativeElement.querySelector('input');
        expect(input.getAttribute('placeholder')).toBe('Select...');
    });

    it('localises the placeholder when locale="he"', async () => {
        const fixture = await setup('he');
        const input = fixture.nativeElement.querySelector('input');
        expect(input.getAttribute('placeholder')).toBe('...בחר');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup(undefined, 'de');
        const input = fixture.nativeElement.querySelector('input');
        expect(input.getAttribute('placeholder')).toBe('Auswählen...');
    });

    it('renders the localised noResults text in the embedded ui-command-empty when filter excludes all options', async () => {
        const fixture = await setup('he');
        fixture.componentRef.setInput('options', ['apple', 'banana']);
        fixture.detectChanges();
        const cmp = fixture.componentInstance;
        (cmp as unknown as { open: { set: (v: boolean) => void } }).open.set(true);
        cmp.searchTerm.set('zzzzzz');
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const empty = document.querySelector('[data-slot="command-empty"]');
        expect(empty).toBeTruthy();
        expect(empty!.textContent!.trim()).toBe('לא נמצאו תוצאות.');
    });

    it('applies dir="rtl" to the autocomplete container when locale="he"', async () => {
        const fixture = await setup('he');
        const container = fixture.nativeElement.querySelector('[data-state]');
        expect(container.getAttribute('dir')).toBe('rtl');
    });
});

@Component({
    template: `
        <div data-testid="clipper" style="overflow: hidden; width: 220px; height: 60px;">
            <ui-autocomplete [options]="options" [displayWith]="displayWith" valueAttribute="value" />
        </div>
    `,
    imports: [AutocompleteComponent],
})
class ClippedHostComponent {
    readonly options: Fruit[] = fruits;
    readonly displayWith = (opt: Fruit): string => opt?.name ?? '';
}

describe('AutocompleteComponent — inside an overflow:hidden ancestor', () => {
    let fixture: ComponentFixture<ClippedHostComponent>;
    let autocomplete: AutocompleteComponent<Fruit>;

    const twoFrames = (): Promise<void> =>
        new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

    const openDropdown = async (): Promise<HTMLElement> => {
        autocomplete.open.set(true);
        fixture.detectChanges();
        await fixture.whenStable();
        await twoFrames();
        fixture.detectChanges();
        return fixture.nativeElement.querySelector('[data-slot="popover-content"]') as HTMLElement;
    };

    beforeEach(async () => {
        TestBed.resetTestingModule();
        await TestBed.configureTestingModule({ imports: [ClippedHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(ClippedHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        autocomplete = fixture.debugElement.query(By.directive(AutocompleteComponent))
            .componentInstance as AutocompleteComponent<Fruit>;
    });

    afterEach(() => {
        fixture.destroy();
        fixture.nativeElement.remove();
    });

    it('hands the listbox to the top layer and takes it back on close', async () => {
        autocomplete.open.set(true);
        fixture.detectChanges();
        const panel = fixture.nativeElement.querySelector('[data-slot="popover-content"]') as HTMLElement;
        // Instance-level Popover API, so the promotion path runs where the engine
        // ships none (jsdom); it dies with the element.
        Object.defineProperty(panel, 'showPopover', { value: () => undefined, configurable: true });
        Object.defineProperty(panel, 'hidePopover', { value: () => undefined, configurable: true });
        await twoFrames();
        fixture.detectChanges();

        expect(panel.getAttribute('popover')).toBe('manual');
        expect(panel.style.position).toBe('fixed');

        autocomplete.open.set(false);
        fixture.detectChanges();

        expect(panel.hasAttribute('popover')).toBe(false);
        expect(panel.style.position).toBe('');
    });

    it('announces the highlighted option through aria-activedescendant', async () => {
        const panel = await openDropdown();

        autocomplete.onKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        // Re-query: the panel re-renders on the keypress, so a reference taken
        // before the interaction can be a detached element.
        const combobox = fixture.nativeElement.querySelector('input[role="combobox"]') as HTMLInputElement;
        const activeId = combobox.getAttribute('aria-activedescendant');
        expect(activeId).toBeTruthy();

        // The id must resolve to the row the command actually highlighted, not
        // merely be non-empty — the point of the attribute is that a screen
        // reader can find that element.
        const active = document.getElementById(activeId as string);
        expect(active).toBeTruthy();
        expect(panel.contains(active)).toBe(true);
        expect(active?.getAttribute('data-slot')).toBe('command-item');
        expect(active?.classList.contains('bg-accent')).toBe(true);
    });
});

@Component({
    template: `
        <ui-autocomplete
            [options]="options"
            [displayWith]="displayWith"
            [(value)]="picked"
            (valueChange)="emissions.push($event)"
        />
    `,
    imports: [AutocompleteComponent],
})
class TwoWayAutocompleteHost {
    readonly options: Fruit[] = fruits;
    readonly displayWith = (opt: Fruit): string => opt?.name ?? '';
    readonly picked = signal<FruitValue>(undefined);
    readonly emissions: FruitValue[] = [];
}

@Component({
    template: `
        <form [formGroup]="form">
            <ui-autocomplete
                formControlName="fruit"
                [options]="options"
                [displayWith]="displayWith"
                (valueChange)="emissions.push($event)"
            />
        </form>
    `,
    imports: [AutocompleteComponent, ReactiveFormsModule],
})
class FormGroupAutocompleteHost {
    readonly options: Fruit[] = fruits;
    readonly displayWith = (opt: Fruit): string => opt?.name ?? '';
    readonly form = new FormGroup({ fruit: new FormControl<Fruit | null>(null) });
    readonly emissions: FruitValue[] = [];
}

/** The reference harness from the signal-forms readiness spec, applied to `autocomplete`. */
describe('AutocompleteComponent — signal-forms readiness', () => {
    const componentOf = (fixture: ComponentFixture<unknown>): AutocompleteComponent<Fruit> =>
        fixture.debugElement.query(By.directive(AutocompleteComponent)).componentInstance;

    const inputEl = (fixture: ComponentFixture<unknown>): HTMLInputElement =>
        fixture.debugElement.query(By.css('input[role="combobox"]')).nativeElement;

    it('T-1: two-way [(value)] updates the model on user selection', () => {
        const fixture = TestBed.createComponent(TwoWayAutocompleteHost);
        fixture.detectChanges();

        componentOf(fixture).onSelect(fruits[0]);
        fixture.detectChanges();

        expect(fixture.componentInstance.picked()).toBe(fruits[0]);
    });

    it('T-2: two-way [(value)] updates the view when the model changes', () => {
        const fixture = TestBed.createComponent(TwoWayAutocompleteHost);
        fixture.detectChanges();

        fixture.componentInstance.picked.set(fruits[1]);
        fixture.detectChanges();

        expect(inputEl(fixture).value).toBe('Banana');
    });

    it('T-3: works with formControlName and reports value to the form group', () => {
        const fixture = TestBed.createComponent(FormGroupAutocompleteHost);
        fixture.detectChanges();

        componentOf(fixture).onSelect(fruits[0]);
        fixture.detectChanges();

        expect(fixture.componentInstance.form.value.fruit).toBe(fruits[0]);
    });

    it('T-4: writeValue from the form updates the rendered value', () => {
        const fixture = TestBed.createComponent(FormGroupAutocompleteHost);
        fixture.detectChanges();

        fixture.componentInstance.form.setValue({ fruit: fruits[1] });
        fixture.detectChanges();

        expect(inputEl(fixture).value).toBe('Banana');
    });

    it('T-9: emits valueChange exactly once per user selection', () => {
        const fixture = TestBed.createComponent(TwoWayAutocompleteHost);
        fixture.detectChanges();

        componentOf(fixture).onSelect(fruits[0]);
        fixture.detectChanges();

        expect(fixture.componentInstance.emissions).toEqual([fruits[0]]);
    });

    it('T-10: does not re-emit when writeValue is called with the current value', () => {
        const fixture = TestBed.createComponent(TwoWayAutocompleteHost);
        fixture.detectChanges();
        const autocompleteComponent = componentOf(fixture);
        autocompleteComponent.onSelect(fruits[0]);
        fixture.detectChanges();
        fixture.componentInstance.emissions.length = 0;

        autocompleteComponent.writeValue(fruits[0]);
        fixture.detectChanges();

        expect(fixture.componentInstance.emissions).toEqual([]);
    });

    it('stays silent when the form writes a value the user did not pick', () => {
        const fixture = TestBed.createComponent(FormGroupAutocompleteHost);
        fixture.detectChanges();

        fixture.componentInstance.form.setValue({ fruit: fruits[2] });
        fixture.detectChanges();

        expect(fixture.componentInstance.emissions).toEqual([]);
    });

    it('clears the selection when null is written through the value model', () => {
        const fixture = TestBed.createComponent(TwoWayAutocompleteHost);
        fixture.detectChanges();
        componentOf(fixture).onSelect(fruits[0]);
        fixture.detectChanges();

        fixture.componentInstance.picked.set(null);
        fixture.detectChanges();

        expect(componentOf(fixture).selectedItems()).toEqual([]);
        expect(inputEl(fixture).value).toBe('');
    });
});

describe('AutocompleteComponent - a pick the form had since written over', () => {
    it('is still emitted', async () => {
        await TestBed.configureTestingModule({ imports: [AutocompleteComponent] }).compileComponents();
        const fixture = TestBed.createComponent(AutocompleteComponent);
        fixture.detectChanges();
        const control = fixture.componentInstance;
        const heard: unknown[] = [];
        control.value.subscribe((value: unknown) => heard.push(value));

        control.updateValue(['a']);
        fixture.detectChanges();
        control.writeValue(null as never);
        fixture.detectChanges();
        control.updateValue(['a']);

        expect(heard).toEqual(['a', undefined, 'a']);
    });
});
