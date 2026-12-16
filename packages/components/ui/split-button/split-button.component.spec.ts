import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { SplitButtonComponent } from './split-button.component';
import { SplitButtonPrimaryComponent } from './sub/split-button-primary.component';
import { SplitButtonMenuComponent } from './sub/split-button-menu.component';
import { SplitButtonItemComponent } from './sub/split-button-item.component';
import { ButtonComponent, ButtonVariant } from '../button';
import { describe, it, expect, beforeEach, vi } from 'vitest';

@Component({
    template: `
    <ui-split-button [variant]="variant()">
      <ui-split-button-primary>Custom Primary</ui-split-button-primary>
      <ui-split-button-menu>
        <ui-split-button-item (click)="onItemClick()">Item 1</ui-split-button-item>
        <ui-split-button-item [disabled]="true">Disabled Item</ui-split-button-item>
      </ui-split-button-menu>
    </ui-split-button>
  `,
    imports: [SplitButtonComponent, SplitButtonPrimaryComponent, SplitButtonMenuComponent, SplitButtonItemComponent],
    standalone: true
})
class TestHostComponent {
    variant = signal<ButtonVariant>('default');
    onItemClick(): void { }
}

describe('SplitButtonComponent', () => {
    let component: SplitButtonComponent;
    let fixture: ComponentFixture<SplitButtonComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [SplitButtonComponent, ButtonComponent, TestHostComponent]
        }).compileComponents();
    });

    describe('Data-Driven Mode', () => {
        beforeEach(() => {
            fixture = TestBed.createComponent(SplitButtonComponent);
            component = fixture.componentInstance;
            fixture.componentRef.setInput('label', 'Save');
            fixture.componentRef.setInput('items', [
                { label: 'Edit', value: 'edit' },
                { label: 'Delete', value: 'delete', disabled: true }
            ]);
            fixture.detectChanges();
        });

        it('should render primary label', () => {
            const primaryBtn = fixture.debugElement.query(By.css('ui-button:first-child'));
            expect(primaryBtn.nativeElement.textContent).toContain('Save');
        });

        it('should emit primaryClick event', () => {
            const spy = vi.spyOn(component.primaryClick, 'emit');
            const primaryBtn = fixture.debugElement.query(By.css('ui-button:first-child button'));
            primaryBtn.nativeElement.click();
            expect(spy).toHaveBeenCalled();
        });

        it('should toggle menu on dropdown trigger click', () => {
            const trigger = fixture.debugElement.query(By.css('ui-button:last-child button'));

            expect(component.isOpen()).toBe(false);
            expect(fixture.debugElement.query(By.css('[role="menu"]'))).toBeNull();

            trigger.nativeElement.click();
            fixture.detectChanges();

            expect(component.isOpen()).toBe(true);
            expect(fixture.debugElement.query(By.css('[role="menu"]'))).not.toBeNull();

            trigger.nativeElement.click();
            fixture.detectChanges();
            expect(component.isOpen()).toBe(false);
        });

        it('should render menu items when open', () => {
            component.isOpen.set(true);
            fixture.detectChanges();

            const items = fixture.debugElement.queryAll(By.css('[role="menuitem"]'));
            expect(items).toHaveLength(2);
            expect(items[0].nativeElement.textContent).toContain('Edit');
            expect(items[1].nativeElement.textContent).toContain('Delete');
        });

        it('renders two entries that share a label without a duplicate-key warning', () => {
            const warn = vi.spyOn(console, 'warn');
            fixture.componentRef.setInput('items', [{ label: 'Export', value: 'csv' }, { label: 'Export', value: 'pdf' }]);
            component.isOpen.set(true);
            fixture.detectChanges();

            // The warning comes from reconciling a list that is already on screen.
            fixture.componentRef.setInput('items', [{ label: 'Export', value: 'pdf' }, { label: 'Export', value: 'csv' }]);
            fixture.detectChanges();

            expect(fixture.debugElement.queryAll(By.css('[role="menuitem"]'))).toHaveLength(2);
            expect(warn.mock.calls.flat().join(' ')).not.toContain('NG0955');
            warn.mockRestore();
        });

        it('should emit itemClick and call item callback when clicked', () => {
            const itemCallback = vi.fn();
            fixture.componentRef.setInput('items', [
                { label: 'Action', click: itemCallback }
            ]);
            component.isOpen.set(true);
            fixture.detectChanges();

            const spy = vi.spyOn(component.itemClick, 'emit');
            const item = fixture.debugElement.query(By.css('[role="menuitem"]'));

            item.nativeElement.click();

            expect(spy).toHaveBeenCalled();
            expect(itemCallback).toHaveBeenCalled();
            expect(component.isOpen()).toBe(false); // Should close after click
        });

        it('should NOT emit event for disabled items', () => {
            component.isOpen.set(true);
            fixture.detectChanges();

            const spy = vi.spyOn(component.itemClick, 'emit');
            const disabledItem = fixture.debugElement.queryAll(By.css('[role="menuitem"]'))[1];

            disabledItem.nativeElement.click();

            expect(spy).not.toHaveBeenCalled();
            expect(component.isOpen()).toBe(true);
        });

        it('should handle keyboard navigation (ArrowDown, ArrowUp)', () => {
            component.isOpen.set(true);
            fixture.detectChanges();

            const items = fixture.debugElement.queryAll(By.css('[role="menuitem"]'));
            const firstItem = items[0].nativeElement;

            firstItem.focus();
            expect(document.activeElement).toBe(firstItem);

            const menu = fixture.debugElement.query(By.css('[role="menu"]'));

            // Down arrow
            menu.triggerEventHandler('keydown', { key: 'ArrowDown', preventDefault: () => { } });
            // Should skip disabled item if implemented? Implementation logic:
            // const items = this.el.nativeElement.querySelectorAll('[role="menuitem"]:not([disabled])')
            // So logic skips disabled items.
            // But logic finds indices based on activeElement.
            // If we are on first item, next valid is?
            // "edit", "delete"(disabled).
            // Logic: items array only contains non-disabled. So activeElement must be in that array.
            // If activeElement is "Edit", it is index 0. Next is 0+1? If array length is 1 ("Edit"), next is 0.
            // Wait, logic test:
            // items = ["Edit"] (since Delete is disabled).
            // currentIndex = 0.
            // nextIndex = 0 < 0? No. -> 0.
            // So it loops to itself.

            // Let's add another enabled item to test navigation properly
            fixture.componentRef.setInput('items', [
                { label: '1' },
                { label: '2', disabled: true },
                { label: '3' }
            ]);
            fixture.detectChanges();

            const newItems = fixture.debugElement.queryAll(By.css('[role="menuitem"]')); // All 3 rendered
            // Logic query selects :not([disabled])
            // So implementation sees [1, 3]

            newItems[0].nativeElement.focus();
            menu.triggerEventHandler('keydown', { key: 'ArrowDown', preventDefault: () => { } });
            expect(document.activeElement).toBe(newItems[2].nativeElement); // Item 3

            menu.triggerEventHandler('keydown', { key: 'ArrowUp', preventDefault: () => { } });
            expect(document.activeElement).toBe(newItems[0].nativeElement); // Item 1
        });

        it('should close on Tab from the toggle, where focus stays after a pointer open', () => {
            const toggle = fixture.debugElement.query(By.css('[aria-haspopup="menu"]')).nativeElement as HTMLElement;
            toggle.click();
            fixture.detectChanges();

            const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
            toggle.dispatchEvent(tab);

            expect(component.isOpen()).toBe(false);
            expect(tab.defaultPrevented).toBe(false);
        });

        it('should close on Escape or Tab', () => {
            component.isOpen.set(true);
            fixture.detectChanges();

            const menu = fixture.debugElement.query(By.css('[role="menu"]'));

            menu.nativeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            expect(component.isOpen()).toBe(false);

            component.isOpen.set(true);
            fixture.detectChanges();
            const newMenu = fixture.debugElement.query(By.css('[role="menu"]'));

            newMenu.triggerEventHandler('keydown', { key: 'Tab' });
            expect(component.isOpen()).toBe(false);
        });
    });

    describe('Content Projection Mode', () => {
        let hostFixture: ComponentFixture<TestHostComponent>;
        let hostComponent: TestHostComponent;

        beforeEach(() => {
            hostFixture = TestBed.createComponent(TestHostComponent);
            hostComponent = hostFixture.componentInstance;
            hostFixture.detectChanges();
        });

        it('should render projected primary content', () => {
            const primaryBtn = hostFixture.debugElement.query(By.css('ui-split-button-primary ui-button'));
            expect(primaryBtn.nativeElement.textContent).toContain('Custom Primary');
        });

        it('should render projected menu items', () => {
            const splitButton = hostFixture.debugElement.query(By.directive(SplitButtonComponent)).componentInstance;
            splitButton.isOpen.set(true);
            hostFixture.detectChanges();

            const items = hostFixture.debugElement.queryAll(By.css('ui-split-button-item'));
            expect(items).toHaveLength(2);
            expect(items[0].nativeElement.textContent).toContain('Item 1');
        });

        it('propagates the parent variant to the projected primary button', () => {
            // Test variant propagation
            const primaryBtn = hostFixture.debugElement.query(By.css('ui-split-button-primary ui-button'));
            // Default variant
            expect(primaryBtn.componentInstance.variant()).toBe('default');

            hostComponent.variant.set('destructive');
            hostFixture.detectChanges();
            expect(primaryBtn.componentInstance.variant()).toBe('destructive');
        });
    });

    describe('Accessibility', () => {
        beforeEach(() => {
            fixture = TestBed.createComponent(SplitButtonComponent);
            component = fixture.componentInstance;
            fixture.componentRef.setInput('label', 'Test');
            fixture.detectChanges();
        });

        it('puts aria-haspopup and aria-expanded on the dropdown’s real button', () => {
            // The ui-button host is display: contents; assistive technology reads the inner <button>.
            const trigger = fixture.debugElement.query(By.css('ui-button:last-child button'));

            expect(trigger.nativeElement.getAttribute('aria-haspopup')).toBe('menu');
            expect(trigger.nativeElement.getAttribute('aria-expanded')).toBe('false');

            component.isOpen.set(true);
            fixture.detectChanges();
            expect(trigger.nativeElement.getAttribute('aria-expanded')).toBe('true');
        });
    });
});
