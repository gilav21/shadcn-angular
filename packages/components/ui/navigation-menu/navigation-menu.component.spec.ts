import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
    NavigationMenuComponent,
    NavigationMenuListComponent,
    NavigationMenuItemComponent,
    NavigationMenuTriggerComponent,
    NavigationMenuContentComponent,
    NavigationMenuLinkComponent,
    NavigationMenuIndicatorComponent,
    NavigationMenuService,
    NavigationMenuItem,
} from './index';
import { Component, signal } from '@angular/core';
import { OverlayStackService } from '../../lib/overlay-stack.service';
import { By } from '@angular/platform-browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type MatchMediaFn = (query: string) => MediaQueryList;

/**
 * Install a save/restore matchMedia stub. `coarse` drives whether the
 * `(pointer: coarse)` query reports a touch device, letting tests flip the
 * touch/mouse code paths in NavigationMenuItemComponent deterministically.
 */
function installMatchMedia(coarse: () => boolean): MatchMediaFn | undefined {
    const original = globalThis.window.matchMedia as MatchMediaFn | undefined;
    globalThis.window.matchMedia = ((query: string) => ({
        matches: query.includes('coarse') ? coarse() : false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
    })) as unknown as MatchMediaFn;
    return original;
}

function restoreMatchMedia(original: MatchMediaFn | undefined): void {
    if (original) {
        globalThis.window.matchMedia = original;
    } else {
        delete (globalThis.window as unknown as { matchMedia?: MatchMediaFn }).matchMedia;
    }
}

@Component({
    template: `
        <ui-navigation-menu [class]="menuClass()">
            <ui-navigation-menu-list>
                <ui-navigation-menu-item>
                    <ui-navigation-menu-trigger>Getting Started</ui-navigation-menu-trigger>
                    <ui-navigation-menu-content>
                        <ui-navigation-menu-link href="/docs" [active]="true">
                            <div class="font-medium">Documentation</div>
                        </ui-navigation-menu-link>
                        <ui-navigation-menu-link href="/docs/components">
                            <div class="font-medium">Components</div>
                        </ui-navigation-menu-link>
                    </ui-navigation-menu-content>
                </ui-navigation-menu-item>
                <ui-navigation-menu-item>
                    <ui-navigation-menu-trigger>Resources</ui-navigation-menu-trigger>
                    <ui-navigation-menu-content>
                        <ui-navigation-menu-link href="/blog">Blog</ui-navigation-menu-link>
                    </ui-navigation-menu-content>
                </ui-navigation-menu-item>
            </ui-navigation-menu-list>
            <ui-navigation-menu-indicator />
        </ui-navigation-menu>
    `,
    imports: [
        NavigationMenuComponent,
        NavigationMenuListComponent,
        NavigationMenuItemComponent,
        NavigationMenuTriggerComponent,
        NavigationMenuContentComponent,
        NavigationMenuLinkComponent,
        NavigationMenuIndicatorComponent,
    ],
})
class TestHostComponent {
    menuClass = signal('');
}

