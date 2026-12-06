import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, ApplicationRef, signal } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfirmDirective } from './confirm.directive';
import { By } from '@angular/platform-browser';
import { AlertDialogContentComponent } from '../alert-dialog';
import { ButtonComponent } from './button.component';
import { ConfirmDialogComponent } from './confirm-dialog.component';
import { CONFIRM_DIALOG_LOCALES } from './confirm-dialog.locales';
import { provideUiLocale } from '../../lib/i18n';
import { COMMON_LOCALES, type CommonLocale } from '../../lib/i18n/common.locales';

@Component({
    template: `
        <ui-button
            uiConfirm="This cannot be undone."
            confirmTitle="Delete Item"
            confirmLabel="Yes, delete"
            cancelLabel="No, keep it"
            (confirmed)="onConfirmed()"
        >Delete</ui-button>
    `,
    imports: [ButtonComponent, ConfirmDirective],
})
class TestHostComponent {
    confirmed = false;
    onConfirmed() { this.confirmed = true; }
}

describe('ConfirmDirective', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;
    let appRef: ApplicationRef;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
        appRef = TestBed.inject(ApplicationRef);
        fixture.detectChanges();
        await fixture.whenStable();
    });

    afterEach(() => {
        document.body.querySelectorAll('ui-confirm-dialog').forEach(el => el.remove());
    });

    it('should emit confirmed when the action button is clicked', async () => {
        const spy = vi.spyOn(host, 'onConfirmed');

        const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
        button.click();
        appRef.tick();
        await fixture.whenStable();

        const actionButton = document.body.querySelector('ui-alert-dialog-action') as HTMLElement | null;
        actionButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        appRef.tick();
        await fixture.whenStable();

        expect(spy).toHaveBeenCalled();
    });

    it('should NOT emit confirmed when the cancel button is clicked', async () => {
        const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
        button.click();
        appRef.tick();
        await fixture.whenStable();

        const cancelButton = document.body.querySelector<HTMLElement>('ui-confirm-dialog ui-alert-dialog-cancel');
        expect(cancelButton?.textContent?.trim()).toBe('No, keep it');
        cancelButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        appRef.tick();
        await fixture.whenStable();

        expect(host.confirmed).toBe(false);
        expect(document.body.querySelector('ui-confirm-dialog')).toBeNull();
    });

    it('should pass custom labels to the dialog', async () => {
        const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
        button.click();
        appRef.tick();
        await fixture.whenStable();

        const bodyText = document.body.textContent ?? '';
        expect(bodyText).toContain('Delete Item');
        expect(bodyText).toContain('This cannot be undone.');
        expect(bodyText).toContain('Yes, delete');
        expect(bodyText).toContain('No, keep it');
    });
});

