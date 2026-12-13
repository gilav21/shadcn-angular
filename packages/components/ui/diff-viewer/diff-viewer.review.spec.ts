import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { DiffAuthor, DiffMessage, DiffThread } from '../../lib/diff-review';
import { computeTextDiff } from '../../lib/text-diff';
import { DiffViewerComponent } from './diff-viewer.component';
import { DIFF_VIEWER_LOCALES } from './diff-viewer.locales';
import { DiffAvatarTemplateDirective } from './sub/diff-viewer-avatar.directive';
import { DiffThreadTemplateDirective } from './sub/diff-viewer-thread.directive';
import { DiffViewerHeaderComponent } from './sub/diff-viewer-header.component';
import type {
    DiffAgentReplyRequest,
    DiffMessageCreateEvent,
    DiffMessageDeleteEvent,
    DiffMessageEditEvent,
    DiffSuggestionAcceptEvent,
    DiffSuggestionDeclineEvent,
    DiffThreadCreateEvent,
    DiffThreadResolveEvent,
    DiffViewerMarkdownRenderer,
    DiffViewerMode,
} from './diff-viewer.types';

/*
 * A real-shaped review of cart.service.ts (spec §2): a person-to-person conversation, an agent
 * thread with a suggestion and a back-and-forth, a resolved thread, and a thread whose code
 * changed (outdated).
 */
const CART_OLD = `import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class CartService {
  total(lines: CartLine[]): number {
    let sum = 0;
    for (const line of lines) {
      sum += line.quantity * line.unitPrice;
    }
    return sum;
  }

  async checkout(cartId) {
    return this.http.post('/api/checkout', { cartId });
  }
}
`;
const CART_NEW = `import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class CartService {
  total(lines: CartLine[]): number {
    let sum = 0;
    for (const line of lines) {
      sum += line.quantity * line.unitPrice * (1 - line.discount);
    }
    return sum;
  }

  /** Empties the cart without placing an order. */
  clear(cartId: string) {
    return this.http.delete(\`/api/carts/\${cartId}\`);
  }

  checkout(cartId: string) {
    return this.http.post('/api/checkout', { cartId });
  }
}
`;

/** A 1×1 PNG: a picture that loads. */
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
/** Not an image: a picture that fails to load. */
const BROKEN = 'data:image/png;base64,bm90IGFuIGltYWdl';

const DANA: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person', avatarUrl: PHOTO };
const GIL: DiffAuthor = { id: 'gil', name: 'Gil Avraham', kind: 'person' };
const BOT: DiffAuthor = { id: 'review-bot', name: 'Review bot', kind: 'agent', agent: { product: 'Claude Code', model: 'Opus 5.5' } };
const GEMINI: DiffAuthor = { id: 'gemini', name: 'Gemini review', kind: 'agent', agent: { product: 'Gemini Carbon' }, avatarUrl: PHOTO };
const GEMINI_LITE: DiffAuthor = { id: 'gemini-lite', name: 'Gemini', kind: 'agent', agent: { product: 'Gemini Carbon Lite' } };
const BROKEN_AGENT: DiffAuthor = { id: 'lint-bot', name: 'Lint bot', kind: 'agent', agent: { product: 'Lint' }, avatarUrl: BROKEN };
const BROKEN_PERSON: DiffAuthor = { id: 'noa', name: 'Noa Peretz', kind: 'person', avatarUrl: BROKEN };

const message = (id: string, author: DiffAuthor, body: string, extra: Partial<DiffMessage> = {}): DiffMessage => ({
    id,
    author,
    body,
    createdAt: '2026-12-13T08:00:00Z',
    ...extra,
});

const DISCOUNT_LINE = '      sum += line.quantity * line.unitPrice * (1 - line.discount);';
const SELECTED = '* (1 - line.discount)';
const SELECTED_AT = DISCOUNT_LINE.indexOf(SELECTED);

/** An agent's error on a selection, with a suggestion, answered back and forth. */
const DISCOUNT: DiffThread = {
    id: 'discount',
    anchor: { side: 'new', startLine: 8, endLine: 8, startColumn: SELECTED_AT, endColumn: SELECTED_AT + SELECTED.length, text: DISCOUNT_LINE },
    severity: 'error',
    state: 'open',
    messages: [
        message('d1', BOT, 'A discount above 1 makes the line **negative**. Clamp it.', {
            suggestion: { text: '* (1 - Math.min(line.discount, 1))', state: 'open' },
        }),
        message('d2', DANA, 'Discounts are validated at checkout, can this really happen?', { replyTo: 'd1' }),
        message('d3', BOT, 'Yes: applyCoupon() stacks coupons without a cap.', { replyTo: 'd2' }),
        message('d4', GIL, 'Good catch, applying it.'),
    ],
};

/** Resolved: an agent's info note on the new method, answered by a person. */
const CLEAR: DiffThread = {
    id: 'clear',
    anchor: { side: 'new', startLine: 14, endLine: 14, text: '  clear(cartId: string) {' },
    severity: 'info',
    state: 'resolved',
    messages: [message('c1', GEMINI, 'Missing return type on clear().'), message('c2', GIL, 'Added.')],
};

/** Outdated and open: written on a line that has since changed. */
const CHECKOUT: DiffThread = {
    id: 'checkout',
    anchor: { side: 'new', startLine: 18, endLine: 18, text: '  async checkout(cartId) {' },
    severity: 'warning',
    state: 'open',
    outdated: true,
    messages: [message('k1', DANA, 'Should checkout retry when the payment call times out?')],
};

/** People only, on the removed side of the modified line. */
const PEOPLE: DiffThread = {
    id: 'people',
    anchor: { side: 'old', startLine: 8, endLine: 8, text: '      sum += line.quantity * line.unitPrice;' },
    state: 'open',
    messages: [message('p1', GIL, 'Why did this never round?'), message('p2', DANA, 'It rounds in the template.', { replyTo: 'p1' })],
};

const REVIEW = [DISCOUNT, CLEAR, CHECKOUT, PEOPLE];

function create(inputs: Record<string, unknown>): ComponentFixture<DiffViewerComponent> {
    const fixture = TestBed.createComponent(DiffViewerComponent);
    fixture.componentRef.setInput('autoUnifiedBelow', 0);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture;
}

/** A 1,200-line diff, virtualized, with one thread near the top the reader may write in, and a way to scroll it. */
async function virtualReview(): Promise<{
    fixture: ComponentFixture<DiffViewerComponent>;
    root: HTMLElement;
    scroll: (to: 'start' | 'end') => Promise<void>;
}> {
    const long = Array.from({ length: 1200 }, (...[, i]) => `export const setting${i} = ${i};`);
    const changed = long.map((line, i) => (i === 2 ? 'export const setting2 = 20;' : line));
    const virtualThread: DiffThread = { ...PEOPLE, id: 'virtual', anchor: { side: 'new', startLine: 3, endLine: 3, text: changed[2] } };
    const fixture = create({
        oldText: long.join('\n'),
        newText: changed.join('\n'),
        collapseUnchanged: false,
        threads: [virtualThread],
        commentable: true,
        currentUser: GIL,
    });
    await settled(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const port = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]');
    const scroll = async (to: 'start' | 'end'): Promise<void> => {
        port?.scrollTo({ top: to === 'start' ? 0 : port.scrollHeight });
        port?.dispatchEvent(new Event('scroll'));
        for (let frame = 0; frame < 3; frame++) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
            await settled(fixture);
        }
    };
    return { fixture, root, scroll };
}

