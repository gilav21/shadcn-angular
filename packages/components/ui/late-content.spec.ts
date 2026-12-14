import { Component, signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { BreadcrumbSeparatorComponent } from './breadcrumb';
import { ChatMessageComponent } from './chat';
import { DockComponent, DockItemComponent } from './dock';
import { FileViewerComponent, FileViewerContentDirective } from './file-viewer';
import {
    KanbanCardComponent,
    KanbanCardContentComponent,
    KanbanColumnComponent,
    KanbanColumnHeaderComponent,
    KanbanComponent,
} from './kanban';
import { NavigationMenuComponent, type NavigationMenuItem } from './navigation-menu';
import { SpinnerComponent } from './spinner';
import { TimelineContentComponent, TimelineItemComponent } from './timeline';

/**
 * A component that renders projected content when there is some, and a default
 * otherwise, also switches when content arrives after the first render (a
 * streamed reply, an `@if` or `@for` over loaded data).
 */
abstract class LateHost {
    readonly items = signal<readonly string[]>([]);
}

@Component({
    template: `<ui-chat-message role="assistant" content="Waiting">{{ items().join(' ') }}</ui-chat-message>`,
    imports: [ChatMessageComponent],
})
class ChatText extends LateHost {}

@Component({
    template: `<ui-chat-message content="Waiting">@if (items().length) { <b>{{ items().join(' ') }}</b> }</ui-chat-message>`,
    imports: [ChatMessageComponent],
})
class ChatElement extends LateHost {}

@Component({
    template: `
        <ui-timeline-item title="Waiting">
            @if (items().length) { <ui-timeline-content>{{ items().join(' ') }}</ui-timeline-content> }
            @else { <p>Gone</p> }
        </ui-timeline-item>
    `,
    imports: [TimelineItemComponent, TimelineContentComponent],
})
class Timeline extends LateHost {}

@Component({
    template: `<ui-dock>@for (item of items(); track item) { <ui-dock-item>{{ item }}</ui-dock-item> } @empty { <p>Gone</p> }</ui-dock>`,
    imports: [DockComponent, DockItemComponent],
})
class Dock extends LateHost {}

@Component({
    template: `<ui-navigation-menu [items]="links()" />`,
    imports: [NavigationMenuComponent],
})
class NavigationItems extends LateHost {
    links(): NavigationMenuItem[] {
        return this.items().map(label => ({ label }));
    }
}

@Component({
    template: `
        <ui-kanban>
            @for (item of items(); track item) { <ui-kanban-column [columnId]="item" [title]="item" /> } @empty { <p>Gone</p> }
        </ui-kanban>
    `,
    imports: [KanbanComponent, KanbanColumnComponent],
})
class KanbanColumns extends LateHost {}

@Component({
    template: `
        <ui-kanban>
            <ui-kanban-column columnId="a" title="Todo">
                @for (item of items(); track item) { <ui-kanban-card [cardId]="item" [card]="{ id: item, title: item, columnId: 'a', order: 0 }" /> } @empty { <p>Gone</p> }
            </ui-kanban-column>
        </ui-kanban>
    `,
    imports: [KanbanComponent, KanbanColumnComponent, KanbanCardComponent],
})
class KanbanCards extends LateHost {}

@Component({
    template: `
        <ui-kanban>
            <ui-kanban-column columnId="a" title="Waiting">
                @if (items().length) { <ui-kanban-column-header>{{ items().join(' ') }}</ui-kanban-column-header> }
            </ui-kanban-column>
        </ui-kanban>
    `,
    imports: [KanbanComponent, KanbanColumnComponent, KanbanColumnHeaderComponent],
})
class KanbanHeader extends LateHost {}

@Component({
    template: `
        <ui-kanban>
            <ui-kanban-column columnId="a" title="Todo">
                <ui-kanban-card cardId="c" [card]="{ id: 'c', title: 'Waiting', columnId: 'a', order: 0 }">
                    @if (items().length) { <ui-kanban-card-content>{{ items().join(' ') }}</ui-kanban-card-content> }
                </ui-kanban-card>
            </ui-kanban-column>
        </ui-kanban>
    `,
    imports: [KanbanComponent, KanbanColumnComponent, KanbanCardComponent, KanbanCardContentComponent],
})
class KanbanCard extends LateHost {}

@Component({
    template: `
        <ui-file-viewer>
            @if (items().length) { <ui-file-viewer-content>{{ items().join(' ') }}</ui-file-viewer-content> }
        </ui-file-viewer>
    `,
    imports: [FileViewerComponent, FileViewerContentDirective],
})
class FileViewer extends LateHost {}

@Component({
    template: `<ui-breadcrumb-separator>@if (items().length) { <b>{{ items().join(' ') }}</b> }</ui-breadcrumb-separator>`,
    imports: [BreadcrumbSeparatorComponent],
})
class BreadcrumbSeparator extends LateHost {}

@Component({
    template: `<ui-spinner>@if (items().length) { <b>{{ items().join(' ') }}</b> }</ui-spinner>`,
    imports: [SpinnerComponent],
})
class Spinner extends LateHost {}

async function arrive(host: Type<LateHost>): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(host);
    await fixture.whenStable();
    fixture.componentInstance.items.set(['Alpha', 'Beta']);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
}

