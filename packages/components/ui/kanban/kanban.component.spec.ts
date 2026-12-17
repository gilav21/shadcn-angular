import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    KanbanComponent,
    KanbanColumnComponent,
    KanbanCardComponent,
    KanbanColumnHeaderComponent,
    KanbanCardContentComponent,
    KanbanCardDialogComponent,
    KanbanColumnDialogComponent,
    KanbanDeleteColumnDialogComponent,
    KanbanColumn,
    KanbanCard,
    KanbanCardAddEvent,
    KanbanColumnDeleteEvent,
    KanbanHistoryState,
    type KanbanLocale,
} from '../kanban';
import { ContextMenuComponent } from '../context-menu';

// Simple mode test host
@Component({
    template: `
        <ui-kanban
            [columns]="columns()"
            [cards]="cards()"
            [searchTerm]="searchTerm()"
            (cardsChange)="onCardsChange($event)"
            (cardMoved)="onCardMoved($event)"
            (cardAdded)="onCardAdded($event)"
            (cardUpdated)="onCardUpdated($event)"
            (cardDeleted)="onCardDeleted($event)"
            (columnAdded)="onColumnAdded($event)"
            (columnUpdated)="onColumnUpdated($event)"
            (columnDeleted)="onColumnDeleted($event)"
            (columnsChange)="onColumnsChange($event)"
            (historyChange)="onHistoryChange($event)"
        />
    `,
    imports: [KanbanComponent],
})
class KanbanSimpleTestHostComponent {
    columns = signal<KanbanColumn[]>([
        { id: 'todo', title: 'To Do', order: 0, wipLimit: 3 },
        { id: 'doing', title: 'In Progress', order: 1 },
        { id: 'done', title: 'Done', order: 2 },
    ]);

    cards = signal<KanbanCard[]>([
        { id: 'card-1', columnId: 'todo', title: 'Task 1', description: 'First task', order: 0, priority: 'high', labels: [{ text: 'Bug', color: '#ef4444' }] },
        { id: 'card-2', columnId: 'todo', title: 'Task 2', order: 1, priority: 'low' },
        { id: 'card-3', columnId: 'doing', title: 'Task 3', order: 0, priority: 'urgent', assignees: [{ name: 'Alice' }] },
    ]);

    searchTerm = signal('');
    cardsChanged: KanbanCard[] = [];
    columnsChanged: KanbanColumn[] = [];
    cardMovedEvent: unknown = null;
    cardAddedEvent: KanbanCardAddEvent | null = null;
    cardUpdatedEvent: KanbanCard | null = null;
    cardDeletedId: string | null = null;
    columnAddedEvent: unknown = null;
    columnUpdatedEvent: KanbanColumn | null = null;
    columnDeletedEvent: KanbanColumnDeleteEvent | null = null;
    historyState: KanbanHistoryState | null = null;

    onCardsChange(cards: KanbanCard[]) { this.cardsChanged = cards; this.cards.set(cards); }
    onColumnsChange(columns: KanbanColumn[]) { this.columnsChanged = columns; this.columns.set(columns); }
    onCardMoved(event: unknown) { this.cardMovedEvent = event; }
    onCardAdded(event: KanbanCardAddEvent) { this.cardAddedEvent = event; }
    onCardUpdated(event: KanbanCard) { this.cardUpdatedEvent = event; }
    onCardDeleted(id: string) { this.cardDeletedId = id; }
    onColumnAdded(event: unknown) { this.columnAddedEvent = event; }
    onColumnUpdated(event: KanbanColumn) { this.columnUpdatedEvent = event; }
    onColumnDeleted(event: KanbanColumnDeleteEvent) { this.columnDeletedEvent = event; }
    onHistoryChange(state: KanbanHistoryState) { this.historyState = state; }
}

// Custom mode test host
@Component({
    template: `
        <ui-kanban>
            <ui-kanban-column columnId="custom-col" title="Custom Column">
                <ui-kanban-column-header>
                    <h3 class="custom-header">Custom Header</h3>
                </ui-kanban-column-header>
                <ui-kanban-card cardId="custom-card">
                    <ui-kanban-card-content>
                        <p class="custom-content">Custom Card</p>
                    </ui-kanban-card-content>
                </ui-kanban-card>
            </ui-kanban-column>
        </ui-kanban>
    `,
    imports: [
        KanbanComponent,
        KanbanColumnComponent,
        KanbanCardComponent,
        KanbanColumnHeaderComponent,
        KanbanCardContentComponent,
    ],
})
class KanbanCustomTestHostComponent {}

// A hand-placed column under a board given a partial custom dictionary: what
// the dictionary names comes from it, everything else from English.
@Component({
    template: `
        <ui-kanban [locale]="locale">
            <ui-kanban-column columnId="todo" title="To do" />
        </ui-kanban>
    `,
    imports: [KanbanComponent, KanbanColumnComponent],
})
class KanbanCustomLocaleHostComponent {
    readonly locale = { code: 'xx', addCard: 'Karte hinzufügen' } as KanbanLocale;
}

// Column rendered WITHOUT a parent ui-kanban — exercises the optional-injection
// fallback where the KANBAN token is null.
@Component({
    template: `<ui-kanban-column columnId="solo" title="Solo Column" />`,
    imports: [KanbanColumnComponent],
})
class KanbanOrphanColumnHostComponent {}

/**
 * jsdom does not implement DragEvent. This stub carries the `clientX`/`clientY`
 * and `dataTransfer` fields the kanban drag handlers read.
 */
class DragEventStub extends Event {
    readonly clientX: number;
    readonly clientY: number;
    dataTransfer: unknown = null;
    constructor(type: string, init: { bubbles?: boolean; clientX?: number; clientY?: number } = {}) {
        super(type, { bubbles: init.bubbles ?? false });
        this.clientX = init.clientX ?? 0;
        this.clientY = init.clientY ?? 0;
    }
}