async function settled(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

const threadEl = (root: HTMLElement, id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-slot="diff-viewer-thread"][data-thread="${id}"]`);

/** The rendered lines in order: a code line as the text of its anchored side, a thread as `#id`. */
function sequence(root: HTMLElement): string[] {
    const items = root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-row"], [data-slot="diff-viewer-thread"]');
    return Array.from(items, (item) => {
        if (item.dataset['slot'] === 'diff-viewer-thread') return `#${item.dataset['thread']}`;
        const lines = Array.from(item.querySelectorAll('[data-slot="diff-viewer-line"]'), (line) => line.textContent?.trim());
        return lines.join(' | ');
    });
}

/** What an avatar shows when its picture does not: initials, or the bot. */
function fallbackShown(avatar: HTMLElement): string {
    const initials = avatar.querySelector('[data-slot="diff-viewer-initials"]')?.textContent;
    if (initials) return initials;
    return avatar.querySelector('[data-slot="diff-viewer-agent-icon"]') ? 'bot' : '';
}

/** The entry right before thread `id` in {@link sequence}. */
function lineBefore(root: HTMLElement, id: string): string | undefined {
    const order = sequence(root);
    return order[order.indexOf(`#${id}`) - 1];
}

describe('DiffViewerComponent review threads', () => {
    afterEach(() => vi.restoreAllMocks());

    /** T-5 */
    it('renders each thread under the line its anchor ends on, on its side, in split, unified and virtualized bodies', () => {
        const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: REVIEW, mode: 'split' });
        const root = fixture.nativeElement as HTMLElement;
        const modifiedRow = `${'sum += line.quantity * line.unitPrice;'} | ${'sum += line.quantity * line.unitPrice * (1 - line.discount);'}`;
        // Split: a row holds both sides, so both threads on the modified row follow it, in input order.
        expect(lineBefore(root, 'discount')).toBe(modifiedRow);
        expect(lineBefore(root, 'people')).toBe('#discount');
        expect(lineBefore(root, 'clear')?.endsWith('clear(cartId: string) {')).toBe(true);
        // An outdated thread stays where it was written: after new line 18.
        expect(lineBefore(root, 'checkout')?.endsWith('checkout(cartId: string) {')).toBe(true);

        fixture.componentRef.setInput('mode', 'unified' satisfies DiffViewerMode);
        fixture.detectChanges();
        // Unified lists − before +: the old-side thread follows the removed line, the new-side one the added line.
        expect(lineBefore(root, 'people')).toBe('sum += line.quantity * line.unitPrice;');
        expect(lineBefore(root, 'discount')).toBe('sum += line.quantity * line.unitPrice * (1 - line.discount);');

        // A new file has no old side: a thread on it still shows, after the file's last line.
        fixture.componentRef.setInput('oldText', '');
        fixture.componentRef.setInput('newText', 'export const a = 1;\nexport const b = 2;');
        fixture.componentRef.setInput('threads', [{ ...PEOPLE, id: 'orphan' }]);
        fixture.detectChanges();
        expect(lineBefore(root, 'orphan')).toBe('export const b = 2;');

        // Virtualized: above 1,000 lines a thread is one more virtual row.
        const long = Array.from({ length: 1200 }, (...[, i]) => `export const setting${i} = ${i};`);
        const changed = long.map((line, i) => (i === 2 ? 'export const setting2 = 20;' : line));
        const virtualThread: DiffThread = { ...PEOPLE, id: 'virtual', anchor: { side: 'new', startLine: 3, endLine: 3, text: changed[2] } };
        fixture.componentRef.setInput('oldText', long.join('\n'));
        fixture.componentRef.setInput('newText', changed.join('\n'));
        fixture.componentRef.setInput('collapseUnchanged', false);
        fixture.componentRef.setInput('threads', [virtualThread]);
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="diff-viewer-body"]')?.hasAttribute('data-virtual')).toBe(true);
        expect(lineBefore(root, 'virtual')).toBe('export const setting2 = 20;');
        // Threads do not count: 1,000 code lines stay one plain body however many threads come.
        fixture.componentRef.setInput('oldText', long.slice(0, 999).join('\n'));
        fixture.componentRef.setInput('newText', changed.slice(0, 999).join('\n'));
        fixture.componentRef.setInput('threads', [virtualThread, { ...virtualThread, id: 'second' }, { ...virtualThread, id: 'third' }]);
        fixture.detectChanges();
        expect(root.querySelectorAll('[data-slot="diff-viewer-thread"]')).toHaveLength(3);
        expect(root.querySelector('[data-slot="diff-viewer-body"]')?.hasAttribute('data-virtual')).toBe(false);
    });

    it('keeps a line a thread points at visible when unchanged runs fold', () => {
        const long = Array.from({ length: 60 }, (...[, i]) => `  "key${i}": ${i},`);
        const changed = long.map((line, i) => (i === 0 ? '  "key0": 100,' : line));
        const onUnchanged: DiffThread = { ...PEOPLE, id: 'deep', anchor: { side: 'new', startLine: 30, endLine: 30, text: long[29] } };
        const fixture = create({ oldText: long.join('\n'), newText: changed.join('\n'), threads: [onUnchanged] });
        const root = fixture.nativeElement as HTMLElement;
        expect(lineBefore(root, 'deep')).toBe(`${long[29].trim()} | ${long[29].trim()}`);
        // Context stays around it, and the rest still folds.
        expect(sequence(root)).toContain(`${long[26].trim()} | ${long[26].trim()}`);
        expect(root.querySelectorAll('[data-slot="diff-viewer-collapsed"]')).toHaveLength(2);

        // What the reader expanded stays expanded when threads come in: on a changed line, and on
        // an unchanged one inside what was opened, which splits the run.
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-expand"] button, button[data-slot="diff-viewer-expand"]')?.click();
        fixture.detectChanges();
        const expanded = sequence(root).filter((entry) => !entry.startsWith('#'));
        const onChange: DiffThread = { ...PEOPLE, id: 'top', anchor: { side: 'new', startLine: 1, endLine: 1, text: changed[0] } };
        fixture.componentRef.setInput('threads', [onUnchanged, onChange]);
        fixture.detectChanges();
        expect(sequence(root).filter((entry) => !entry.startsWith('#'))).toEqual(expanded);
        const inOpened: DiffThread = { ...PEOPLE, id: 'opened', anchor: { side: 'new', startLine: 12, endLine: 12, text: long[11] } };
        fixture.componentRef.setInput('threads', [onUnchanged, onChange, inOpened]);
        fixture.detectChanges();
        expect(sequence(root).filter((entry) => !entry.startsWith('#'))).toEqual(expanded);
        expect(expanded.length).toBeGreaterThan(14);
    });

    it('dates messages relative to now, and keeps the dates current while the page stays open', () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: Date.parse('2026-12-13T08:01:10Z') });
        try {
            const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: [PEOPLE] });
            const root = fixture.nativeElement as HTMLElement;
            const time = (): string | undefined => threadEl(root, 'people')?.querySelector('[data-slot="diff-viewer-time"]')?.textContent?.trim();
            expect(time()).toBe('1 minute ago');
            vi.advanceTimersByTime(3 * 60_000);
            fixture.detectChanges();
            expect(time()).toBe('4 minutes ago');
        } finally {
            vi.useRealTimers();
        }
    });

    it('sizes an inline thread to what the body shows: its client width, less a scrollbar or border', async () => {
        // Headless Chromium hides scrollbars; a border narrows the client area the same way a classic scrollbar does.
        const scrollbars = document.createElement('style');
        scrollbars.textContent = '[data-slot="diff-viewer-body"] { border-inline: 10px solid; }';
        document.head.append(scrollbars);
        onTestFinished(() => scrollbars.remove());
        const wide = `\n// ${'a long trailing comment '.repeat(30)}`;
        const fixture = create({ oldText: CART_OLD + wide, newText: CART_NEW + wide, threads: [DISCOUNT], mode: 'unified' });
        await settled(fixture);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await settled(fixture);
        const root = fixture.nativeElement as HTMLElement;
        const body = root.querySelector<HTMLElement>('[data-slot="diff-viewer-body"]');
        expect((body?.offsetWidth ?? 0) - (body?.clientWidth ?? 0)).toBe(20);
        expect(body?.scrollWidth).toBeGreaterThan(body?.clientWidth ?? 0);
        expect(root.querySelector('.diff-thread-line')?.getBoundingClientRect().width).toBe(body?.clientWidth);
    });

    /** T-8 */
    it('says who wrote each message: a person, or an agent with its product and model', () => {
        const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: [DISCOUNT, CLEAR] });
        const root = fixture.nativeElement as HTMLElement;
        const authors = Array.from(threadEl(root, 'discount')?.querySelectorAll('[data-slot="diff-viewer-message"]') ?? [], (msg) => [
            msg.querySelector('[data-slot="diff-viewer-author"]')?.textContent?.trim(),
            msg.querySelector('[data-slot="diff-viewer-author-kind"]')?.textContent?.trim(),
        ]);
        expect(authors).toEqual([
            ['Review bot', 'Agent · Claude Code · Opus 5.5'],
            ['Dana Levi', 'Person'],
            ['Review bot', 'Agent · Claude Code · Opus 5.5'],
            ['Gil Avraham', 'Person'],
        ]);
        threadEl(root, 'clear')?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-thread-toggle"] button')?.click();
        fixture.detectChanges();
        expect(threadEl(root, 'clear')?.querySelector('[data-slot="diff-viewer-author-kind"]')?.textContent?.trim()).toBe('Agent · Gemini Carbon');
        // The region names who opened the thread and where it points.
        expect(threadEl(root, 'discount')?.querySelector('section')?.getAttribute('aria-label')).toBe(
            'Thread by Review bot (Agent): Error, new line 8, Open',
        );
        // No messages yet: no author to name.
        fixture.componentRef.setInput('threads', [{ ...PEOPLE, messages: [] }]);
        fixture.detectChanges();
        expect(threadEl(root, 'people')?.querySelector('section')?.getAttribute('aria-label')).toBe('Thread: old line 8, Open');
    });

    /** T-8: the four D14 avatar classes, a picture that fails, and the app's own template. */
    it('draws a person round with picture or initials, and an agent square with the bot or its picture plus a badge', async () => {
        const avatars: DiffThread = {
            ...PEOPLE,
            id: 'avatars',
            messages: [
                message('a1', DANA, 'person with a picture'),
                message('a2', GIL, 'person without one'),
                message('a3', BOT, 'agent without one'),
                message('a4', GEMINI, 'agent with a picture'),
                message('a5', BROKEN_PERSON, 'person whose picture fails'),
                message('a6', BROKEN_AGENT, 'agent whose picture fails'),
            ],
        };
        const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: [avatars] });
        const root = fixture.nativeElement as HTMLElement;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root.querySelectorAll('img[data-slot="avatar-image"][style*="block"]')).toHaveLength(2);
        });
        await settled(fixture);
        const drawn = Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-avatar"]'), (avatar) => {
            const disc = avatar.querySelector<HTMLElement>('[data-slot="avatar"]');
            const img = avatar.querySelector<HTMLImageElement>('img');
            return {
                // A circle's radius is half its 24 px side or more; a rounded square's is a few pixels.
                square: disc ? Number.parseFloat(getComputedStyle(disc).borderRadius) < 12 : false,
                shows: img && getComputedStyle(img).display !== 'none' ? 'picture' : fallbackShown(avatar),
                badge: avatar.querySelector('[data-slot="diff-viewer-agent-badge"]') !== null,
            };
        });
        expect(drawn).toEqual([
            { square: false, shows: 'picture', badge: false },
            { square: false, shows: 'GA', badge: false },
            { square: true, shows: 'bot', badge: false },
            { square: true, shows: 'picture', badge: true },
            { square: false, shows: 'NP', badge: false },
            { square: true, shows: 'bot', badge: false },
        ]);
    });

    it('draws every avatar with a projected uiDiffAvatar template instead', () => {
        @Component({
            imports: [DiffViewerComponent, DiffAvatarTemplateDirective],
            template: `
                <ui-diff-viewer [oldText]="old" [newText]="next" [threads]="threads" [autoUnifiedBelow]="0">
                    <ng-template uiDiffAvatar let-author><b class="mine">{{ author.kind }}:{{ author.id }}</b></ng-template>
                </ui-diff-viewer>
            `,
        })
        class Host {
            readonly old = CART_OLD;
            readonly next = CART_NEW;
            readonly threads = [DISCOUNT];
        }
        const fixture = TestBed.createComponent(Host);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('[data-slot="diff-viewer-avatar"]')).toBeNull();
        expect(Array.from(root.querySelectorAll('.mine'), (el) => el.textContent)).toEqual([
            'agent:review-bot',
            'person:dana',
            'agent:review-bot',
            'person:gil',
        ]);
    });

    /** T-8: severity colours, as rendered, and the header's open-thread counts. */
    it('colours a thread and its line by severity, greys a resolved thread, and counts open threads by severity', () => {
        const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: REVIEW, mode: 'unified' });
        const root = fixture.nativeElement as HTMLElement;
        const host = root.querySelector<HTMLElement>('[data-slot="diff-viewer"]');
        const colourOf = (value: string): string => {
            const probe = document.createElement('span');
            probe.style.color = value;
            host?.append(probe);
            const colour = getComputedStyle(probe).color;
            probe.remove();
            return colour;
        };
        const edge = (id: string): string => getComputedStyle(threadEl(root, id)?.querySelector('section') as Element).borderInlineStartColor;
        expect(edge('discount')).toBe(colourOf('var(--_sev-error)'));
        expect(edge('checkout')).toBe(colourOf('var(--_sev-warning)'));
        expect(edge('people')).toBe(colourOf('var(--_sev-none)'));
        expect(edge('clear')).toBe(colourOf('var(--_sev-resolved)'));
        expect(new Set([edge('discount'), edge('checkout'), edge('people'), edge('clear')]).size).toBe(4);

        const cell = (text: string): HTMLElement | undefined =>
            Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-line"]'))
                .find((line) => line.textContent?.trim() === text)
                ?.closest<HTMLElement>('[data-slot="diff-viewer-cell"]') ?? undefined;
        expect(getComputedStyle(cell('sum += line.quantity * line.unitPrice * (1 - line.discount);') as Element).boxShadow).toContain(
            colourOf('var(--_sev-error)'),
        );
        // An outdated thread points at nothing: its line is not marked.
        expect(getComputedStyle(cell('checkout(cartId: string) {') as Element).boxShadow).toBe('none');

        const counts = root.querySelector<HTMLElement>('[data-slot="diff-viewer-thread-counts"]');
        expect(counts?.querySelector('.sr-only')?.textContent).toBe('Open threads: Error 1, Warning 1, Other 1');
        expect(counts?.querySelector('[data-slot="diff-viewer-open-threads"]')?.textContent?.trim()).toBe('3 open');

        // Every thread resolved: the count still says so to a screen reader.
        fixture.componentRef.setInput('threads', [CLEAR]);
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="diff-viewer-thread-counts"] .sr-only')?.textContent).toBe('0 open');
    });

    it('folds a resolved thread to its header until Show, and shows an outdated thread with the code it was written on', () => {
        const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: [CLEAR, CHECKOUT] });
        const root = fixture.nativeElement as HTMLElement;
        const clear = threadEl(root, 'clear');
        expect(clear?.querySelectorAll('[data-slot="diff-viewer-message"]')).toHaveLength(0);
        expect(clear?.querySelector('[data-slot="diff-viewer-thread-count"]')?.textContent).toBe('2 messages');
        const toggle = clear?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-thread-toggle"] button');
        expect(toggle?.getAttribute('aria-expanded')).toBe('false');
        toggle?.click();
        fixture.detectChanges();
        expect(clear?.querySelectorAll('[data-slot="diff-viewer-message"]')).toHaveLength(2);
        expect(toggle?.getAttribute('aria-expanded')).toBe('true');

        const checkout = threadEl(root, 'checkout');
        expect(checkout?.querySelector('[data-slot="diff-viewer-outdated"]')?.textContent?.trim()).toBe('Outdated');
        expect(checkout?.querySelector('[data-slot="diff-viewer-written-on"] pre')?.textContent).toBe('  async checkout(cartId) {');
        expect(checkout?.querySelectorAll('[data-slot="diff-viewer-message"]')).toHaveLength(1);
    });

    /** D9 */
    it('renders bodies as markdown through the lazily loaded renderer, and as plain text without one', async () => {
        const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: [DISCOUNT] });
        const root = fixture.nativeElement as HTMLElement;
        const firstBody = (): HTMLElement | null => root.querySelector<HTMLElement>('[data-slot="diff-viewer-message-body"]');
        expect(firstBody()?.textContent).toBe('A discount above 1 makes the line **negative**. Clamp it.');
        const loader = vi.fn(() => import('../rich-text-view').then((m) => m.RichTextViewComponent));
        fixture.componentRef.setInput('markdownRenderer', loader);
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(firstBody()?.querySelector('strong')?.textContent).toBe('negative');
        });
        // A new set of threads reuses the loaded renderer.
        fixture.componentRef.setInput('threads', [DISCOUNT, PEOPLE]);
        await settled(fixture);
        expect(loader).toHaveBeenCalledTimes(1);

        // A loader that fails leaves plain text, and is not tried again on every threads update
        // (a streamed reply sends many).
        const failing = vi.fn(() => Promise.reject(new Error('chunk 404')));
        fixture.componentRef.setInput('markdownRenderer', failing);
        await settled(fixture);
        fixture.componentRef.setInput('threads', [DISCOUNT]);
        await settled(fixture);
        fixture.componentRef.setInput('threads', [DISCOUNT, PEOPLE]);
        await settled(fixture);
        expect(failing).toHaveBeenCalledTimes(1);
        expect(firstBody()?.textContent).toBe('A discount above 1 makes the line **negative**. Clamp it.');
    });
});


