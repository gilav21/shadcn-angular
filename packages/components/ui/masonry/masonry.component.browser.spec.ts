import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MasonryComponent } from './masonry.component';

interface Card {
    readonly id: number;
    readonly height: number;
}

const UNEVEN: readonly Card[] = [
    { id: 1, height: 120 },
    { id: 2, height: 60 },
    { id: 3, height: 200 },
    { id: 4, height: 40 },
    { id: 5, height: 150 },
    { id: 6, height: 90 },
    { id: 7, height: 30 },
    { id: 8, height: 180 },
];

@Component({
    template: `
        <div class="masonry-viewport" [style.width.px]="viewportWidth()">
            <ui-masonry [columns]="columns()" [gap]="gap()">
                @for (card of cards(); track card.id) {
                    <div
                        class="card"
                        [attr.data-card-id]="card.id"
                        [style.height.px]="card.height"
                    >
                        {{ card.id }}
                    </div>
                }
            </ui-masonry>
        </div>
    `,
    imports: [MasonryComponent],
})
class MasonryHostComponent {
    readonly cards = signal<Card[]>([...UNEVEN]);
    readonly columns = signal<number | Record<string, number>>(3);
    readonly gap = signal(16);
    readonly viewportWidth = signal(900);
}

/** Waits for the component's rAF-batched layout pass to settle. */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await new Promise<void>((resolve) => globalThis.requestAnimationFrame(() => resolve()));
        fixture.detectChanges();
    }
}

function itemsOf(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>('.card')];
}

function topsOf(root: HTMLElement): number[] {
    const base = root.getBoundingClientRect().top;
    return itemsOf(root).map((el) => Math.round(el.getBoundingClientRect().top - base));
}

/**
 * Browser-only masonry cases: they need real item boxes (the re-layout after a
 * removal) and a real ResizeObserver, neither of which jsdom has.
 */
describe('MasonryComponent (browser)', () => {
    let fixture: ComponentFixture<MasonryHostComponent>;
    let masonry: HTMLElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [MasonryHostComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(MasonryHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        await settle(fixture);
        masonry = fixture.debugElement.query(By.directive(MasonryComponent)).nativeElement as HTMLElement;
    });

    // The fixture is attached to the real document so the layout pass measures
    // real boxes; detach it again so nothing outlives this file.
    afterEach(() => {
        fixture.destroy();
        fixture.nativeElement.remove();
        vi.restoreAllMocks();
    });

    it('re-balances after a removal and keeps the survivors', async () => {
        const topOfCard8 = (): number => topsOf(masonry)[itemsOf(masonry).findIndex((el) => el.dataset['cardId'] === '8')];
        const before = topOfCard8();

        fixture.componentInstance.cards.update((cards) => cards.filter((card) => card.id !== 3));
        fixture.detectChanges();
        await settle(fixture);

        const ids = itemsOf(masonry).map((el) => el.dataset['cardId']);
        expect(ids).toEqual(['1', '2', '4', '5', '6', '7', '8']);
        // Card 3 was the tallest (200px); without it card 8 lands in a shorter column.
        expect(topOfCard8()).toBeLessThan(before);

        const tops = topsOf(masonry);
        for (let i = 1; i < tops.length; i++) {
            expect(tops[i]).toBeGreaterThanOrEqual(tops[i - 1]);
        }
    });

    /** No two cards share any area, and the host is tall enough to hold them all. */
    function expectTidy(root: HTMLElement): void {
        const boxes = itemsOf(root).map((el) => el.getBoundingClientRect());
        const overlapping = boxes.flatMap((a, i) =>
            boxes.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1),
        );
        expect(overlapping).toEqual([]);
        const bottom = root.getBoundingClientRect().bottom;
        expect(Math.max(...boxes.map((box) => box.bottom))).toBeLessThanOrEqual(bottom + 1);
    }

    const cardById = (id: number): HTMLElement => masonry.querySelector<HTMLElement>(`[data-card-id="${id}"]`)!;

    it('makes room when an item grows, as when its image arrives', async () => {
        const card = cardById(2);
        card.style.height = 'auto';
        await settle(fixture);
        const picture = document.createElement('div');
        picture.style.height = '320px';
        card.appendChild(picture);
        await settle(fixture);

        expectTidy(masonry);
    });

    it('makes room when an item added later grows by its padding alone', async () => {
        fixture.componentInstance.cards.update((cards) => [{ id: 9, height: 50 }, ...cards]);
        fixture.detectChanges();
        await settle(fixture);

        // Content-box sizing, so the padding grows the border box and leaves the content box alone.
        cardById(9).style.boxSizing = 'content-box';
        await settle(fixture);
        cardById(9).style.paddingBlock = '150px';
        await settle(fixture);

        expectTidy(masonry);
    });

    it('gives a hidden item no room and no gap', async () => {
        const placed = (): string[] =>
            itemsOf(masonry)
                .filter((el) => el.offsetHeight > 0)
                .map((el) => `${el.dataset['cardId']} ${el.style.top} ${el.style.insetInlineStart}`);

        cardById(2).style.display = 'none';
        await settle(fixture);
        const whileHidden = placed();

        fixture.componentInstance.cards.update((cards) => cards.filter((card) => card.id !== 2));
        fixture.detectChanges();
        await settle(fixture);
        expect(whileHidden).toEqual(placed());

        for (const card of itemsOf(masonry)) card.style.display = 'none';
        await settle(fixture);
        expect(masonry.offsetHeight).toBe(0);
    });

    it('watches the host and each item, lets go of removed ones, and of all on teardown', async () => {
        const component = fixture.debugElement.query(By.directive(MasonryComponent)).componentInstance as MasonryComponent;
        const unobserve = vi.spyOn(ResizeObserver.prototype, 'unobserve');
        const removed = cardById(3);
        expect(component.observedElementCount).toBe(1 + UNEVEN.length);

        fixture.componentInstance.cards.update((cards) => cards.filter((card) => card.id !== 3));
        fixture.detectChanges();
        await settle(fixture);

        expect(unobserve.mock.calls.map((call) => call[0])).toEqual([removed]);
        expect(component.observedElementCount).toBe(UNEVEN.length);

        // A reorder reports each moved item as removed and then added.
        fixture.componentInstance.cards.update((cards) => [...cards].reverse());
        fixture.detectChanges();
        await settle(fixture);
        expect(component.observedElementCount).toBe(UNEVEN.length);

        const disconnect = vi.spyOn(ResizeObserver.prototype, 'disconnect');
        fixture.destroy();
        expect(disconnect).toHaveBeenCalled();
        expect(component.observedElementCount).toBe(0);
    });
});

