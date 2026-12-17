import { Component, signal, viewChild, viewChildren } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatePickerComponent, DateRangePickerComponent } from './date-picker';
import { DropdownMenuComponent, DropdownMenuContentComponent, DropdownMenuItemComponent, DropdownMenuTriggerComponent } from './dropdown-menu';
import { EmojiPickerComponent, EmojiPickerContentComponent, EmojiPickerTriggerComponent } from './emoji-picker';
import { HoverCardComponent, HoverCardContentComponent } from './hover-card';
import { MenubarComponent, MenubarContentComponent, MenubarItemComponent, MenubarMenuComponent, MenubarTriggerComponent } from './menubar';
import { NavigationMenuComponent, type NavigationMenuItem } from './navigation-menu';
import { PopoverComponent, PopoverContentComponent, PopoverTriggerComponent } from './popover';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from './select';
import { SpeedDialComponent, SpeedDialItemComponent, SpeedDialMenuComponent, SpeedDialTriggerComponent } from './speed-dial';
import { SplitButtonComponent } from './split-button';

/** Two of every popup that opens from its own trigger, side by side. */
@Component({
    template: `
        @for (n of [1, 2]; track n) {
            <ui-dropdown-menu>
                <ui-dropdown-menu-trigger><button type="button">Menu {{ n }}</button></ui-dropdown-menu-trigger>
                <ui-dropdown-menu-content><ui-dropdown-menu-item>Edit</ui-dropdown-menu-item></ui-dropdown-menu-content>
            </ui-dropdown-menu>
            <ui-popover>
                <ui-popover-trigger><button type="button">Popover {{ n }}</button></ui-popover-trigger>
                <ui-popover-content>Details</ui-popover-content>
            </ui-popover>
            <ui-select>
                <ui-select-trigger><ui-select-value placeholder="Pick {{ n }}" /></ui-select-trigger>
                <ui-select-content><ui-select-item value="a">A</ui-select-item></ui-select-content>
            </ui-select>
            <ui-emoji-picker>
                <ui-emoji-picker-trigger><button type="button">Emoji {{ n }}</button></ui-emoji-picker-trigger>
                <ui-emoji-picker-content />
            </ui-emoji-picker>
            <ui-speed-dial>
                <ui-speed-dial-trigger ariaLabel="Dial {{ n }}">+</ui-speed-dial-trigger>
                <ui-speed-dial-menu ariaLabel="Actions"><ui-speed-dial-item>One</ui-speed-dial-item></ui-speed-dial-menu>
            </ui-speed-dial>
            <ui-split-button label="Save {{ n }}" [items]="splitItems" />
            <ui-date-picker />
            <ui-date-range-picker />
            <ui-menubar>
                <ui-menubar-menu>
                    <ui-menubar-trigger>File {{ n }}</ui-menubar-trigger>
                    <ui-menubar-content><ui-menubar-item>New</ui-menubar-item></ui-menubar-content>
                </ui-menubar-menu>
            </ui-menubar>
            <ui-navigation-menu [items]="navItems" />
            <ui-hover-card><ui-hover-card-content>Profile</ui-hover-card-content></ui-hover-card>
        }
        <button type="button" data-testid="stops-clicks" (click)="$event.stopPropagation()">Row action</button>
    `,
    imports: [
        DropdownMenuComponent, DropdownMenuTriggerComponent, DropdownMenuContentComponent, DropdownMenuItemComponent,
        PopoverComponent, PopoverTriggerComponent, PopoverContentComponent,
        SelectComponent, SelectTriggerComponent, SelectValueComponent, SelectContentComponent, SelectItemComponent,
        EmojiPickerComponent, EmojiPickerTriggerComponent, EmojiPickerContentComponent,
        SpeedDialComponent, SpeedDialTriggerComponent, SpeedDialMenuComponent, SpeedDialItemComponent,
        SplitButtonComponent, DatePickerComponent, DateRangePickerComponent,
        MenubarComponent, MenubarMenuComponent, MenubarTriggerComponent, MenubarContentComponent, MenubarItemComponent,
        NavigationMenuComponent, HoverCardComponent, HoverCardContentComponent,
    ],
})
class TwoOfEachHostComponent {
    readonly splitItems = [{ label: 'Save as', value: 'as' }];
    readonly navItems: NavigationMenuItem[] = [{ label: 'Docs', children: [{ title: 'Intro', href: '#intro' }] }];
    readonly menubars = viewChildren(MenubarComponent);
    readonly navs = viewChildren(NavigationMenuComponent);
    readonly hoverCards = viewChildren(HoverCardComponent);
    readonly dropdowns = viewChildren(DropdownMenuComponent);
    readonly popovers = viewChildren(PopoverComponent);
    readonly selects = viewChildren(SelectComponent);
    readonly pickers = viewChildren(EmojiPickerComponent);
    readonly dials = viewChildren(SpeedDialComponent);
    readonly splits = viewChildren(SplitButtonComponent);
    readonly datePickers = viewChildren(DatePickerComponent);
    readonly rangePickers = viewChildren(DateRangePickerComponent);
}

