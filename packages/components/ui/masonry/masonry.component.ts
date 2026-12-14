import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    input,
    numberAttribute,
} from '@angular/core';
import { cn } from '../../lib/utils';
import { createResizeObserver } from '../../lib/observers';

/**
 * Column count per breakpoint. Keys are Tailwind's breakpoint names and are
 * resolved against the masonry container's own width, not the viewport, so a
 * masonry inside a narrow pane behaves like a masonry on a narrow screen.
 */
export interface MasonryColumns {
    base?: number;
    sm?: number;
    md?: number;
    lg?: number;
    xl?: number;
}

/** Either a fixed column count or a per-breakpoint map. */
export type MasonryColumnsInput = number | MasonryColumns;

/** Container widths, in px, at which each key of {@link MasonryColumns} takes over. */
const BREAKPOINTS: readonly (readonly [keyof MasonryColumns, number])[] = [
    ['xl', 1280],
    ['lg', 1024],
    ['md', 768],
    ['sm', 640],
    ['base', 0],
];

const DEFAULT_COLUMNS: MasonryColumns = { base: 1, sm: 2, lg: 3 };

/**
 * Column-balanced layout for items of uneven height, with the accessibility
 * guarantee CSS `columns` cannot give.
 *
 * ## Why not `column-count`
 *
 * CSS multi-column fills each column top-to-bottom before starting the next, so
 * the second item you read on screen is halfway down the first column while the
 * DOM — and therefore keyboard and screen-reader traversal — has it second. This
 * component instead keeps every item a direct child in **source order** and
 * positions it absolutely into the currently shortest column. Because placing an
 * item can only raise one column's height, the shortest column's height never
 * decreases: every item's top is therefore greater than or equal to the previous
 * item's top, so **DOM order is visual reading order**.
 *
 * Measurement is batched — all widths written, then all heights read, then all
 * offsets written — inside a single animation frame, driven by a
 * `ResizeObserver` on the container and every item (so an image arriving or an
 * item expanding re-balances by itself) plus a `MutationObserver` for items
 * being added or removed. Items are never re-created, so adding one does not
 * flash.
 *
 * ## What an item must be
 *
 * Each direct child needs a box of its own (not `display: contents`), and its
 * height must not depend on the masonry's: fixed and content heights are both
 * fine. A child sized as a share of the masonry (`h-full`) would grow with what
 * it sizes, so it is given `height: auto` instead. Margins on a direct child are
 * cleared, the space between items being {@link MasonryComponent.gap}. Padding on
 * the masonry itself insets the columns.
 */
@Component({
    selector: 'ui-masonry',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: '<ng-content />',
    host: {
        '[class]': 'classes()',
        '[attr.data-slot]': '"masonry"',
    },
})
export class MasonryComponent {
    /**
     * Column count — a fixed number, or a per-breakpoint map resolved against
     * the container's own width. Defaults to `{ base: 1, sm: 2, lg: 3 }`.
     */
    readonly columns = input<MasonryColumnsInput>(DEFAULT_COLUMNS);
    /** Gutter between columns and between stacked items, in pixels. */
    readonly gap = input(16, { transform: (value: unknown) => numberAttribute(value, 16) });
    /** Extra classes merged onto the host. */
    readonly class = input('');

