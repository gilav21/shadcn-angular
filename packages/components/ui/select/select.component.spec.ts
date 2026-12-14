import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent, SelectLabelComponent, SelectSeparatorComponent } from '../select';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

// Test host for integration
@Component({
    template: `
        <ui-select (valueChange)="onValueChange($event)">
            <ui-select-trigger>
                <ui-select-value placeholder="Select option" />
            </ui-select-trigger>
            <ui-select-content>
                <ui-select-item value="option1">Option 1</ui-select-item>
                <ui-select-item value="option2">Option 2</ui-select-item>
                <ui-select-item value="option3">Option 3</ui-select-item>
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent]
})
class TestHostComponent {
    selectedValue = '';
    onValueChange(value: string) {
        this.selectedValue = value;
    }
}

@Component({
    template: `
        <ui-select [formControl]="control">
            <ui-select-trigger>
                <ui-select-value placeholder="Select option" />
            </ui-select-trigger>
            <ui-select-content>
                <ui-select-item value="cva1">Option 1</ui-select-item>
                <ui-select-item value="cva2">Option 2</ui-select-item>
            </ui-select-content>
        </ui-select>
    `,
    imports: [
        SelectComponent,
        SelectTriggerComponent,
        SelectContentComponent,
        SelectValueComponent,
        SelectItemComponent,
        ReactiveFormsModule
    ]
})
class CVATestHostComponent {
    control = new FormControl('');
}

describe('SelectComponent', () => {
    let component: SelectComponent<string>;
    let fixture: ComponentFixture<SelectComponent<string>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [SelectComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(SelectComponent<string>);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should toggle open state', () => {
        component.toggle();
        expect(component.open()).toBe(true);

        component.toggle();
        expect(component.open()).toBe(false);
    });

    it('should select value and close', () => {
        component.open.set(true);
        component.select('test-value');

        expect(component.internalValue()).toBe('test-value');
        expect(component.open()).toBe(false);
    });

    it('forwards ariaLabel and ariaLabelledby to the trigger button', () => {
        fixture.componentRef.setInput('options', ['a', 'b']);
        fixture.componentRef.setInput('ariaLabel', 'Size');
        fixture.componentRef.setInput('ariaLabelledby', 'size-label');
        fixture.detectChanges();

        const button = (fixture.nativeElement as HTMLElement).querySelector('button[role="combobox"]');
        expect(button?.getAttribute('aria-label')).toBe('Size');
        expect(button?.getAttribute('aria-labelledby')).toBe('size-label');
    });
});

describe('Select Integration', () => {
    let fixture: ComponentFixture<TestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    it('should render placeholder initially', () => {
        const value = fixture.debugElement.query(By.css('[data-slot="select-value"]'));
        expect(value.nativeElement.textContent).toContain('Select option');
    });

    it('should have role="combobox" on trigger', () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        expect(trigger.nativeElement.getAttribute('role')).toBe('combobox');
    });

    it('should open content on trigger click', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const content: HTMLElement = fixture.debugElement.query(By.css('[data-slot="select-content"]')).nativeElement;
        expect(content.getAttribute('role')).toBe('listbox');
        const options = Array.from(content.querySelectorAll<HTMLElement>('[role="option"]'));
        expect(options.map(o => o.textContent?.trim())).toEqual(['Option 1', 'Option 2', 'Option 3']);
    });

    it('closes on an outside document click but stays open on a click inside the content', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const listbox = (): HTMLElement | null =>
            fixture.nativeElement.querySelector('[data-slot="select-content"]');
        listbox()?.click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(listbox()).toBeTruthy();

        document.body.click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(listbox()).toBeNull();
    });

    it('returns focus to the trigger when the dropdown closes', async () => {
        const trigger: HTMLButtonElement = fixture.debugElement.query(By.css('[data-slot="select-trigger"]')).nativeElement;
        trigger.focus();
        trigger.click();
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(document.activeElement).not.toBe(trigger);

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelector('[data-slot="select-content"]')).toBeNull();
        expect(document.activeElement).toBe(trigger);
    });
});

describe('Select ControlValueAccessor', () => {
    let fixture: ComponentFixture<CVATestHostComponent>;
    let component: CVATestHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [CVATestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(CVATestHostComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();
    });

    it('should disable trigger when FormControl is disabled', async () => {
        component.control.disable();
        fixture.detectChanges();
        await fixture.whenStable();

        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        expect(trigger.nativeElement.disabled).toBe(true);
    });
});

describe('Select Keyboard Navigation', () => {
    let fixture: ComponentFixture<TestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
    });

    it('should open on Enter key', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.triggerEventHandler('keydown', { key: 'Enter', preventDefault: () => { } });
        fixture.detectChanges();

        const content = fixture.debugElement.query(By.css('[data-slot="select-content"]'));
        expect(content).toBeTruthy();
    });

    it('should open on Space key', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.triggerEventHandler('keydown', { key: ' ', preventDefault: () => { } });
        fixture.detectChanges();

        const content = fixture.debugElement.query(By.css('[data-slot="select-content"]'));
        expect(content).toBeTruthy();
    });

    it('should close on Escape key', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click(); // Open
        fixture.detectChanges();

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();

        const content = fixture.debugElement.query(By.css('[data-slot="select-content"]'));
        expect(content).toBeNull();
    });

    // Note: Focus management tests require attaching to DOM or specific focus spying
    // which might be flaky in JSDOM without full interaction simulation.
    // We will verify logic invocation if possible, or check document.activeElement
    it('should focus content/option when opened', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        // Wait for potential setTimeout in component
        await new Promise(resolve => setTimeout(resolve, 0));

        const content = fixture.debugElement.query(By.css('[data-slot="select-content"]'));
        const firstItem = fixture.debugElement.query(By.css('[data-slot="select-item"]'));

        // Either the content (listbox) or the first item should be focused
        const activeElement = document.activeElement;
        const isContentFocused = activeElement === content.nativeElement;
        const isItemFocused = activeElement === firstItem?.nativeElement;

        expect(isContentFocused || isItemFocused).toBe(true);
    });

    it('should navigate items with ArrowDown key', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));

        const content = fixture.debugElement.query(By.css('[data-slot="select-content"]'));
        // Simulate ArrowDown on the content (listbox)
        content.triggerEventHandler('keydown', { key: 'ArrowDown', preventDefault: () => { } });
        fixture.detectChanges();

        const items = fixture.debugElement.queryAll(By.css('[data-slot="select-item"]'));
        const firstItem = items[0];

        expect(document.activeElement).toBe(firstItem.nativeElement);

        // Simulate ArrowDown again
        content.triggerEventHandler('keydown', { key: 'ArrowDown', preventDefault: () => { } });
        fixture.detectChanges();

        const secondItem = items[1];
        expect(document.activeElement).toBe(secondItem.nativeElement);
    });
});

@Component({
    template: `
        <ui-select (valueChange)="emissions.push($event)">
            <ui-select-trigger>
                <ui-select-value placeholder="Select option" />
            </ui-select-trigger>
            <ui-select-content>
                <ui-select-item value="option1">Option 1</ui-select-item>
                <ui-select-item value="option2" [disabled]="true">Option 2</ui-select-item>
                <ui-select-item value="option3">Option 3</ui-select-item>
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent]
})
class DisabledItemTestHostComponent {
    readonly emissions: string[] = [];
}