@Component({
    template: `
        <label for="trigger-button">Details</label>
        <ui-popover>
            <ui-popover-trigger><button id="trigger-button" type="button">Open</button></ui-popover-trigger>
            <ui-popover-content>Details</ui-popover-content>
        </ui-popover>
        <label for="trigger-button" data-testid="help-label">See <a href="#help" (click)="$event.preventDefault()">help</a></label>
        <label for="outside-input">Name</label>
        <input id="outside-input" />
        <label for="disabled-button">Disabled</label>
        <ui-popover>
            <ui-popover-trigger><button id="disabled-button" type="button" disabled>Open</button></ui-popover-trigger>
            <ui-popover-content>Details</ui-popover-content>
        </ui-popover>
        <label for="menu-button">Menu</label>
        <ui-dropdown-menu>
            <ui-dropdown-menu-trigger><button id="menu-button" type="button">Open</button></ui-dropdown-menu-trigger>
            <ui-dropdown-menu-content><ui-dropdown-menu-item>Edit</ui-dropdown-menu-item></ui-dropdown-menu-content>
        </ui-dropdown-menu>
    `,
    imports: [PopoverComponent, PopoverTriggerComponent, PopoverContentComponent, DropdownMenuComponent, DropdownMenuTriggerComponent, DropdownMenuContentComponent, DropdownMenuItemComponent],
})
class LabelledTriggersHostComponent {
    readonly popover = viewChildren(PopoverComponent);
    readonly dropdown = viewChildren(DropdownMenuComponent);
}

/** A popover whose content stops its clicks and removes the button that was clicked. */
@Component({
    template: `
        <ui-popover>
            <ui-popover-trigger><button type="button">Open</button></ui-popover-trigger>
            <ui-popover-content>
                @if (shown()) {
                    <button type="button" data-testid="self-removing" (click)="$event.stopPropagation(); shown.set(false)">Remove me</button>
                }
            </ui-popover-content>
        </ui-popover>
    `,
    imports: [PopoverComponent, PopoverTriggerComponent, PopoverContentComponent],
})
class SelfRemovingHostComponent {
    readonly shown = signal(true);
    readonly popover = viewChild.required(PopoverComponent);
}

/** Controls that open or toggle a popover from outside it. */
@Component({
    template: `
        <button type="button" data-testid="toggle" (click)="popover.toggle()">Toggle</button>
        <button type="button" data-testid="toggle-stopped" (click)="$event.stopPropagation(); popover.toggle()">Toggle, stopped</button>
        <button type="button" data-testid="show" (click)="popover.show()">Show</button>
        <button type="button" data-testid="show-stopped" (click)="$event.stopPropagation(); popover.show()">Show, stopped</button>
        <ui-popover #popover><ui-popover-content>Details</ui-popover-content></ui-popover>
    `,
    imports: [PopoverComponent, PopoverContentComponent],
})
class OutsideControlsHostComponent {
    readonly popover = viewChild.required(PopoverComponent);
}