    readonly classes = computed(() => cn('relative block w-full', this.class()));

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);

    private frame: number | null = null;
    private resizeObserver: ResizeObserver | null = null;
    private readonly watched = new Set<Node>();
    /** Set once the browser has rendered. Before that (and for good on a server) there is nothing to measure and no frame to ask for. */
    private rendered = false;

    /** How many elements the resize observer watches: the container and each item. */
    get observedElementCount(): number {
        return this.watched.size;
    }

    constructor() {
        effect(() => {
            this.columns();
            this.gap();
            // Read first so a change is tracked even while it is skipped: effects run on the server, which has no animation frames.
            if (this.rendered) this.scheduleLayout();
        });

        afterNextRender(() => this.startObserving());
    }

    private startObserving(): void {
        const el = this.host.nativeElement;
        this.rendered = true;

        this.resizeObserver = createResizeObserver(() => this.scheduleLayout());
        this.watch(el, 'content-box');
        for (const item of elementChildren(el)) this.watch(item, 'border-box');

        const mutationObserver = new MutationObserver((records) => {
            for (const record of records) {
                for (const node of Array.from(record.removedNodes)) this.unwatch(node);
                for (const node of Array.from(record.addedNodes)) this.watch(node, 'border-box');
            }
            this.scheduleLayout();
        });
        mutationObserver.observe(el, { childList: true });

        this.destroyRef.onDestroy(() => {
            this.resizeObserver?.disconnect();
            mutationObserver.disconnect();
            this.watched.clear();
            if (this.frame !== null) globalThis.cancelAnimationFrame(this.frame);
        });

        this.layout();
    }

    /**
     * Items are watched by border box because their height is read as
     * `offsetHeight`, which padding and borders are part of.
     */
    private watch(node: Node, box: ResizeObserverBoxOptions): void {
        if (!this.resizeObserver || !(node instanceof HTMLElement)) return;
        this.resizeObserver.observe(node, { box });
        this.watched.add(node);
    }

    private unwatch(node: Node): void {
        if (node instanceof Element && this.watched.delete(node)) this.resizeObserver?.unobserve(node);
    }

    /** Coalesces every trigger in a frame into a single layout pass. */
    private scheduleLayout(): void {
        if (this.frame !== null) return;
        this.frame = globalThis.requestAnimationFrame(() => {
            this.frame = null;
            this.layout();
        });
    }

    /**
     * Measures and positions every item. It runs by itself when the container or
     * an item changes size and when items come or go; public for a consumer who
     * needs the new positions at once rather than on the next frame.
     */
    layout(): void {
        const container = this.host.nativeElement;
        const items = elementChildren(container);
        if (items.length === 0) {
            container.style.height = '';
            return;
        }

        const followers = this.arrange(container, items);
        if (followers.length === 0) return;
        for (const item of followers) {
            item.style.height = 'auto';
            item.style.minHeight = '0';
        }
        this.arrange(container, items);
    }

    /**
     * One pass: sizes the columns, stacks the items and sets the masonry's height. Returns the items whose
     * height changed with that last write, which are sized from the masonry and would grow with it for ever.
     */
    private arrange(container: HTMLElement, items: HTMLElement[]): HTMLElement[] {
        const box = contentBoxOf(container);
        const gap = this.gap();
        const columnCount = this.resolveColumnCount(box.width);
        const columnWidth = columnWidthFor(box.width, columnCount, gap);

        for (const item of items) applyItemFrame(item, columnWidth);

        const heights = items.map((item) => item.offsetHeight);

        const columnBottoms = new Array<number>(columnCount).fill(0);
        items.forEach((item, index) => {
            const column = shortestColumn(columnBottoms);
            const top = columnBottoms[column];
            item.style.top = `${box.top + top}px`;
            item.style.insetInlineStart = `${box.start + column * (columnWidth + gap)}px`;
            // A hidden item, or one with nothing in it yet, takes no room and so no gap either.
            if (heights[index] > 0) columnBottoms[column] = top + heights[index] + gap;
        });

        const content = Math.max(0, Math.max(...columnBottoms) - gap);
        container.style.height = `${content + box.outerHeight}px`;

        return items.filter((item, index) => item.offsetHeight !== heights[index]);
    }

    private resolveColumnCount(width: number): number {
        const requested = this.columns();
        if (typeof requested === 'number') return Math.max(1, Math.floor(requested));

        for (const [key, minWidth] of BREAKPOINTS) {
            const value = requested[key];
            if (value !== undefined && width >= minWidth) return Math.max(1, Math.floor(value));
        }
        return 1;
    }
}

/**
 * The container's element children — text and comment nodes are not items.
 *
 * `Array.from` rather than a spread: `HTMLCollection` only gains
 * `[Symbol.iterator]` from the `dom.iterable` lib, and this file is copied
 * into consumer projects whose `tsconfig` may not include it.
 */
function elementChildren(container: HTMLElement): HTMLElement[] {
    return Array.from(container.children).filter(
        (child): child is HTMLElement => child instanceof HTMLElement
    );
}

/** Where the columns go inside the masonry's own padding, and what its `height` has to add to theirs. */
function contentBoxOf(container: HTMLElement): { width: number; top: number; start: number; outerHeight: number } {
    const style = getComputedStyle(container);
    const px = (value: string): number => Number.parseFloat(value) || 0;
    const top = px(style.paddingTop);
    const start = px(style.paddingInlineStart);
    const vertical = top + px(style.paddingBottom);
    const borders = px(style.borderTopWidth) + px(style.borderBottomWidth);
    return {
        width: Math.max(0, container.clientWidth - start - px(style.paddingInlineEnd)),
        top,
        start,
        outerHeight: style.boxSizing === 'border-box' ? vertical + borders : 0,
    };
}

/** Width of one column once the gutters between them are taken out. */
function columnWidthFor(containerWidth: number, columnCount: number, gap: number): number {
    return (containerWidth - gap * (columnCount - 1)) / columnCount;
}

/** Index of the column with the lowest bottom edge; ties go to the earliest column. */
function shortestColumn(bottoms: readonly number[]): number {
    let best = 0;
    for (let i = 1; i < bottoms.length; i++) {
        if (bottoms[i] < bottoms[best]) best = i;
    }
    return best;
}

/**
 * Takes an item out of flow at its column width. Written for every item before
 * any height is read, so the browser lays out once instead of once per item.
 */
function applyItemFrame(item: HTMLElement, columnWidth: number): void {
    item.style.position = 'absolute';
    // `offsetHeight` leaves a margin out while the margin still shifts the item over its neighbour.
    item.style.margin = '0';
    item.style.width = `${columnWidth}px`;
}