describe('NavigationMenuComponent', () => {
    let component: NavigationMenuComponent;
    let fixture: ComponentFixture<NavigationMenuComponent>;
    let originalMatchMedia: MatchMediaFn | undefined;

    beforeEach(async () => {
        originalMatchMedia = installMatchMedia(() => false);
        await TestBed.configureTestingModule({
            imports: [NavigationMenuComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(NavigationMenuComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        restoreMatchMedia(originalMatchMedia);
    });

    it('should render nav with role and data-slot', () => {
        const nav = fixture.nativeElement.querySelector('[data-slot="navigation-menu"]');
        expect(nav.getAttribute('role')).toBe('navigation');
    });

    it('should default to custom content mode when no items and no list', () => {
        expect(component.hasCustomContent()).toBe(true);
    });

    it('should apply the class input to the nav element', () => {
        fixture.componentRef.setInput('class', 'my-custom-nav');
        fixture.detectChanges();
        const nav = fixture.nativeElement.querySelector('[data-slot="navigation-menu"]');
        expect(nav.getAttribute('class')).toContain('my-custom-nav');
    });
});

describe('NavigationMenu Integration', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let originalMatchMedia: MatchMediaFn | undefined;

    beforeEach(async () => {
        originalMatchMedia = installMatchMedia(() => false);
        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        restoreMatchMedia(originalMatchMedia);
    });

    it('should render list, items, triggers and indicator', () => {
        expect(fixture.debugElement.query(By.css('[data-slot="navigation-menu-list"]'))).toBeTruthy();
        expect(fixture.debugElement.query(By.css('[role="menubar"]'))).toBeTruthy();
        expect(fixture.debugElement.queryAll(By.css('[data-slot="navigation-menu-item"]'))).toHaveLength(2);
        expect(fixture.debugElement.queryAll(By.css('[data-slot="navigation-menu-trigger"]'))).toHaveLength(2);
        expect(fixture.debugElement.query(By.css('[data-slot="navigation-menu-indicator"]'))).toBeTruthy();
    });

    it('should start closed with aria-expanded false and no content', () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="navigation-menu-trigger"]'));
        expect(trigger.nativeElement.getAttribute('aria-expanded')).toBe('false');
        expect(trigger.nativeElement.getAttribute('data-state')).toBe('closed');
        expect(fixture.debugElement.query(By.css('[data-slot="navigation-menu-content"]'))).toBeNull();
    });

    it('should open on trigger click and expose menu content', () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="navigation-menu-trigger"]'));
        trigger.nativeElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();

        const content = fixture.debugElement.query(By.css('[data-slot="navigation-menu-content"]'));
        expect(content).toBeTruthy();
        expect(content.nativeElement.getAttribute('role')).toBe('menu');
        expect(content.nativeElement.getAttribute('data-state')).toBe('open');
        expect(trigger.nativeElement.getAttribute('aria-expanded')).toBe('true');
        expect(trigger.nativeElement.getAttribute('aria-haspopup')).toBe('menu');
    });

    it('should close on a second trigger click', () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="navigation-menu-trigger"]'));
        trigger.nativeElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        trigger.nativeElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();

        const itemComp = fixture.debugElement.query(By.directive(NavigationMenuItemComponent));
        expect(itemComp.componentInstance.isOpen()).toBe(false);
    });

    it('should render child links and marks active link', () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="navigation-menu-trigger"]'));
        trigger.nativeElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();

        const links = fixture.debugElement.queryAll(By.css('[data-slot="navigation-menu-link"]'));
        expect(links).toHaveLength(2);
        expect(links[0].nativeElement.getAttribute('href')).toBe('/docs');
        expect(links[0].nativeElement.getAttribute('role')).toBe('menuitem');
        expect(links[0].nativeElement.getAttribute('class')).toContain('bg-accent/50');
        expect(links[1].nativeElement.getAttribute('class')).not.toContain('bg-accent/50');
    });

    it('should open on mouse enter and switch items on hovering another', () => {
        const items = fixture.debugElement.queryAll(By.directive(NavigationMenuItemComponent));
        const first = items[0].query(By.css('[data-slot="navigation-menu-item"]'));
        const second = items[1].query(By.css('[data-slot="navigation-menu-item"]'));

        first.nativeElement.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
        fixture.detectChanges();
        expect(items[0].componentInstance.isOpen()).toBe(true);

        second.nativeElement.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
        fixture.detectChanges();
        expect(items[1].componentInstance.isOpen()).toBe(true);
        expect(items[0].componentInstance.isOpen()).toBe(false);
    });

    it('should close when clicking outside the menu', () => {
        const item = fixture.debugElement.query(By.directive(NavigationMenuItemComponent));
        item.componentInstance.open();
        fixture.detectChanges();
        expect(item.componentInstance.isOpen()).toBe(true);

        document.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        expect(item.componentInstance.isOpen()).toBe(false);
    });

    it('should not close when clicking inside the menu', () => {
        const item = fixture.debugElement.query(By.directive(NavigationMenuItemComponent));
        item.componentInstance.open();
        fixture.detectChanges();

        const trigger = fixture.debugElement.query(By.css('[data-slot="navigation-menu-trigger"]'));
        trigger.nativeElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        // Trigger toggle closed it; re-open then click inside a non-toggle element.
        item.componentInstance.open();
        fixture.detectChanges();

        const list = fixture.debugElement.query(By.css('[data-slot="navigation-menu-list"]'));
        list.nativeElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        expect(item.componentInstance.isOpen()).toBe(true);
    });
});