beforeEach(() => {
    vi.stubGlobal('DragEvent', DragEventStub);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

/** The text of every context-menu panel that is open right now (card, column and board menus portal to the body). */
function openMenuTexts(): string[] {
    return Array.from(document.querySelectorAll('[data-slot="context-menu-content"]')).map(el => (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim());
}

describe('KanbanComponent', () => {
    describe('Simple Mode', () => {
        let fixture: ComponentFixture<KanbanSimpleTestHostComponent>;
        let component: KanbanSimpleTestHostComponent;

        beforeEach(async () => {
            await TestBed.configureTestingModule({
                imports: [KanbanSimpleTestHostComponent],
            }).compileComponents();

            fixture = TestBed.createComponent(KanbanSimpleTestHostComponent);
            component = fixture.componentInstance;
            fixture.detectChanges();
        });

        it('renders column titles, cards under their column, descriptions, priority border, label badges, count badges and the empty state', () => {
            const headers = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column-header"]'));
            expect(headers).toHaveLength(3);
            const titles = fixture.nativeElement.querySelectorAll('.text-sm.font-semibold');
            expect(Array.from(titles as NodeListOf<HTMLElement>).map(t => t.textContent?.trim())).toEqual(['To Do', 'In Progress', 'Done']);

            const columns = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column"]'));
            const cardIds = columns.map(col =>
                col.queryAll(By.css('[data-slot="kanban-card"]')).map(c => c.nativeElement.dataset.cardId),
            );
            expect(cardIds).toEqual([['card-1', 'card-2'], ['card-3'], []]);

            const cards = fixture.debugElement.queryAll(By.css('[data-slot="kanban-card"]'));
            expect(cards[0].nativeElement.textContent).toContain('First task');
            expect(cards[0].nativeElement.className).toContain('border-s-orange-500');
            expect(cards[0].nativeElement.getAttribute('draggable')).toBe('true');

            const badges = fixture.debugElement.queryAll(By.css('[data-slot="kanban-card"] [data-slot="badge"]'));
            expect(badges).toHaveLength(1);
            const badge = badges[0].nativeElement as HTMLElement;
            expect(badge.textContent?.trim()).toBe('Bug');
            expect(badge.style.backgroundColor).toBe('rgb(239, 68, 68)');

            const counts = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column-header"] [data-slot="badge"]'));
            expect(counts.map(b => b.nativeElement.textContent.trim())).toEqual(['2', '1', '0']);

            const emptyState = columns[2].query(By.css('[data-slot="kanban-empty-state"]'));
            expect(emptyState.nativeElement.textContent).toContain('No cards yet');
        });

        it('should filter cards by search term', async () => {
            component.searchTerm.set('Task 1');
            fixture.detectChanges();
            await fixture.whenStable();

            const cards = fixture.debugElement.queryAll(By.css('[data-slot="kanban-card"]'));
            expect(cards).toHaveLength(1);
            expect(cards[0].nativeElement.textContent).toContain('Task 1');
        });

        it('should show the drop indicator only in the column being dragged over', () => {
            getKanban().startDrag('card-1', 'todo');
            fixture.detectChanges();

            const columns = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column"]'));
            columns[1].nativeElement.dispatchEvent(new DragEvent('dragover', { bubbles: true, clientY: 0 }));
            fixture.detectChanges();

            const visible = fixture.debugElement
                .queryAll(By.css('[data-slot="kanban-drop-indicator"]'))
                .map(ind => ind.nativeElement.classList.contains('opacity-100') && !ind.nativeElement.classList.contains('opacity-0'));
            expect(visible).toEqual([false, true, false]);
        });

        it('a drag marks the dragged card and the hovered column, dragleave clears the column, and a drop clears every mark and moves the card', () => {
            const kanban = getKanban();
            kanban.startDrag('card-1', 'todo');
            fixture.detectChanges();

            const draggedCard = fixture.debugElement.query(By.css('[data-card-id="card-1"]'));
            expect(draggedCard.nativeElement.className).toContain('opacity-50');
            expect(draggedCard.nativeElement.className).toContain('scale-[0.98]');

            const doingColumn = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column"]'))[1];
            doingColumn.nativeElement.dispatchEvent(new Event('dragenter', { bubbles: true }));
            fixture.detectChanges();
            expect(doingColumn.nativeElement.dataset.dragOver).toBe('true');

            doingColumn.nativeElement.dispatchEvent(new Event('dragleave', { bubbles: true }));
            fixture.detectChanges();
            expect(doingColumn.nativeElement.dataset.dragOver).toBeUndefined();

            doingColumn.nativeElement.dispatchEvent(new Event('dragenter', { bubbles: true }));
            fixture.detectChanges();
            const dropEvent = new Event('drop', { bubbles: true });
            Object.defineProperty(dropEvent, 'dataTransfer', {
                value: { getData: () => 'card-1' }
            });
            doingColumn.nativeElement.dispatchEvent(dropEvent);
            fixture.detectChanges();

            expect(doingColumn.nativeElement.dataset.dragOver).toBeUndefined();
            expect(component.cardsChanged.find(c => c.id === 'card-1')?.columnId).toBe('doing');
            const dropped = doingColumn.query(By.css('[data-card-id="card-1"]'));
            expect(dropped).toBeTruthy();
            expect(dropped.nativeElement.className).not.toContain('opacity-50');
        });

        it('opens the add-card dialog for the column whose header button is clicked', () => {
            const dialog = fixture.debugElement.query(By.directive(KanbanCardDialogComponent))
                .componentInstance as KanbanCardDialogComponent;
            const buttons = fixture.debugElement.queryAll(By.css('[data-slot="kanban-add-card-button"]'));
            (buttons[0].nativeElement as HTMLButtonElement).click();
            fixture.detectChanges();

            expect(dialog.dialogOpen()).toBe(true);
            expect(dialog.mode()).toBe('add');
            dialog.formTitle.set('New task');
            dialog.onSubmit();
            expect(component.cardAddedEvent?.columnId).toBe('todo');
        });

        it('should duplicate card via context menu action', () => {
            const kanbanEl = fixture.debugElement.query(By.directive(KanbanComponent));
            const kanban = kanbanEl.componentInstance as KanbanComponent;
            const card = component.cards()[0];

            kanban.onDuplicateCard(card);
            fixture.detectChanges();

            expect(component.cardAddedEvent).toBeTruthy();
            expect(component.cardAddedEvent!.title).toContain('(copy)');
            expect(component.cardAddedEvent!.columnId).toBe('todo');
        });

        it('should move card to another column via context menu', () => {
            const kanbanEl = fixture.debugElement.query(By.directive(KanbanComponent));
            const kanban = kanbanEl.componentInstance as KanbanComponent;
            const card = component.cards()[0];

            kanban.onMoveCardToColumn(card, 'doing');
            fixture.detectChanges();

            expect(component.cardsChanged).toHaveLength(3);
            const movedCard = component.cardsChanged.find(c => c.id === 'card-1');
            expect(movedCard?.columnId).toBe('doing');
        });

        it('sets the card priority from the context menu, and clears it for "none"', () => {
            const kanban = getKanban();
            const card = component.cards()[0];

            kanban.onSetCardPriority(card, 'low');
            expect(component.cardUpdatedEvent!.priority).toBe('low');

            kanban.onSetCardPriority(card, 'none');
            expect(component.cardUpdatedEvent!.priority).toBeUndefined();
        });

        it('should delete card with delayed emit', () => {
            vi.useFakeTimers();
            const kanbanEl = fixture.debugElement.query(By.directive(KanbanComponent));
            const kanban = kanbanEl.componentInstance as KanbanComponent;
            const card = component.cards()[0];

            kanban.onDeleteCard(card);
            fixture.detectChanges();

            expect(component.cardsChanged).toHaveLength(2);
            expect(component.cardDeletedId).toBeNull();

            vi.advanceTimersByTime(6000);

            expect(component.cardDeletedId).toBe('card-1');
            vi.useRealTimers();
        });

        it('a second delete emits cardDeleted for the first immediately', () => {
            vi.useFakeTimers();
            const kanban = getKanban();
            const deleted: string[] = [];
            kanban.cardDeleted.subscribe(id => deleted.push(id));
            const [first, second] = component.cards();

            kanban.onDeleteCard(first);
            kanban.onDeleteCard(second);
            expect(deleted).toEqual([first.id]);

            vi.advanceTimersByTime(6000);
            expect(deleted).toEqual([first.id, second.id]);
            vi.useRealTimers();
        });

        it('undo restores the cards before a move and redo re-applies it, tracking canUndo/canRedo', () => {
            const kanban = getKanban();
            const originalCards = [...component.cards()];

            kanban.onMoveCardToColumn(component.cards()[0], 'doing');
            fixture.detectChanges();
            const afterMoveCards = [...component.cardsChanged];

            kanban.undo();
            fixture.detectChanges();
            expect(component.cardsChanged).toEqual(originalCards);
            expect(component.historyState!.canUndo).toBe(false);
            expect(component.historyState!.canRedo).toBe(true);

            kanban.redo();
            fixture.detectChanges();
            expect(component.cardsChanged).toEqual(afterMoveCards);
            expect(component.historyState!.canUndo).toBe(true);
            expect(component.historyState!.canRedo).toBe(false);
        });

        it('moves a column left or right, and not past either end', () => {
            const kanban = getKanban();
            const column = (id: string): KanbanColumn => component.columns().find(c => c.id === id)!;

            kanban.onMoveColumnLeft(column('doing'));
            fixture.detectChanges();
            expect(column('doing').order).toBeLessThan(column('todo').order);

            kanban.onMoveColumnRight(column('doing'));
            fixture.detectChanges();
            expect(column('doing').order).toBeGreaterThan(column('todo').order);

            component.columnsChanged = [];
            kanban.onMoveColumnLeft(column('todo'));
            kanban.onMoveColumnRight(column('done'));
            fixture.detectChanges();
            expect(component.columnsChanged).toHaveLength(0);
        });

        function getKanban(): KanbanComponent {
            return fixture.debugElement.query(By.directive(KanbanComponent)).componentInstance as KanbanComponent;
        }

        it('moveCard pushes following cards down within the target column', () => {
            const kanban = getKanban();
            kanban.moveCard('card-3', 'todo', 0);
            fixture.detectChanges();

            const moved = component.cardsChanged.find(c => c.id === 'card-3')!;
            expect(moved.columnId).toBe('todo');
            expect(moved.order).toBe(0);
            const card1 = component.cardsChanged.find(c => c.id === 'card-1')!;
            expect(card1.order).toBe(1);
            expect((component.cardMovedEvent as { toColumnId: string }).toColumnId).toBe('todo');
        });

        /** The titles `columnId` shows, in the order it shows them. */
        const shown = (columnId: string) => getKanban().getCardsForColumn(columnId).map(c => c.title);
        const card = (id: string, order: number, columnId = 'todo') => ({ id, columnId, title: id, order });

        it('drops a card where the pointer was, whatever gaps the orders have', () => {
            component.cards.set([card('a', 0), card('c', 2), card('x', 0, 'doing'), card('z', 5, 'doing')]);
            fixture.detectChanges();

            // Index 2 counts the dragged card's own slot: below c.
            getKanban().moveCard('a', 'todo', 2);
            fixture.detectChanges();
            expect(shown('todo')).toEqual(['c', 'a']);

            getKanban().moveCard('a', 'doing', 2);
            fixture.detectChanges();
            expect(shown('doing')).toEqual(['x', 'z', 'a']);
        });

        it('moves a card to the end of a column, after the cards a search hides', () => {
            component.cards.set([card('a', 0), card('x1', 0, 'doing'), card('hidden', 1, 'doing'), card('x3', 2, 'doing')]);
            component.searchTerm.set('x');
            fixture.detectChanges();
            getKanban().onMoveCardToColumn(component.cards()[0], 'doing');
            component.searchTerm.set('');
            fixture.detectChanges();

            expect(shown('doing')).toEqual(['x1', 'hidden', 'x3', 'a']);
        });

        it('Undo on the delete toast takes back only the delete, keeping what was done since undoable', () => {
            vi.useFakeTimers();
            component.cards.set([card('gone', 0), card('moved', 1)]);
            fixture.detectChanges();
            const kanban = getKanban();

            kanban.onDeleteCard(component.cards()[0]);
            fixture.detectChanges();
            kanban.onMoveCardToColumn(component.cards()[0], 'doing');
            fixture.detectChanges();
            kanban.undoCardDelete();
            fixture.detectChanges();
            expect([shown('todo'), shown('doing')]).toEqual([['gone'], ['moved']]);

            // The move is what Mod+Z takes back, and the restored card stays.
            kanban.undo();
            fixture.detectChanges();
            expect([shown('todo'), shown('doing')]).toEqual([['gone', 'moved'], []]);
            kanban.undo();
            fixture.detectChanges();
            expect(shown('todo')).toEqual(['gone', 'moved']);
            vi.useRealTimers();
        });

        it('moveCard ignores an unknown card id', () => {
            const kanban = getKanban();
            kanban.moveCard('missing', 'doing', 0);
            fixture.detectChanges();
            expect(component.cardsChanged).toHaveLength(0);
        });

        it('undoCardDelete restores the card and hides the toast', () => {
            vi.useFakeTimers();
            const kanban = getKanban();
            const card = component.cards()[0];
            kanban.onDeleteCard(card);
            fixture.detectChanges();
            expect(kanban.deleteToastVisible()).toBe(true);
            expect(component.cardsChanged).toHaveLength(2);

            kanban.undoCardDelete();
            fixture.detectChanges();

            expect(kanban.deleteToastVisible()).toBe(false);
            expect(component.cardsChanged.find(c => c.id === 'card-1')).toBeTruthy();

            vi.advanceTimersByTime(6000);
            expect(component.cardDeletedId).toBeNull();
            vi.useRealTimers();
        });

        it('delete countdown decrements over time', () => {
            vi.useFakeTimers();
            const kanban = getKanban();
            kanban.onDeleteCard(component.cards()[0]);
            fixture.detectChanges();
            expect(kanban.deleteCountdown()).toBe(6);
            vi.advanceTimersByTime(2000);
            expect(kanban.deleteCountdown()).toBe(4);
            expect(kanban.deleteProgressPercent()).toBeCloseTo((4 / 6) * 100, 1);
            kanban.dismissDeleteToast();
            vi.useRealTimers();
        });

        it('dismissDeleteToast emits the pending delete immediately', () => {
            vi.useFakeTimers();
            const kanban = getKanban();
            kanban.onDeleteCard(component.cards()[0]);
            fixture.detectChanges();
            kanban.dismissDeleteToast();
            fixture.detectChanges();
            expect(kanban.deleteToastVisible()).toBe(false);
            expect(component.cardDeletedId).toBe('card-1');
            vi.useRealTimers();
        });

        it('card dialog submits emit cardUpdated merged onto the card (edit) or cardAdded (add)', () => {
            const kanban = getKanban();
            kanban.onCardDialogSubmitted({
                mode: 'edit',
                columnId: 'todo',
                card: component.cards()[0],
                data: { columnId: 'todo', title: 'Edited', description: 'New desc', priority: 'low' },
            });
            fixture.detectChanges();
            expect(component.cardUpdatedEvent!.title).toBe('Edited');
            expect(component.cardUpdatedEvent!.description).toBe('New desc');

            kanban.onCardDialogSubmitted({
                mode: 'add',
                columnId: 'doing',
                data: { columnId: 'doing', title: 'Brand New' },
            });
            fixture.detectChanges();
            expect(component.cardAddedEvent!.title).toBe('Brand New');
            expect(component.cardAddedEvent!.columnId).toBe('doing');
        });

        it('column dialog submits emit columnAdded with the next order, or columnUpdated with the new title or wipLimit', () => {
            const kanban = getKanban();
            kanban.onColumnDialogSubmitted({ mode: 'add-column', name: 'New Col', wipLimit: 5 });
            const added = component.columnAddedEvent as { title: string; order: number; wipLimit?: number };
            expect(added.title).toBe('New Col');
            expect(added.order).toBe(3);
            expect(added.wipLimit).toBe(5);

            kanban.onColumnDialogSubmitted({ mode: 'rename-column', name: 'Renamed', columnId: 'todo' });
            expect(component.columnUpdatedEvent!.id).toBe('todo');
            expect(component.columnUpdatedEvent!.title).toBe('Renamed');

            kanban.onColumnDialogSubmitted({ mode: 'set-wip', wipLimit: 9, columnId: 'todo' });
            expect(component.columnUpdatedEvent!.wipLimit).toBe(9);
        });

        it('onDeleteColumnConfirmed emits columnDeleted', () => {
            const kanban = getKanban();
            kanban.onDeleteColumnConfirmed({ columnId: 'todo', moveCardsTo: 'doing' });
            fixture.detectChanges();
            expect(component.columnDeletedEvent!.columnId).toBe('todo');
            expect(component.columnDeletedEvent!.moveCardsTo).toBe('doing');
        });

        it('isFirstColumn / isLastColumnCheck reflect order', () => {
            const kanban = getKanban();
            const cols = component.columns();
            expect(kanban.isFirstColumn(cols[0])).toBe(true);
            expect(kanban.isFirstColumn(cols[1])).toBe(false);
            expect(kanban.isLastColumnCheck(cols[2])).toBe(true);
            expect(kanban.isLastColumnCheck(cols[1])).toBe(false);
            expect(kanban.isFirstColumn(undefined)).toBe(true);
            expect(kanban.isLastColumnCheck(undefined)).toBe(true);
        });

        function boardMenu(): ContextMenuComponent {
            // Declared third in the board template: card menu, column menu, board menu.
            return fixture.debugElement.queryAll(By.directive(ContextMenuComponent))[2]
                .componentInstance as ContextMenuComponent;
        }

        it('right-clicking empty board space shows the board menu, and its Add Column item opens the add-column dialog', () => {
            const boardEl = fixture.debugElement.query(By.css('[data-slot="kanban"]')).nativeElement as HTMLElement;
            const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });
            boardEl.dispatchEvent(ev);
            fixture.detectChanges();

            expect(boardMenu().open()).toBe(true);
            expect(ev.defaultPrevented).toBe(true);

            const addColumn = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="context-menu-item"]'))
                .find(item => item.textContent?.trim() === 'Add Column');
            addColumn!.click();
            fixture.detectChanges();
            const columnDialog = fixture.debugElement.query(By.directive(KanbanColumnDialogComponent))
                .componentInstance as KanbanColumnDialogComponent;
            expect(columnDialog.dialogOpen()).toBe(true);
            expect(columnDialog.mode()).toBe('add-column');
        });

        it('undo, redo and undoCardDelete are no-ops when there is nothing to undo, redo or restore', () => {
            const kanban = getKanban();
            component.historyState = null;
            kanban.redo();
            kanban.undo();
            kanban.undoCardDelete();
            fixture.detectChanges();
            expect(component.historyState).toBeNull();
        });

        it('guards null inputs on card/column actions', () => {
            const kanban = getKanban();
            kanban.onEditCard(undefined);
            kanban.onDuplicateCard(undefined);
            kanban.onSetCardPriority(undefined, 'low');
            kanban.onDeleteCard(undefined);
            kanban.onRenameColumn(undefined);
            kanban.onSetWipLimit(undefined);
            kanban.onMoveColumnLeft(undefined);
            kanban.onMoveColumnRight(undefined);
            kanban.onDeleteColumn(undefined);
            kanban.onAddCard();
            kanban.onMoveCardToColumn(undefined, 'doing');
            fixture.detectChanges();
            // No events emitted, no throw
            expect(component.cardUpdatedEvent).toBeNull();
            expect(component.columnUpdatedEvent).toBeNull();
        });

        it('opens the edit, column and delete dialogs seeded from their target', () => {
            const kanban = getKanban();
            const card = component.cards()[0];
            const col = component.columns()[0];
            const cardDialog = fixture.debugElement.query(By.directive(KanbanCardDialogComponent))
                .componentInstance as KanbanCardDialogComponent;
            const columnDialog = fixture.debugElement.query(By.directive(KanbanColumnDialogComponent))
                .componentInstance as KanbanColumnDialogComponent;
            const deleteDialog = fixture.debugElement.query(By.directive(KanbanDeleteColumnDialogComponent))
                .componentInstance as KanbanDeleteColumnDialogComponent;

            kanban.onEditCard(card);
            expect(cardDialog.dialogOpen()).toBe(true);
            expect(cardDialog.mode()).toBe('edit');
            expect(cardDialog.formTitle()).toBe('Task 1');

            kanban.onRenameColumn(col);
            expect(columnDialog.dialogOpen()).toBe(true);
            expect(columnDialog.mode()).toBe('rename-column');
            expect(columnDialog.formName()).toBe('To Do');

            kanban.onSetWipLimit(col);
            expect(columnDialog.mode()).toBe('set-wip');
            expect(columnDialog.formWip()).toBe('3');

            kanban.onDeleteColumn(col);
            expect(deleteDialog.cardCount()).toBe(2);
        });

        it('right-clicking inside a column leaves the board menu to the column', () => {
            const emptyState = fixture.debugElement.query(By.css('[data-slot="kanban-empty-state"]')).nativeElement as HTMLElement;
            const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });
            emptyState.dispatchEvent(ev);
            fixture.detectChanges();

            expect(boardMenu().open()).toBe(false);
            expect(ev.defaultPrevented).toBe(false);
        });

        it('trims the undo history at the maximum size', () => {
            const kanban = getKanban();
            const card = component.cards()[0];
            for (let i = 0; i < 55; i++) {
                kanban.onSetCardPriority(card, 'low');
            }
            fixture.detectChanges();
            // Only the latest 50 snapshots survive: 49 undos leave one, the 50th empties it.
            for (let i = 0; i < 49; i++) {
                kanban.undo();
            }
            expect(component.historyState!.canUndo).toBe(true);
            kanban.undo();
            expect(component.historyState!.canUndo).toBe(false);
        });

        it('cancels pending deletes when an undo runs', () => {
            vi.useFakeTimers();
            const kanban = getKanban();
            kanban.onDeleteCard(component.cards()[0]);
            fixture.detectChanges();
            expect(kanban.deleteToastVisible()).toBe(true);

            kanban.undo();
            fixture.detectChanges();
            expect(kanban.deleteToastVisible()).toBe(false);

            vi.advanceTimersByTime(6000);
            expect(component.cardDeletedId).toBeNull();
            vi.useRealTimers();
        });

        it('undo / redo keyboard shortcuts invoke the registered handlers', () => {
            const kanban = getKanban();
            const handle = (kanban as unknown as {
                shortcutHandle?: { dispatch: (e: KeyboardEvent) => boolean };
            }).shortcutHandle;
            kanban.onMoveCardToColumn(component.cards()[0], 'doing');
            fixture.detectChanges();
            expect(component.historyState!.canUndo).toBe(true);

            handle?.dispatch(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
            fixture.detectChanges();
            expect(component.historyState!.canUndo).toBe(false);
            expect(component.historyState!.canRedo).toBe(true);

            handle?.dispatch(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true }));
            fixture.detectChanges();
            expect(component.historyState!.canRedo).toBe(false);
        });

        function firstCard(): KanbanCardComponent {
            return fixture.debugElement.query(By.directive(KanbanCardComponent)).componentInstance as KanbanCardComponent;
        }

        it('renders the medium-priority border colour', () => {
            component.cards.set([
                ...component.cards(),
                { id: 'card-med', columnId: 'todo', title: 'Medium', order: 9, priority: 'medium' },
            ]);
            fixture.detectChanges();
            const medEl = fixture.debugElement.query(By.css('[data-card-id="card-med"]')).nativeElement as HTMLElement;
            expect(medEl.className).toContain('border-s-yellow-500');
        });

        it('card dragstart populates the dataTransfer (and is ignored without one) and dragend ends the drag', () => {
            const kanban = getKanban();
            const card = firstCard();

            card.onDragStart(new DragEvent('dragstart'));
            expect(kanban.draggedCardId()).toBeNull();

            const setData = vi.fn<(type: string, value: string) => void>(() => { /* noop */ });
            const ev = new DragEvent('dragstart');
            Object.defineProperty(ev, 'dataTransfer', { value: { effectAllowed: '', setData } });
            card.onDragStart(ev);
            expect(setData).toHaveBeenCalledWith('text/plain', 'card-1');
            expect(kanban.draggedCardId()).toBe('card-1');

            card.onDragEnd();
            expect(kanban.draggedCardId()).toBeNull();

        });

        it('right-clicking a card opens the card menu and not the column or board menu', async () => {
            const card = fixture.debugElement.query(By.css('[data-card-id="card-1"]')).nativeElement as HTMLElement;

            const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 24, clientY: 48 });
            card.dispatchEvent(event);
            fixture.detectChanges();
            await fixture.whenStable();

            expect(event.defaultPrevented).toBe(true);
            expect(openMenuTexts()).toHaveLength(1);
            expect(openMenuTexts()[0]).toContain('Move to');
            document.querySelectorAll('[data-context-menu-portal]').forEach(el => el.remove());
        });
    });

    describe('Column drag interactions', () => {
        let fixture: ComponentFixture<KanbanSimpleTestHostComponent>;
        let component: KanbanSimpleTestHostComponent;

        beforeEach(async () => {
            await TestBed.configureTestingModule({
                imports: [KanbanSimpleTestHostComponent],
            }).compileComponents();
            fixture = TestBed.createComponent(KanbanSimpleTestHostComponent);
            component = fixture.componentInstance;
            fixture.detectChanges();
        });

        function getKanban(): KanbanComponent {
            return fixture.debugElement.query(By.directive(KanbanComponent)).componentInstance as KanbanComponent;
        }

        function getColumn(index: number): KanbanColumnComponent {
            return fixture.debugElement.queryAll(By.directive(KanbanColumnComponent))[index].componentInstance as KanbanColumnComponent;
        }

        it('toggles column collapse and hides cards', () => {
            const col = getColumn(0);
            expect(col.collapsed()).toBe(false);
            col.toggleCollapse();
            fixture.detectChanges();
            expect(col.collapsed()).toBe(true);
            const columnEl = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column"]'))[0];
            expect(columnEl.queryAll(By.css('[data-slot="kanban-card"]'))).toHaveLength(0);
        });

        it('column header context menu opens the column menu', () => {
            const kanban = getKanban();
            const spy = vi.spyOn(kanban, 'showColumnContextMenu');
            const header = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column-header"]'))[0].nativeElement as HTMLElement;
            header.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
            fixture.detectChanges();
            expect(spy).toHaveBeenCalled();
            expect(spy.mock.calls[0][2].id).toBe('todo');
        });

        it('the empty-state button opens the add dialog for its column', () => {
            const dialog = fixture.debugElement.query(By.directive(KanbanCardDialogComponent))
                .componentInstance as KanbanCardDialogComponent;
            const addButton = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column"]'))[2]
                .query(By.css('[data-slot="kanban-empty-state"] button'));
            (addButton.nativeElement as HTMLButtonElement).click();
            fixture.detectChanges();

            expect(dialog.dialogOpen()).toBe(true);
            expect(dialog.mode()).toBe('add');
            dialog.formTitle.set('New task');
            dialog.onSubmit();
            expect(component.cardAddedEvent?.columnId).toBe('done');
        });

        it('isOverWipLimit becomes true and applies destructive styling', () => {
            // The first column has wipLimit 3 and 2 cards → not over. Add a 3rd, then 4th.
            component.cards.set([
                ...component.cards(),
                { id: 'c4', columnId: 'todo', title: 'T4', order: 2 },
                { id: 'c5', columnId: 'todo', title: 'T5', order: 3 },
            ]);
            fixture.detectChanges();
            const col = getColumn(0);
            expect(col.cardCount()).toBe(4);
            expect(col.isOverWipLimit()).toBe(true);
            const columnEl = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column"]'))[0];
            expect(columnEl.nativeElement.className).toContain('border-destructive/50');
        });

        it('dragenter, dragover and drop are ignored without an active drag or a card id', () => {
            const col = getColumn(0);
            col.onDragEnter(new DragEvent('dragenter', { bubbles: true }));
            expect(col.isDragOver()).toBe(false);

            col.dropIndicatorIndex.set(-1);
            col.onDragOver(new DragEvent('dragover', { bubbles: true }));
            expect(col.dropIndicatorIndex()).toBe(-1);

            const dropEv = new DragEvent('drop', { bubbles: true });
            Object.defineProperty(dropEv, 'dataTransfer', { value: { getData: () => '' } });
            col.onDrop(dropEv);
            fixture.detectChanges();
            expect(component.cardsChanged).toHaveLength(0);
        });

        it('drop moves the dragged card into the column at the indicator index', () => {
            const kanban = getKanban();
            kanban.startDrag('card-3', 'doing');
            fixture.detectChanges();
            const col = getColumn(0);
            col.dropIndicatorIndex.set(1);

            const dropEv = new DragEvent('drop', { bubbles: true });
            Object.defineProperty(dropEv, 'dataTransfer', { value: { getData: () => 'card-3' } });
            col.onDrop(dropEv);
            fixture.detectChanges();

            const moved = component.cardsChanged.find(c => c.id === 'card-3')!;
            expect(moved.columnId).toBe('todo');
            expect(moved.order).toBe(1);
            expect(col.isDragOver()).toBe(false);
            expect(col.dropIndicatorIndex()).toBe(-1);
        });

        it('dragleave clears state only when the enter count reaches zero', () => {
            const kanban = getKanban();
            kanban.startDrag('card-3', 'doing');
            fixture.detectChanges();
            const col = getColumn(0);
            const enter = new DragEvent('dragenter', { bubbles: true });
            col.onDragEnter(enter);
            col.onDragEnter(new DragEvent('dragenter', { bubbles: true }));
            expect(col.isDragOver()).toBe(true);
            col.onDragLeave();
            expect(col.isDragOver()).toBe(true); // still 1 pending enter
            col.onDragLeave();
            expect(col.isDragOver()).toBe(false);
        });

        it('dragover is throttled to one update per 50ms', () => {
            const kanban = getKanban();
            kanban.startDrag('card-3', 'doing');
            fixture.detectChanges();
            const col = getColumn(0);
            col['lastDragOverTime'] = 0;
            const mk = (clientY: number): DragEvent => {
                const ev = new DragEvent('dragover', { bubbles: true, clientY });
                Object.defineProperty(ev, 'dataTransfer', { value: { dropEffect: '' } });
                return ev;
            };
            col.onDragOver(mk(-100000));
            expect(col.dropIndicatorIndex()).toBe(0);
            // Immediate second call is inside the throttle window → no change.
            col.dropIndicatorIndex.set(5);
            col.onDragOver(mk(100000));
            expect(col.dropIndicatorIndex()).toBe(5);
        });

        it('dragover on a collapsed column falls back to the top slot', () => {
            const kanban = getKanban();
            kanban.startDrag('card-3', 'doing');
            fixture.detectChanges();
            const col = getColumn(0);
            col.toggleCollapse();
            fixture.detectChanges();
            col['lastDragOverTime'] = 0;
            const ev = new DragEvent('dragover', { bubbles: true, clientY: 10 });
            Object.defineProperty(ev, 'dataTransfer', { value: { dropEffect: '' } });
            col.onDragOver(ev);
            expect(col.dropIndicatorIndex()).toBe(0);
            expect(col.dropIndicatorTop()).toBe(12);
        });

        it('dragover on an empty column places the indicator at the top', () => {
            const kanban = getKanban();
            kanban.startDrag('card-1', 'todo');
            fixture.detectChanges();
            const col = getColumn(2); // done column, empty
            col['lastDragOverTime'] = 0;
            const ev = new DragEvent('dragover', { bubbles: true, clientY: 50 });
            Object.defineProperty(ev, 'dataTransfer', { value: { dropEffect: '' } });
            col.onDragOver(ev);
            expect(col.dropIndicatorIndex()).toBe(0);
            expect(col.dropIndicatorTop()).toBe(12);
        });

        it('dragover computes a mid-list indicator position from card rects', () => {
            const kanban = getKanban();
            kanban.startDrag('card-3', 'doing');
            fixture.detectChanges();
            const col = getColumn(0); // first column holds card-1, card-2
            const columnEl = fixture.debugElement.queryAll(By.css('[data-slot="kanban-column"]'))[0];
            const cardEls = columnEl.queryAll(By.css('[data-slot="kanban-card"]'))
                .map(d => d.nativeElement as HTMLElement);
            expect(cardEls).toHaveLength(2);
            const rect = (top: number): DOMRect => ({
                top, bottom: top + 20, height: 20, left: 0, right: 0,
                width: 0, x: 0, y: top, toJSON: () => ({}),
            } as DOMRect);
            vi.spyOn(cardEls[0], 'getBoundingClientRect').mockReturnValue(rect(0));
            vi.spyOn(cardEls[1], 'getBoundingClientRect').mockReturnValue(rect(40));

            col['lastDragOverTime'] = 0;
            const ev = new DragEvent('dragover', { bubbles: true, clientY: 30 });
            Object.defineProperty(ev, 'dataTransfer', { value: { dropEffect: '' } });
            col.onDragOver(ev);
            expect(col.dropIndicatorIndex()).toBe(1);

            col['lastDragOverTime'] = 0;
            const below = new DragEvent('dragover', { bubbles: true, clientY: 100 });
            Object.defineProperty(below, 'dataTransfer', { value: { dropEffect: '' } });
            col.onDragOver(below);
            expect(col.dropIndicatorIndex()).toBe(2);
        });
    });

    describe('Custom Mode', () => {
        let fixture: ComponentFixture<KanbanCustomTestHostComponent>;

        beforeEach(async () => {
            await TestBed.configureTestingModule({
                imports: [KanbanCustomTestHostComponent],
            }).compileComponents();

            fixture = TestBed.createComponent(KanbanCustomTestHostComponent);
            fixture.detectChanges();
        });

        it('renders the projected header and card content inside the kanban shell', () => {
            expect(fixture.nativeElement.querySelector('.custom-header').textContent).toContain('Custom Header');
            expect(fixture.nativeElement.querySelector('.custom-content').textContent).toContain('Custom Card');
            expect(fixture.debugElement.query(By.css('[data-slot="kanban"]'))).toBeTruthy();
        });

        it('names a hand-placed column from the board\'s custom locale object, English for the keys it omits', async () => {
            TestBed.resetTestingModule();
            await TestBed.configureTestingModule({ imports: [KanbanCustomLocaleHostComponent] }).compileComponents();
            const localized = TestBed.createComponent(KanbanCustomLocaleHostComponent);
            localized.detectChanges();
            const add = localized.nativeElement.querySelector('[data-slot="kanban-add-card-button"]') as HTMLElement;
            expect(add.getAttribute('aria-label')).toBe('Karte hinzufügen');
            expect(add.nextElementSibling?.getAttribute('aria-label')).toBe('Collapse column');
        });

        it('keeps the browser menu off a card that has no card data, and opens no menu for it', () => {
            const card = fixture.debugElement.query(By.css('[data-slot="kanban-card"]')).nativeElement as HTMLElement;
            const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });

            card.dispatchEvent(ev);
            fixture.detectChanges();

            expect(ev.defaultPrevented).toBe(true);
            expect(openMenuTexts()).toHaveLength(0);
        });

        it('reports card count from projected custom cards', () => {
            const col = fixture.debugElement.query(By.directive(KanbanColumnComponent)).componentInstance as KanbanColumnComponent;
            expect(col.hasCustomCards()).toBe(true);
            expect(col.cardCount()).toBe(1);
        });
    });
});