describe('Select disabled items', () => {
    let fixture: ComponentFixture<DisabledItemTestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DisabledItemTestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(DisabledItemTestHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
    });

    afterEach(() => {
        fixture.destroy();
    });

    it('marks a disabled item with data-disabled and aria-disabled', () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();

        const items = fixture.debugElement.queryAll(By.css('[data-slot="select-item"]'));
        expect(items[1].nativeElement.hasAttribute('data-disabled')).toBe(true);
        expect(items[1].nativeElement.getAttribute('aria-disabled')).toBe('true');
        expect(items[0].nativeElement.hasAttribute('data-disabled')).toBe(false);
    });

    it('skips the disabled item when navigating with ArrowDown', () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();

        const content = fixture.debugElement.query(By.css('[data-slot="select-content"]'));
        const items = fixture.debugElement.queryAll(By.css('[data-slot="select-item"]'));

        content.triggerEventHandler('keydown', { key: 'ArrowDown', preventDefault: () => { } });
        fixture.detectChanges();
        expect(document.activeElement).toBe(items[0].nativeElement);

        content.triggerEventHandler('keydown', { key: 'ArrowDown', preventDefault: () => { } });
        fixture.detectChanges();
        expect(document.activeElement).toBe(items[2].nativeElement);
    });

    it('wraps ArrowUp from the first item to the last enabled one, and Enter selects it', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));

        const press = (key: string): void => {
            (document.activeElement as HTMLElement).dispatchEvent(
                new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            fixture.detectChanges();
        };
        const items = fixture.debugElement.queryAll(By.css('[data-slot="select-item"]'));
        press('ArrowDown');
        expect(document.activeElement).toBe(items[0].nativeElement);

        press('ArrowUp');
        expect(document.activeElement).toBe(items[2].nativeElement);

        press('Enter');
        await fixture.whenStable();
        expect(fixture.componentInstance.emissions).toEqual(['option3']);
        expect(fixture.nativeElement.querySelector('[data-slot="select-content"]')).toBeNull();
    });
});

// ============================================
// DATA-DRIVEN MODE TESTS
// ============================================

// Simple data-driven test host with string array
@Component({
    template: `
        <ui-select 
            [options]="fruits" 
            (valueChange)="onValueChange($event)"
            placeholder="Select a fruit..."
        />
    `,
    imports: [SelectComponent]
})
class DataDrivenStringTestHost {
    fruits = ['Apple', 'Banana', 'Cherry', 'Date'];
    selected: string | null = null;
    onValueChange(value: string) {
        this.selected = value;
    }
}

