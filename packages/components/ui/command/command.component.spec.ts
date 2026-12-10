import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal, viewChild } from '@angular/core';
import {
    CommandComponent,
    CommandInputComponent,
    CommandListComponent,
    CommandItemComponent,
    CommandGroupComponent,
    CommandEmptyComponent,
    CommandSeparatorComponent,
    CommandShortcutComponent,
    CommandDialogComponent,
    CommandService,
    generateId,
} from '../command';
import { ShortcutBindingService } from '../../lib/shortcut-binding.service';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { By } from '@angular/platform-browser';

@Component({
    template: `
        <ui-command>
            <ui-command-input placeholder="Type a command..." />
            <ui-command-list>
                <ui-command-empty>No results found.</ui-command-empty>
                <ui-command-group heading="Suggestions">
                    <ui-command-item value="calendar" (selectItem)="onCalendarSelect($event)">
                        Calendar
                        <ui-command-shortcut>Ctrl+C</ui-command-shortcut>
                    </ui-command-item>
                    <ui-command-item value="search" (selectItem)="onSearchSelect($event)">Search</ui-command-item>
                </ui-command-group>
                <ui-command-separator />
                <ui-command-group heading="Settings">
                    <ui-command-item value="profile" (selectItem)="onProfileSelect($event)">Profile</ui-command-item>
                </ui-command-group>
            </ui-command-list>
        </ui-command>
    `,
    imports: [
        CommandComponent,
        CommandInputComponent,
        CommandListComponent,
        CommandItemComponent,
        CommandGroupComponent,
        CommandEmptyComponent,
        CommandSeparatorComponent,
        CommandShortcutComponent,
    ]
})
class TestHostComponent {
    onCalendarSelect = vi.fn();
    onSearchSelect = vi.fn();
    onProfileSelect = vi.fn();
}

