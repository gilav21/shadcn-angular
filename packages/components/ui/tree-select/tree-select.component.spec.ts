import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TreeSelectComponent, TREE_SELECT } from './tree-select.component';
import { TreeSelectTriggerComponent } from './sub/tree-select-trigger.component';
import { TreeSelectContentComponent } from './sub/tree-select-content.component';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { page } from 'vitest/browser';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TreeComponent, TreeNode } from '../tree';
import { PopoverTriggerComponent, PopoverContentComponent } from '../popover';

/** The built-in popup; each instance numbers its own. */
const POPUP = '[id^="ui-tree-select-popup-"]';

const SAMPLE_NODES: TreeNode[] = [
    {
        key: 'documents',
        label: 'Documents',
        icon: '📁',
        children: [
            {
                key: 'work', label: 'Work', icon: '📂', children: [
                    { key: 'report', label: 'Report.docx', icon: '📄' },
                    { key: 'expenses', label: 'Expenses.xlsx', icon: '📊' }
                ]
            },
            {
                key: 'personal', label: 'Personal', icon: '📂', children: [
                    { key: 'resume', label: 'Resume.pdf', icon: '📄' }
                ]
            }
        ]
    },
    {
        key: 'images',
        label: 'Images',
        icon: '🖼️',
        children: [
            {
                key: 'vacation', label: 'Vacation', children: [
                    { key: 'beach', label: 'Beach.jpg', icon: '📷' },
                    { key: 'mountains', label: 'Mountains.jpg', icon: '📷' }
                ]
            }
        ]
    }
];

@Component({
    template: `
        <ui-tree-select
            [nodes]="nodes"
            [(ngModel)]="value"
            placeholder="Select item..."
        />
        <ui-tree-select
            [nodes]="nodes"
            placeholder="Select..."
            [disabled]="true"
        />
    `,
    imports: [TreeSelectComponent, ReactiveFormsModule, FormsModule]
})
class TestHostComponent {
    nodes = SAMPLE_NODES;
    value: string | null = null;
}

@Component({
    template: `
        <ui-tree-select
            [nodes]="nodes"
            [formControl]="control"
        />
        <button type="button" id="elsewhere">Elsewhere</button>
    `,
    imports: [TreeSelectComponent, ReactiveFormsModule]
})
class CVATestHostComponent {
    nodes = SAMPLE_NODES;
    control = new FormControl<string | null>(null);
}

@Component({
    template: `
        <ui-tree-select>
            <ui-popover-trigger class="w-full">
                <button
                    type="button"
                    role="combobox"
                    aria-controls="tree-select-custom-popup"
                    aria-expanded="false"
                    class="flex h-10 w-full items-center justify-between rounded-md border px-3 py-2 text-sm"
                >
                    <span>{{ selectedLabel() }}</span>
                </button>
            </ui-popover-trigger>
            <ui-popover-content id="tree-select-custom-popup" class="w-(--trigger-width) p-2" align="start">
                <ui-tree
                    [data]="nodes"
                    [selectable]="'single'"
                    class="w-full"
                    (selectionChange)="onTreeSelection($event)"
                />
            </ui-popover-content>
        </ui-tree-select>
    `,
    imports: [
        TreeSelectComponent,
        PopoverTriggerComponent,
        PopoverContentComponent,
        TreeComponent,
    ]
})
class CustomModeTestHostComponent {
    nodes = SAMPLE_NODES;
    selectedLabel = signal('Pick a file...');

    onTreeSelection(selection: string[]) {
        this.selectedLabel.set(selection[0] ?? 'Pick a file...');
    }
}

describe('TreeSelectComponent', () => {
    let component: TreeSelectComponent;
    let fixture: ComponentFixture<TreeSelectComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TreeSelectComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TreeSelectComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('nodes', SAMPLE_NODES);
        fixture.detectChanges();
    });

    it('should have correct placeholder', () => {
        fixture.componentRef.setInput('placeholder', 'Choose...');
        fixture.detectChanges();
        const placeholder = fixture.debugElement.query(By.css('.text-muted-foreground'));
        expect(placeholder.nativeElement.textContent).toContain('Choose...');
    });

    it('should toggle open state on click', () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        expect(component.isOpen()).toBe(true);

        trigger.nativeElement.click();
        fixture.detectChanges();
        expect(component.isOpen()).toBe(false);
    });

    it('should emit selectionChange when selection changes', () => {
        let emitted: string[] = [];
        component.selectionChange.subscribe((val: string[]) => emitted = val);
        component.onSelectionChange(['work']);
        expect(emitted).toEqual(['work']);
    });
});