// Priority levels where 0 is a real choice — the falsy class `''` / `0` / `false`.
@Component({
    template: `<ui-select [options]="levels" [displayWith]="levelName" (valueChange)="picked = $event" placeholder="Priority" />`,
    imports: [SelectComponent],
})
class FalsyOptionHost {
    readonly levels = [0, 1, 2];
    readonly levelName = (n: number): string => ['none', 'one', 'two'][n];
    picked: number | undefined;
}

describe('Select Data-Driven Mode (falsy option values)', () => {
    it('picks and shows a 0 option like any other, by click and by Enter', async () => {
        await TestBed.configureTestingModule({ imports: [FalsyOptionHost] }).compileComponents();
        const fixture = TestBed.createComponent(FalsyOptionHost);
        fixture.detectChanges();
        const trigger: HTMLButtonElement = fixture.nativeElement.querySelector('button[role="combobox"]');
        const open = async (): Promise<HTMLElement[]> => {
            trigger.click();
            fixture.detectChanges();
            await fixture.whenStable();
            return Array.from(fixture.nativeElement.querySelectorAll('[role="option"]'));
        };

        (await open())[0].click();
        fixture.detectChanges();
        expect(fixture.componentInstance.picked).toBe(0);
        expect(trigger.textContent?.trim()).toBe('none');

        (await open())[1].click();
        fixture.detectChanges();
        expect(trigger.textContent?.trim()).toBe('one');

        const listbox = (await open())[0].parentElement!.parentElement!;
        listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();
        expect(fixture.componentInstance.picked).toBe(0);
        expect(trigger.textContent?.trim()).toBe('none');
    });
});

describe('Select Data-Driven Mode (Strings)', () => {
    let fixture: ComponentFixture<DataDrivenStringTestHost>;
    let component: DataDrivenStringTestHost;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataDrivenStringTestHost]
        }).compileComponents();

        fixture = TestBed.createComponent(DataDrivenStringTestHost);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should show placeholder when no value selected', () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        expect(trigger.nativeElement.textContent).toContain('Select a fruit...');
    });

    it('should open dropdown on click', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const listbox = fixture.debugElement.query(By.css('[role="listbox"]'));
        expect(listbox).toBeTruthy();
    });

    it('should render all options', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const options = fixture.debugElement.queryAll(By.css('[role="option"]'));
        expect(options.map(o => o.nativeElement.textContent.trim())).toEqual(['Apple', 'Banana', 'Cherry', 'Date']);
    });

    it('should select option on click', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const options = fixture.debugElement.queryAll(By.css('[role="option"]'));
        options[1].nativeElement.click(); // Select "Banana"
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.selected).toBe('Banana');
        expect(fixture.debugElement.query(By.css('[role="listbox"]'))).toBeNull();
        expect(trigger.nativeElement.textContent).toContain('Banana');
    });

    it('focuses the selected option when opening with a value', async () => {
        const select: SelectComponent<string> = fixture.debugElement
            .query(By.directive(SelectComponent)).componentInstance;
        select.writeValue('Banana');
        fixture.detectChanges();
        fixture.debugElement.query(By.css('button[role="combobox"]')).nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));

        expect((document.activeElement as HTMLElement).getAttribute('role')).toBe('option');
        expect(document.activeElement?.textContent?.trim()).toBe('Banana');
    });
});

// Object data-driven test host
interface Country {
    name: string;
    code: string;
}

@Component({
    template: `
        <ui-select 
            [options]="countries" 
            [displayWith]="displayFn"
            valueAttribute="code"
            (valueChange)="onValueChange($event)"
            placeholder="Select a country..."
        />
    `,
    imports: [SelectComponent]
})
class DataDrivenObjectTestHost {
    countries: Country[] = [
        { name: 'United States', code: 'US' },
        { name: 'United Kingdom', code: 'UK' },
        { name: 'Germany', code: 'DE' },
    ];
    selected: string | null = null;
    displayFn = (country: Country) => country.name;
    onValueChange(value: unknown) {
        this.selected = value as string;
    }
}

describe('Select Data-Driven Mode (Objects)', () => {
    let fixture: ComponentFixture<DataDrivenObjectTestHost>;
    let component: DataDrivenObjectTestHost;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataDrivenObjectTestHost]
        }).compileComponents();

        fixture = TestBed.createComponent(DataDrivenObjectTestHost);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should render options with displayWith', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const options = fixture.debugElement.queryAll(By.css('[role="option"]'));
        expect(options[0].nativeElement.textContent).toContain('United States');
        expect(options[1].nativeElement.textContent).toContain('United Kingdom');
    });

    it('should extract value using valueAttribute', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const options = fixture.debugElement.queryAll(By.css('[role="option"]'));
        options[2].nativeElement.click(); // Select Germany
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.selected).toBe('DE');
        expect(trigger.nativeElement.textContent).toContain('Germany');
    });
});

// Data-driven CVA test host
@Component({
    template: `
        <ui-select 
            [options]="options" 
            [formControl]="control"
            placeholder="Select..."
        />
    `,
    imports: [SelectComponent, ReactiveFormsModule]
})
class DataDrivenCVATestHost {
    options = ['Option A', 'Option B', 'Option C'];
    control = new FormControl('');
}

