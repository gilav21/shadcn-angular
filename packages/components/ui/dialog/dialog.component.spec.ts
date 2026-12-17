import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DialogComponent, DialogTriggerComponent, DialogContentComponent, DialogHeaderComponent, DialogTitleComponent, DialogDescriptionComponent, DialogFooterComponent } from './index';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach } from 'vitest';

// Test host for integration
@Component({
    template: `
        <ui-dialog>
            <ui-dialog-trigger>Open</ui-dialog-trigger>
            <ui-dialog-content>
                <ui-dialog-header>
                    <ui-dialog-title>Title</ui-dialog-title>
                    <ui-dialog-description>Description</ui-dialog-description>
                </ui-dialog-header>
                Content
                <ui-dialog-footer>Footer</ui-dialog-footer>
            </ui-dialog-content>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogTriggerComponent, DialogContentComponent, DialogHeaderComponent, DialogTitleComponent, DialogDescriptionComponent, DialogFooterComponent]
})
class TestHostComponent { }

describe('DialogComponent', () => {
    let component: DialogComponent;
    let fixture: ComponentFixture<DialogComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DialogComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(DialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should show when show() is called', () => {
        component.show();
        expect(component.open()).toBe(true);
    });

    it('should hide when hide() is called', () => {
        component.show();
        component.hide();
        expect(component.open()).toBe(false);
    });

    it('should toggle open state', () => {
        component.toggle();
        expect(component.open()).toBe(true);
        component.toggle();
        expect(component.open()).toBe(false);
    });
});

describe('Dialog Integration', () => {
    let fixture: ComponentFixture<TestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    it('should not show content when closed', () => {
        const content = fixture.debugElement.query(By.css('[data-slot="dialog-content"]'));
        expect(content).toBeNull();
    });

    it('should show content on trigger click', async () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="dialog-trigger"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const content = fixture.debugElement.query(By.css('[data-slot="dialog-content"]'));
        expect(content).toBeTruthy();
    });

    it('should render dialog title', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        const header = fixture.debugElement.query(By.css('[data-slot="dialog-header"]'));
        expect(header).toBeTruthy();

        const title = fixture.debugElement.query(By.css('[data-slot="dialog-title"]'));
        expect(title).toBeTruthy();
        expect(title.nativeElement.textContent).toContain('Title');

        const desc = fixture.debugElement.query(By.css('[data-slot="dialog-description"]'));
        expect(desc).toBeTruthy();
        expect(desc.nativeElement.textContent).toContain('Description');
    });

    it('should close on escape key', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        const content = fixture.debugElement.query(By.css('[data-slot="dialog-content"]'));
        expect(content).toBeTruthy();

        content.nativeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        const contentAfter = fixture.debugElement.query(By.css('[data-slot="dialog-content"]'));
        expect(contentAfter).toBeNull();
    });

    it('should close from the built-in close button', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        fixture.debugElement.query(By.css('[data-slot="dialog-content"] button[aria-label]')).nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(dialogComp.componentInstance.open()).toBe(false);
        expect(fixture.debugElement.query(By.css('[data-slot="dialog-content"]'))).toBeNull();
    });

    it('should close on overlay click', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        // The overlay is usually the host of content or a sibling. 
        // In this implementation, DialogContent might include the overlay or be wrapped.
        // Let's check the template structure. usually ui-dialog-content renders the overlay.
        // <div data-slot="dialog-overlay" ... (click)="close()">

        const overlay = fixture.debugElement.query(By.css('[data-slot="dialog-overlay"]'));
        expect(overlay).toBeTruthy();

        overlay.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const contentAfter = fixture.debugElement.query(By.css('[data-slot="dialog-content"]'));
        expect(contentAfter).toBeNull();
    });

    it('should not close when clicking content', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        const content = fixture.debugElement.query(By.css('[data-slot="dialog-content"]'));
        content.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const contentAfter = fixture.debugElement.query(By.css('[data-slot="dialog-content"]'));
        expect(contentAfter).toBeTruthy();
    });

    // Note: Testing actual focus trap and scroll locking usually requires a real browser environment 
    // or careful mocking of document/window, which might be flaky in standard unit tests.
    // However, we can check if the methods/logic are triggered.
    // implementing a simple check for body style overflow for scroll locking.

    it('should lock body scroll when open', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(document.body.style.overflow).toBe('hidden');

        dialogComp.componentInstance.hide();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(document.body.style.overflow).toBe('');
    });
});

// Simple mode test host
@Component({
    template: `
        <ui-dialog>
            <ui-dialog-trigger>Open</ui-dialog-trigger>
            <ui-dialog-content title="Simple Title" description="Simple Description">
                <p>Body content</p>
            </ui-dialog-content>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogTriggerComponent, DialogContentComponent]
})
class SimpleModeTestHostComponent { }