describe('TreeSelect Integration', () => {
    let component: TestHostComponent;
    let fixture: ComponentFixture<TestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should open popover and show tree nodes', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();

        fixture.detectChanges();
        await fixture.whenStable();

        fixture.detectChanges();

        const panel = document.querySelector(POPUP);
        expect(panel?.querySelector('ui-tree')?.textContent).toContain('Documents');
        expect(panel?.querySelector('ui-tree')?.textContent).toContain('Images');
    });

    it('should update value when selection changes', async () => {
        const treeSelect = fixture.debugElement.query(By.directive(TreeSelectComponent)).componentInstance as TreeSelectComponent;

        treeSelect.onSelectionChange(['work']);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.value).toBe('work');
        expect(treeSelect.isOpen()).toBe(false);
    });

});

describe('TreeSelect ControlValueAccessor', () => {
    let component: CVATestHostComponent;
    let fixture: ComponentFixture<CVATestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [CVATestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(CVATestHostComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    /**
     * A value written before the first render must survive the value-input
     * effect, which runs once at init with `value` still undefined.
     */
    it('does not overwrite internalValue when value input stays undefined', async () => {
        const seeded = TestBed.createComponent(CVATestHostComponent);
        seeded.componentInstance.control.setValue('personal');
        seeded.detectChanges();
        await seeded.whenStable();

        const trigger = seeded.debugElement.query(By.css('button[role="combobox"]'));
        expect(trigger.nativeElement.textContent).toContain('Personal');
        seeded.destroy();
    });

    it('should write value from model', async () => {
        component.control.setValue('personal');
        fixture.detectChanges();
        await fixture.whenStable();

        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        expect(trigger.nativeElement.textContent).toContain('Personal');
    });

    it('should handle disabled state', async () => {
        component.control.disable();
        fixture.detectChanges();

        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        expect(trigger.nativeElement.disabled).toBe(true);
    });

    it('marks the control touched when the user leaves it: closing the popover (dismiss or pick) or blurring the closed trigger', async () => {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]')).nativeElement as HTMLButtonElement;
        const elsewhere = (fixture.nativeElement as HTMLElement).querySelector('#elsewhere') as HTMLButtonElement;
        const open = async (): Promise<void> => {
            trigger.click();
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        };

        await open();
        trigger.focus();
        elsewhere.focus();
        expect(component.control.touched).toBe(false);
        trigger.click();
        fixture.detectChanges();
        expect(component.control.touched).toBe(true);

        component.control.markAsUntouched();
        await open();
        const node = document.querySelector<HTMLElement>(`${POPUP} [data-key="images"] > div`);
        node?.click();
        fixture.detectChanges();
        expect(component.control.value).toBe('images');
        expect(component.control.touched).toBe(true);

        component.control.markAsUntouched();
        trigger.focus();
        elsewhere.focus();
        expect(component.control.touched).toBe(true);
    });
});

describe('TreeSelect Custom Mode', () => {
    let fixture: ComponentFixture<CustomModeTestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [CustomModeTestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(CustomModeTestHostComponent);
        fixture.detectChanges();
    });

    it('should render projected content when no nodes input is given', () => {
        const customButton = fixture.debugElement.query(By.css('button[role="combobox"]'));
        expect(customButton).toBeTruthy();
        expect(customButton.nativeElement.textContent).toContain('Pick a file...');
    });

    it('should not render default tree in custom mode', () => {
        expect(fixture.nativeElement.querySelector('[data-slot="tree-select-trigger"]')).toBeNull();
        expect(document.querySelector(POPUP)).toBeNull();
    });

    const panelText = (): string | undefined =>
        document.querySelector('#tree-select-custom-popup [data-slot="popover-content"]')?.textContent ?? undefined;

    it('renders the projected content when opened programmatically', async () => {
        const treeSelect = fixture.debugElement.query(By.directive(TreeSelectComponent)).componentInstance as TreeSelectComponent;
        treeSelect.isOpen.set(true);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(panelText()).toContain('Documents');
    });

    it('toggles the popover from the projected trigger', async () => {
        const treeSelect = fixture.debugElement.query(By.directive(TreeSelectComponent)).componentInstance as TreeSelectComponent;
        const button = fixture.debugElement.query(By.css('button[role="combobox"]')).nativeElement as HTMLButtonElement;

        button.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(treeSelect.isOpen()).toBe(true);
        expect(panelText()).toContain('Documents');

        button.click();
        fixture.detectChanges();
        expect(treeSelect.isOpen()).toBe(false);
        expect(panelText()).toBeUndefined();
    });
});