describe('Select Data-Driven ControlValueAccessor', () => {
    let fixture: ComponentFixture<DataDrivenCVATestHost>;
    let component: DataDrivenCVATestHost;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataDrivenCVATestHost]
        }).compileComponents();

        fixture = TestBed.createComponent(DataDrivenCVATestHost);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should write value from FormControl', async () => {
        component.control.setValue('Option B');
        fixture.detectChanges();
        await fixture.whenStable();

        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        expect(trigger.nativeElement.textContent).toContain('Option B');
    });

    it('should update FormControl on selection', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const options = fixture.debugElement.queryAll(By.css('[role="option"]'));
        options[2].nativeElement.click(); // Option C
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.control.value).toBe('Option C');
    });

    it('should disable select when FormControl is disabled', async () => {
        component.control.disable();
        fixture.detectChanges();
        await fixture.whenStable();

        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        expect(trigger.nativeElement.disabled).toBe(true);
    });
});

// Data-driven keyboard navigation
describe('Select Data-Driven Keyboard Navigation', () => {
    let fixture: ComponentFixture<DataDrivenStringTestHost>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataDrivenStringTestHost]
        }).compileComponents();

        fixture = TestBed.createComponent(DataDrivenStringTestHost);
        fixture.detectChanges();
    });

    it('should open on Enter key', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.triggerEventHandler('keydown', { key: 'Enter', preventDefault: () => { } });
        fixture.detectChanges();
        await fixture.whenStable();

        const listbox = fixture.debugElement.query(By.css('[role="listbox"]'));
        expect(listbox).toBeTruthy();
    });

    it('should open on Space key', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.triggerEventHandler('keydown', { key: ' ', preventDefault: () => { } });
        fixture.detectChanges();
        await fixture.whenStable();

        const listbox = fixture.debugElement.query(By.css('[role="listbox"]'));
        expect(listbox).toBeTruthy();
    });

    it('should open on ArrowDown key', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.triggerEventHandler('keydown', { key: 'ArrowDown', preventDefault: () => { } });
        fixture.detectChanges();
        await fixture.whenStable();

        const listbox = fixture.debugElement.query(By.css('[role="listbox"]'));
        expect(listbox).toBeTruthy();
    });

    it('should close on Escape key', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        // Dispatch escape on document
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        await fixture.whenStable();

        const listbox = fixture.debugElement.query(By.css('[role="listbox"]'));
        expect(listbox).toBeNull();
    });

    it('should focus listbox when opened to enable keyboard navigation', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        // Wait for any setTimeout in focus logic
        await new Promise(resolve => setTimeout(resolve, 10));
        fixture.detectChanges();

        const listbox = fixture.debugElement.query(By.css('[role="listbox"]'));
        expect(listbox).toBeTruthy();

        // The listbox or first item should be focused for keyboard navigation to work
        const activeElement = document.activeElement;
        const options = fixture.debugElement.queryAll(By.css('[role="option"]'));

        const isListboxFocused = activeElement === listbox.nativeElement;
        const isFirstOptionFocused = options.length > 0 && activeElement === options[0].nativeElement;

        expect(isListboxFocused || isFirstOptionFocused).toBe(true);
    });
});

