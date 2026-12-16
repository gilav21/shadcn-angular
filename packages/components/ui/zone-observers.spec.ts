import 'zone.js';
import { Component, Directive, DoCheck, provideZoneChangeDetection, signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { BreadcrumbSeparatorComponent } from './breadcrumb';
import { ChatListComponent, ChatMessageComponent } from './chat';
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
    template: `<ui-chat-message content="Waiting">@if (ready()) { <b>Alpha</b> }</ui-chat-message>`,
    imports: [ChatMessageComponent],
})
class LateBubble {
    readonly ready = signal(false);
}

describe('a zone.js app', () => {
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
    ])('settles when watched content is rebuilt on every pass: %s', async (...[, host]) => {
        TestBed.configureTestingModule({ providers: [provideZoneChangeDetection()] });
        const fixture = TestBed.createComponent(host);
        fixture.autoDetectChanges();
        await new Promise(resolve => setTimeout(resolve, 200));

        expect(fixture.componentInstance.passes).toBeLessThan(20);
    });
});