describe('MasonryComponent - items and host that fight the layout (browser)', () => {
    @Component({
        template: `
            <div style="width:600px;">
                <ui-masonry [columns]="3" [gap]="10" style="padding:20px;">
                    @for (id of ids; track id) {
                        <div class="card" [style]="itemStyle()">{{ id }}</div>
                    }
                </ui-masonry>
            </div>
        `,
        imports: [MasonryComponent],
    })
    class FightingHost {
        readonly ids = [1, 2, 3, 4, 5, 6];
        readonly itemStyle = signal('');
    }

    async function mount(itemStyle: string) {
        await TestBed.configureTestingModule({ imports: [FightingHost] }).compileComponents();
        const fixture = TestBed.createComponent(FightingHost);
        fixture.componentInstance.itemStyle.set(itemStyle);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        await settle(fixture);
        const masonry: HTMLElement = fixture.nativeElement.querySelector('ui-masonry');
        const rects = () => itemsOf(masonry).map(item => item.getBoundingClientRect());
        return { fixture, masonry, rects };
    }

    it('does not grow with an item whose height is a share of its own', async () => {
        const { fixture, masonry } = await mount('height:100%; min-height:100%; padding:16px;');
        const first = masonry.getBoundingClientRect().height;

        await settle(fixture);
        await settle(fixture);

        expect(masonry.getBoundingClientRect().height).toBe(first);
        expect(first).toBeLessThan(200);
        fixture.nativeElement.remove();
    });

    it('keeps margins from overlapping items and padding around them', async () => {
        const { fixture, masonry, rects } = await mount('height:50px; margin-top:30px;');
        const outer = masonry.getBoundingClientRect();
        const [first, , third, fourth] = rects();

        expect([first.left - outer.left, first.top - outer.top]).toEqual([20, 20]);
        expect(outer.right - third.right).toBeCloseTo(20, 0);
        expect(fourth.top - first.bottom).toBeCloseTo(10, 0);
        expect(outer.height).toBe(20 + 50 + 10 + 50 + 20);
        fixture.nativeElement.remove();
    });
});