describe('SelectComponent — i18n integration', () => {
    @Component({
        template: `
            <ui-select [locale]="locale">
                <ui-select-trigger>
                    <ui-select-value />
                </ui-select-trigger>
                <ui-select-content>
                    <ui-select-item [value]="'a'">A</ui-select-item>
                </ui-select-content>
            </ui-select>
        `,
        imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
    })
    class SelectI18nHost {
        locale: string | undefined = undefined;
    }

    async function setup(locale?: string, providerLocale?: string) {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [SelectI18nHost],
            providers: providerLocale ? [provideUiLocale(providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(SelectI18nHost);
        if (locale) fixture.componentInstance.locale = locale;
        fixture.detectChanges();
        return fixture;
    }

    it('defaults placeholder to English "Select..."', async () => {
        const fixture = await setup();
        const valueEl = fixture.debugElement.query(By.css('[data-slot="select-value"]'));
        expect(valueEl.nativeElement.textContent.trim()).toBe('Select...');
    });

    it('localises placeholder when locale="he"', async () => {
        const fixture = await setup('he');
        const valueEl = fixture.debugElement.query(By.css('[data-slot="select-value"]'));
        expect(valueEl.nativeElement.textContent.trim()).toBe('...בחר');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup(undefined, 'fr');
        const valueEl = fixture.debugElement.query(By.css('[data-slot="select-value"]'));
        expect(valueEl.nativeElement.textContent.trim()).toBe('Sélectionner...');
    });

    it('renders the resolved placeholder in data-driven mode (regression: was empty when placeholder unset)', async () => {
        await TestBed.configureTestingModule({ imports: [SelectComponent] }).compileComponents();
        const fixture = TestBed.createComponent(SelectComponent);
        fixture.componentRef.setInput('options', ['a', 'b']);
        fixture.detectChanges();
        const trigger = fixture.nativeElement.querySelector('[role="combobox"]');
        expect(trigger.textContent).toContain('Select...');

        fixture.componentRef.setInput('locale', 'he');
        fixture.detectChanges();
        expect(trigger.textContent).toContain('...בחר');
    });

    // The attribute, not isRtl(): isRtl() reads the computed direction, which depends on the DOM implementation
    // mapping dir to a style (jsdom 27 does, jest-environment-jsdom's jsdom 26 does not). The browser spec covers
    // isRtl() against a real ancestor dir.
    it('writes the direction its locale implies on the host', async () => {
        await TestBed.configureTestingModule({ imports: [SelectComponent] }).compileComponents();
        const fixture = TestBed.createComponent(SelectComponent);
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('options', ['a', 'b']);
        fixture.componentRef.setInput('locale', 'he');
        fixture.detectChanges();
        expect(host.getAttribute('dir')).toBe('rtl');

        fixture.componentRef.setInput('locale', 'en');
        fixture.detectChanges();
        expect(host.getAttribute('dir')).toBeNull();
    });
});

@Component({
    template: `
        <ui-select [(value)]="picked" (valueChange)="emissions.push($event)">
            <ui-select-trigger>
                <ui-select-value placeholder="Select option" />
            </ui-select-trigger>
            <ui-select-content>
                <ui-select-item value="sf1">Option 1</ui-select-item>
                <ui-select-item value="sf2">Option 2</ui-select-item>
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class TwoWaySelectHost {
    readonly picked = signal<string | undefined>(undefined);
    readonly emissions: string[] = [];
}

@Component({
    template: `
        <ui-select defaultValue="sf2" (valueChange)="emissions.push($event)">
            <ui-select-trigger>
                <ui-select-value placeholder="Select option" />
            </ui-select-trigger>
            <ui-select-content>
                <ui-select-item value="sf1">Option 1</ui-select-item>
                <ui-select-item value="sf2">Option 2</ui-select-item>
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class DefaultValueSelectHost {
    readonly emissions: string[] = [];
}

@Component({
    template: `
        <form [formGroup]="form">
            <ui-select formControlName="choice" (valueChange)="emissions.push($event)">
                <ui-select-trigger>
                    <ui-select-value placeholder="Select option" />
                </ui-select-trigger>
                <ui-select-content>
                    <ui-select-item value="sf1">Option 1</ui-select-item>
                    <ui-select-item value="sf2">Option 2</ui-select-item>
                </ui-select-content>
            </ui-select>
        </form>
    `,
    imports: [
        SelectComponent,
        SelectTriggerComponent,
        SelectContentComponent,
        SelectValueComponent,
        SelectItemComponent,
        ReactiveFormsModule,
    ],
})
class FormGroupSelectHost {
    readonly form = new FormGroup({ choice: new FormControl<string | null>(null) });
    readonly emissions: string[] = [];
}

/**
 * The reference harness from the signal-forms readiness spec, applied to the
 * first converted control. Every one of these passed before `value` became a
 * `model()` and must still pass after — that is exactly what makes them worth
 * writing first.
 */
describe('SelectComponent — signal-forms readiness', () => {
    const pickFirstOption = async (fixture: ComponentFixture<unknown>): Promise<void> => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="select-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const items = fixture.debugElement.queryAll(By.css('[data-slot="select-item"]'));
        items[0].nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();
    };

    const renderedValue = (fixture: ComponentFixture<unknown>): string =>
        fixture.debugElement.query(By.css('[data-slot="select-value"]')).nativeElement.textContent.trim();

    it('T-1: two-way [(value)] updates the model on user selection', async () => {
        const fixture = TestBed.createComponent(TwoWaySelectHost);
        fixture.detectChanges();

        await pickFirstOption(fixture);

        expect(fixture.componentInstance.picked()).toBe('sf1');
    });

    it('T-2: two-way [(value)] updates the view when the model changes', async () => {
        const fixture = TestBed.createComponent(TwoWaySelectHost);
        fixture.detectChanges();

        fixture.componentInstance.picked.set('sf2');
        fixture.detectChanges();
        await fixture.whenStable();

        expect(renderedValue(fixture)).toBe('Option 2');
    });

    it('T-3: works with formControlName and reports value to the form group', async () => {
        const fixture = TestBed.createComponent(FormGroupSelectHost);
        fixture.detectChanges();

        await pickFirstOption(fixture);

        expect(fixture.componentInstance.form.value.choice).toBe('sf1');
    });

    it('T-4: writeValue from the form updates the rendered value', async () => {
        const fixture = TestBed.createComponent(FormGroupSelectHost);
        fixture.detectChanges();

        fixture.componentInstance.form.setValue({ choice: 'sf2' });
        fixture.detectChanges();
        await fixture.whenStable();

        expect(renderedValue(fixture)).toBe('Option 2');
        expect(fixture.componentInstance.emissions).toEqual([]);
    });

    it('T-9: emits valueChange exactly once per user selection', async () => {
        const fixture = TestBed.createComponent(TwoWaySelectHost);
        fixture.detectChanges();

        await pickFirstOption(fixture);

        expect(fixture.componentInstance.emissions).toEqual(['sf1']);
    });

    it('T-10: does not re-emit when writeValue is called with the current value', async () => {
        const fixture = TestBed.createComponent(TwoWaySelectHost);
        fixture.detectChanges();
        const select: SelectComponent<string> = fixture.debugElement
            .query(By.directive(SelectComponent)).componentInstance;
        await pickFirstOption(fixture);
        fixture.componentInstance.emissions.length = 0;

        select.writeValue('sf1');
        fixture.detectChanges();
        await fixture.whenStable();

        expect(fixture.componentInstance.emissions).toEqual([]);
    });

    it('stays silent when defaultValue seeds the initial selection', async () => {
        const fixture = TestBed.createComponent(DefaultValueSelectHost);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(renderedValue(fixture)).toBe('Option 2');
        expect(fixture.componentInstance.emissions).toEqual([]);
    });
});

@Component({
    template: `
        <form [formGroup]="form">
            <p data-testid="elsewhere">Shipping details</p>
            @if (projected()) {
                <ui-select formControlName="country">
                    <ui-select-trigger>
                        <ui-select-value placeholder="Country" />
                    </ui-select-trigger>
                    <ui-select-content>
                        <ui-select-item value="nl">Netherlands</ui-select-item>
                        <ui-select-item value="se">Sweden</ui-select-item>
                    </ui-select-content>
                </ui-select>
            } @else {
                <ui-select formControlName="country" [options]="countries" ariaLabel="Country" />
            }
        </form>
    `,
    imports: [
        ReactiveFormsModule,
        SelectComponent,
        SelectTriggerComponent,
        SelectContentComponent,
        SelectValueComponent,
        SelectItemComponent,
    ],
})
class TouchedStateHost {
    readonly projected = signal(false);
    readonly countries = ['Netherlands', 'Sweden'];
    readonly form = new FormGroup({ country: new FormControl<string | null>(null, Validators.required) });
}

/** Renders, waits for the zone and for the popup's own timers, and renders again. */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();
}

describe('Select touched state', () => {

    it.each([
        { mode: 'data-driven', projected: false, trigger: 'button[role="combobox"]', option: '[role="option"]' },
        { mode: 'projected', projected: true, trigger: '[data-slot="select-trigger"]', option: '[data-slot="select-item"]' },
    ])('marks the form control touched only after the user closed the popup ($mode)', async ({ projected, trigger, option }) => {
        await TestBed.configureTestingModule({ imports: [TouchedStateHost] }).compileComponents();
        const fixture = TestBed.createComponent(TouchedStateHost);
        fixture.componentInstance.projected.set(projected);
        await settle(fixture);
        const country = fixture.componentInstance.form.controls.country;
        const host: HTMLElement = fixture.nativeElement;
        const elsewhere = host.querySelector<HTMLElement>('[data-testid="elsewhere"]')!;
        const open = async (): Promise<void> => {
            host.querySelector<HTMLElement>(trigger)!.click();
            await settle(fixture);
        };

        elsewhere.click();
        await settle(fixture);
        expect(country.touched).toBe(false);

        await open();
        elsewhere.click();
        await settle(fixture);
        expect(country.touched).toBe(true);

        country.markAsUntouched();
        await open();
        (document.activeElement ?? document.body).dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
        await settle(fixture);
        expect(country.touched).toBe(true);

        country.markAsUntouched();
        await open();
        host.querySelectorAll<HTMLElement>(option)[1].click();
        await settle(fixture);
        expect(country.touched).toBe(true);
        expect(country.dirty).toBe(true);
        expect(country.value).toBe(projected ? 'se' : 'Sweden');
    });
});

@Component({
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent, SelectLabelComponent, SelectSeparatorComponent],
    template: `
        <div style="direction: rtl">
            <ui-select style="direction: rtl" position="popper">
                <ui-select-trigger><ui-select-value placeholder="Pick" /></ui-select-trigger>
                <ui-select-content side="top">
                    <ui-select-label>Fruit</ui-select-label>
                    <ui-select-item value="a">A</ui-select-item>
                    <ui-select-separator />
                    <ui-select-item value="b">B</ui-select-item>
                </ui-select-content>
            </ui-select>
        </div>
    `,
})
class GroupedHost {}

describe('SelectComponent grouped content', () => {
    it('shows its label and separator, opens on the preferred side, reads its direction and leaves by Tab', async () => {
        const fixture = TestBed.createComponent(GroupedHost);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const trigger = root.querySelector<HTMLElement>('[data-slot="select-trigger"]')!;
        const select = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance as SelectComponent<string>;
        // jsdom has no layout: a trigger low on the page, with room only above it.
        trigger.getBoundingClientRect = () => new DOMRect(0, 600, 100, 30);
        trigger.click();
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 20));
        fixture.detectChanges();

        expect(root.querySelector('[data-slot="select-label"]')!.textContent).toBe('Fruit');
        expect(root.querySelector('[data-slot="select-separator"]')).not.toBeNull();
        const content = root.querySelector<HTMLElement>('[data-slot="select-content"]')!;
        expect(content.classList).toContain('bottom-full');
        expect(select.isRtl()).toBe(true);

        root.querySelector<HTMLElement>('[data-slot="select-item"]')!
            .dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        fixture.detectChanges();
        expect(select.open()).toBe(false);
        expect(document.activeElement).toBe(trigger.querySelector('button') ?? trigger);
    });
});