/** An app that owns the review (D2): it records every event and passes threads back when it chooses. */
@Component({
    imports: [DiffViewerComponent],
    template: `
        <ui-diff-viewer
            [oldText]="old" [newText]="next()" [threads]="threads()" [commentable]="commentable()" [currentUser]="user()"
            [agents]="agents()" [mode]="mode()" [markdownRenderer]="renderer()" [autoUnifiedBelow]="0"
            (threadCreate)="events.push(['threadCreate', $event])"
            (messageCreate)="events.push(['messageCreate', $event])"
            (messageEdit)="events.push(['messageEdit', $event])"
            (messageDelete)="events.push(['messageDelete', $event])"
            (threadResolve)="events.push(['threadResolve', $event])"
            (suggestionAccept)="events.push(['suggestionAccept', $event])"
            (suggestionDecline)="events.push(['suggestionDecline', $event])"
            (agentReplyRequest)="events.push(['agentReplyRequest', $event])"
        />
    `,
})
class ReviewApp {
    readonly old = CART_OLD;
    readonly next = signal(CART_NEW);
    readonly threads = signal<readonly DiffThread[]>(REVIEW);
    readonly commentable = signal(true);
    readonly user = signal<DiffAuthor | undefined>(GIL);
    readonly mode = signal<DiffViewerMode>('unified');
    readonly agents = signal<readonly DiffAuthor[]>([BOT, GEMINI]);
    readonly renderer = signal<DiffViewerMarkdownRenderer | null>(null);
    readonly events: [string, unknown][] = [];
}

type ReviewEvent =
    | DiffThreadCreateEvent
    | DiffMessageCreateEvent
    | DiffMessageEditEvent
    | DiffMessageDeleteEvent
    | DiffThreadResolveEvent
    | DiffSuggestionAcceptEvent
    | DiffSuggestionDeclineEvent
    | DiffAgentReplyRequest;

function app(): { fixture: ComponentFixture<ReviewApp>; root: HTMLElement; events: () => [string, ReviewEvent][] } {
    const fixture = TestBed.createComponent(ReviewApp);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement, events: () => fixture.componentInstance.events as [string, ReviewEvent][] };
}

/** Click the button in slot `slot` inside `scope`. */
function press(fixture: ComponentFixture<unknown>, scope: Element | null | undefined, slot: string): void {
    const button = scope?.querySelector<HTMLButtonElement>(`[data-slot="${slot}"] button, button[data-slot="${slot}"]`);
    if (!button) throw new Error(`no button ${slot}`);
    button.click();
    fixture.detectChanges();
}

/** Type into the open composer in `scope` and post it with Ctrl+Enter. */
function write(fixture: ComponentFixture<unknown>, scope: Element | null | undefined, text: string): void {
    const field = scope?.querySelector<HTMLTextAreaElement>('[data-slot="diff-viewer-composer"] textarea');
    if (!field) throw new Error('no composer');
    field.value = text;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    fixture.detectChanges();
}

const messagesOf = (thread: HTMLElement | null): string[] =>
    Array.from(thread?.querySelectorAll('[data-slot="diff-viewer-message-body"]') ?? [], (body) => body.textContent?.trim() ?? '');

