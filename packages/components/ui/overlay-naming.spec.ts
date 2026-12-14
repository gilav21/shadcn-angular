import { Component, signal, Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import {
    AlertDialogComponent,
    AlertDialogContentComponent,
    AlertDialogDescriptionComponent,
    AlertDialogTitleComponent,
} from './alert-dialog';
import { DialogComponent, DialogContentComponent, DialogDescriptionComponent, DialogTitleComponent } from './dialog';
import { DrawerComponent, DrawerContentComponent, DrawerDescriptionComponent, DrawerTitleComponent } from './drawer';
import { SheetComponent, SheetContentComponent, SheetDescriptionComponent, SheetTitleComponent } from './sheet';

/** Every modal overlay names and describes itself from its own title and description. */
abstract class NamedHost {
    readonly loaded = signal(false);
}

@Component({
    template: `<ui-dialog [open]="true"><ui-dialog-content>
        @if (loaded()) { <ui-dialog-title>Name</ui-dialog-title><ui-dialog-description>About</ui-dialog-description> }
    </ui-dialog-content></ui-dialog>`,
    imports: [DialogComponent, DialogContentComponent, DialogTitleComponent, DialogDescriptionComponent],
})
class LateDialog extends NamedHost {}

@Component({
    template: `<ui-alert-dialog [open]="true"><ui-alert-dialog-content>
        @if (loaded()) { <ui-alert-dialog-title>Name</ui-alert-dialog-title><ui-alert-dialog-description>About</ui-alert-dialog-description> }
    </ui-alert-dialog-content></ui-alert-dialog>`,
    imports: [AlertDialogComponent, AlertDialogContentComponent, AlertDialogTitleComponent, AlertDialogDescriptionComponent],
})
class LateAlertDialog extends NamedHost {}

@Component({
    template: `<ui-sheet><ui-sheet-content>
        @if (loaded()) { <ui-sheet-title>Name</ui-sheet-title><ui-sheet-description>About</ui-sheet-description> }
    </ui-sheet-content></ui-sheet>`,
    imports: [SheetComponent, SheetContentComponent, SheetTitleComponent, SheetDescriptionComponent],
})
class LateSheet extends NamedHost {}

@Component({
    template: `<ui-drawer [open]="true"><ui-drawer-content>
        @if (loaded()) { <ui-drawer-title>Name</ui-drawer-title><ui-drawer-description>About</ui-drawer-description> }
    </ui-drawer-content></ui-drawer>`,
    imports: [DrawerComponent, DrawerContentComponent, DrawerTitleComponent, DrawerDescriptionComponent],
})
class LateDrawer extends NamedHost {}

@Component({
    template: `<ui-alert-dialog [open]="true"><ui-alert-dialog-content title="Name" description="About" /></ui-alert-dialog>`,
    imports: [AlertDialogComponent, AlertDialogContentComponent],
})
class SimpleAlertDialog extends NamedHost {}

@Component({
    template: `<ui-sheet><ui-sheet-content title="Name" description="About" /></ui-sheet>`,
    imports: [SheetComponent, SheetContentComponent],
})
class SimpleSheet extends NamedHost {}

@Component({
    template: `<ui-drawer [open]="true"><ui-drawer-content title="Name" description="About" /></ui-drawer>`,
    imports: [DrawerComponent, DrawerContentComponent],
})
class SimpleDrawer extends NamedHost {}

async function open(host: Type<NamedHost>): Promise<ComponentFixture<NamedHost>> {
    const fixture = TestBed.createComponent(host);
    // `ui-sheet` has no `open` input to bind.
    for (const sheet of fixture.debugElement.children) {
        if (sheet.componentInstance instanceof SheetComponent) sheet.componentInstance.show();
    }
    await fixture.whenStable();
    return fixture;
}

/** The text the panel's `attribute` points at, or null when it points at nothing. */
function referenced(fixture: ComponentFixture<NamedHost>, attribute: string): string | null {
    const root = fixture.nativeElement as HTMLElement;
    const panel = root.querySelector('[role="dialog"], [role="alertdialog"]')!;
    const id = panel.getAttribute(attribute);
    return id ? root.querySelector(`#${id}`)!.textContent!.trim() : null;
}

describe('modal overlay accessible name and description', () => {
    it.each<[string, Type<NamedHost>]>([
        ['alert dialog', SimpleAlertDialog],
        ['sheet', SimpleSheet],
        ['drawer', SimpleDrawer],
    ])('come from the simple-mode inputs: %s', async (...[, host]) => {
        const fixture = await open(host);

        expect(referenced(fixture, 'aria-labelledby')).toBe('Name');
        expect(referenced(fixture, 'aria-describedby')).toBe('About');
    });

    it.each<[string, Type<NamedHost>]>([
        ['dialog', LateDialog],
        ['alert dialog', LateAlertDialog],
        ['sheet', LateSheet],
        ['drawer', LateDrawer],
    ])('follow a projected title that appears after opening: %s', async (...[, host]) => {
        const fixture = await open(host);
        fixture.componentInstance.loaded.set(true);
        await fixture.whenStable();

        expect(referenced(fixture, 'aria-labelledby')).toBe('Name');
        expect(referenced(fixture, 'aria-describedby')).toBe('About');

        fixture.componentInstance.loaded.set(false);
        await fixture.whenStable();

        expect(referenced(fixture, 'aria-labelledby')).toBeNull();
        expect(referenced(fixture, 'aria-describedby')).toBeNull();
    });

    it('declares the alert dialog modal', async () => {
        const fixture = await open(SimpleAlertDialog);

        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alertdialog"]')!.getAttribute('aria-modal')).toBe('true');
    });
});