describe('KanbanComponent — i18n integration', () => {
    async function setup(opts: { locale?: string; providerLocale?: string } = {}) {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [KanbanComponent],
            providers: opts.providerLocale ? [provideUiLocale(opts.providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(KanbanComponent);
        if (opts.locale) fixture.componentRef.setInput('locale', opts.locale);
        fixture.detectChanges();
        return fixture;
    }

    it('defaults resolvedLocale to English KanbanLocale', async () => {
        const fixture = await setup();
        const t = fixture.componentInstance.resolvedLocale();
        expect(t.code).toBe('en');
        expect(t.addCard).toBe('Add Card');
        expect(t.addColumn).toBe('Add Column');
    });

    it('localises resolvedLocale when locale="he" and sets rtl=true', async () => {
        const fixture = await setup({ locale: 'he' });
        const cmp = fixture.componentInstance;
        expect(cmp.resolvedLocale().code).toBe('he');
        expect(cmp.resolvedLocale().rtl).toBe(true);
        expect(cmp.dir()).toBe('rtl');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup({ providerLocale: 'fr' });
        expect(fixture.componentInstance.resolvedLocale().code).toBe('fr');
    });
});

describe('KanbanColumnComponent — no parent board', () => {
    it('renders with an empty card list when the KANBAN token is absent', async () => {
        await TestBed.configureTestingModule({
            imports: [KanbanOrphanColumnHostComponent],
        }).compileComponents();
        const fixture = TestBed.createComponent(KanbanOrphanColumnHostComponent);
        fixture.detectChanges();
        const col = fixture.debugElement.query(By.directive(KanbanColumnComponent)).componentInstance as KanbanColumnComponent;
        expect(col.visibleCards()).toHaveLength(0);
        expect(col.cardCount()).toBe(0);
    });
});

describe('KanbanCardDialogComponent', () => {
    let fixture: ComponentFixture<KanbanCardDialogComponent>;
    let dialog: KanbanCardDialogComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [KanbanCardDialogComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(KanbanCardDialogComponent);
        dialog = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('open() in edit mode seeds the form from the card and derives chip signals', () => {
        const card: KanbanCard = {
            id: 'c1', columnId: 'todo', title: 'Fix bug', description: 'desc', order: 0,
            priority: 'high',
            labels: [{ text: 'Bug', color: '#ef4444' }],
            assignees: [{ name: 'Alice' }],
        };
        dialog.open('edit', 'todo', card);
        expect(dialog.formTitle()).toBe('Fix bug');
        expect(dialog.labelChipStrings()).toEqual(['Bug']);
        expect(dialog.labelColorMap()).toEqual({ Bug: '#ef4444' });
        expect(dialog.assigneeChipStrings()).toEqual(['Alice']);
    });

    it('adds and removes label chips', () => {
        dialog.newLabelColor.set('#22c55e');
        dialog.onLabelChipAdded('Feature');
        expect(dialog.formLabels()).toEqual([{ text: 'Feature', color: '#22c55e' }]);
        dialog.onLabelChipRemoved('Feature');
        expect(dialog.formLabels()).toHaveLength(0);
    });

    it('adds and removes assignee chips, resolving option metadata', () => {
        fixture.componentRef.setInput('assigneeOptions', [{ name: 'Alice', avatar: 'a.png' }]);
        fixture.detectChanges();
        expect(dialog.assigneeOptionNames()).toEqual(['Alice']);
        dialog.onAssigneeChipAdded('Alice');
        dialog.onAssigneeChipAdded('Zoe');
        expect(dialog.formAssignees()).toEqual([{ name: 'Alice', avatar: 'a.png' }, { name: 'Zoe' }]);
        dialog.onAssigneeChipRemoved('Alice');
        expect(dialog.formAssignees()).toEqual([{ name: 'Zoe' }]);
    });

    it('onAssigneeSelectionChange reconciles selections with existing and option data', () => {
        fixture.componentRef.setInput('assigneeOptions', [{ name: 'Alice', avatar: 'a.png' }]);
        fixture.detectChanges();
        dialog.formAssignees.set([{ name: 'Existing' }]);
        dialog.onAssigneeSelectionChange(['Existing', 'Alice', 'New']);
        expect(dialog.formAssignees()).toEqual([
            { name: 'Existing' },
            { name: 'Alice', avatar: 'a.png' },
            { name: 'New' },
        ]);
    });

    it('onSubmit emits the assembled card payload and closes', () => {
        let emitted: { mode: string; columnId: string; data: KanbanCardAddEvent } | undefined;
        dialog.submitted.subscribe(e => { emitted = e; });
        dialog.open('add', 'doing');
        dialog.formTitle.set('  New card  ');
        dialog.formDescription.set('  body  ');
        dialog.formPriority.set('low');
        dialog.formLabels.set([{ text: 'X', color: '#000' }]);
        dialog.formAssignees.set([{ name: 'A' }]);
        dialog.onSubmit();
        expect(emitted!.mode).toBe('add');
        expect(emitted!.columnId).toBe('doing');
        expect(emitted!.data.title).toBe('New card');
        expect(emitted!.data.description).toBe('body');
        expect(emitted!.data.priority).toBe('low');
        expect(dialog.dialogOpen()).toBe(false);
    });

    it('onSubmit does nothing when the title is blank', () => {
        const spy = vi.fn();
        dialog.submitted.subscribe(spy);
        dialog.formTitle.set('   ');
        dialog.onSubmit();
        expect(spy).not.toHaveBeenCalled();
    });
});

describe('KanbanColumnDialogComponent', () => {
    let fixture: ComponentFixture<KanbanColumnDialogComponent>;
    let dialog: KanbanColumnDialogComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [KanbanColumnDialogComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(KanbanColumnDialogComponent);
        dialog = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('openAddColumn, openRenameColumn and openSetWip configure their mode', () => {
        dialog.openAddColumn();
        expect(dialog.dialogTitle()).toBe('Add Column');
        expect(dialog.submitLabel()).toBe('Add Column');
        expect(dialog.showNameField()).toBe(true);
        expect(dialog.showWipField()).toBe(true);
        expect(dialog.canSubmit()).toBe(false);

        dialog.openRenameColumn({ id: 'todo', title: 'To Do', order: 0 });
        expect(dialog.dialogTitle()).toBe('Rename Column');
        expect(dialog.submitLabel()).toBe('Rename');
        expect(dialog.formName()).toBe('To Do');
        expect(dialog.canSubmit()).toBe(true);

        dialog.openSetWip({ id: 'todo', title: 'To Do', order: 0, wipLimit: 4 });
        expect(dialog.dialogTitle()).toBe('Set WIP Limit');
        expect(dialog.submitLabel()).toBe('Set Limit');
        expect(dialog.showNameField()).toBe(false);
        expect(dialog.formWip()).toBe('4');
        expect(dialog.canSubmit()).toBe(true);
    });

    it('onSubmit emits a parsed positive wip limit', () => {
        let emitted: { mode: string; name?: string; wipLimit?: number; columnId?: string } | undefined;
        dialog.submitted.subscribe(e => { emitted = e; });
        dialog.openAddColumn();
        dialog.formName.set('Backlog');
        dialog.formWip.set('5');
        dialog.onSubmit();
        expect(emitted!.mode).toBe('add-column');
        expect(emitted!.name).toBe('Backlog');
        expect(emitted!.wipLimit).toBe(5);
        expect(dialog.dialogOpen()).toBe(false);
    });

    it('onSubmit drops a non-positive or non-numeric wip limit', () => {
        let emitted: { wipLimit?: number } | undefined;
        dialog.submitted.subscribe(e => { emitted = e; });
        dialog.openSetWip({ id: 'todo', title: 'To Do', order: 0 });
        dialog.formWip.set('0');
        dialog.onSubmit();
        expect(emitted!.wipLimit).toBeUndefined();
    });
});

describe('KanbanDeleteColumnDialogComponent', () => {
    let fixture: ComponentFixture<KanbanDeleteColumnDialogComponent>;
    let dialog: KanbanDeleteColumnDialogComponent;

    const columns: KanbanColumn[] = [
        { id: 'todo', title: 'To Do', order: 0 },
        { id: 'doing', title: 'In Progress', order: 1 },
        { id: 'done', title: 'Done', order: 2 },
    ];

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [KanbanDeleteColumnDialogComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(KanbanDeleteColumnDialogComponent);
        dialog = fixture.componentInstance;
        fixture.componentRef.setInput('columns', columns);
        fixture.detectChanges();
    });

    it('builds move options for the other columns plus a delete-all choice', () => {
        dialog.open(columns[0], 2);
        fixture.detectChanges();
        const options = dialog.moveOptions();
        expect(options).toHaveLength(3);
        expect(options.at(-1)!.value).toBeUndefined();
        expect(options[0].value).toBe('doing');
        expect(dialog.cardCount()).toBe(2);
        expect(dialog.isLastColumn()).toBe(false);
    });

    it('optionButtonClass reflects the selected target, and canConfirm holds through the always-present delete-all option', () => {
        dialog.open(columns[0], 2);
        expect(dialog.canConfirm()).toBe(true);
        dialog.selectedTarget.set('doing');
        expect(dialog.canConfirm()).toBe(true);
        expect(dialog.optionButtonClass('doing')).toContain('bg-primary');
        expect(dialog.optionButtonClass('done')).toContain('bg-background');
    });

    it('onConfirm emits the delete event with the chosen target', () => {
        let emitted: KanbanColumnDeleteEvent | undefined;
        dialog.confirmed.subscribe(e => { emitted = e; });
        dialog.open(columns[0], 2);
        dialog.selectedTarget.set('doing');
        dialog.onConfirm();
        expect(emitted!.columnId).toBe('todo');
        expect(emitted!.moveCardsTo).toBe('doing');
    });

    it('has no move options and onConfirm is a no-op before a column is set', () => {
        const spy = vi.fn();
        dialog.confirmed.subscribe(spy);
        expect(dialog.moveOptions()).toHaveLength(0);
        dialog.onConfirm();
        expect(spy).not.toHaveBeenCalled();
    });
});

describe('KanbanComponent — long-press opens the context menus', () => {
    let fixture: ComponentFixture<KanbanSimpleTestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [KanbanSimpleTestHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(KanbanSimpleTestHostComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        document.querySelectorAll('[data-context-menu-portal], [data-context-menu-sub-portal]').forEach(el => el.remove());
    });

    /** One finger held still on `target` for longer than the long-press threshold. Real time: the menus open through effects and frames that fake timers would starve. */
    async function holdFinger(target: Element): Promise<void> {
        const event = new Event('touchstart', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: [{ clientX: 40, clientY: 60 }] });
        target.dispatchEvent(event);
        await new Promise(resolve => setTimeout(resolve, 560));
        fixture.detectChanges();
        await fixture.whenStable();
    }

    // UC-10. iOS never raises `contextmenu`; the card menu's "Move to" is the
    // only way to move a card without a pointer-driven drag.
    it('a long-press on a card opens the card menu, with Move to, and only that menu', async () => {
        await holdFinger(fixture.debugElement.query(By.css('[data-card-id="card-1"]')).nativeElement);

        const menus = openMenuTexts();
        expect(menus).toHaveLength(1);
        expect(menus[0]).toContain('Move to');
        expect(menus[0]).toContain('Edit Card');
    });

    it('a long-press on a column header opens the column menu only', async () => {
        await holdFinger(fixture.debugElement.queryAll(By.css('[data-slot="kanban-column-header"]'))[1].nativeElement);

        const menus = openMenuTexts();
        expect(menus).toHaveLength(1);
        expect(menus[0]).toContain('Rename Column');
    });

    it('a long-press on empty board space opens the board menu only', async () => {
        await holdFinger(fixture.debugElement.query(By.css('[data-slot="kanban"]')).nativeElement);

        const menus = openMenuTexts();
        expect(menus).toHaveLength(1);
        expect(menus[0]).toContain('Add Column');
    });
});