describe('DiffViewerComponent review actions (controlled)', () => {
    /** T-6 */
    it('posts a reply to the thread or to one message, and shows it only once the app passes it back', () => {
        const { fixture, root, events } = app();
        const thread = threadEl(root, 'people');
        press(fixture, thread, 'diff-viewer-reply');
        write(fixture, thread, '  It does now: see the pipe.  ');
        // A message to one person: Dana's answer.
        const dana = thread?.querySelectorAll('[data-slot="diff-viewer-message"]')[1];
        press(fixture, dana, 'diff-viewer-reply-to-message');
        expect(thread?.querySelector('[data-slot="diff-viewer-reply-target"]')?.textContent).toContain('Replying to Dana Levi');
        write(fixture, thread, 'Which pipe?');

        expect(events().map(([name, event]) => [name, (event as DiffMessageCreateEvent).thread.id, (event as DiffMessageCreateEvent).message])).toEqual([
            ['messageCreate', 'people', { author: GIL, body: 'It does now: see the pipe.', createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) }],
            ['messageCreate', 'people', { author: GIL, body: 'Which pipe?', createdAt: expect.any(String), replyTo: 'p2' }],
        ]);
        // Controlled: the thread still shows what the app gave it.
        expect(messagesOf(thread)).toEqual(['Why did this never round?', 'It rounds in the template.']);
        const posted = (events()[1][1] as DiffMessageCreateEvent).message;
        fixture.componentInstance.threads.set([{ ...PEOPLE, messages: [...PEOPLE.messages, { ...posted, id: 'p3' }] }]);
        fixture.detectChanges();
        expect(messagesOf(threadEl(root, 'people'))).toEqual(['Why did this never round?', 'It rounds in the template.', 'Which pipe?']);
    });

    /** T-6 */
    it('resolves and reopens through the app, never by itself, and keeps focus in the thread when it folds', async () => {
        const { fixture, root, events } = app();
        threadEl(root, 'people')?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-resolve"] button')?.focus();
        press(fixture, threadEl(root, 'people'), 'diff-viewer-resolve');
        expect(threadEl(root, 'people')?.dataset['state']).toBe('open');
        // The app resolves it: Resolve is gone, and focus moves to the folded thread's Show button.
        fixture.componentInstance.threads.set(REVIEW.map((thread) => (thread.id === 'people' ? { ...thread, state: 'resolved' as const } : thread)));
        await settled(fixture);
        expect(document.activeElement).toBe(threadEl(root, 'people')?.querySelector('[data-slot="diff-viewer-thread-toggle"] button'));
        // The reader clicks away onto page text: later updates leave focus where the reader put it.
        (document.activeElement as HTMLElement).blur();
        await settled(fixture);
        // ...even an update that removes the control the reader left (reopened, the Show button goes).
        fixture.componentInstance.threads.set(REVIEW);
        await settled(fixture);
        expect(document.activeElement).toBe(document.body);
        press(fixture, threadEl(root, 'clear'), 'diff-viewer-thread-toggle');
        press(fixture, threadEl(root, 'clear'), 'diff-viewer-reopen');
        expect(events().map(([name, event]) => [name, (event as DiffThreadResolveEvent).thread.id, (event as DiffThreadResolveEvent).state])).toEqual([
            ['threadResolve', 'people', 'resolved'],
            ['threadResolve', 'clear', 'open'],
        ]);
    });

    /** T-6 */
    it('edits and deletes only the reader\'s own messages', async () => {
        const { fixture, root, events } = app();
        // Bodies from an API often end in a newline.
        const withNewline = DISCOUNT.messages.map((m) => (m.id === 'd4' ? { ...m, body: 'Good catch, applying it.\n' } : m));
        fixture.componentInstance.threads.set([{ ...DISCOUNT, messages: withNewline }]);
        fixture.detectChanges();
        const thread = threadEl(root, 'discount');
        const editable = Array.from(thread?.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-message"]') ?? [])
            .filter((msg) => msg.querySelector('[data-slot="diff-viewer-edit"]'))
            .map((msg) => msg.dataset['message']);
        expect(editable).toEqual(['d4']);
        const own = thread?.querySelector('[data-message="d4"]');
        press(fixture, own, 'diff-viewer-edit');
        await settled(fixture);
        expect(own?.querySelector('textarea')?.value).toBe('Good catch, applying it.\n');
        // Saved untouched: no edit.
        own?.querySelector('textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
        fixture.detectChanges();
        press(fixture, own, 'diff-viewer-edit');
        await settled(fixture);
        write(fixture, own, 'Good catch, applied in 3f2c.');
        await settled(fixture);
        // The editor closes: focus goes back to the message's Edit button.
        expect(document.activeElement).toBe(own?.querySelector('[data-slot="diff-viewer-edit"] button'));
        press(fixture, own, 'diff-viewer-delete');
        expect(events().map(([name, event]) => [name, (event as DiffMessageEditEvent).message.id, (event as DiffMessageEditEvent).body])).toEqual([
            ['messageEdit', 'd4', 'Good catch, applied in 3f2c.'],
            ['messageDelete', 'd4', undefined],
        ]);
        expect(messagesOf(thread).at(-1)).toBe('Good catch, applying it.');
    });

    it('keeps an open reply and its text when a virtualized thread scrolls away and back, without taking focus', async () => {
        const { fixture, root, scroll } = await virtualReview();
        press(fixture, threadEl(root, 'virtual'), 'diff-viewer-reply');
        const field = threadEl(root, 'virtual')?.querySelector('textarea');
        if (!field) throw new Error('no composer');
        field.value = 'Half a thought';
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await scroll('end');
        expect(threadEl(root, 'virtual')).toBeNull();
        (document.activeElement as HTMLElement | null)?.blur();
        await scroll('start');
        expect(threadEl(root, 'virtual')?.querySelector('textarea')?.value).toBe('Half a thought');
        expect(document.activeElement).toBe(document.body);
    });

    it('pulls nothing back when a thread the virtual body recycled while it held focus is hidden later', async () => {
        const { fixture, root, scroll } = await virtualReview();
        threadEl(root, 'virtual')?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-resolve"] button')?.focus();
        await scroll('end');
        fixture.componentRef.setInput('threadFilter', 'resolved');
        await scroll('end');
        expect(document.activeElement).toBe(document.body);
    });

    it('offers no writing without commentable or without a reader', () => {
        const { fixture, root } = app();
        const writable = (): number =>
            root.querySelectorAll('[data-slot="diff-viewer-reply"], [data-slot="diff-viewer-resolve"], [data-slot="diff-viewer-edit"], [data-slot="diff-viewer-add-comment"]').length;
        expect(writable()).toBeGreaterThan(0);
        fixture.componentInstance.commentable.set(false);
        fixture.detectChanges();
        expect(writable()).toBe(0);
        const viewer = fixture.debugElement.query((node) => node.componentInstance instanceof DiffViewerComponent).componentInstance as DiffViewerComponent;
        viewer.startThread({ side: 'new', startLine: 6, endLine: 6 });
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="diff-viewer-new-thread"]')).toBeNull();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        fixture.componentInstance.commentable.set(true);
        fixture.componentInstance.user.set(undefined);
        fixture.detectChanges();
        expect(writable()).toBe(0);
        // Once: an app loading its user asynchronously is not told again on every change.
        fixture.componentInstance.commentable.set(false);
        fixture.detectChanges();
        fixture.componentInstance.commentable.set(true);
        fixture.detectChanges();
        expect(console.error).toHaveBeenCalledOnce();
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining('`commentable` needs the author'));
    });
});