describe('NavigationMenu Hover Delay Timers', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let originalMatchMedia: MatchMediaFn | undefined;

    beforeEach(async () => {
        vi.useFakeTimers();
        originalMatchMedia = installMatchMedia(() => false);
        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        restoreMatchMedia(originalMatchMedia);
    });

    it('should close after the 150ms hover delay expires', () => {
        const item = fixture.debugElement.query(By.directive(NavigationMenuItemComponent));
        item.componentInstance.open();
        fixture.detectChanges();

        item.componentInstance.onMouseLeave();
        expect(item.componentInstance.isOpen()).toBe(true);
        vi.advanceTimersByTime(150);
        fixture.detectChanges();
        expect(item.componentInstance.isOpen()).toBe(false);
    });

    it('should cancel the scheduled close on mouse re-enter', () => {
        const item = fixture.debugElement.query(By.directive(NavigationMenuItemComponent));
        item.componentInstance.open();
        fixture.detectChanges();

        item.componentInstance.onMouseLeave();
        item.componentInstance.onMouseEnter();
        vi.advanceTimersByTime(300);
        fixture.detectChanges();
        expect(item.componentInstance.isOpen()).toBe(true);
    });
});

describe('NavigationMenu Touch Behavior', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let originalMatchMedia: MatchMediaFn | undefined;
    let coarse = false;

    beforeEach(async () => {
        coarse = true;
        originalMatchMedia = installMatchMedia(() => coarse);
        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        restoreMatchMedia(originalMatchMedia);
    });

    it('should ignore hover enter/leave on touch devices', () => {
        const item = fixture.debugElement.query(By.directive(NavigationMenuItemComponent));
        item.componentInstance.onMouseEnter();
        expect(item.componentInstance.isOpen()).toBe(false);

        item.componentInstance.open();
        fixture.detectChanges();
        item.componentInstance.onMouseLeave();
        expect(item.componentInstance.isOpen()).toBe(true);
    });
});

describe('NavigationMenuService', () => {
    let service: NavigationMenuService;

    beforeEach(() => {
        vi.useFakeTimers();
        service = new NavigationMenuService();
    });

    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('should report the active item via isActive', () => {
        service.setActive('a');
        expect(service.isActive('a')).toBe(true);
        expect(service.isActive('b')).toBe(false);
    });

    it('should clear the active item on setActive(null)', () => {
        service.setActive('a');
        service.setActive(null);
        expect(service.activeItem()).toBeNull();
    });

    it('should close after scheduleClose delay and be cancellable', () => {
        service.setActive('a');
        service.scheduleClose();
        service.cancelClose();
        vi.advanceTimersByTime(150);
        expect(service.activeItem()).toBe('a');

        service.scheduleClose();
        vi.advanceTimersByTime(150);
        expect(service.activeItem()).toBeNull();
    });
});

@Component({
    template: `<ui-navigation-menu [items]="items()" />`,
    imports: [NavigationMenuComponent],
})
class SimpleTestHostComponent {
    items = signal<NavigationMenuItem[]>([
        {
            label: 'Getting Started',
            children: [
                { title: 'Documentation', description: 'Learn the basics', href: '/docs' },
                { title: 'Components', description: 'Explore components', href: '/docs/components' },
            ],
        },
        {
            label: 'Resources',
            children: [{ title: 'Blog', href: '/blog' }],
        },
        { label: 'About', href: '/about' },
    ]);
}