describe('a popup closes when another one is opened', () => {
    let fixture: ComponentFixture<TwoOfEachHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [TwoOfEachHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(TwoOfEachHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    // A click whose target stops propagation never reaches the document, so the popups settle it a macrotask later.
    const click = async (element: Element | null): Promise<void> => {
        (element as HTMLElement).click();
        await new Promise(resolve => setTimeout(resolve));
        fixture.detectChanges();
    };
    const triggers = (selector: string): Element[] => Array.from(fixture.nativeElement.querySelectorAll(selector));

    it.each([
        { name: 'dropdown menu', selector: 'ui-dropdown-menu-trigger button', open: (h: TwoOfEachHostComponent) => h.dropdowns().map(d => d.open()) },
        { name: 'popover', selector: 'ui-popover-trigger button', open: (h: TwoOfEachHostComponent) => h.popovers().map(p => p.open()) },
        { name: 'select', selector: 'ui-select-trigger button', open: (h: TwoOfEachHostComponent) => h.selects().map(s => s.open()) },
        { name: 'emoji picker', selector: 'ui-emoji-picker-trigger button', open: (h: TwoOfEachHostComponent) => h.pickers().map(p => p.open()) },
        { name: 'speed dial', selector: 'ui-speed-dial-trigger [data-slot="speed-dial-trigger"]', open: (h: TwoOfEachHostComponent) => h.dials().map(d => d.open()) },
        { name: 'split button', selector: 'ui-split-button [aria-haspopup="menu"]', open: (h: TwoOfEachHostComponent) => h.splits().map(s => s.isOpen()) },
        { name: 'date picker', selector: 'ui-date-picker button[aria-haspopup="dialog"]', open: (h: TwoOfEachHostComponent) => h.datePickers().map(p => p.isOpen()) },
        { name: 'date range picker', selector: 'ui-date-range-picker button[aria-haspopup="dialog"]', open: (h: TwoOfEachHostComponent) => h.rangePickers().map(p => p.isOpen()) },
        { name: 'menubar', selector: '[data-slot="menubar-trigger"]', open: (h: TwoOfEachHostComponent) => h.menubars().map(m => !!m.service.activeMenuId()) },
        { name: 'navigation menu', selector: '[data-slot="navigation-menu-trigger"]', open: (h: TwoOfEachHostComponent) => h.navs().map(n => !!n.service.activeItem()) },
    ])('$name: opening the second leaves only the second open', async ({ selector, open }) => {
        const [first, second] = triggers(selector);

        await click(first);
        expect(open(fixture.componentInstance)).toEqual([true, false]);

        await click(second);
        expect(open(fixture.componentInstance)).toEqual([false, true]);
    });

    it.each([
        { name: 'dropdown menu', selector: 'ui-dropdown-menu-trigger button', open: (h: TwoOfEachHostComponent) => h.dropdowns().map(d => d.open()) },
        { name: 'popover', selector: 'ui-popover-trigger button', open: (h: TwoOfEachHostComponent) => h.popovers().map(p => p.open()) },
        { name: 'select', selector: 'ui-select-trigger button', open: (h: TwoOfEachHostComponent) => h.selects().map(s => s.open()) },
        { name: 'emoji picker', selector: 'ui-emoji-picker-trigger button', open: (h: TwoOfEachHostComponent) => h.pickers().map(p => p.open()) },
        { name: 'speed dial', selector: 'ui-speed-dial-trigger [data-slot="speed-dial-trigger"]', open: (h: TwoOfEachHostComponent) => h.dials().map(d => d.open()) },
        { name: 'split button', selector: 'ui-split-button [aria-haspopup="menu"]', open: (h: TwoOfEachHostComponent) => h.splits().map(s => s.isOpen()) },
        { name: 'date picker', selector: 'ui-date-picker button[aria-haspopup="dialog"]', open: (h: TwoOfEachHostComponent) => h.datePickers().map(p => p.isOpen()) },
        { name: 'date range picker', selector: 'ui-date-range-picker button[aria-haspopup="dialog"]', open: (h: TwoOfEachHostComponent) => h.rangePickers().map(p => p.isOpen()) },
        { name: 'menubar', selector: '[data-slot="menubar-trigger"]', open: (h: TwoOfEachHostComponent) => h.menubars().map(m => !!m.service.activeMenuId()) },
        { name: 'navigation menu', selector: '[data-slot="navigation-menu-trigger"]', open: (h: TwoOfEachHostComponent) => h.navs().map(n => !!n.service.activeItem()) },
    ])('$name: closes on a click whose target stops propagation', async ({ selector, open }) => {
        await click(triggers(selector)[0]);
        expect(open(fixture.componentInstance)).toEqual([true, false]);

        await click(fixture.nativeElement.querySelector('[data-testid="stops-clicks"]'));
        expect(open(fixture.componentInstance)).toEqual([false, false]);
    });
    // Opened by a tap, which is what arms its outside click.
    it('hover card: closes on a click whose target stops propagation', async () => {
        const [card] = fixture.componentInstance.hoverCards();
        card.toggle();
        fixture.detectChanges();

        await click(fixture.nativeElement.querySelector('[data-testid="stops-clicks"]'));

        expect(card.open()).toBe(false);
    });
});

describe('a click inside a popup that stops it and removes its own target', () => {
    it('does not close the popup', async () => {
        await TestBed.configureTestingModule({ imports: [SelfRemovingHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(SelfRemovingHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        fixture.componentInstance.popover().show();
        fixture.detectChanges();

        (document.querySelector('[data-testid="self-removing"]') as HTMLElement).click();
        await new Promise(resolve => setTimeout(resolve));
        fixture.detectChanges();

        expect(fixture.componentInstance.shown()).toBe(false);
        expect(fixture.componentInstance.popover().open()).toBe(true);
        fixture.nativeElement.remove();
    });
});

describe('a control outside a popover that opens or toggles it', () => {
    let fixture: ComponentFixture<OutsideControlsHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [OutsideControlsHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(OutsideControlsHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    const press = async (testId: string): Promise<boolean> => {
        (fixture.nativeElement.querySelector(`[data-testid="${testId}"]`) as HTMLElement).click();
        await new Promise(resolve => setTimeout(resolve));
        fixture.detectChanges();
        return fixture.componentInstance.popover().open();
    };

    it.each(['toggle', 'toggle-stopped'])('%s: opens it, closes it again, and opens it again', async (testId) => {
        expect(await press(testId)).toBe(true);
        expect(await press(testId)).toBe(false);
        expect(await press(testId)).toBe(true);
    });

    it.each(['show', 'show-stopped'])('%s: opens it and leaves it open', async (testId) => {
        expect(await press(testId)).toBe(true);
    });
});

describe('a click on a label for a trigger', () => {
    let fixture: ComponentFixture<LabelledTriggersHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [LabelledTriggersHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(LabelledTriggersHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    it.each([
        { name: 'popover', label: 'label[for="trigger-button"]', open: (h: LabelledTriggersHostComponent) => h.popover()[0].open() },
        { name: 'dropdown menu', label: 'label[for="menu-button"]', open: (h: LabelledTriggersHostComponent) => h.dropdown()[0].open() },
    ])('$name: toggles it, as a click on the trigger does', ({ label, open }) => {
        const labelElement: HTMLElement = fixture.nativeElement.querySelector(label);

        labelElement.click();
        fixture.detectChanges();
        expect(open(fixture.componentInstance)).toBe(true);

        labelElement.click();
        fixture.detectChanges();
        expect(open(fixture.componentInstance)).toBe(false);
    });

    it.each([
        { name: 'a control outside the popup', label: 'label[for="outside-input"]', popover: 0 },
        { name: 'a disabled trigger, which the browser forwards nothing to', label: 'label[for="disabled-button"]', popover: 1 },
        { name: 'the trigger, but the click is on a link inside the label, which is not forwarded', label: '[data-testid="help-label"] a', popover: 0 },
    ])('closes an open popover when its control is $name', ({ label, popover }) => {
        fixture.componentInstance.popover()[popover].show();
        fixture.detectChanges();

        (fixture.nativeElement.querySelector(label) as HTMLElement).click();
        fixture.detectChanges();

        expect(fixture.componentInstance.popover()[popover].open()).toBe(false);
    });
});