describe('CommandComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    // --- Existing creation/structure tests ---

    it('should render command container with data-slot', () => {
        const root = fixture.nativeElement as HTMLElement;
        const missing = ['command', 'command-input', 'command-list', 'command-separator']
            .filter((slot) => root.querySelector(`[data-slot="${slot}"]`) === null);
        expect(missing).toEqual([]);
        const shortcut = root.querySelector('[data-slot="command-shortcut"]');
        expect(shortcut?.textContent?.trim()).toBe('Ctrl+C');
    });

    it('should have input with correct placeholder', () => {
        const input = fixture.debugElement.query(By.css('input'));
        expect(input.nativeElement.placeholder).toBe('Type a command...');
    });

    // --- Filtering tests ---

    describe('filtering', () => {
        it('should filter items based on search input', () => {
            const input = fixture.nativeElement.querySelector('input');
            input.value = 'cal';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            const itemDivs = fixture.nativeElement.querySelectorAll('[data-slot="command-item"]');
            const visibleItems = Array.from(itemDivs).filter((el: any) => !el.classList.contains('hidden'));
            const hiddenItems = Array.from(itemDivs).filter((el: any) => el.classList.contains('hidden'));

            expect(visibleItems).toHaveLength(1);
            expect(hiddenItems).toHaveLength(2);
            expect((visibleItems[0] as HTMLElement).textContent).toContain('Calendar');
        });

        it('should filter items case-insensitively', () => {
            const input = fixture.nativeElement.querySelector('input');
            input.value = 'CAL';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            const itemDivs = fixture.nativeElement.querySelectorAll('[data-slot="command-item"]');
            const visibleItems = Array.from(itemDivs).filter((el: any) => !el.classList.contains('hidden'));

            expect(visibleItems).toHaveLength(1);
            expect((visibleItems[0] as HTMLElement).textContent).toContain('Calendar');
        });

        it('should show all items again when search is cleared', () => {
            const input = fixture.nativeElement.querySelector('input');

            input.value = 'cal';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            input.value = '';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            const itemDivs = fixture.nativeElement.querySelectorAll('[data-slot="command-item"]');
            const hiddenItems = Array.from(itemDivs).filter((el: any) => el.classList.contains('hidden'));
            expect(hiddenItems).toHaveLength(0);
        });
    });

    // --- Keyboard navigation tests ---

    describe('keyboard navigation', () => {
        it('should activate the first item on ArrowDown', () => {
            const input = fixture.nativeElement.querySelector('input');
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            const itemDivs = Array.from(fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')) as HTMLElement[];
            const activeIndex = itemDivs.findIndex(el => el.classList.contains('bg-accent'));

            expect(activeIndex).toBe(0);
            expect(itemDivs[activeIndex].textContent).toContain('Calendar');
        });

        it('should move to the next item on repeated ArrowDown', () => {
            const input = fixture.nativeElement.querySelector('input');
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            const itemDivs = Array.from(fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')) as HTMLElement[];
            const activeIndex = itemDivs.findIndex(el => el.classList.contains('bg-accent'));

            expect(activeIndex).toBe(1);
        });

        it('should move to the previous item on ArrowUp', () => {
            const input = fixture.nativeElement.querySelector('input');

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
            fixture.detectChanges();

            const itemDivs = Array.from(fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')) as HTMLElement[];
            const activeIndex = itemDivs.findIndex(el => el.classList.contains('bg-accent'));

            expect(activeIndex).toBe(0);
        });

        it('should wrap around from last to first on ArrowDown', () => {
            const input = fixture.nativeElement.querySelector('input');

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            const itemDivs = Array.from(fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')) as HTMLElement[];
            const activeIndex = itemDivs.findIndex(el => el.classList.contains('bg-accent'));

            expect(activeIndex).toBe(0);
        });

        it('should land on the last item on ArrowUp, from the first item and from no highlight', () => {
            const input = fixture.nativeElement.querySelector('input');
            const activeIndex = () => {
                const itemDivs = Array.from(fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')) as HTMLElement[];
                return itemDivs.findIndex(el => el.classList.contains('bg-accent'));
            };

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
            fixture.detectChanges();
            expect(activeIndex()).toBe(2);

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
            fixture.detectChanges();
            expect(activeIndex()).toBe(2);
        });

        it('keeps highlighting rows in an engine without scrollIntoView', () => {
            const rows = Array.from(fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')) as HTMLElement[];
            for (const row of rows) {
                Object.defineProperty(row, 'scrollIntoView', { value: undefined, configurable: true });
            }
            const input = fixture.nativeElement.querySelector('input');

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            const active = rows.filter(row => row.classList.contains('bg-accent'));
            expect(active.map(row => row.textContent?.trim())).toEqual(['Search']);
        });
    });

    // --- Enter selects active item ---

    describe('enter selects active item', () => {
        it('should emit select on the active item when Enter is pressed', () => {
            const host = fixture.componentInstance;
            const input = fixture.nativeElement.querySelector('input');

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
            fixture.detectChanges();

            expect(host.onCalendarSelect).toHaveBeenCalledWith('calendar');
        });

        it('should emit select for the second item after navigating to it', () => {
            const host = fixture.componentInstance;
            const input = fixture.nativeElement.querySelector('input');

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
            fixture.detectChanges();

            expect(host.onSearchSelect).toHaveBeenCalledWith('search');
        });

        it('should not emit select when no active item', () => {
            const host = fixture.componentInstance;
            const input = fixture.nativeElement.querySelector('input');

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
            fixture.detectChanges();

            expect(host.onCalendarSelect).not.toHaveBeenCalled();
            expect(host.onSearchSelect).not.toHaveBeenCalled();
            expect(host.onProfileSelect).not.toHaveBeenCalled();
        });
    });

    // --- Empty state ---

    describe('empty state', () => {
        it('should show empty state when search matches nothing', () => {
            const input = fixture.nativeElement.querySelector('input');
            input.value = 'zzzzzzz';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            const emptyEl = fixture.nativeElement.querySelector('[data-slot="command-empty"]');
            expect(emptyEl).toBeTruthy();
            expect(emptyEl.textContent.trim()).toBe('No results found.');
        });

        it('should hide empty state again when search is cleared', () => {
            const input = fixture.nativeElement.querySelector('input');

            input.value = 'zzzzzzz';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            input.value = '';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            const emptyEl = fixture.nativeElement.querySelector('[data-slot="command-empty"]');
            expect(emptyEl).toBeFalsy();
        });
    });

    // --- Group visibility ---

    describe('group visibility', () => {
        it('should hide a group when all its items are filtered out', () => {
            const input = fixture.nativeElement.querySelector('input');
            input.value = 'profile';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            const groupDivs = fixture.nativeElement.querySelectorAll('[data-slot="command-group"]');
            const groupsArray = Array.from(groupDivs) as HTMLElement[];

            const suggestionsGroup = groupsArray.find(g => g.textContent?.includes('Suggestions'));
            const settingsGroup = groupsArray.find(g => g.textContent?.includes('Settings'));

            expect(suggestionsGroup?.classList.contains('hidden')).toBe(true);
            expect(settingsGroup?.classList.contains('hidden')).toBe(false);
        });

        it('should show all groups when search is empty', () => {
            const groupDivs = fixture.nativeElement.querySelectorAll('[data-slot="command-group"]');
            const hiddenGroups = Array.from(groupDivs).filter((el: any) => el.classList.contains('hidden'));
            expect(hiddenGroups).toHaveLength(0);
        });
    });

    // --- Item click emits select ---

    describe('item click', () => {
        it('should emit select when a command-item is clicked', () => {
            const host = fixture.componentInstance;

            const itemDivs = fixture.nativeElement.querySelectorAll('[data-slot="command-item"]');
            (itemDivs[0] as HTMLElement).click();
            fixture.detectChanges();

            expect(host.onCalendarSelect).toHaveBeenCalledWith('calendar');
        });

    });

    // --- Filtering + navigation interaction ---

    describe('filtering and navigation interaction', () => {
        it('should navigate only through filtered items after searching', () => {
            const host = fixture.componentInstance;
            const input = fixture.nativeElement.querySelector('input');

            input.value = 'se';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            const visibleItems = Array.from(
                fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')
            ).filter((el: any) => !el.classList.contains('hidden')) as HTMLElement[];
            expect(visibleItems).toHaveLength(1);

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();

            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
            fixture.detectChanges();

            expect(host.onSearchSelect).toHaveBeenCalledWith('search');
        });

        it('should auto-set active item to the first filtered result on input', () => {
            const input = fixture.nativeElement.querySelector('input');

            input.value = 'profile';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            const itemDivs = Array.from(
                fixture.nativeElement.querySelectorAll('[data-slot="command-item"]')
            ).filter((el: any) => !el.classList.contains('hidden')) as HTMLElement[];

            expect(itemDivs).toHaveLength(1);
            expect(itemDivs[0].classList.contains('bg-accent')).toBe(true);
        });
    });
});

describe('CommandInputComponent — i18n integration', () => {
    @Component({
        template: `<ui-command><ui-command-input [locale]="locale"></ui-command-input></ui-command>`,
        imports: [CommandComponent, CommandInputComponent],
    })
    class CommandI18nHost {
        locale: string | undefined = undefined;
    }

    async function setup(locale?: string, providerLocale?: string) {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [CommandI18nHost],
            providers: providerLocale ? [provideUiLocale(providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(CommandI18nHost);
        if (locale) fixture.componentInstance.locale = locale;
        fixture.detectChanges();
        return fixture;
    }

    it('defaults placeholder + aria-label to English', async () => {
        const fixture = await setup();
        const input = fixture.nativeElement.querySelector('input');
        expect(input.getAttribute('placeholder')).toBe('Search...');
        expect(input.getAttribute('aria-label')).toBe('Search');
    });

    it('localises placeholder + aria-label when locale="he"', async () => {
        const fixture = await setup('he');
        const input = fixture.nativeElement.querySelector('input');
        expect(input.getAttribute('placeholder')).toBe('...חיפוש');
        expect(input.getAttribute('aria-label')).toBe('חיפוש');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup(undefined, 'fr');
        const input = fixture.nativeElement.querySelector('input');
        expect(input.getAttribute('placeholder')).toBe('Rechercher...');
    });
});

describe('CommandComponent service-driven behaviour', () => {
    @Component({
        template: `
            <ui-command>
                <ui-command-input />
                <ui-command-list>
                    <ui-command-item value="calendar" (selectItem)="sel($event)">Calendar</ui-command-item>
                    <ui-command-item value="profile" (selectItem)="sel($event)">Profile</ui-command-item>
                </ui-command-list>
            </ui-command>
        `,
        imports: [CommandComponent, CommandInputComponent, CommandListComponent, CommandItemComponent],
    })
    class DrivenHost {
        sel = vi.fn();
    }

    let fixture: ComponentFixture<DrivenHost>;
    let service: CommandService;
    let command: CommandComponent;
    let itemIds: string[];

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DrivenHost] }).compileComponents();
        fixture = TestBed.createComponent(DrivenHost);
        fixture.detectChanges();
        const commandDe = fixture.debugElement.query(By.directive(CommandComponent));
        service = commandDe.injector.get(CommandService);
        command = commandDe.componentInstance as CommandComponent;
        itemIds = fixture.debugElement
            .queryAll(By.directive(CommandItemComponent))
            .map(de => (de.componentInstance as CommandItemComponent).id);
    });

    it('resets a filtered-out active item to the first remaining match', () => {
        service.activeItemId.set(itemIds[0]);
        service.search.set('profile');
        fixture.detectChanges();

        expect(service.activeItemId()).toBe(itemIds[1]);
    });

    it('delegates moveNext/movePrev/selectActive to the service', () => {
        command.moveNext();
        fixture.detectChanges();
        expect(service.activeItemId()).toBe(itemIds[0]);

        command.moveNext();
        fixture.detectChanges();
        expect(service.activeItemId()).toBe(itemIds[1]);

        command.movePrev();
        fixture.detectChanges();
        expect(service.activeItemId()).toBe(itemIds[0]);

        command.selectActive();
        expect(fixture.componentInstance.sel).toHaveBeenCalledWith('calendar');
    });

    it('ignores moveNext/movePrev when no items are visible', () => {
        service.search.set('zzz-no-match');
        fixture.detectChanges();
        expect(service.filteredItems()).toHaveLength(0);

        service.activeItemId.set(null);
        command.moveNext();
        command.movePrev();
        expect(service.activeItemId()).toBeNull();
    });

    it('does not select an active item that is no longer visible', () => {
        service.search.set('zzz-no-match');
        fixture.detectChanges();

        service.activeItemId.set(itemIds[0]);
        command.selectActive();
        expect(fixture.componentInstance.sel).not.toHaveBeenCalled();
    });
});

describe('CommandComponent construction inputs', () => {
    @Component({
        template: `
            <ui-command [shouldFilter]="shouldFilter" [search]="search">
                <ui-command-list>
                    <ui-command-item value="calendar">Calendar</ui-command-item>
                    <ui-command-item value="profile">Profile</ui-command-item>
                </ui-command-list>
            </ui-command>
        `,
        imports: [CommandComponent, CommandListComponent, CommandItemComponent],
    })
    class ConfiguredHost {
        shouldFilter = true;
        search: string | null = null;
    }

    function build(configure: (host: ConfiguredHost) => void): CommandService {
        TestBed.configureTestingModule({ imports: [ConfiguredHost] });
        const fixture = TestBed.createComponent(ConfiguredHost);
        configure(fixture.componentInstance);
        fixture.detectChanges();
        return fixture.debugElement.query(By.directive(CommandComponent)).injector.get(CommandService);
    }

    it('mirrors a non-null search input into the service', () => {
        const service = build(host => { host.search = 'calendar'; });
        expect(service.search()).toBe('calendar');
        expect(service.filteredItems()).toHaveLength(1);
    });

    it('returns every registered item when shouldFilter is false', () => {
        const service = build(host => {
            host.shouldFilter = false;
            host.search = 'zzz-no-match';
        });
        expect(service.filteredItems()).toHaveLength(2);
    });
});

describe('CommandInputComponent — focus', () => {
    @Component({
        template: `<ui-command><ui-command-input /></ui-command>`,
        imports: [CommandComponent, CommandInputComponent],
    })
    class FocusHost { }

    it('focuses the native input when focus() is called', () => {
        TestBed.configureTestingModule({ imports: [FocusHost] });
        const fixture = TestBed.createComponent(FocusHost);
        fixture.detectChanges();

        const inputDe = fixture.debugElement.query(By.directive(CommandInputComponent));
        const inputCmp = inputDe.componentInstance as CommandInputComponent;
        const nativeInput = fixture.nativeElement.querySelector('input') as HTMLInputElement;
        const focusSpy = vi.spyOn(nativeInput, 'focus');

        inputCmp.focus();
        expect(focusSpy).toHaveBeenCalled();
    });

    it('seeds the service search from a non-empty value input on init', () => {
        @Component({
            template: `<ui-command><ui-command-input value="hello" /></ui-command>`,
            imports: [CommandComponent, CommandInputComponent],
        })
        class SeededHost { }

        TestBed.configureTestingModule({ imports: [SeededHost] });
        const fixture = TestBed.createComponent(SeededHost);
        fixture.detectChanges();

        const commandDe = fixture.debugElement.query(By.directive(CommandComponent));
        const service = commandDe.injector.get(CommandService);
        expect(service.search()).toBe('hello');
    });
});

describe('command exported helpers', () => {
    it('generateId returns distinct alphanumeric ids', () => {
        const a = generateId();
        const b = generateId();
        expect(a).not.toBe(b);
        expect(a).toMatch(/^[a-z\d]+$/);
    });
});

describe('CommandDialogComponent', () => {
    @Component({
        template: `
            <ui-command-dialog
                [(open)]="open"
                [shortcut]="shortcut"
                [shortcutEnabled]="enabled"
                [shortcutActionId]="actionId"
            >
                <ui-command-input />
                <ui-command-list>
                    <ui-command-item value="alpha">Alpha</ui-command-item>
                </ui-command-list>
            </ui-command-dialog>
        `,
        imports: [CommandDialogComponent, CommandInputComponent, CommandListComponent, CommandItemComponent],
    })
    class DialogHost {
        open = false;
        shortcut = 'Mod+K';
        enabled = true;
        actionId = 'command-dialog.toggle';
    }

    function createDialog(): ComponentFixture<DialogHost> {
        TestBed.configureTestingModule({ imports: [DialogHost] });
        const fixture = TestBed.createComponent(DialogHost);
        fixture.detectChanges();
        return fixture;
    }

    it('toggles open when the registered shortcut is dispatched', () => {
        const fixture = createDialog();
        const shortcuts = TestBed.inject(ShortcutBindingService);

        const handled = shortcuts.dispatch(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
        fixture.detectChanges();

        expect(handled).toBe(true);
        expect(fixture.componentInstance.open).toBe(true);
    });

    it('focuses the command input shortly after opening', () => {
        vi.useFakeTimers();
        const fixture = createDialog();
        const shortcuts = TestBed.inject(ShortcutBindingService);

        shortcuts.dispatch(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
        fixture.detectChanges();

        const inputDe = fixture.debugElement.query(By.directive(CommandInputComponent));
        const inputCmp = inputDe.componentInstance as CommandInputComponent;
        const focusSpy = vi.spyOn(inputCmp, 'focus');

        vi.advanceTimersByTime(0);

        expect(fixture.componentInstance.open).toBe(true);
        expect(focusSpy).toHaveBeenCalled();

        fixture.destroy();
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('does not register the shortcut when disabled', () => {
        TestBed.configureTestingModule({ imports: [DialogHost] });
        const fixture = TestBed.createComponent(DialogHost);
        fixture.componentInstance.enabled = false;
        fixture.detectChanges();

        const shortcuts = TestBed.inject(ShortcutBindingService);
        const handled = shortcuts.dispatch(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));

        expect(handled).toBe(false);
        expect(fixture.componentInstance.open).toBe(false);
    });

    it('does not register the shortcut when the shortcut string is blank', () => {
        TestBed.configureTestingModule({ imports: [DialogHost] });
        const fixture = TestBed.createComponent(DialogHost);
        fixture.componentInstance.shortcut = '   ';
        fixture.detectChanges();

        const shortcuts = TestBed.inject(ShortcutBindingService);
        const handled = shortcuts.dispatch(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));

        expect(handled).toBe(false);
    });

    it('unregisters the shortcut on destroy', () => {
        const fixture = createDialog();
        const shortcuts = TestBed.inject(ShortcutBindingService);

        fixture.destroy();

        const handled = shortcuts.dispatch(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
        expect(handled).toBe(false);
    });
});

describe('Command palette keys owned by an IME', () => {
    @Component({
        template: `
            <ui-command>
                <ui-command-input />
                <ui-command-list>
                    <ui-command-item value="tokyo" (selectItem)="picked.push($event)">東京</ui-command-item>
                </ui-command-list>
            </ui-command>
        `,
        imports: [CommandComponent, CommandInputComponent, CommandListComponent, CommandItemComponent],
    })
    class ImeHost {
        readonly picked: string[] = [];
    }

    it('selects nothing on the Enter that confirms a candidate, composing or Safari style', () => {
        TestBed.configureTestingModule({ imports: [ImeHost] });
        const fixture = TestBed.createComponent(ImeHost);
        fixture.detectChanges();
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        const press = (init: KeyboardEventInit): void => {
            input.dispatchEvent(new KeyboardEvent('keydown', { cancelable: true, ...init }));
            fixture.detectChanges();
        };
        press({ key: 'ArrowDown' });

        press({ key: 'Enter', isComposing: true });
        press({ key: 'Enter', keyCode: 229 });
        expect(fixture.componentInstance.picked).toEqual([]);

        press({ key: 'Enter' });
        expect(fixture.componentInstance.picked).toEqual(['tokyo']);

    });

    it('keeps the nested page on the Escape that cancels a candidate, and leaves on a real one', () => {
        TestBed.configureTestingModule({ imports: [ImeHost] });
        const fixture = TestBed.createComponent(ImeHost);
        fixture.detectChanges();
        const command: CommandComponent = fixture.debugElement.query(By.directive(CommandComponent)).componentInstance;
        command.pushPage({ id: 'cities' });
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        const escape = (init: KeyboardEventInit): KeyboardEvent => {
            const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, ...init });
            input.dispatchEvent(event);
            return event;
        };

        expect(escape({ isComposing: true }).defaultPrevented).toBe(false);
        expect(escape({ keyCode: 229 }).defaultPrevented).toBe(false);
        expect(command.page()).toEqual({ id: 'cities' });

        expect(escape({}).defaultPrevented).toBe(true);
        expect(command.page()).toBeNull();
    });
});

describe('CommandDialogComponent with rows projected straight into it', () => {
    @Component({
        template: `
            <ui-command-dialog [(open)]="files" shortcutActionId="files.toggle">
                <ui-command-input />
                <ui-command-list><ui-command-item value="readme">Readme</ui-command-item></ui-command-list>
            </ui-command-dialog>
            <ui-command-dialog [(open)]="people" shortcutActionId="people.toggle">
                <ui-command-input />
                <ui-command-list><ui-command-item value="ada">Ada</ui-command-item></ui-command-list>
            </ui-command-dialog>
        `,
        imports: [CommandDialogComponent, CommandInputComponent, CommandListComponent, CommandItemComponent],
    })
    class TwoDialogsHost {
        readonly files = signal(false);
        readonly people = signal(false);
    }

    it('keeps each dialog its own query and rows', async () => {
        TestBed.configureTestingModule({ imports: [TwoDialogsHost] });
        const fixture = TestBed.createComponent(TwoDialogsHost);
        const show = async (dialog: 'files' | 'people'): Promise<HTMLInputElement> => {
            fixture.componentInstance.files.set(dialog === 'files');
            fixture.componentInstance.people.set(dialog === 'people');
            fixture.detectChanges();
            await fixture.whenStable();
            return fixture.nativeElement.querySelector('input');
        };

        const filesInput = await show('files');
        filesInput.value = 'read';
        filesInput.dispatchEvent(new Event('input'));
        const peopleInput = await show('people');

        expect(peopleInput.value).toBe('');
        const row: HTMLElement = fixture.nativeElement.querySelector('[data-slot="command-item"]');
        expect(row.textContent?.trim()).toBe('Ada');
        expect(row.classList.contains('hidden')).toBe(false);
    });
});

describe('Command palette keyboard walk', () => {
    @Component({
        template: `
            <ui-command>
                <ui-command-input />
                <ui-command-list>
                    @if (showRecent()) {
                        <ui-command-group heading="Recent"><ui-command-item value="recent">Recent</ui-command-item></ui-command-group>
                    }
                    <ui-command-group heading="All">
                        <ui-command-item value="first">First</ui-command-item>
                        <ui-command-item value="second">Second</ui-command-item>
                    </ui-command-group>
                    <ui-command-group heading="Locked">
                        <ui-command-item value="locked" [disabled]="true">Locked</ui-command-item>
                        <ui-command-item value="late" [disabled]="lateDisabled()">Late</ui-command-item>
                    </ui-command-group>
                </ui-command-list>
            </ui-command>
        `,
        imports: [
            CommandComponent, CommandInputComponent, CommandListComponent, CommandItemComponent, CommandGroupComponent,
        ],
    })
    class WalkHost {
        readonly showRecent = signal(false);
        readonly lateDisabled = signal(false);
    }

    function setup(): { fixture: ComponentFixture<WalkHost>; press: (key: string) => void; type: (text: string) => void; active: () => string } {
        TestBed.configureTestingModule({ imports: [WalkHost] });
        const fixture = TestBed.createComponent(WalkHost);
        fixture.detectChanges();
        const input = (): HTMLInputElement => fixture.nativeElement.querySelector('input');
        return {
            fixture,
            press: key => {
                input().dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
                fixture.detectChanges();
            },
            type: text => {
                input().value = text;
                input().dispatchEvent(new Event('input'));
                fixture.detectChanges();
            },
            active: () => fixture.nativeElement.querySelector('[data-slot="command-item"].bg-accent')?.textContent?.trim() ?? '',
        };
    }

    it('walks the rows in the order they are on screen, including a group that mounted above the first render', () => {
        const { fixture, press, active } = setup();
        fixture.componentInstance.showRecent.set(true);
        fixture.detectChanges();

        const walked: string[] = [];
        for (let i = 0; i < 5; i++) {
            press('ArrowDown');
            walked.push(active());
        }
        expect(walked).toEqual(['Recent', 'First', 'Second', 'Late', 'Recent']);

        press('ArrowUp');
        expect(active()).toBe('Late');
    });

    it('starts a fresh query on the topmost match, not the earliest registered one', () => {
        const { fixture, type, active } = setup();
        fixture.componentInstance.showRecent.set(true);
        fixture.detectChanges();

        type('r');

        expect(active()).toBe('Recent');
    });

    it('skips a disabled row in both directions, including one that became disabled after it registered', () => {
        const { fixture, press, type, active } = setup();
        const walk = (key: string, steps: number): string[] => {
            const seen: string[] = [];
            for (let i = 0; i < steps; i++) {
                press(key);
                seen.push(active());
            }
            return seen;
        };

        expect(walk('ArrowDown', 4)).toEqual(['First', 'Second', 'Late', 'First']);
        expect(walk('ArrowUp', 2)).toEqual(['Late', 'Second']);

        press('ArrowDown');
        expect(active()).toBe('Late');
        fixture.componentInstance.lateDisabled.set(true);
        fixture.detectChanges();
        expect(active()).toBe('First');
        expect(walk('ArrowDown', 2)).toEqual(['Second', 'First']);

        type('lock');
        expect(active()).toBe('');
        type('fir');
        expect(active()).toBe('First');
    });
});

describe('Command search field as a combobox', () => {
    @Component({
        template: `
            <ui-command>
                <ui-command-input />
                <ui-command-list ariaLabel="Results">
                    <ui-command-item value="alpha">Alpha</ui-command-item>
                    <ui-command-item value="beta">Beta</ui-command-item>
                </ui-command-list>
            </ui-command>
        `,
        imports: [CommandComponent, CommandInputComponent, CommandListComponent, CommandItemComponent],
    })
    class ComboHost { }

    it('names the list it controls, whether it has options, and the row the highlight is on', () => {
        TestBed.configureTestingModule({ imports: [ComboHost] });
        const fixture = TestBed.createComponent(ComboHost);
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const input = root.querySelector('input')!;
        const list = root.querySelector('[data-slot="command-list"]')!;
        const press = (key: string): void => {
            input.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
            fixture.detectChanges();
        };

        expect(input.getAttribute('role')).toBe('combobox');
        expect(list.id).not.toBe('');
        expect(input.getAttribute('aria-controls')).toBe(list.id);
        expect(input.getAttribute('aria-expanded')).toBe('true');
        expect(input.hasAttribute('aria-activedescendant')).toBe(false);

        press('ArrowDown');
        press('ArrowDown');
        const beta = root.querySelectorAll('[data-slot="command-item"]')[1];
        expect(beta.id).not.toBe('');
        expect(input.getAttribute('aria-activedescendant')).toBe(beta.id);

        input.value = 'nothing like this';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(input.getAttribute('aria-expanded')).toBe('false');
        expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    });
});

describe('CommandDialogComponent seeded and reopened', () => {
    @Component({
        template: `
            <ui-command-dialog [(open)]="open" shortcutActionId="seeded.toggle">
                <ui-command>
                    <ui-command-input value="git " />
                    <ui-command-list><ui-command-item value="git status">Status</ui-command-item></ui-command-list>
                </ui-command>
            </ui-command-dialog>
        `,
        imports: [CommandDialogComponent, CommandComponent, CommandInputComponent, CommandListComponent, CommandItemComponent],
    })
    class SeededHost {
        readonly open = signal(false);
    }

    it('opens with the query the field was seeded with', async () => {
        TestBed.configureTestingModule({ imports: [SeededHost] });
        const fixture = TestBed.createComponent(SeededHost);
        fixture.detectChanges();
        fixture.componentInstance.open.set(true);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('input').value).toBe('git ');
    });
});

describe('CommandDialogComponent reopened', () => {
    @Component({
        template: `
            <ui-command-dialog [(open)]="nestedOpen" shortcutActionId="nested.toggle">
                <ui-command #nested>
                    <ui-command-input />
                    <ui-command-list><ui-command-item value="readme">Readme</ui-command-item></ui-command-list>
                </ui-command>
            </ui-command-dialog>
            <ui-command-dialog [(open)]="directOpen" shortcutActionId="direct.toggle">
                <ui-command-input />
                <ui-command-list><ui-command-item value="ada">Ada</ui-command-item></ui-command-list>
            </ui-command-dialog>
            <ui-command-dialog [(open)]="keptOpen" [resetOnClose]="false" shortcutActionId="kept.toggle">
                <ui-command-input />
                <ui-command-list><ui-command-item value="grace">Grace</ui-command-item></ui-command-list>
            </ui-command-dialog>
        `,
        imports: [
            CommandDialogComponent, CommandComponent, CommandInputComponent, CommandListComponent, CommandItemComponent,
        ],
    })
    class ReopenHost {
        readonly nestedOpen = signal(true);
        readonly directOpen = signal(true);
        readonly keptOpen = signal(true);
        readonly nested = viewChild.required<CommandComponent>('nested');
    }

    it('starts empty on the next open, unless resetOnClose is off', async () => {
        TestBed.configureTestingModule({ imports: [ReopenHost] });
        const fixture = TestBed.createComponent(ReopenHost);
        const host = fixture.componentInstance;
        const settle = async (): Promise<void> => {
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        };
        const inputs = (): HTMLInputElement[] => [...fixture.nativeElement.querySelectorAll('input')];
        await settle();

        for (const input of inputs()) {
            input.value = 'a';
            input.dispatchEvent(new Event('input'));
        }
        await settle();
        const nested = host.nested();
        nested.pushPage({ id: 'themes' });

        for (const open of [host.nestedOpen, host.directOpen, host.keptOpen]) open.set(false);
        await settle();
        for (const open of [host.nestedOpen, host.directOpen, host.keptOpen]) open.set(true);
        await settle();

        expect(inputs().map(input => input.value)).toEqual(['', '', 'a']);
        expect(nested.page()).toBeNull();
    });
});