@Component({
    template: `
        <ui-select [value]="initial" (valueChange)="picked.push($event)">
            <ui-select-trigger>
                <ui-select-value placeholder="Country" />
            </ui-select-trigger>
            <ui-select-content>
                <ui-select-item value="ar">Argentina</ui-select-item>
                <ui-select-item value="nl">Netherlands</ui-select-item>
                <ui-select-item value="nz">New Zealand</ui-select-item>
                <ui-select-item value="no" [disabled]="true">Norway</ui-select-item>
                <ui-select-item value="pe">Peru</ui-select-item>
                <ui-select-item value="uk" [disabled]="true">United Kingdom</ui-select-item>
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class ProjectedCountriesHost {
    readonly picked: string[] = [];
    initial: string | undefined = undefined;
}

@Component({
    template: `
        <ui-select [options]="countries" [disabledWith]="isClosed" ariaLabel="Country" (valueChange)="picked.push($event)" />
    `,
    imports: [SelectComponent],
})
class DataDrivenCountriesHost {
    readonly picked: (string | undefined)[] = [];
    readonly countries = ['Argentina', 'Netherlands', 'New Zealand', 'Norway', 'Peru', 'United Kingdom'];
    readonly isClosed = (country: string): boolean => country === 'Norway' || country === 'United Kingdom';
}

describe('Select typeahead, Home/End and the label of the selected item', () => {
    const press = (target: Element, key: string, fixture: ComponentFixture<unknown>): void => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        fixture.detectChanges();
    };
    const typeKeys = (target: Element, keys: string, fixture: ComponentFixture<unknown>): void => {
        for (const key of keys) press(target, key, fixture);
    };
    const focused = (): string => document.activeElement?.textContent?.trim() ?? '';
    /** A search carries on from the trigger into the list; a real pause ends it. */
    const pause = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 800));

    it('shows the selected item\'s text in the trigger from the first paint, and the raw value when no item has it', async () => {
        const fixture = TestBed.createComponent(ProjectedCountriesHost);
        fixture.componentInstance.initial = 'nl';
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('[data-slot="select-value"]').textContent.trim()).toBe('Netherlands');
        await settle(fixture);
        const select: SelectComponent<string> = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance;
        const shown = (): string => fixture.nativeElement.querySelector('[data-slot="select-value"]').textContent.trim();

        select.writeValue('nz');
        await settle(fixture);
        expect(shown()).toBe('New Zealand');

        select.writeValue('xx');
        await settle(fixture);
        expect(shown()).toBe('xx');
    });

    it('projected: typing on the closed trigger picks the item, typing in the open list moves focus, Home/End skip disabled items', async () => {
        const fixture = TestBed.createComponent(ProjectedCountriesHost);
        await settle(fixture);
        const trigger: HTMLElement = fixture.nativeElement.querySelector('[data-slot="select-trigger"]');

        typeKeys(trigger, 'pe', fixture);
        expect(fixture.componentInstance.picked).toEqual(['pe']);
        expect(fixture.nativeElement.querySelector('[data-slot="select-value"]').textContent.trim()).toBe('Peru');
        expect(fixture.nativeElement.querySelector('[data-slot="select-content"]')).toBeNull();

        await pause();
        trigger.click();
        await settle(fixture);
        const list: HTMLElement = fixture.nativeElement.querySelector('[data-slot="select-content"]');

        // With the list open, typing belongs to the list: the trigger must not pick behind it.
        press(trigger, 'a', fixture);
        expect(fixture.componentInstance.picked).toEqual(['pe']);
        await pause();

        press(list, 'n', fixture);
        expect(focused()).toBe('Netherlands');
        press(list, 'n', fixture);
        expect(focused()).toBe('New Zealand');
        // A third "n" skips Norway, which is disabled, and wraps to Netherlands.
        press(list, 'n', fixture);
        expect(focused()).toBe('Netherlands');

        press(list, 'End', fixture);
        expect(focused()).toBe('Peru');
        press(list, 'Home', fixture);
        expect(focused()).toBe('Argentina');

        // Space inside a search is a letter; it does not pick the focused item.
        await pause();
        typeKeys(list, 'new z', fixture);
        expect(focused()).toBe('New Zealand');
        expect(fixture.componentInstance.picked).toEqual(['pe']);
        expect(fixture.nativeElement.querySelector('[data-slot="select-content"]')).not.toBeNull();
    });

    it('data-driven: typing picks on the closed trigger and highlights in the open list, Home/End/PageDown move the highlight', async () => {
        const fixture = TestBed.createComponent(DataDrivenCountriesHost);
        await settle(fixture);
        const trigger: HTMLElement = fixture.nativeElement.querySelector('button[role="combobox"]');

        typeKeys(trigger, 'ar', fixture);
        expect(fixture.componentInstance.picked).toEqual(['Argentina']);
        expect(trigger.textContent?.trim()).toBe('Argentina');

        await pause();
        trigger.click();
        await settle(fixture);
        const list: HTMLElement = fixture.nativeElement.querySelector('[role="listbox"]');

        typeKeys(list, 'new', fixture);
        expect(focused()).toBe('New Zealand');
        press(list, 'End', fixture);
        expect(focused()).toBe('Peru');
        press(list, 'Home', fixture);
        expect(focused()).toBe('Argentina');
        press(list, 'PageDown', fixture);
        expect(focused()).toBe('Peru');

        press(list, 'Enter', fixture);
        expect(fixture.componentInstance.picked).toEqual(['Argentina', 'Peru']);
    });
});

@Component({
    template: `
        <ui-select (valueChange)="picked.push($event)">
            <ui-select-trigger>
                <ui-select-value placeholder="Country" />
            </ui-select-trigger>
            <ui-select-content>
                @for (country of countries(); track country.value) {
                    <ui-select-item [value]="country.value">{{ country.label }}</ui-select-item>
                }
                <ui-select-item value="flag"><svg width="1" height="1"></svg>{{ flagLabel() }}</ui-select-item>
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class LateItemsHost {
    readonly picked: string[] = [];
    readonly flagLabel = signal('');
    readonly countries = signal([
        { value: 'nl', label: 'Netherlands' },
        { value: 'nz', label: 'New Zealand' },
    ]);
}

@Component({
    template: `
        <ui-select (valueChange)="picked.push($event)">
            <ui-select-trigger>
                <ui-select-value />
            </ui-select-trigger>
            <ui-select-content>
                @for (amount of amounts; track amount) {
                    <ui-select-item [value]="amount">{{ amount }}</ui-select-item>
                }
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class NumericValueHost {
    readonly picked: unknown[] = [];
    readonly amounts = ['1', '10', '11'];
}

describe('Select with items that arrive late or have no text', () => {
    it('steps on from the selected item when a form control wrote its value as a number', async () => {
        const fixture = TestBed.createComponent(NumericValueHost);
        fixture.detectChanges();
        await fixture.whenStable();
        const select: SelectComponent<unknown> = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance;
        select.writeValue(1);
        fixture.detectChanges();
        await fixture.whenStable();

        const trigger: HTMLElement = fixture.nativeElement.querySelector('[data-slot="select-trigger"]');
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));

        expect(fixture.componentInstance.picked).toEqual(['10']);
    });

    it('types in the order the items are shown, not the order they were created', async () => {
        const fixture = TestBed.createComponent(LateItemsHost);
        fixture.detectChanges();
        await fixture.whenStable();
        // Created last, shown first.
        fixture.componentInstance.countries.update(list => [{ value: 'np', label: 'Nepal' }, ...list]);
        fixture.detectChanges();
        await fixture.whenStable();

        const trigger: HTMLElement = fixture.nativeElement.querySelector('[data-slot="select-trigger"]');
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }));

        expect(fixture.componentInstance.picked).toEqual(['np']);
    });

    it('shows the value when the selected item has no text of its own', async () => {
        const fixture = TestBed.createComponent(LateItemsHost);
        fixture.detectChanges();
        await fixture.whenStable();
        const select: SelectComponent<string> = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance;

        select.writeValue('flag');
        fixture.detectChanges();
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelector('[data-slot="select-value"]').textContent.trim()).toBe('flag');
    });

    it('shows the label once an item that had no text renders it', async () => {
        const fixture = TestBed.createComponent(LateItemsHost);
        fixture.detectChanges();
        await fixture.whenStable();
        const select: SelectComponent<string> = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance;
        select.writeValue('flag');
        fixture.detectChanges();
        await fixture.whenStable();

        fixture.componentInstance.flagLabel.set('Flag of Nepal');
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('[data-slot="select-value"]').textContent.trim()).toBe('Flag of Nepal');
    });
});

describe('SelectComponent - a pick the form had since written over', () => {
    it('is still emitted', async () => {
        await TestBed.configureTestingModule({ imports: [SelectComponent] }).compileComponents();
        const fixture = TestBed.createComponent(SelectComponent);
        fixture.detectChanges();
        const control = fixture.componentInstance;
        const heard: unknown[] = [];
        control.value.subscribe((value: unknown) => heard.push(value));

        control.select('a');
        fixture.detectChanges();
        control.writeValue(null as never);
        fixture.detectChanges();
        control.select('a');

        expect(heard).toEqual(['a', undefined, 'a']);
    });
});