describe('TreeSelect select method', () => {
    let component: TreeSelectComponent;
    let fixture: ComponentFixture<TreeSelectComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TreeSelectComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TreeSelectComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('nodes', SAMPLE_NODES);
        fixture.detectChanges();
    });

    it('should set value and close when select is called', () => {
        component.isOpen.set(true);
        let emitted: string[] = [];
        component.selectionChange.subscribe((val: string[]) => emitted = val);
        component.select('report');
        expect(component.internalValue()).toBe('report');
        expect(emitted).toEqual(['report']);
        expect(component.isOpen()).toBe(false);
    });

    it('should emit empty array when select is called with null', () => {
        let emitted: string[] = [];
        component.selectionChange.subscribe((val: string[]) => emitted = val);
        component.select(null);
        expect(emitted).toEqual([]);
    });
});

describe('TreeSelect value input + onSelectionChange edge cases', () => {
    let component: TreeSelectComponent;
    let fixture: ComponentFixture<TreeSelectComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TreeSelectComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TreeSelectComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('nodes', SAMPLE_NODES);
        fixture.detectChanges();
    });

    it('syncs internalValue from the value input when it is defined', () => {
        fixture.componentRef.setInput('value', 'report');
        fixture.detectChanges();

        expect(component.internalValue()).toBe('report');
        expect(component.selectedNode()?.label).toBe('Report.docx');
    });

    it('resolves the value input null branch to a null internal value', () => {
        fixture.componentRef.setInput('value', 'report');
        fixture.detectChanges();
        expect(component.internalValue()).toBe('report');

        fixture.componentRef.setInput('value', null);
        fixture.detectChanges();
        expect(component.internalValue()).toBeNull();
        expect(component.selectedNode()).toBeNull();
    });

    it('coalesces an empty selection to null in onSelectionChange', () => {
        component.isOpen.set(true);
        let emitted: string[] | undefined;
        component.selectionChange.subscribe((val: string[]) => emitted = val);

        component.onSelectionChange([]);

        expect(component.internalValue()).toBeNull();
        expect(emitted).toEqual([]);
        expect(component.isOpen()).toBe(false);
    });
});

describe('TreeSelect TREE_SELECT injection token', () => {
    it('resolves the TREE_SELECT forwardRef to the component instance', async () => {
        await TestBed.configureTestingModule({
            imports: [TreeSelectComponent]
        }).compileComponents();

        const fixture = TestBed.createComponent(TreeSelectComponent);
        fixture.componentRef.setInput('nodes', SAMPLE_NODES);
        fixture.detectChanges();

        const injected = fixture.debugElement.injector.get(TREE_SELECT);
        expect(injected).toBe(fixture.componentInstance);
    });
});

@Component({
    template: `
        <ui-tree-select>
            <ui-tree-select-trigger class="custom-trigger"><button type="button">Trigger</button></ui-tree-select-trigger>
            <ui-tree-select-content class="custom-content"><p>Content</p></ui-tree-select-content>
        </ui-tree-select>
    `,
    imports: [TreeSelectComponent, TreeSelectTriggerComponent, TreeSelectContentComponent],
})
class SubComponentHost {}

describe('TreeSelect sub components', () => {
    it('project their children verbatim in custom mode', () => {
        const fixture = TestBed.createComponent(SubComponentHost);
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('ui-tree-select-trigger > button')?.textContent).toBe('Trigger');
        expect(root.querySelector('ui-tree-select-content > p')?.textContent).toBe('Content');
    });
});