describe('NavigationMenu Simple Mode', () => {
    let fixture: ComponentFixture<SimpleTestHostComponent>;
    let originalMatchMedia: MatchMediaFn | undefined;

    beforeEach(async () => {
        originalMatchMedia = installMatchMedia(() => false);
        await TestBed.configureTestingModule({
            imports: [SimpleTestHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(SimpleTestHostComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        restoreMatchMedia(originalMatchMedia);
    });

    it('should render list, items and triggers from the items input', () => {
        expect(fixture.debugElement.query(By.css('[data-slot="navigation-menu-list"]'))).toBeTruthy();
        expect(fixture.debugElement.queryAll(By.css('[data-slot="navigation-menu-item"]'))).toHaveLength(3);
        const triggers = fixture.debugElement.queryAll(By.css('[data-slot="navigation-menu-trigger"]'));
        expect(triggers).toHaveLength(2);
        expect(triggers[0].nativeElement.textContent).toContain('Getting Started');
        expect(triggers[1].nativeElement.textContent).toContain('Resources');
    });

    it('should render a plain link for items without children', () => {
        const links = fixture.debugElement.queryAll(By.css('[data-slot="navigation-menu-link"]'));
        const aboutLink = links.find((l) => l.nativeElement.textContent.includes('About'));
        expect(aboutLink!.nativeElement.getAttribute('href')).toBe('/about');
    });

    it('should open a dropdown and render child titles and descriptions', () => {
        const trigger = fixture.debugElement.query(By.css('[data-slot="navigation-menu-trigger"]'));
        trigger.nativeElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();

        const content = fixture.debugElement.query(By.css('[data-slot="navigation-menu-content"]'));
        const links = content.queryAll(By.css('[data-slot="navigation-menu-link"]'));
        expect(links).toHaveLength(2);
        expect(links[0].nativeElement.getAttribute('href')).toBe('/docs');
        expect(content.nativeElement.textContent).toContain('Documentation');
        expect(content.nativeElement.textContent).toContain('Learn the basics');
    });

    it('should render a child without description when none is provided', () => {
        const triggers = fixture.debugElement.queryAll(By.css('[data-slot="navigation-menu-trigger"]'));
        triggers[1].nativeElement.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();

        const content = fixture.debugElement.query(By.css('[data-slot="navigation-menu-content"]'));
        expect(content.nativeElement.textContent).toContain('Blog');
        expect(content.queryAll(By.css('p'))).toHaveLength(0);
    });

    it('should fall back to custom mode when content is projected', () => {
        @Component({
            template: `
                <ui-navigation-menu [items]="items()">
                    <ui-navigation-menu-list>
                        <ui-navigation-menu-item>
                            <ui-navigation-menu-link href="/custom">
                                <span>Custom Link</span>
                            </ui-navigation-menu-link>
                        </ui-navigation-menu-item>
                    </ui-navigation-menu-list>
                </ui-navigation-menu>
            `,
            imports: [
                NavigationMenuComponent,
                NavigationMenuListComponent,
                NavigationMenuItemComponent,
                NavigationMenuLinkComponent,
            ],
        })
        class MixedTestHostComponent {
            items = signal<NavigationMenuItem[]>([{ label: 'Ignored', href: '/ignored' }]);
        }

        const mixedFixture = TestBed.createComponent(MixedTestHostComponent);
        mixedFixture.detectChanges();

        const links = mixedFixture.debugElement.queryAll(By.css('[data-slot="navigation-menu-link"]'));
        expect(links).toHaveLength(1);
        expect(links[0].nativeElement.getAttribute('href')).toBe('/custom');
        mixedFixture.destroy();
    });
});

describe('NavigationMenu keyboard', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let originalMatchMedia: MatchMediaFn | undefined;

    const triggers = (): HTMLElement[] =>
        Array.from(fixture.nativeElement.querySelectorAll('[data-slot="navigation-menu-trigger"]'));
    const press = (target: Element, key: string): void => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true }));
        fixture.detectChanges();
    };
    const panelLinks = (): HTMLElement[] =>
        Array.from(fixture.nativeElement.querySelectorAll('[data-slot="navigation-menu-content"] a'));

    beforeEach(async () => {
        originalMatchMedia = installMatchMedia(() => false);
        await TestBed.configureTestingModule({ imports: [TestHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        restoreMatchMedia(originalMatchMedia);
    });

    it('jumps and wraps along the bar and a panel, ignoring other keys', () => {
        const [first, second] = triggers();
        const bar = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(
            '[data-slot="navigation-menu-trigger"], [data-slot="navigation-menu-list"] > li > a',
        ));
        const focused = (from: HTMLElement, key: string): Element | null => {
            from.focus();
            press(from, key);
            return document.activeElement;
        };

        expect(focused(second, 'ArrowLeft')).toBe(first);
        expect(focused(first, 'Home')).toBe(bar[0]);
        expect(focused(first, 'End')).toBe(bar.at(-1));
        expect(focused(first, 'a')).toBe(first);

        press(first, 'ArrowDown');
        const links = panelLinks();
        expect(focused(links[0], 'End')).toBe(links.at(-1));
        expect(focused(links[0], 'ArrowDown')).toBe(links[1 % links.length]);
        expect(focused(links[0], 'a')).toBe(links[0]);
    });

    it('walks the bar, opens a panel with Down, walks its links and closes with Escape', () => {
        const [first, second] = triggers();
        first.focus();

        press(first, 'ArrowRight');
        expect(document.activeElement).toBe(second);
        press(second, 'ArrowRight');
        expect(document.activeElement).toBe(first);
        press(first, 'End');
        expect(document.activeElement).toBe(second);

        press(first, 'ArrowDown');
        expect(panelLinks().map(a => a.textContent?.trim())).toEqual(['Documentation', 'Components']);
        expect(document.activeElement).toBe(panelLinks()[0]);

        press(document.activeElement!, 'ArrowUp');
        expect(document.activeElement).toBe(panelLinks()[1]);
        press(document.activeElement!, 'Home');
        expect(document.activeElement).toBe(panelLinks()[0]);

        press(document.activeElement!, 'Escape');
        expect(panelLinks()).toEqual([]);
        expect(document.activeElement).toBe(first);
    });

    it('gives Escape to an overlay opened inside the panel before the panel itself', () => {
        const [first] = triggers();
        first.focus();
        press(first, 'ArrowDown');
        // As a popover or select inside the panel registers itself when it opens.
        const dismiss = vi.fn<() => void>();
        const release = TestBed.inject(OverlayStackService).register({ modal: false, dismiss });

        try {
            press(document.activeElement!, 'Escape');
            expect(dismiss).toHaveBeenCalledTimes(1);
            expect(panelLinks()).not.toEqual([]);

            press(document.activeElement!, 'Escape');
            expect(panelLinks()).toEqual([]);
            expect(document.activeElement).toBe(first);
        } finally {
            release();
        }
    });

    it('returns focus to the trigger on Escape inside a shadow root', () => {
        const shadowHost = document.createElement('div');
        document.body.append(shadowHost);
        const root = shadowHost.attachShadow({ mode: 'open' });
        root.append(fixture.nativeElement);
        try {
            const [first] = triggers();
            first.focus();
            press(first, 'ArrowDown');
            expect(root.activeElement).toBe(panelLinks()[0]);

            press(root.activeElement!, 'Escape');
            expect(panelLinks()).toEqual([]);
            expect(root.activeElement).toBe(first);
        } finally {
            shadowHost.remove();
        }
    });

    it('closes a panel opened by hover on Escape without moving focus into the menu', () => {
        const field = document.createElement('input');
        document.body.append(field);
        field.focus();
        try {
            triggers()[0].closest('li')!.dispatchEvent(new MouseEvent('mouseenter'));
            fixture.detectChanges();
            expect(panelLinks()).not.toEqual([]);

            press(field, 'Escape');
            expect(panelLinks()).toEqual([]);
            expect(document.activeElement).toBe(field);
        } finally {
            field.remove();
        }
    });

    it('keeps Escape for an enclosing overlay unless a panel is open to close', () => {
        // What an enclosing dialog or sheet sees: it dismisses on an Escape nobody consumed.
        const leftForOverlay = (from: Element): boolean => {
            let left = false;
            const onDocumentKeydown = (event: KeyboardEvent): void => {
                left = !event.defaultPrevented;
            };
            document.addEventListener('keydown', onDocumentKeydown);
            try {
                press(from, 'Escape');
            } finally {
                document.removeEventListener('keydown', onDocumentKeydown);
            }
            return left;
        };
        const [first] = triggers();
        press(first, 'ArrowDown');

        expect(leftForOverlay(document.activeElement!)).toBe(false);
        expect(panelLinks()).toEqual([]);
        expect(leftForOverlay(first)).toBe(true);

        // Hovering a link-only item makes it active although no panel stands behind it.
        const linkOnly = TestBed.createComponent(NavigationMenuComponent);
        linkOnly.componentRef.setInput('items', [{ label: 'Pricing', href: '/pricing' }]);
        linkOnly.detectChanges();
        const item = linkOnly.nativeElement.querySelector('[data-slot="navigation-menu-item"]');
        item.dispatchEvent(new MouseEvent('mouseenter'));
        expect(linkOnly.debugElement.injector.get(NavigationMenuService).activeItem()).not.toBeNull();
        const link = item.querySelector('a');
        link.focus();
        expect(leftForOverlay(link)).toBe(true);
        linkOnly.destroy();
    });

    it('leaves Home and End to a text field inside an open panel', () => {
        const [first] = triggers();
        press(first, 'ArrowDown');
        const field = document.createElement('input');
        fixture.nativeElement.querySelector('[data-slot="navigation-menu-content"]').appendChild(field);
        field.focus();

        for (const key of ['Home', 'End', 'ArrowDown', 'ArrowUp']) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            field.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(false);
            expect(document.activeElement).toBe(field);
        }
    });

    it('carries an open panel along the bar', () => {
        const [first, second] = triggers();
        first.click();
        fixture.detectChanges();

        press(first, 'ArrowRight');

        expect(first.getAttribute('aria-expanded')).toBe('false');
        expect(second.getAttribute('aria-expanded')).toBe('true');
    });

    it('closes the open panel when focus moves to another item', () => {
        const [first, second] = triggers();
        first.click();
        fixture.detectChanges();

        first.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: panelLinks()[0] }));
        fixture.detectChanges();
        expect(first.getAttribute('aria-expanded')).toBe('true');

        first.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: second }));
        fixture.detectChanges();
        expect(first.getAttribute('aria-expanded')).toBe('false');
    });
});