describe('DiffViewerComponent custom threads (uiDiffThread)', () => {
    /** An app that renders every thread its own way, through the context's actions only. */
    @Component({
        imports: [DiffViewerComponent, DiffThreadTemplateDirective],
        template: `
            <ui-diff-viewer
                [oldText]="old" [newText]="next" [threads]="threads()" [commentable]="true" [currentUser]="user" [agents]="agents"
                mode="unified" [autoUnifiedBelow]="0"
                (messageCreate)="events.push(['messageCreate', $event])"
                (messageEdit)="events.push(['messageEdit', $event])"
                (messageDelete)="events.push(['messageDelete', $event])"
                (threadResolve)="events.push(['threadResolve', $event])"
                (suggestionAccept)="events.push(['suggestionAccept', $event])"
                (suggestionDecline)="events.push(['suggestionDecline', $event])"
                (agentReplyRequest)="events.push(['agentReplyRequest', $event])"
            >
                <ng-template uiDiffThread let-thread let-agents="agents" let-reply="reply" let-resolve="resolve" let-reopen="reopen"
                    let-edit="edit" let-remove="remove" let-accept="accept" let-suggestion="suggestion" let-acceptBlock="acceptBlock">
                    <article class="card">
                        <h4>{{ thread.messages[0].author.name }} · {{ agents.length }} agent(s)</h4>
                        @for (m of thread.messages; track m.id) { <p class="msg">{{ m.body }}</p> }
                        <button class="reply" (click)="reply('  On it @Gemini review  ', { replyTo: thread.messages[0].id, mentions: ['gemini'] })">reply</button>
                        <button class="blank" (click)="reply('   ')">blank</button>
                        <button class="resolve" (click)="thread.state === 'open' ? resolve() : reopen()">toggle</button>
                        <button class="edit-other" (click)="edit(thread.messages[0], 'hijacked')">edit other</button>
                        <button class="edit-own" (click)="edit(thread.messages[3], 'Applied in 3f2c.')">edit own</button>
                        <button class="remove-other" (click)="remove(thread.messages[0])">remove other</button>
                        @if (suggestion && acceptBlock === null) {
                            <button class="accept" (click)="accept()">accept</button>
                        }
                    </article>
                </ng-template>
            </ui-diff-viewer>
        `,
    })
    class CustomApp {
        readonly old = CART_OLD;
        readonly next = CART_NEW;
        readonly threads = signal<readonly DiffThread[]>([DISCOUNT, PEOPLE]);
        readonly user = GIL;
        readonly agents = [BOT, GEMINI];
        readonly events: [string, unknown][] = [];
    }

    /** UC-17 */
    it('renders each thread with the app\'s template in place of the default, with the same actions and guards', async () => {
        const fixture = TestBed.createComponent(CustomApp);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const click = (thread: string, selector: string): void => {
            threadEl(root, thread)?.querySelector<HTMLButtonElement>(selector)?.click();
            fixture.detectChanges();
        };
        const discount = threadEl(root, 'discount');
        // The default conversation is gone; the frame (region, severity mark) stays the viewer's.
        expect(discount?.querySelector('[data-slot="diff-viewer-message"], [data-slot="diff-viewer-reply"]')).toBeNull();
        expect(discount?.querySelector('h4')?.textContent).toBe('Review bot · 1 agent(s)');
        expect(Array.from(discount?.querySelectorAll('.msg') ?? [], (p) => p.textContent)).toEqual(DISCOUNT.messages.map((m) => m.body));
        expect(discount?.dataset['mark']).toBe('error');
        expect(discount?.querySelector('[data-slot="diff-viewer-thread-frame"]')?.getAttribute('aria-label')).toContain('Review bot');

        click('discount', '.reply');
        click('discount', '.blank');
        click('people', '.resolve');
        click('discount', '.edit-other');
        click('discount', '.edit-own');
        click('discount', '.remove-other');
        click('discount', '.accept');
        const events = fixture.componentInstance.events.map(([name, event]) => {
            const e = event as { thread?: DiffThread; agent?: DiffAuthor; state?: string; body?: string };
            return [name, e.thread?.id, e.agent?.id ?? e.state ?? e.body];
        });
        expect(events).toEqual([
            ['messageCreate', 'discount', undefined],
            // The thread's agent and the agent the reply mentions are both asked.
            ['agentReplyRequest', 'discount', 'review-bot'],
            ['agentReplyRequest', 'discount', 'gemini'],
            ['threadResolve', 'people', 'resolved'],
            ['messageEdit', 'discount', 'Applied in 3f2c.'],
            ['suggestionAccept', 'discount', undefined],
        ]);
        const posted = (fixture.componentInstance.events[0][1] as DiffMessageCreateEvent).message;
        expect(posted).toMatchObject({ author: GIL, body: 'On it @Gemini review', replyTo: 'd1', mentions: ['gemini'] });
        expect((fixture.componentInstance.events[5][1] as DiffSuggestionAcceptEvent).text).toBe(
            CART_NEW.replace(DISCOUNT_LINE, '      sum += line.quantity * line.unitPrice * (1 - Math.min(line.discount, 1));'),
        );

        // Navigation lands on the projected thread's frame, as on a default one.
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next-thread"] button')?.click();
        await settled(fixture);
        expect(document.activeElement).toBe(threadEl(root, 'people')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        // A projected control the app's answer removes leaves focus in the thread, on its frame.
        threadEl(root, 'discount')?.querySelector<HTMLButtonElement>('.accept')?.focus();
        fixture.componentInstance.threads.set([{ ...DISCOUNT, messages: DISCOUNT.messages.map((m, i) => (i === 0 ? { ...m, suggestion: { text: m.suggestion?.text ?? '', state: 'accepted' as const } } : m)) }, PEOPLE]);
        await settled(fixture);
        expect(threadEl(root, 'discount')?.querySelector('.accept')).toBeNull();
        expect(document.activeElement).toBe(threadEl(root, 'discount')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
    });
});

describe('DiffViewerComponent new threads', () => {
    /** The "+" of the line `n` on `side` shows; `both` is an unchanged unified line, which shows both numbers. */
    const plus = (root: HTMLElement, side: 'old' | 'new' | 'both', n: number): HTMLButtonElement | null => {
        const cell = {
            old: `[data-old-line="${n}"]:not([data-new-line])`,
            new: `[data-new-line="${n}"]:not([data-old-line])`,
            both: `[data-old-line][data-new-line="${n}"]`,
        }[side];
        return root.querySelector<HTMLButtonElement>(`[data-slot="diff-viewer-cell"]${cell} [data-slot="diff-viewer-add-comment"]`);
    };
    const composer = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-slot="diff-viewer-new-thread"]');

    /** T-6, UC-2 */
    it('starts a thread from a line\'s "+", on the side the line shows, and posts it through the app', async () => {
        const { fixture, root, events } = app();
        const removed = plus(root, 'old', 8);
        expect(removed?.getAttribute('aria-label')).toBe('Comment on line 8 of the original');
        removed?.click();
        await settled(fixture);
        // Below the threads already on the line, before the added line's thread.
        const order = Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-thread"], [data-slot="diff-viewer-new-thread"]'), (el) => el.dataset['thread'] ?? 'new');
        expect(order.slice(0, 3)).toEqual(['people', 'new', 'discount']);
        expect(composer(root)?.getAttribute('aria-label')).toBe('New comment on old line 8');
        expect(document.activeElement).toBe(composer(root)?.querySelector('textarea'));

        // Text typed moves to a line the reader picks instead: an unchanged line, on its current side.
        const field = composer(root)?.querySelector('textarea');
        if (!field) throw new Error('no composer');
        field.value = 'Does this start at zero on purpose?';
        field.dispatchEvent(new Event('input'));
        plus(root, 'both', 6)?.click();
        await settled(fixture);
        expect(composer(root)?.getAttribute('aria-label')).toBe('New comment on new line 6');
        expect(document.activeElement).toBe(composer(root)?.querySelector('textarea'));
        // The line being commented on is marked, as a thread's line is.
        expect(plus(root, 'both', 6)?.closest('[data-slot="diff-viewer-cell"]')?.hasAttribute('data-thread')).toBe(true);
        // Posted as it stands: the text it carried over, not typed again.
        composer(root)?.querySelector('textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
        fixture.detectChanges();
        expect(events()).toEqual([
            [
                'threadCreate',
                {
                    anchor: { side: 'new', startLine: 6, endLine: 6, text: '    let sum = 0;' },
                    message: { author: GIL, body: 'Does this start at zero on purpose?', createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) },
                },
            ],
        ]);
        // Controlled: no thread shows until the app adds it; focus stays in the diff.
        await settled(fixture);
        expect(composer(root)).toBeNull();
        expect(root.querySelectorAll('[data-slot="diff-viewer-thread"]')).toHaveLength(REVIEW.length);
        expect(document.activeElement).toBe(root.querySelector('[data-slot="diff-viewer-body"]'));

    });

    /** T-6 */
    it('drops a thread being started on Escape, a new diff or revoked writing, and keeps focus in the diff', async () => {
        const { fixture, root, events } = app();
        // Escape drops it, and posts nothing.
        plus(root, 'new', 14)?.click();
        await settled(fixture);
        composer(root)?.querySelector('textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settled(fixture);
        expect(composer(root)).toBeNull();
        expect(events()).toEqual([]);
        expect(document.activeElement).toBe(root.querySelector('[data-slot="diff-viewer-body"]'));

        // A new diff drops a thread being started and its text, as it drops the reader's place.
        plus(root, 'new', 14)?.click();
        await settled(fixture);
        const field = composer(root)?.querySelector('textarea');
        if (!field) throw new Error('no composer');
        field.value = 'Half a thought';
        field.dispatchEvent(new Event('input'));
        fixture.componentInstance.next.set(`${CART_NEW}\n`);
        await settled(fixture);
        expect(composer(root)).toBeNull();
        // It held focus: focus stays in the diff, not on the page.
        expect(document.activeElement).toBe(root.querySelector('[data-slot="diff-viewer-body"]'));
        plus(root, 'new', 14)?.click();
        await settled(fixture);
        expect(composer(root)?.querySelector('textarea')?.value).toBe('');

        // A composer the reader left keeps nothing of focus: its going moves focus nowhere.
        const second = composer(root)?.querySelector('textarea');
        if (!second) throw new Error('no composer');
        second.value = 'Half a thought';
        second.dispatchEvent(new Event('input'));
        second.blur();
        // Writing revoked (the session ended): a post could not succeed, so the composer and its text go.
        fixture.componentInstance.commentable.set(false);
        await settled(fixture);
        expect(composer(root)).toBeNull();
        expect(document.activeElement).toBe(document.body);
        fixture.componentInstance.commentable.set(true);
        await settled(fixture);
        expect(composer(root)).toBeNull();
        plus(root, 'new', 14)?.click();
        await settled(fixture);
        expect(composer(root)?.querySelector('textarea')?.value).toBe('');
    });

    it('keeps a thread being started out of thread navigation, opens folded lines for it, and lets the keyboard reach the "+" of the current change', async () => {
        const { fixture, root } = app();
        const viewer = fixture.debugElement.query((node) => node.componentInstance instanceof DiffViewerComponent).componentInstance as DiffViewerComponent;
        // Line 1 sits in a folded run: the composer opens with its line showing.
        expect(root.querySelector('[data-slot="diff-viewer-cell"][data-new-line="1"]')).toBeNull();
        viewer.startThread({ side: 'new', startLine: 1, endLine: 1 });
        await settled(fixture);
        expect(root.querySelector('[data-slot="diff-viewer-cell"][data-new-line="1"]')).not.toBeNull();
        expect(composer(root)?.previousElementSibling).toBeNull();
        // An empty line is a whole line too.
        viewer.startThread({ side: 'new', startLine: 12, endLine: 12 });
        await settled(fixture);
        expect(composer(root)?.getAttribute('aria-label')).toBe('New comment on new line 12');
        // A folded file unfolds for it, and its field takes focus.
        press(fixture, root, 'diff-viewer-collapse');
        expect(root.querySelector('[data-slot="diff-viewer-body"]')).toBeNull();
        viewer.startThread({ side: 'new', startLine: 14, endLine: 14 });
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(document.activeElement).toBe(composer(root)?.querySelector('textarea'));
        });
        // It is no thread yet: navigation neither counts nor visits it.
        press(fixture, root, 'diff-viewer-next-thread');
        await settled(fixture);
        expect(root.querySelector('[data-slot="diff-viewer-status"]')?.textContent).toBe('Thread 1 of 4, by Gil Avraham');

        // The keyboard reaches the "+" of the change it navigated to, and only that one.
        press(fixture, root, 'diff-viewer-next');
        const reachable = Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-add-comment"]')).filter((button) => button.tabIndex === 0);
        expect(reachable.map((button) => button.getAttribute('aria-label'))).toEqual(['Comment on line 8 of the original']);
    });

    /** F2 groundwork: an app opens the composer on a range of its own. */
    it('opens a new thread on a range the app names, far down a virtualized body, and keeps its text while it scrolls away', async () => {
        const { fixture, root, scroll } = await virtualReview();
        // A range the diff does not hold opens nothing: lines past its end, columns past a line's
        // end, or a span that ends before it starts.
        fixture.componentInstance.startThread({ side: 'new', startLine: 1199, endLine: 1201 });
        fixture.componentInstance.startThread({ side: 'new', startLine: 1190, endLine: 1191, startColumn: 4, endColumn: 99 });
        fixture.componentInstance.startThread({ side: 'new', startLine: 1190, endLine: 1190, startColumn: 13, endColumn: 4 });
        await settled(fixture);
        expect(composer(root)).toBeNull();
        fixture.componentInstance.startThread({ side: 'new', startLine: 1190, endLine: 1192, startColumn: 13, endColumn: 4 });
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(document.activeElement).toBe(composer(root)?.querySelector('textarea'));
        });
        expect(composer(root)?.getAttribute('aria-label')).toBe('New comment on new lines 1190–1192');
        const field = composer(root)?.querySelector('textarea');
        if (!field) throw new Error('no composer');
        field.value = 'These three could be one table.';
        field.dispatchEvent(new Event('input'));
        await scroll('start');
        expect(composer(root)).toBeNull();
        await scroll('end');
        expect(composer(root)?.querySelector('textarea')?.value).toBe('These three could be one table.');
    });
});

describe('DiffViewerComponent agent replies', () => {
    /** T-7 */
    it('asks every agent in the thread to answer a person\'s reply, once each, and no agent in a people-only thread', () => {
        const { fixture, root, events } = app();
        const withAgents: DiffThread = { ...CLEAR, state: 'open', messages: [...DISCOUNT.messages, ...CLEAR.messages] };
        fixture.componentInstance.threads.set([withAgents, PEOPLE]);
        fixture.detectChanges();
        press(fixture, threadEl(root, 'clear'), 'diff-viewer-reply');
        write(fixture, threadEl(root, 'clear'), 'Both of you: is the cap enough?');
        press(fixture, threadEl(root, 'people'), 'diff-viewer-reply');
        write(fixture, threadEl(root, 'people'), 'Thanks, Dana.');
        const requests = events().filter(([name]) => name === 'agentReplyRequest').map(([, e]) => e as DiffAgentReplyRequest);
        expect(requests.map((r) => [r.thread?.id, r.agent.id, r.message.body, r.anchor])).toEqual([
            ['clear', 'review-bot', 'Both of you: is the cap enough?', CLEAR.anchor],
            ['clear', 'gemini', 'Both of you: is the cap enough?', CLEAR.anchor],
        ]);
        expect(events().filter(([name]) => name === 'messageCreate')).toHaveLength(2);
    });

    it('never asks an agent to answer an agent', () => {
        const { fixture, root, events } = app();
        fixture.componentInstance.user.set(BOT);
        fixture.detectChanges();
        press(fixture, threadEl(root, 'discount'), 'diff-viewer-reply');
        write(fixture, threadEl(root, 'discount'), 'Clamped in the suggestion above.');
        expect(events().map(([name]) => name)).toEqual(['messageCreate']);
    });

    /** T-7 */
    it('shows a streaming reply as text with "<agent> is replying…", then as markdown once complete', async () => {
        const { fixture, root } = app();
        const streaming = message('d5', BOT, 'Two coupons stack:\n- 60%\n- 60', { status: 'streaming' });
        fixture.componentInstance.renderer.set(() => import('../rich-text-view').then((m) => m.RichTextViewComponent));
        fixture.componentInstance.threads.set([{ ...DISCOUNT, messages: [...DISCOUNT.messages, streaming] }]);
        const first = (): Element | null | undefined => threadEl(root, 'discount')?.querySelector('[data-message="d1"]');
        const last = (): Element | null | undefined => threadEl(root, 'discount')?.querySelector('[data-message="d5"]');
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(first()?.querySelector('strong')?.textContent).toBe('negative');
        });
        // Markdown is loaded, yet the half-written body stays text: no half-parsed emphasis flickers.
        expect(last()?.querySelector('[data-slot="diff-viewer-message-body"]')?.textContent).toBe('Two coupons stack:\n- 60%\n- 60');
        expect(last()?.querySelector('li')).toBeNull();
        expect(last()?.querySelector('[data-slot="diff-viewer-replying"]')?.textContent).toBe('Review bot is replying…');
        expect(last()?.querySelector('[data-slot="diff-viewer-message-actions"]')).toBeNull();

        const done: DiffMessage = { ...streaming, body: 'Two coupons of **60%** give 1.2.', status: 'sent' };
        fixture.componentInstance.threads.set([{ ...DISCOUNT, messages: [...DISCOUNT.messages, done] }]);
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(last()?.querySelector('strong')?.textContent).toBe('60%');
        });
        expect(last()?.querySelector('[data-slot="diff-viewer-replying"]')).toBeNull();
    });
});

