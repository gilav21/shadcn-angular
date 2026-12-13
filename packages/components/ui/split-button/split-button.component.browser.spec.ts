import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { SplitButtonComponent } from './split-button.component';
import { SplitButtonItemComponent } from './sub/split-button-item.component';
import { SplitButtonMenuComponent } from './sub/split-button-menu.component';

@Component({
    template: `
        <div style="position: fixed; left: 16px; bottom: 16px">
            <ui-split-button label="Save" [items]="items" />
        </div>
    `,
    imports: [SplitButtonComponent],
})
class BottomHost {
    readonly items = [
        { label: 'Edit', value: 'edit' },
        { label: 'Delete', value: 'delete' },
    ];
}

/** Real-layout case: where the flipped menu actually lands, which jsdom does not compute. */
describe('SplitButtonComponent — menu placement', () => {
    it('opens the menu above when there is little space below', () => {
        const fixture = TestBed.createComponent(BottomHost);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();

        const toggle = fixture.nativeElement.querySelectorAll('ui-button button')[1] as HTMLButtonElement;
        toggle.click();
        fixture.detectChanges();

        const menu = fixture.nativeElement.querySelector('[role="menu"]') as HTMLElement;
        expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(toggle.getBoundingClientRect().top);

        fixture.destroy();
        fixture.nativeElement.remove();
    });
});

@Component({
    template: `
        <div style="position: fixed; left: 16px; bottom: 16px">
            <ui-split-button label="Save" [items]="items" />
        </div>
    `,
    imports: [SplitButtonComponent],
})
class KeyboardHost {
    readonly items = [
        { label: 'Locked', disabled: true },
        { label: 'Edit' },
        { label: 'Delete' },
    ];
}

@Component({
    template: `
        <ui-split-button label="Save">
            <ui-split-button-menu>
                <ui-split-button-item value="draft">Save as draft</ui-split-button-item>
            </ui-split-button-menu>
        </ui-split-button>
    `,
    imports: [SplitButtonComponent, SplitButtonMenuComponent, SplitButtonItemComponent],
})
class ProjectedHost {}

describe('SplitButtonComponent — keyboard', () => {
    it.each([
        ['ArrowDown', 'Edit'],
        ['ArrowUp', 'Delete'],
    ])('%s opens above, focuses %s, and activating it returns focus to the toggle', async (key, label) => {
        const fixture = TestBed.createComponent(KeyboardHost);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();

        const toggle = fixture.nativeElement.querySelectorAll('ui-button button')[1] as HTMLButtonElement;
        toggle.focus();
        toggle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve));

        const menu = fixture.nativeElement.querySelector('[role="menu"]') as HTMLElement;
        expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(toggle.getBoundingClientRect().top);
        const focused = document.activeElement as HTMLElement;
        expect(focused.textContent?.trim()).toBe(label);

        focused.click();
        fixture.detectChanges();
        expect(document.activeElement).toBe(toggle);

        fixture.destroy();
        fixture.nativeElement.remove();
    });

    it('leaves a modified arrow to the browser', () => {
        const fixture = TestBed.createComponent(KeyboardHost);
        fixture.detectChanges();
        const toggle = fixture.nativeElement.querySelector('[aria-haspopup="menu"]') as HTMLButtonElement;
        const event = new KeyboardEvent('keydown', { key: 'ArrowUp', metaKey: true, bubbles: true, cancelable: true });

        toggle.dispatchEvent(event);
        fixture.detectChanges();

        expect(event.defaultPrevented).toBe(false);
        expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeNull();
    });

    it('returns focus to the toggle after a projected entry is activated', () => {
        const fixture = TestBed.createComponent(ProjectedHost);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();

        const toggle = fixture.nativeElement.querySelector('[aria-haspopup="menu"]') as HTMLButtonElement;
        toggle.click();
        fixture.detectChanges();
        const entry = fixture.nativeElement.querySelector('[role="menuitem"]') as HTMLButtonElement;
        entry.focus();
        entry.click();
        fixture.detectChanges();

        expect(document.activeElement).toBe(toggle);
        fixture.destroy();
        fixture.nativeElement.remove();
    });
});