describe('Dialog Simple Mode', () => {
    let fixture: ComponentFixture<SimpleModeTestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [SimpleModeTestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(SimpleModeTestHostComponent);
        fixture.detectChanges();
    });

    it('should auto-render header with title input', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        const title = fixture.debugElement.query(By.css('[data-slot="dialog-title"]'));
        expect(title).toBeTruthy();
        expect(title.nativeElement.textContent).toContain('Simple Title');
    });

    it('should auto-render description input', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        const desc = fixture.debugElement.query(By.css('[data-slot="dialog-description"]'));
        expect(desc).toBeTruthy();
        expect(desc.nativeElement.textContent).toContain('Simple Description');
    });

    it('should still render projected body content', async () => {
        const dialogComp = fixture.debugElement.query(By.directive(DialogComponent));
        dialogComp.componentInstance.show();
        fixture.detectChanges();
        await fixture.whenStable();

        const content = fixture.debugElement.query(By.css('[data-slot="dialog-content"]'));
        expect(content.nativeElement.textContent).toContain('Body content');
    });
});

describe('DialogContentComponent — i18n integration', () => {
    @Component({
        template: `
            <ui-dialog>
                <ui-dialog-content [locale]="locale">Hello</ui-dialog-content>
            </ui-dialog>
        `,
        imports: [DialogComponent, DialogContentComponent],
    })
    class I18nHost {
        locale: string | undefined = undefined;
    }

    async function setup(locale?: string, providerLocale?: string) {
        await TestBed.configureTestingModule({
            imports: [I18nHost],
            providers: providerLocale ? [(await import('../../lib/i18n')).provideUiLocale(providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(I18nHost);
        if (locale) fixture.componentInstance.locale = locale;
        fixture.detectChanges();
        const dialog = fixture.debugElement.query(By.directive(DialogComponent)).componentInstance as DialogComponent;
        dialog.show();
        fixture.detectChanges();
        await fixture.whenStable();
        return fixture;
    }

    it('renders English "Close" by default', async () => {
        const fixture = await setup();
        const sr = fixture.debugElement.query(By.css('[data-slot="dialog-content"] .sr-only'));
        expect(sr.nativeElement.textContent.trim()).toBe('Close');
    });

    it('renders Hebrew + RTL when locale="he"', async () => {
        const fixture = await setup('he');
        const sr = fixture.debugElement.query(By.css('[data-slot="dialog-content"] .sr-only'));
        expect(sr.nativeElement.textContent.trim()).toBe('סגור');
        const closeBtn = fixture.debugElement.query(By.css('[data-slot="dialog-content"] button[aria-label]'));
        expect(closeBtn.nativeElement.getAttribute('aria-label')).toBe('סגור');
        const wrapper = fixture.debugElement.query(By.css('[dir]'));
        expect(wrapper.nativeElement.getAttribute('dir')).toBe('rtl');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup(undefined, 'ar');
        const sr = fixture.debugElement.query(By.css('[data-slot="dialog-content"] .sr-only'));
        expect(sr.nativeElement.textContent.trim()).toBe('إغلاق');
    });
});

// Host that opens the dialog before the first change detection so that
// DialogContentComponent.ngAfterViewInit sees dialog.open() === true.
@Component({
    template: `
        <ui-dialog [open]="true">
            <ui-dialog-content>
                Body
                <button data-testid="inner-btn">Action</button>
            </ui-dialog-content>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogContentComponent],
})
class OpenAtInitHost { }

describe('DialogContentComponent — open before view init', () => {
    it('focuses the first focusable element from ngAfterViewInit when already open', () => {
        const fixture = TestBed.createComponent(OpenAtInitHost);
        fixture.detectChanges();

        // Checked synchronously: the open effect's deferred focus has not run yet,
        // so only the view-init focus can have moved it.
        const inner = fixture.debugElement.query(By.css('[data-testid="inner-btn"]'));
        expect(document.activeElement).toBe(inner.nativeElement);
    });
});

describe('DialogContentComponent — focusFirstElement fallback', () => {
    it('focuses the content container itself when no focusable child exists (white-box: unreachable through the public API, the built-in close button is always focusable)', async () => {
        const fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
        const dialog = fixture.debugElement
            .query(By.directive(DialogComponent))
            .componentInstance as DialogComponent;
        dialog.show();
        fixture.detectChanges();
        await fixture.whenStable();

        const contentDiv = fixture.debugElement.query(
            By.css('[data-slot="dialog-content"]')
        ).nativeElement as HTMLElement;
        contentDiv
            .querySelectorAll('button, [href], input, select, textarea, [tabindex]')
            .forEach((el) => el.remove());

        const contentComp = fixture.debugElement
            .query(By.directive(DialogContentComponent))
            .componentInstance as DialogContentComponent;
        (contentComp as unknown as { focusFirstElement(): void }).focusFirstElement();

        expect(document.activeElement).toBe(contentDiv);
    });
});

@Component({
    template: `
        <ui-dialog [open]="true">
            <ui-dialog-content>
                <button data-testid="first">First</button>
                <button data-testid="second">Second</button>
            </ui-dialog-content>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogContentComponent],
})
class FocusTrapHost { }

describe('DialogContentComponent — focus trap in an open dialog', () => {
    let fixture: ComponentFixture<FocusTrapHost>;
    let panel: HTMLElement;
    let focusables: HTMLElement[];

    function pressTab(from: HTMLElement, shiftKey = false): void {
        from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    }

    beforeEach(async () => {
        fixture = TestBed.createComponent(FocusTrapHost);
        fixture.detectChanges();
        await fixture.whenStable();
        // Let the open effect's deferred first-element focus run before steering focus.
        await new Promise(resolve => setTimeout(resolve, 0));
        panel = fixture.nativeElement.querySelector('[data-slot="dialog-content"]') as HTMLElement;
        // The two projected buttons, then the built-in close button.
        focusables = Array.from(panel.querySelectorAll<HTMLElement>('button'));
    });

    it('routes Tab and Shift+Tab on the panel through the focus trap', () => {
        expect(focusables).toHaveLength(3);
        const [first, , last] = focusables;

        last.focus();
        pressTab(last);
        expect(document.activeElement).toBe(first);

        pressTab(first, true);
        expect(document.activeElement).toBe(last);
    });
});

@Component({
    template: `
        <ui-dialog>
            <ui-dialog-trigger><span class="inner">Open</span></ui-dialog-trigger>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogTriggerComponent],
})
class TriggerKeydownHost { }

describe('DialogTriggerComponent — keyboard activation', () => {
    let fixture: ComponentFixture<TriggerKeydownHost>;
    let dialog: DialogComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TriggerKeydownHost],
        }).compileComponents();
        fixture = TestBed.createComponent(TriggerKeydownHost);
        fixture.detectChanges();
        await fixture.whenStable();
        dialog = fixture.debugElement
            .query(By.directive(DialogComponent))
            .componentInstance as DialogComponent;
    });

    it('toggles open when Enter is pressed on the wrapper itself', () => {
        const wrapper = fixture.debugElement.query(By.css('[data-slot="dialog-trigger"]'))
            .nativeElement as HTMLElement;
        wrapper.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(dialog.open()).toBe(true);
    });

    it('does not toggle when the keydown originates from projected child content', () => {
        const inner = fixture.debugElement.query(By.css('.inner'))
            .nativeElement as HTMLElement;
        inner.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(dialog.open()).toBe(false);
    });
});

@Component({
    template: `
        <ui-dialog>
            <ui-dialog-trigger>
                @if (ready()) {
                    <button type="button">Open</button>
                } @else {
                    Loading
                }
            </ui-dialog-trigger>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogTriggerComponent],
})
class LateButtonHost {
    readonly ready = signal(false);
}

describe('DialogTriggerComponent — content that arrives later', () => {
    it('stops being a button itself while a real one is inside it', async () => {
        const fixture = TestBed.createComponent(LateButtonHost);
        const wrapperWhen = async (ready: boolean) => {
            fixture.componentInstance.ready.set(ready);
            fixture.detectChanges();
            await new Promise(resolve => setTimeout(resolve));
            fixture.detectChanges();
            const wrapper = (fixture.nativeElement as HTMLElement).querySelector('[data-slot="dialog-trigger"]')!;
            return [wrapper.getAttribute('role'), wrapper.getAttribute('tabindex')];
        };

        expect(await wrapperWhen(false)).toEqual(['button', '0']);
        expect(await wrapperWhen(true)).toEqual([null, null]);
        expect(await wrapperWhen(false)).toEqual(['button', '0']);
    });
});

// --- Accessibility: the panel is a named, modal dialog ----------------------

@Component({
    template: `
        <ui-dialog #d>
            <ui-dialog-content>
                <ui-dialog-header>
                    <ui-dialog-title>Projected title</ui-dialog-title>
                    <ui-dialog-description>Projected description</ui-dialog-description>
                </ui-dialog-header>
                Body
            </ui-dialog-content>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogContentComponent, DialogHeaderComponent, DialogTitleComponent, DialogDescriptionComponent],
})
class ProjectedNamesHost { }

@Component({
    template: `
        <ui-dialog>
            <ui-dialog-content title="Simple title" description="Simple description">Body</ui-dialog-content>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogContentComponent],
})
class SimpleNamesHost { }

@Component({
    template: `
        <ui-dialog>
            <ui-dialog-content>Just text, no title</ui-dialog-content>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogContentComponent],
})
class UnnamedHost { }

// The outer dialog has no title of its own; the inner one does. Both start open, so they render in
// the same pass and the outer panel's lookup could reach the inner title if it did not stop at its own.
@Component({
    template: `
        <ui-dialog [open]="true">
            <ui-dialog-content>
                <ui-dialog [open]="true">
                    <ui-dialog-content title="Inner title" description="Inner description">Inner body</ui-dialog-content>
                </ui-dialog>
            </ui-dialog-content>
        </ui-dialog>
    `,
    imports: [DialogComponent, DialogContentComponent],
})
class NestedHost { }

describe('Dialog accessibility', () => {
    const open = async <T>(host: new () => T): Promise<ComponentFixture<T>> => {
        await TestBed.configureTestingModule({ imports: [host] }).compileComponents();
        const fixture = TestBed.createComponent(host);
        fixture.detectChanges();
        // A nested dialog only appears once its parent's panel has rendered, so open in rounds until none is left closed.
        for (let round = 0; round < 3; round++) {
            for (const d of fixture.debugElement.queryAll(By.directive(DialogComponent))) {
                (d.componentInstance as DialogComponent).show();
            }
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        }
        return fixture;
    };
    const panels = (fixture: ComponentFixture<unknown>): HTMLElement[] =>
        fixture.debugElement.queryAll(By.css('[data-slot="dialog-content"]')).map(p => p.nativeElement as HTMLElement);

    it('is a modal dialog named by its own projected title and described by its description', async () => {
        const fixture = await open(ProjectedNamesHost);
        const [panel] = panels(fixture);
        const title = fixture.nativeElement.querySelector('[data-slot="dialog-title"]') as HTMLElement;
        const description = fixture.nativeElement.querySelector('[data-slot="dialog-description"]') as HTMLElement;

        expect(panel?.getAttribute('role')).toBe('dialog');
        expect(panel?.getAttribute('aria-modal')).toBe('true');
        expect(title.id).toBeTruthy();
        expect(description.id).toBeTruthy();
        expect(panel?.getAttribute('aria-labelledby')).toBe(title.id);
        expect(panel?.getAttribute('aria-describedby')).toBe(description.id);
    });

    it('does the same in simple mode, where the title and description come from inputs', async () => {
        const fixture = await open(SimpleNamesHost);
        const [panel] = panels(fixture);
        const title = fixture.nativeElement.querySelector('[data-slot="dialog-title"]') as HTMLElement;
        const description = fixture.nativeElement.querySelector('[data-slot="dialog-description"]') as HTMLElement;

        expect(panel?.getAttribute('role')).toBe('dialog');
        expect(panel?.getAttribute('aria-labelledby')).toBe(title.id);
        expect(panel?.getAttribute('aria-describedby')).toBe(description.id);
    });

    it('still declares itself a modal dialog when it has no title, and points at nothing', async () => {
        const fixture = await open(UnnamedHost);
        const [panel] = panels(fixture);

        expect(panel?.getAttribute('role')).toBe('dialog');
        expect(panel?.getAttribute('aria-modal')).toBe('true');
        expect(panel?.hasAttribute('aria-labelledby')).toBe(false);
        expect(panel?.hasAttribute('aria-describedby')).toBe(false);
    });

    it('never borrows a nested dialog\'s title: each panel is named by its own, with distinct ids', async () => {
        const fixture = await open(NestedHost);
        const [outer, inner] = panels(fixture);
        const innerTitle = fixture.nativeElement.querySelector('[data-slot="dialog-title"]') as HTMLElement;

        // The outer panel has no title of its own, so it has no name to point at.
        expect(outer?.hasAttribute('aria-labelledby')).toBe(false);
        expect(outer?.hasAttribute('aria-describedby')).toBe(false);
        expect(innerTitle.id).toBeTruthy();
        expect(inner?.getAttribute('aria-labelledby')).toBe(innerTitle.id);
    });
});