describe('DiffViewerComponent agent mentions', () => {
    /** Type `text` into the composer in `scope`, the caret at `caret` (its end by default). */
    const type = (fixture: ComponentFixture<unknown>, scope: Element | null, text: string, caret = text.length): HTMLTextAreaElement => {
        const field = scope?.querySelector<HTMLTextAreaElement>('[data-slot="diff-viewer-composer"] textarea');
        if (!field) throw new Error('no composer');
        field.value = text;
        field.setSelectionRange(caret, caret);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        return field;
    };
    const key = (fixture: ComponentFixture<unknown>, field: HTMLTextAreaElement, name: string, modifiers: KeyboardEventInit = {}): void => {
        field.dispatchEvent(new KeyboardEvent('keydown', { key: name, ...modifiers, bubbles: true, cancelable: true }));
        fixture.detectChanges();
    };
    const listed = (scope: Element | null): string[] =>
        Array.from(scope?.querySelectorAll('[data-slot="diff-viewer-mention"]') ?? [], (option) => option.firstElementChild?.textContent ?? '');
    const status = (scope: Element | null): string => scope?.querySelector('[data-slot="diff-viewer-mention-status"]')?.textContent ?? '';
    const requests = (events: () => [string, ReviewEvent][]): DiffAgentReplyRequest[] =>
        events().filter(([name]) => name === 'agentReplyRequest').map(([, e]) => e as DiffAgentReplyRequest);

    /** T-15, UC-20 */
    it('lists the agents on @ in a reply, picks one from the keyboard, and asks only the agents mentioned', async () => {
        const { fixture, root, events } = app();
        const people = (): HTMLElement | null => threadEl(root, 'people');
        press(fixture, people(), 'diff-viewer-reply');
        await settled(fixture);
        // Narrowed by what follows the @; the list is a named listbox and the arrows' agent is announced.
        let field = type(fixture, people(), 'Could @rev');
        expect(listed(people())).toEqual(['Review bot']);
        expect(people()?.querySelector('[role="listbox"]')?.getAttribute('aria-label')).toBe('Agents to mention');
        expect(status(people())).toBe('Review bot, 1 of 1');
        // Escape closes the list, not the reply; it stays closed as the name is typed on, and opens
        // again once the query is erased back past where it was closed.
        key(fixture, field, 'Escape');
        expect([listed(people()), field.isConnected]).toEqual([[], true]);
        type(fixture, people(), 'Could @revi');
        expect(listed(people())).toEqual([]);
        type(fixture, people(), 'Could @r');
        expect(listed(people())).toEqual(['Review bot']);

        field = type(fixture, people(), 'Could you @');
        expect(listed(people())).toEqual(['Review bot', 'Gemini review']);
        // The arrows go round; a new query starts again from its first agent.
        key(fixture, field, 'ArrowDown');
        key(fixture, field, 'ArrowDown');
        expect(status(people())).toBe('Review bot, 1 of 2');
        key(fixture, field, 'ArrowUp');
        expect(status(people())).toBe('Gemini review, 2 of 2');
        type(fixture, people(), 'Could you @Gemi check this', 13);
        expect(status(people())).toBe('Gemini review, 1 of 1');
        // Picked inside a word: the name replaces the whole word, one space after it, the caret past that.
        key(fixture, field, 'Enter');
        await settled(fixture);
        expect([field.value, field.selectionStart, listed(people())]).toEqual(['Could you @Gemini review check this', 25, []]);
        expect(document.activeElement).toBe(field);

        // A person named with @ is text: only the agent is mentioned and asked, in a thread that had none.
        type(fixture, people(), `${field.value}, the rounding? cc @Dana Levi`);
        key(fixture, field, 'Enter', { ctrlKey: true });
        expect(events().filter(([name]) => name === 'messageCreate').map(([, e]) => (e as DiffMessageCreateEvent).message.mentions)).toEqual([['gemini']]);
        expect(requests(events).map((r) => [r.thread?.id, r.agent.id])).toEqual([['people', 'gemini']]);
    });

    /** UC-20 */
    it('keeps the list to the @ at the caret and to the agents offered now', async () => {
        const { fixture, root, events } = app();
        const people = (): HTMLElement | null => threadEl(root, 'people');
        press(fixture, people(), 'diff-viewer-reply');
        await settled(fixture);
        const field = type(fixture, people(), 'See @');
        // The caret moved off the @ (Home): the list goes, and Enter is the field's again.
        field.setSelectionRange(0, 0);
        field.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true }));
        fixture.detectChanges();
        expect(listed(people())).toEqual([]);
        key(fixture, field, 'Enter');
        expect(field.value).toBe('See @');
        // Moved with no key the list follows (⌘← sends no keyup): Enter still is the field's.
        type(fixture, people(), 'See @');
        field.setSelectionRange(0, 0);
        key(fixture, field, 'Enter');
        await settled(fixture);
        expect(field.value).toBe('See @');

        // The agent the arrows were on is withdrawn: the list holds the rest and Enter picks one of them.
        type(fixture, people(), 'See @');
        key(fixture, field, 'ArrowDown');
        fixture.componentInstance.agents.set([BOT]);
        fixture.detectChanges();
        expect(status(people())).toBe('Review bot, 1 of 1');
        // Shift+Tab leaves the field rather than picking. Enter ending an IME composition is the IME's,
        // as Chrome sends it (composing) and as Safari does (after compositionend), until its key is up.
        key(fixture, field, 'Tab', { shiftKey: true });
        key(fixture, field, 'Enter', { isComposing: true });
        field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        key(fixture, field, 'Enter');
        await settled(fixture);
        expect(field.value).toBe('See @');
        // A composition ended with no key (a candidate clicked): the next key is the list's again.
        field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve));
        key(fixture, field, 'Tab');
        await settled(fixture);
        expect(field.value).toBe('See @Review bot ');

        // Picked before a line break: the caret stays on its line, after the name.
        type(fixture, people(), 'Hi @Rev\nthanks', 7);
        key(fixture, field, 'Enter');
        await settled(fixture);
        expect([field.value, field.selectionStart]).toEqual(['Hi @Review bot \nthanks', 15]);
        // A list closed at one @ does not close another at the same place, and leaving the field closes it.
        type(fixture, people(), 'Hey, @');
        key(fixture, field, 'Escape');
        type(fixture, people(), 'Yes, @');
        expect(listed(people())).toEqual(['Review bot']);
        // Nor does it stay closed once erased and typed again in the same place.
        key(fixture, field, 'Escape');
        type(fixture, people(), 'Yes, ');
        type(fixture, people(), 'Yes, @');
        expect(listed(people())).toEqual(['Review bot']);
        field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        fixture.detectChanges();
        expect(listed(people())).toEqual([]);

        // A pick holds only while the text before its @ stands: rewritten, another @ there is read anew.
        fixture.componentInstance.agents.set([BOT, GEMINI, GEMINI_LITE]);
        type(fixture, people(), 'cc, @Gem');
        key(fixture, field, 'ArrowDown');
        key(fixture, field, 'Enter');
        await settled(fixture);
        expect(field.value).toBe('cc, @Gemini ');
        type(fixture, people(), 'Hey @Gemini review the rounding');
        key(fixture, field, 'Enter', { ctrlKey: true });
        expect(events().filter(([name]) => name === 'messageCreate').map(([, e]) => (e as DiffMessageCreateEvent).message.mentions)).toEqual([['gemini']]);
    });

    /** T-15 */
    it('addresses a new thread to an agent picked with a tap', async () => {
        const { fixture, root, events } = app();
        // Two agents whose names share a start: the one tapped is the one asked, whatever follows its name.
        fixture.componentInstance.agents.set([BOT, GEMINI, GEMINI_LITE]);
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-cell"][data-new-line="6"] [data-slot="diff-viewer-add-comment"]')?.click();
        await settled(fixture);
        const composer = (): HTMLElement | null => root.querySelector('[data-slot="diff-viewer-new-thread"]');
        const field = type(fixture, composer(), '@Gem');
        expect(listed(composer())).toEqual(['Gemini review', 'Gemini']);
        composer()?.querySelectorAll<HTMLButtonElement>('[data-slot="diff-viewer-mention"]')[1]?.click();
        await settled(fixture);
        expect(field.value).toBe('@Gemini ');
        // Posted with the list open, a name half typed is text, not a mention.
        type(fixture, composer(), `${field.value}review: why start at zero? cc @Rev`);
        expect(listed(composer())).toEqual(['Review bot']);
        key(fixture, field, 'Enter', { ctrlKey: true });
        const anchor = { side: 'new', startLine: 6, endLine: 6, text: '    let sum = 0;' };
        expect(events().map(([name, e]) => [name, (e as DiffThreadCreateEvent).message.mentions, (e as DiffAgentReplyRequest).agent?.id, (e as { anchor?: unknown }).anchor])).toEqual([
            ['threadCreate', ['gemini-lite'], undefined, anchor],
            ['agentReplyRequest', ['gemini-lite'], 'gemini-lite', anchor],
        ]);
        expect(requests(events)[0].thread).toBeUndefined();
    });
});

