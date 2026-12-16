import 'zone.js';
import { Component, Directive, DoCheck, provideZoneChangeDetection, signal, Type, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { BreadcrumbSeparatorComponent } from './breadcrumb';
import { CarouselComponent, CarouselContentComponent, CarouselItemComponent } from './carousel';
import { ChatListComponent, ChatMessageComponent } from './chat';
import { ContextMenuComponent, ContextMenuContentComponent, ContextMenuItemComponent } from './context-menu';
import { DialogComponent, DialogContentComponent, DialogTitleComponent, DialogTriggerComponent } from './dialog';
import { DockComponent, DockItemComponent } from './dock';
import { MasonryComponent } from './masonry';
import { RichTextActionsBindDirective } from './rich-text-editor/addons/actions/rich-text-actions-bind.directive';
import { SpinnerComponent } from './spinner';

/** Ends a feedback loop, so that one fails the test instead of hanging it. */
const PASS_CAP = 100;

/** A template that rebuilds its nodes on every pass, yet passes the dev-mode second check. */
@Directive()
abstract class Rebuilding implements DoCheck {
    passes = 0;
    rows = [{ id: 1 }];

    ngDoCheck(): void {
        if (++this.passes < PASS_CAP) this.rows = [{ id: 1 }];
    }
}

@Component({
    template: `<ui-chat-message>@for (row of rows; track row) { <p>{{ row.id }}</p> }</ui-chat-message>`,
    imports: [ChatMessageComponent],
})
class ChatBubble extends Rebuilding {}

@Component({
    template: `<ui-chat-list [autoScroll]="true">@for (row of rows; track row) { <p>{{ row.id }}</p> }</ui-chat-list>`,
    imports: [ChatListComponent],
})
class ChatList extends Rebuilding {}

@Component({
    template: `<ui-breadcrumb-separator>@for (row of rows; track row) { <p>{{ row.id }}</p> }</ui-breadcrumb-separator>`,
    imports: [BreadcrumbSeparatorComponent],
})
class Separator extends Rebuilding {}

@Component({
    template: `<ui-spinner>@for (row of rows; track row) { <p>{{ row.id }}</p> }</ui-spinner>`,
    imports: [SpinnerComponent],
})
class Spinner extends Rebuilding {}

@Component({
    template: `<ui-carousel><ui-carousel-content>
        @for (row of rows; track row) { <ui-carousel-item>{{ row.id }}</ui-carousel-item> }
    </ui-carousel-content></ui-carousel>`,
    imports: [CarouselComponent, CarouselContentComponent, CarouselItemComponent],
})
class Carousel extends Rebuilding {}

@Component({
    template: `<ui-masonry>@for (row of rows; track row) { <div>{{ row.id }}</div> }</ui-masonry>`,
    imports: [MasonryComponent],
})
class Masonry extends Rebuilding {}

@Component({
    template: `<ui-dock>@for (row of rows; track row) { <ui-dock-item>{{ row.id }}</ui-dock-item> }</ui-dock>`,
    imports: [DockComponent, DockItemComponent],
})
class Dock extends Rebuilding {}

@Component({
    template: `<ui-context-menu><ui-context-menu-content>
        @for (row of rows; track row) { <ui-context-menu-item>{{ row.id }}</ui-context-menu-item> }
    </ui-context-menu-content></ui-context-menu>`,
    imports: [ContextMenuComponent, ContextMenuContentComponent, ContextMenuItemComponent],
})
class ContextMenu extends Rebuilding {
    private readonly menu = viewChild.required(ContextMenuComponent);

    open(): void {
        this.menu().show(10, 10);
    }
}

@Component({
    template: `<div [uiRichTextActions]="{}">@for (row of rows; track row) { <p>{{ row.id }}</p> }</div>`,
    imports: [RichTextActionsBindDirective],
})
class Actions extends Rebuilding {}

@Component({
    template: `<ui-dialog><ui-dialog-trigger>
        @for (row of rows; track row) { <span>{{ row.id }}</span> }
    </ui-dialog-trigger></ui-dialog>`,
    imports: [DialogComponent, DialogTriggerComponent],
})
class TriggerContent extends Rebuilding {}

@Component({
    template: `<ui-dialog [open]="true"><ui-dialog-content>
        @for (row of rows; track row) { <ui-dialog-title>{{ row.id }}</ui-dialog-title> }
    </ui-dialog-content></ui-dialog>`,
    imports: [DialogComponent, DialogContentComponent, DialogTitleComponent],
})
class DialogPanel extends Rebuilding {}

@Component({
    template: `<ui-chat-message content="Waiting">@if (ready()) { <b>Alpha</b> }</ui-chat-message>`,
    imports: [ChatMessageComponent],
})
class LateBubble {
    readonly ready = signal(false);
}

@Component({
    template: `<div [uiRichTextActions]="handlers">@if (swapped()) { <span data-action-click="open">Open</span> }</div><output>{{ opened }}</output>`,
    imports: [RichTextActionsBindDirective],
})
class SwappedActions {
    readonly swapped = signal(false);
    opened = 'no';
    readonly handlers = { open: () => { this.opened = 'yes'; } };
}

describe('a zone.js app', () => {
    it('renders what an action bound after a content swap changed', async () => {
        TestBed.configureTestingModule({ providers: [provideZoneChangeDetection()] });
        const fixture = TestBed.createComponent(SwappedActions);
        fixture.autoDetectChanges();
        fixture.componentInstance.swapped.set(true);
        await new Promise(resolve => setTimeout(resolve, 100));
        const host = fixture.nativeElement as HTMLElement;
        host.querySelector('span')?.click();
        await new Promise(resolve => setTimeout(resolve, 100));

        expect(host.querySelector('output')?.textContent).toBe('yes');
    });

    it('still shows content that arrives late', async () => {
        TestBed.configureTestingModule({ providers: [provideZoneChangeDetection()] });
        const fixture = TestBed.createComponent(LateBubble);
        fixture.autoDetectChanges();
        fixture.componentInstance.ready.set(true);
        await new Promise(resolve => setTimeout(resolve, 100));
        const text = (fixture.nativeElement as HTMLElement).innerText;

        expect(text).toContain('Alpha');
        expect(text).not.toContain('Waiting');
    });

    it.each<[string, Type<Rebuilding>]>([
        ['chat message', ChatBubble],
        ['chat list', ChatList],
        ['breadcrumb separator', Separator],
        ['spinner', Spinner],
        ['carousel', Carousel],
        ['masonry', Masonry],
        ['dock', Dock],
        ['context menu', ContextMenu],
        ['rich text actions', Actions],
        ['dialog trigger', TriggerContent],
        ['dialog panel with a rebuilt title', DialogPanel],
    ])('settles when watched content is rebuilt on every pass: %s', async (...[, host]) => {
        TestBed.configureTestingModule({ providers: [provideZoneChangeDetection()] });
        const fixture = TestBed.createComponent(host);
        fixture.autoDetectChanges();
        if (fixture.componentInstance instanceof ContextMenu) fixture.componentInstance.open();
        await new Promise(resolve => setTimeout(resolve, 200));

        expect(fixture.componentInstance.passes).toBeLessThan(20);
    });
});