describe('ConfirmDialogComponent', () => {
    let fixture: ComponentFixture<ConfirmDialogComponent>;
    let dialog: ConfirmDialogComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [ConfirmDialogComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(ConfirmDialogComponent);
        dialog = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('emits cancelled when the dialog closes externally (Escape / hide)', () => {
        const cancelledSpy = vi.fn();
        dialog.confirmed.subscribe(() => cancelledSpy('confirmed'));
        dialog.cancelled.subscribe(() => cancelledSpy('cancelled'));

        dialog.show();
        fixture.detectChanges();

        dialog.hide();
        fixture.detectChanges();

        expect(cancelledSpy).toHaveBeenCalledWith('cancelled');
    });

    it('emits confirmed (not cancelled) via onConfirm()', () => {
        const confirmedSpy = vi.fn();
        const cancelledSpy = vi.fn();
        dialog.confirmed.subscribe(confirmedSpy);
        dialog.cancelled.subscribe(cancelledSpy);

        dialog.show();
        fixture.detectChanges();

        dialog.onConfirm();
        fixture.detectChanges();

        expect(confirmedSpy).toHaveBeenCalledTimes(1);
        expect(cancelledSpy).not.toHaveBeenCalled();
        expect(dialog.open()).toBe(false);
    });

    it('emits cancelled once via onCancel() without double-firing from the effect', () => {
        const cancelledSpy = vi.fn();
        dialog.cancelled.subscribe(cancelledSpy);

        dialog.show();
        fixture.detectChanges();

        dialog.onCancel();
        fixture.detectChanges();

        expect(cancelledSpy).toHaveBeenCalledTimes(1);
        expect(dialog.open()).toBe(false);
    });
});

@Component({
    template: `<ui-button uiConfirm="Delete?" [locale]="locale">Delete</ui-button>`,
    imports: [ButtonComponent, ConfirmDirective],
})
class DefaultTextsHostComponent {
    locale: CommonLocale | undefined;
}

describe('a uiConfirm dialog', () => {
    afterEach(() => {
        document.body.querySelectorAll('ui-confirm-dialog').forEach(el => el.remove());
        TestBed.resetTestingModule();
    });

    it.each([
        { name: 'the app language', app: 'ru-RU', locale: undefined, next: 'he-IL', dir: null },
        {
            name: "a hand-written dictionary's language",
            app: 'en',
            locale: { ...COMMON_LOCALES['en'], code: 'it', rtl: true, confirm: 'Conferma' },
            next: 'de-DE',
            dir: 'rtl',
        },
    ])('stays in $name and direction when the app locale changes', async ({ app, locale, next, dir }) => {
        const appLocale = signal(app);
        TestBed.configureTestingModule({ imports: [DefaultTextsHostComponent], providers: [provideUiLocale(appLocale)] });
        const fixture = TestBed.createComponent(DefaultTextsHostComponent);
        fixture.componentInstance.locale = locale;
        fixture.detectChanges();
        const appRef = TestBed.inject(ApplicationRef);
        const dialogText = () => document.body.querySelector('ui-confirm-dialog')!.textContent!.replaceAll(/\s+/g, ' ').trim();
        const dialogDir = () => document.body.querySelector('ui-confirm-dialog [dir]')?.getAttribute('dir') ?? null;

        (fixture.nativeElement as HTMLElement).querySelector('button')!.click();
        appRef.tick();
        await fixture.whenStable();
        const opened = dialogText();
        expect(dialogDir()).toBe(dir);

        appLocale.set(next);
        appRef.tick();
        await fixture.whenStable();

        expect([dialogText(), dialogDir()]).toEqual([opened, dir]);
    });
});

describe('ConfirmDialogComponent used directly', () => {
    // A body, not an expression: jest rejects a hook that returns a value.
    afterEach(() => {
        TestBed.resetTestingModule();
    });

    // Read off the content's input: the dialog overrides every text the content would show from it.
    it("hands its content the common words of a regional dictionary's language", () => {
        const fixture = TestBed.createComponent(ConfirmDialogComponent);
        fixture.componentRef.setInput('locale', { ...CONFIRM_DIALOG_LOCALES['de'], code: 'de-AT' });
        fixture.detectChanges();
        const content = fixture.debugElement.query(By.directive(AlertDialogContentComponent))
            .componentInstance as AlertDialogContentComponent;

        expect(content.locale()).toEqual({ ...COMMON_LOCALES['de'], code: 'de-AT', rtl: undefined });
    });

    it("follows the app locale with its default strings, and keeps one a caller sets", () => {
        const appLocale = signal('he-IL');
        TestBed.configureTestingModule({ providers: [provideUiLocale(appLocale)] });
        const dialog = TestBed.createComponent(ConfirmDialogComponent).componentInstance;
        const texts = () => [dialog.title(), dialog.description(), dialog.confirmLabel(), dialog.cancelLabel()];
        const { he, de } = CONFIRM_DIALOG_LOCALES;

        dialog.description.set('Delete all files?');
        expect(texts()).toEqual([he.title, 'Delete all files?', he.confirm, he.cancel]);

        appLocale.set('de-DE');
        expect(texts()).toEqual([de.title, 'Delete all files?', de.confirm, de.cancel]);
    });
});