describe('TreeSelectComponent — i18n integration', () => {
    async function setup(locale?: string, providerLocale?: string) {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [TreeSelectComponent],
            providers: providerLocale ? [provideUiLocale(providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(TreeSelectComponent);
        fixture.componentRef.setInput('nodes', SAMPLE_NODES);
        if (locale) fixture.componentRef.setInput('locale', locale);
        fixture.detectChanges();
        return fixture;
    }

    it('defaults placeholder to English "Select..."', async () => {
        const fixture = await setup();
        const placeholderEl = fixture.nativeElement.querySelector('.text-muted-foreground');
        expect(placeholderEl.textContent.trim()).toBe('Select...');
    });

    it('localises placeholder when locale="he" and applies dir="rtl" on both the trigger and the dropdown wrapper', async () => {
        const fixture = await setup('he');
        const placeholderEl = fixture.nativeElement.querySelector('.text-muted-foreground');
        expect(placeholderEl.textContent.trim()).toBe('...בחר');
        const popover = fixture.nativeElement.querySelector('[data-slot="tree-select"]');
        expect(popover.getAttribute('dir')).toBe('rtl');
        // Open the popover so the dropdown wrapper renders. The inner wrapper
        // around <ui-tree> must also carry dir="rtl" because ui-popover-content
        // may portal to document.body and lose the host's dir.
        fixture.componentInstance.isOpen.set(true);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const tree = document.querySelector(`${POPUP} ui-tree`);
        expect(tree?.closest('div[dir]')?.getAttribute('dir')).toBe('rtl');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup(undefined, 'es');
        const placeholderEl = fixture.nativeElement.querySelector('.text-muted-foreground');
        expect(placeholderEl.textContent.trim()).toBe('Seleccionar...');
    });
});

@Component({
    template: `
        <label for="category">Category</label>
        <ui-tree-select id="by-label-for" [nodes]="nodes()" elementId="category" placeholder="Pick one" />
        <span id="region-label">Region</span>
        <ui-tree-select id="by-labelledby" [nodes]="nodes()" ariaLabelledby="region-label" placeholder="Pick one" />
        <ui-tree-select id="by-aria-label" [nodes]="nodes()" ariaLabel="Filter by folder" placeholder="Pick one" />
        <ui-tree-select id="by-placeholder" [nodes]="nodes()" placeholder="Pick one" />
    `,
    imports: [TreeSelectComponent]
})
class LabelledHostComponent {
    nodes = signal<TreeNode[]>([]);
}

describe('TreeSelect — the mode follows the projection, not the data', () => {
    let fixture: ComponentFixture<LabelledHostComponent>;
    const trigger = (id: string): HTMLButtonElement | null =>
        fixture.nativeElement.querySelector(`#${id} button[role="combobox"]`);
    const popup = (button: HTMLElement): HTMLElement | null =>
        document.getElementById(button.getAttribute('aria-controls')!);

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [LabelledHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(LabelledHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        fixture.nativeElement.remove();
    });

    async function toggle(button: HTMLElement): Promise<void> {
        button.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    it('keeps the same closed combobox, with its placeholder, from an empty list to a loaded one', async () => {
        const field = trigger('by-placeholder')!;
        expect(field.textContent).toContain('Pick one');

        await toggle(field);
        expect(popup(field)?.textContent).toContain('No results found.');
        await toggle(field);

        fixture.componentInstance.nodes.set(SAMPLE_NODES);
        fixture.detectChanges();
        expect(trigger('by-placeholder')).toBe(field);

        await toggle(field);
        expect(popup(field)?.textContent).toContain('Documents');
    });

    it('is named by a label for it, else its labelledby element, else ariaLabel, else its placeholder', () => {
        const named = (name: string): HTMLElement =>
            page.getByRole('combobox', { name, exact: true }).element() as HTMLElement;

        expect(named('Category')).toBe(trigger('by-label-for'));
        expect(named('Region')).toBe(trigger('by-labelledby'));
        expect(named('Filter by folder')).toBe(trigger('by-aria-label'));
        expect(named('Pick one')).toBe(trigger('by-placeholder'));
    });
});

@Component({
    template: `
        <ui-tree-select id="trigger-only" [nodes]="nodes">
            <ui-popover-trigger><span>Open</span></ui-popover-trigger>
        </ui-tree-select>
        <ui-tree-select id="content-only" [nodes]="nodes">
            <ui-popover-content>Panel</ui-popover-content>
        </ui-tree-select>
        <ui-tree-select id="trigger-wrapper-only" [nodes]="nodes">
            <ui-tree-select-trigger><span>Mine</span></ui-tree-select-trigger>
        </ui-tree-select>
        <ui-tree-select id="content-wrapper-only" [nodes]="nodes">
            <ui-tree-select-content><span>Mine</span></ui-tree-select-content>
        </ui-tree-select>
    `,
    imports: [
        TreeSelectComponent, TreeSelectTriggerComponent, TreeSelectContentComponent,
        PopoverTriggerComponent, PopoverContentComponent,
    ]
})
class ProjectedOnlyHostComponent {
    nodes = SAMPLE_NODES;
}

describe('TreeSelect — any projected trigger or content hands the field to the consumer', () => {
    it('renders no built-in combobox for each of the four, even with nodes given', () => {
        const fixture = TestBed.createComponent(ProjectedOnlyHostComponent);
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelectorAll('button[role="combobox"]')).toHaveLength(0);
    });
});