describe('content that arrives after the first render', () => {
    it.each<[string, Type<LateHost>]>([
        ['chat message text', ChatText],
        ['chat message element', ChatElement],
        ['timeline item', Timeline],
        ['dock items', Dock],
        ['navigation menu items', NavigationItems],
        ['kanban columns', KanbanColumns],
        ['kanban cards', KanbanCards],
        ['kanban column header', KanbanHeader],
        ['kanban card content', KanbanCard],
    ])('is shown: %s', async (...[, host]) => {
        const element = await arrive(host);

        // innerText, not textContent: content left in a `hidden` wrapper must not pass.
        expect(element.innerText).toContain('Alpha');
        expect(element.innerText).not.toContain('Waiting');
    });

    it.each<[string, Type<LateHost>]>([
        ['timeline item', Timeline],
        ['dock', Dock],
        ['kanban board', KanbanColumns],
        ['kanban column', KanbanCards],
    ])('leaves the placeholder in place once content present from the start empties: %s', async (...[, host]) => {
        const fixture = TestBed.createComponent(host);
        fixture.componentInstance.items.set(['Alpha']);
        await fixture.whenStable();
        fixture.componentInstance.items.set([]);
        await fixture.whenStable();

        expect((fixture.nativeElement as HTMLElement).innerText).toContain('Gone');
    });

    it.each<[string, Type<LateHost>]>([
        ['timeline item', Timeline],
        ['chat message', ChatElement],
        ['kanban column header', KanbanHeader],
        ['kanban card content', KanbanCard],
    ])('brings the default back once content that arrived late is gone: %s', async (...[, host]) => {
        const fixture = TestBed.createComponent(host);
        await fixture.whenStable();
        fixture.componentInstance.items.set(['Alpha']);
        await fixture.whenStable();
        fixture.componentInstance.items.set([]);
        await fixture.whenStable();

        expect((fixture.nativeElement as HTMLElement).innerText).toContain('Waiting');
    });

    // The other side of the rule above: content that was never there at the start is not remembered.
    it('shows the built-in empty state again when cards that arrived late are all gone', async () => {
        const fixture = TestBed.createComponent(KanbanCards);
        await fixture.whenStable();
        fixture.componentInstance.items.set(['Alpha']);
        await fixture.whenStable();
        fixture.componentInstance.items.set([]);
        await fixture.whenStable();

        expect((fixture.nativeElement as HTMLElement).innerText).toContain('No cards yet');
    });

    it('replaces the spinner ring with a late custom loader', async () => {
        const element = await arrive(Spinner);

        expect(element.innerText).toContain('Alpha');
        expect(element.querySelector('[data-slot="spinner"]')).toBeNull();
    });

    it('replaces the breadcrumb chevron with a late custom separator', async () => {
        const element = await arrive(BreadcrumbSeparator);

        expect(element.innerText).toContain('Alpha');
        expect(element.querySelector('svg')).toBeNull();
    });

    it('replaces the built-in file viewer chrome', async () => {
        const element = await arrive(FileViewer);

        expect(element.querySelector('[data-slot="file-viewer-toolbar"]')).toBeNull();
    });

    it('is counted by the kanban column that holds it', async () => {
        const element = await arrive(KanbanCards);

        expect(element.querySelector<HTMLElement>('[data-slot="kanban-column-header"] ui-badge')?.innerText.trim()).toBe('2');
    });
});