describe('DiffViewerComponent suggestions', () => {
    const CLAMPED = '      sum += line.quantity * line.unitPrice * (1 - Math.min(line.discount, 1));';
    const suggestionLines = (scope: Element | null | undefined): string[] =>
        Array.from(scope?.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-suggestion-line"]') ?? [], (line) => `${line.dataset['kind']}:${line.lastChild?.textContent}`);

    /** T-9 */
    it('shows a suggestion as a small diff, and Accept carries the whole patched text while Decline carries the message', () => {
        const { fixture, root, events } = app();
        const thread = threadEl(root, 'discount');
        // A selection anchor: the line as it reads now, and as it would read with only the selection replaced.
        expect(suggestionLines(thread?.querySelector('[data-message="d1"]'))).toEqual([`remove:${DISCOUNT_LINE}`, `add:${CLAMPED}`]);
        press(fixture, thread, 'diff-viewer-accept');
        press(fixture, thread, 'diff-viewer-decline');
        const [accept, decline] = events().map(([name, event]) => [name, event] as const);
        expect(accept[0]).toBe('suggestionAccept');
        expect((accept[1] as DiffSuggestionAcceptEvent).message.id).toBe('d1');
        expect((accept[1] as DiffSuggestionAcceptEvent).text).toBe(CART_NEW.replace(DISCOUNT_LINE, CLAMPED));
        expect(decline).toEqual(['suggestionDecline', { thread: DISCOUNT, message: DISCOUNT.messages[0] }]);
        // Controlled: still open until the app says otherwise.
        expect(thread?.querySelector('[data-slot="diff-viewer-accept"]')).not.toBeNull();
    });

    /** T-9 */
    it('makes a revised suggestion the actionable one, and offers nothing once the newest is declined', () => {
        const { fixture, root, events } = app();
        const revised: DiffThread = {
            ...DISCOUNT,
            messages: [
                ...DISCOUNT.messages,
                message('d5', BOT, 'Or keep it in range both ways.', { suggestion: { text: '* (1 - Math.max(0, Math.min(line.discount, 1)))', state: 'open' } }),
                // A further revision still being written: not actionable, and not "revised" either.
                message('d6', GEMINI, 'Or round it too', { status: 'streaming', suggestion: { text: '* (1 - Math.round(', state: 'open' } }),
            ],
        };
        fixture.componentInstance.threads.set([revised]);
        fixture.detectChanges();
        const thread = threadEl(root, 'discount');
        const state = (id: string): string | undefined => thread?.querySelector<HTMLElement>(`[data-message="${id}"] [data-slot="diff-viewer-suggestion"]`)?.dataset['state'];
        expect([state('d1'), state('d5'), state('d6')]).toEqual(['revised', 'active', 'pending']);
        expect(thread?.querySelector('[data-message="d6"] [data-slot="diff-viewer-suggestion-state"]')).toBeNull();
        expect(thread?.querySelector('[data-message="d1"] [data-slot="diff-viewer-suggestion-state"]')?.textContent).toContain('Revised below');
        press(fixture, thread, 'diff-viewer-accept');
        expect((events()[0][1] as DiffSuggestionAcceptEvent).message.id).toBe('d5');
        expect((events()[0][1] as DiffSuggestionAcceptEvent).text).toContain('(1 - Math.max(0, Math.min(line.discount, 1)));');

        const declined = { ...revised, messages: revised.messages.map((m) => (m.id === 'd5' && m.suggestion ? { ...m, suggestion: { ...m.suggestion, state: 'declined' as const } } : m)) };
        fixture.componentInstance.threads.set([declined]);
        fixture.detectChanges();
        expect(state('d5')).toBe('declined');
        expect(threadEl(root, 'discount')?.querySelector('[data-slot="diff-viewer-accept"]')).toBeNull();
    });

    it('disables Accept and says why when the suggestion cannot apply, and offers none without the texts', () => {
        const en = DIFF_VIEWER_LOCALES['en'];
        const { fixture, root } = app();
        const blocked = (): [boolean | undefined, string | undefined] => {
            const thread = threadEl(root, 'discount');
            return [
                thread?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-accept"] button')?.disabled,
                thread?.querySelector('[data-slot="diff-viewer-accept-reason"]')?.textContent?.trim(),
            ];
        };
        expect(blocked()).toEqual([false, undefined]);
        fixture.componentInstance.next.set(CART_NEW.replace('(1 - line.discount)', '(1 - line.rebate)'));
        fixture.detectChanges();
        expect(blocked()).toEqual([true, en.suggestionStale]);
        // A suggestion on the old side would patch the text that is gone.
        fixture.componentInstance.next.set(CART_NEW);
        fixture.componentInstance.threads.set([{ ...DISCOUNT, anchor: { side: 'old', startLine: 8, endLine: 8, text: 'sum += line.quantity * line.unitPrice;' } }]);
        fixture.detectChanges();
        expect(blocked()).toEqual([true, en.suggestionOldSide]);

        // A precomputed diff carries rows, not the file: there is no text to patch, so no Accept, but Decline stays.
        const fromDiff = create({ diff: computeTextDiff(CART_OLD, CART_NEW), threads: [DISCOUNT], commentable: true, currentUser: GIL });
        const thread = threadEl(fromDiff.nativeElement as HTMLElement, 'discount');
        expect(thread?.querySelector('[data-slot="diff-viewer-accept"]')).toBeNull();
        expect(thread?.querySelector('[data-slot="diff-viewer-decline"]')).not.toBeNull();
    });

    /** UC-19, D13 */
    it('draws Accept as an outline button with a green accent, not the primary button, and Decline as plain outline', () => {
        const { root } = app();
        const thread = threadEl(root, 'discount');
        const style = (slot: string): CSSStyleDeclaration => getComputedStyle(thread?.querySelector(`[data-slot="${slot}"] button, button[data-slot="${slot}"]`) as Element);
        const colourOf = (value: string): string => {
            const probe = document.createElement('span');
            probe.style.color = value;
            thread?.append(probe);
            const colour = getComputedStyle(probe).color;
            probe.remove();
            return colour;
        };
        const accept = style('diff-viewer-accept');
        expect(accept.color).toBe(colourOf('color-mix(in oklab, var(--_sev-resolved) 70%, var(--foreground))'));
        expect(accept.borderTopColor).toBe(colourOf('color-mix(in oklab, var(--_sev-resolved) 55%, var(--border))'));
        expect(accept.backgroundColor).not.toBe(colourOf('var(--primary)'));
        const decline = style('diff-viewer-decline');
        expect(decline.borderTopColor).toBe(colourOf('var(--input)'));
        expect(decline.color).toBe(colourOf('var(--foreground)'));
    });
});

describe('DiffViewerComponent thread navigation and filter', () => {
    const status = (root: HTMLElement): string | undefined => root.querySelector('[data-slot="diff-viewer-status"]')?.textContent?.trim();
    const shown = (root: HTMLElement): string[] =>
        Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-thread"]'), (thread) => thread.dataset['thread'] ?? '');
    /** Press a header button and read what it announced. */
    const visit = async (fixture: ComponentFixture<unknown>, slot: string): Promise<string | undefined> => {
        const root = fixture.nativeElement as HTMLElement;
        press(fixture, root, slot);
        await settled(fixture);
        return status(root);
    };
    const pick = (fixture: ComponentFixture<unknown>, filter: string): void => {
        const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('[data-slot="diff-viewer-thread-filter"] select');
        if (!select) throw new Error('no filter');
        // The reader works the select, so focus is there, not in a thread.
        select.focus();
        select.value = filter;
        select.dispatchEvent(new Event('change'));
        fixture.detectChanges();
    };

    /** T-12, UC-13 */
    it('moves between threads in the order they show, focusing and announcing each', async () => {
        const { fixture, root } = app();
        // Unified lists the removed line before the added one: the old-side thread comes first.
        // Either button starts at the first thread.
        expect(await visit(fixture, 'diff-viewer-previous-thread')).toBe('Thread 1 of 4, by Gil Avraham');
        expect(document.activeElement).toBe(threadEl(root, 'people')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        expect(threadEl(root, 'people')?.hasAttribute('data-current')).toBe(true);
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 2 of 4, Error, by Review bot');
        expect(threadEl(root, 'people')?.hasAttribute('data-current')).toBe(false);
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 3 of 4, Info, Resolved, by Gemini review');
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 4 of 4, Warning, Outdated, by Dana Levi');
        // Past the last: it stays there.
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 4 of 4, Warning, Outdated, by Dana Levi');
        expect(await visit(fixture, 'diff-viewer-previous-thread')).toBe('Thread 3 of 4, Info, Resolved, by Gemini review');
        expect(document.activeElement).toBe(threadEl(root, 'clear')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));

        // From a thread the filter then hides, navigation goes on from where it stood, either way.
        pick(fixture, 'open');
        expect(await visit(fixture, 'diff-viewer-previous-thread')).toBe('Thread 2 of 3, Error, by Review bot');
        pick(fixture, 'all');
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 3 of 4, Info, Resolved, by Gemini review');
        pick(fixture, 'open');
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 3 of 3, Warning, Outdated, by Dana Levi');
        // Unified lists a change's old lines before its new ones: from the hidden old-side thread,
        // the new-side thread on the same row comes next.
        pick(fixture, 'all');
        for (let press = 0; press < 3; press++) await visit(fixture, 'diff-viewer-previous-thread');
        expect(status(root)).toBe('Thread 1 of 4, by Gil Avraham');
        pick(fixture, 'agents');
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 1 of 2, Error, by Review bot');
        // The app removes the current thread: navigation goes on from where it was.
        pick(fixture, 'all');
        fixture.componentInstance.threads.set(REVIEW.filter((thread) => thread.id !== 'discount'));
        fixture.detectChanges();
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 2 of 3, Info, Resolved, by Gemini review');
        fixture.componentInstance.threads.set(REVIEW);
        fixture.detectChanges();
        // Split shows both on one row, in input order: from the hidden first, the second comes next.
        fixture.componentInstance.mode.set('split');
        fixture.detectChanges();
        for (let press = 0; press < 3; press++) await visit(fixture, 'diff-viewer-previous-thread');
        expect(status(root)).toBe('Thread 1 of 4, Error, by Review bot');
        pick(fixture, 'people');
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 1 of 2, by Gil Avraham');

        // A new diff forgets the position, as it does for changes, and the thread focused in the
        // old one, gone with it, pulls focus nowhere.
        fixture.componentInstance.next.set(`${CART_NEW}\n`);
        fixture.componentInstance.threads.set(REVIEW.filter((thread) => thread.id !== 'people'));
        await settled(fixture);
        await settled(fixture);
        expect(root.querySelector('[data-slot="diff-viewer-thread"][data-current]')).toBeNull();
        expect(document.activeElement).toBe(document.body);

        // A folded body has no thread on screen to go to.
        press(fixture, root, 'diff-viewer-collapse');
        expect(root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next-thread"] button')?.disabled).toBe(true);
    });

    it('lands on a thread far down a virtualized body', async () => {
        const long = Array.from({ length: 1500 }, (...[, i]) => `export const setting${i} = ${i};`);
        const changed = long.map((line, i) => (i === 1399 ? 'export const setting1399 = 0;' : line));
        // An app's thread id may be anything, even one the viewer uses for a thread being started.
        const far: DiffThread = { ...PEOPLE, id: 'new-thread', anchor: { side: 'new', startLine: 1400, endLine: 1400, text: changed[1399] } };
        const fixture = create({ oldText: long.join('\n'), newText: changed.join('\n'), collapseUnchanged: false, threads: [far], commentable: true, currentUser: GIL });
        await settled(fixture);
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('[data-slot="diff-viewer-body"]')?.hasAttribute('data-virtual')).toBe(true);
        expect(threadEl(root, 'new-thread')).toBeNull();
        fixture.componentInstance.startThread({ side: 'new', startLine: 2, endLine: 2 });
        await settled(fixture);
        press(fixture, root, 'diff-viewer-next-thread');
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(document.activeElement).toBe(threadEl(root, 'new-thread')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        });
    });

    it('goes on from a hidden thread by where it renders in the current mode', async () => {
        // One change block of three modified lines: split shows each row's sides together, unified
        // lists the three old lines before the three new ones.
        const before = ['const width = 1;', 'const height = 2;', 'const depth = 3;'].join('\n');
        const after = ['const width = 10;', 'const height = 20;', 'const depth = 30;'].join('\n');
        const on = (id: string, side: 'old' | 'new', line: number, author: DiffAuthor): DiffThread => ({
            id,
            anchor: { side, startLine: line, endLine: line, text: '' },
            state: 'open',
            messages: [message(`${id}1`, author, 'Why this value?')],
        });
        const threads = [on('height', 'old', 2, GIL), on('width', 'new', 1, BOT), on('depth', 'new', 3, GEMINI)];
        const fixture = create({ oldText: before, newText: after, threads, mode: 'split' });
        await visit(fixture, 'diff-viewer-next-thread');
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 2 of 3, by Gil Avraham');
        fixture.componentRef.setInput('mode', 'unified');
        fixture.detectChanges();
        // In unified the old-side thread now comes first; hidden, the next is the new side's first.
        pick(fixture, 'agents');
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 1 of 2, by Review bot');

        // The app removes the focused thread: focus goes to the one that took its place on the row.
        const tall = on('tall', 'new', 2, GIL);
        fixture.componentRef.setInput('mode', 'split');
        pick(fixture, 'all');
        fixture.componentRef.setInput('threads', [threads[0], tall, ...threads.slice(1)]);
        fixture.detectChanges();
        expect(await visit(fixture, 'diff-viewer-next-thread')).toBe('Thread 2 of 4, by Gil Avraham');
        fixture.componentRef.setInput('threads', [tall, ...threads.slice(1)]);
        await settled(fixture);
        await settled(fixture);
        expect(status(fixture.nativeElement as HTMLElement)).toBe('Thread 2 of 3, by Gil Avraham');
    });

    it('keeps the reader\'s place when the thread they were in is resolved while the window is away', async () => {
        const { fixture, root } = app();
        pick(fixture, 'open');
        const resolve = threadEl(root, 'discount')?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-resolve"] button');
        resolve?.focus();
        // The window loses focus: focusout to nowhere, and the button keeps focus within the page.
        resolve?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        await settled(fixture);
        fixture.componentInstance.threads.set(REVIEW.map((thread) => (thread.id === 'discount' ? { ...thread, state: 'resolved' as const } : thread)));
        await settled(fixture);
        await settled(fixture);
        expect(document.activeElement).toBe(threadEl(root, 'checkout')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
    });

    it('gives a projected header the filter, thread navigation and its position', async () => {
        const fixture = TestBed.createComponent(ThreadHeaderHost);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const button = (id: string): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
        expect(button('next')?.textContent?.trim()).toBe('Next (0 of 4)');
        button('next')?.click();
        await settled(fixture);
        button('next')?.click();
        await settled(fixture);
        expect(button('next')?.textContent?.trim()).toBe('Next (2 of 4)');
        button('previous')?.click();
        await settled(fixture);
        expect(status(root)).toBe('Thread 1 of 4, by Gil Avraham');
        button('agents')?.click();
        fixture.detectChanges();
        expect(button('agents')?.textContent?.trim()).toBe('agents');
        expect(button('next')?.textContent?.trim()).toBe('Next (1 of 2)');
        expect(shown(root)).toEqual(['discount', 'clear']);
        // A folded body has no thread on screen to go to.
        button('fold')?.click();
        fixture.detectChanges();
        expect(button('next')?.disabled).toBe(true);
    });

    it('moves focus to the next shown thread when the filter hides the one holding it', async () => {
        const { fixture, root } = app();
        pick(fixture, 'open');
        threadEl(root, 'people')?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-resolve"] button')?.focus();
        press(fixture, threadEl(root, 'people'), 'diff-viewer-resolve');
        // The app resolves it: under "Open" it goes, with the reader's focus.
        fixture.componentInstance.threads.set(REVIEW.map((thread) => (thread.id === 'people' ? { ...thread, state: 'resolved' as const } : thread)));
        await settled(fixture);
        await settled(fixture);
        expect(threadEl(root, 'people')).toBeNull();
        expect(document.activeElement).toBe(threadEl(root, 'discount')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        expect(status(root)).toBe('Thread 1 of 2, Error, by Review bot');

        // Threads arriving above since then do not shift where focus lands: after the one that went.
        const above = (id: string): DiffThread => ({ ...PEOPLE, id, anchor: { side: 'new', startLine: 2, endLine: 2, text: '' } });
        const resolved = (ids: string[]): DiffThread[] =>
            [above('a1'), above('a2'), ...REVIEW].map((thread) => (ids.includes(thread.id) ? { ...thread, state: 'resolved' as const } : thread));
        fixture.componentInstance.threads.set(resolved(['people']));
        fixture.detectChanges();
        fixture.componentInstance.threads.set(resolved(['people', 'discount']));
        await settled(fixture);
        await settled(fixture);
        expect(document.activeElement).toBe(threadEl(root, 'checkout')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        expect(status(root)).toBe('Thread 3 of 3, Warning, Outdated, by Dana Levi');

        // A reader who clicked away is not pulled back when the thread they left goes.
        (document.activeElement as HTMLElement).blur();
        await settled(fixture);
        fixture.componentInstance.threads.set(resolved(['people', 'discount', 'checkout']));
        await settled(fixture);
        await settled(fixture);
        expect(document.activeElement).toBe(document.body);
    });

    /** T-12, UC-13, D6 */
    it('shows and visits only the threads the filter lets through, says how many, and still counts them all', async () => {
        const { fixture, root } = app();
        pick(fixture, 'agents');
        expect(shown(root)).toEqual(['discount', 'clear']);
        expect(status(root)).toBe('2 threads shown');
        // A hidden thread's line is not marked either; the header still counts every open thread.
        const removed = Array.from(root.querySelectorAll('[data-slot="diff-viewer-line"]')).find(
            (line) => line.textContent?.trim() === 'sum += line.quantity * line.unitPrice;',
        );
        expect(removed?.closest<HTMLElement>('[data-slot="diff-viewer-cell"]')?.hasAttribute('data-thread')).toBe(false);
        expect(root.querySelector('[data-slot="diff-viewer-open-threads"]')?.textContent?.trim()).toBe('3 open');
        press(fixture, root, 'diff-viewer-next-thread');
        await settled(fixture);
        expect(status(root)).toBe('Thread 1 of 2, Error, by Review bot');

        const each: [string, string[]][] = [
            ['open', ['people', 'discount', 'checkout']],
            ['resolved', ['clear']],
            ['outdated', ['checkout']],
            ['warning', ['checkout']],
            ['people', ['people', 'checkout']],
            ['all', ['people', 'discount', 'clear', 'checkout']],
        ];
        for (const [filter, ids] of each) {
            pick(fixture, filter);
            expect([filter, shown(root)]).toEqual([filter, ids]);
        }
        expect(status(root)).toBe('4 threads shown');

        // Nothing matches: nothing to visit.
        fixture.componentInstance.threads.set([PEOPLE]);
        fixture.detectChanges();
        pick(fixture, 'agents');
        expect(status(root)).toBe('No threads match');
        expect(root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next-thread"] button')?.disabled).toBe(true);
        // A thread with no message yet has no opener: people and agents both show it.
        fixture.componentInstance.threads.set([PEOPLE, { ...PEOPLE, id: 'blank', messages: [] }]);
        fixture.detectChanges();
        expect(shown(root)).toEqual(['blank']);
        pick(fixture, 'people');
        expect(shown(root)).toEqual(['people', 'blank']);

        // An app sets the filter itself.
        const preset = create({ oldText: CART_OLD, newText: CART_NEW, threads: REVIEW, threadFilter: 'resolved' });
        expect(shown(preset.nativeElement as HTMLElement)).toEqual(['clear']);
    });
});

/** A projected header with its own thread controls. */
@Component({
    imports: [DiffViewerComponent, DiffViewerHeaderComponent],
    template: `
        <ui-diff-viewer [oldText]="old" [newText]="next" [threads]="threads" mode="unified" [autoUnifiedBelow]="0">
            <ui-diff-viewer-header>
                <ng-template
                    let-filter="threadFilter"
                    let-setFilter="setThreadFilter"
                    let-nextThread="nextThread"
                    let-previousThread="previousThread"
                    let-navigable="threadsNavigable"
                    let-index="threadIndex"
                    let-total="threadTotal"
                    let-toggleCollapsed="toggleCollapsed"
                >
                    <button type="button" data-testid="previous" [disabled]="!navigable" (click)="previousThread()">Previous</button>
                    <button type="button" data-testid="next" [disabled]="!navigable" (click)="nextThread()">Next ({{ index + 1 }} of {{ total }})</button>
                    <button type="button" data-testid="agents" (click)="setFilter('agents')">{{ filter }}</button>
                    <button type="button" data-testid="fold" (click)="toggleCollapsed()">Fold</button>
                </ng-template>
            </ui-diff-viewer-header>
        </ui-diff-viewer>
    `,
})
class ThreadHeaderHost {
    readonly old = CART_OLD;
    readonly next = CART_NEW;
    readonly threads = [DISCOUNT, CHECKOUT, PEOPLE, CLEAR];
}
