/*
 * Shared by diff-viewer.review.spec.ts (jsdom-safe) and diff-viewer.review.browser.spec.ts (layout):
 * a real-shaped review of cart.service.ts (spec §2): a person-to-person conversation, an agent
 * thread with a suggestion and a back-and-forth, a resolved thread, and a thread whose code
 * changed (outdated).
 */
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { DiffAuthor, DiffMessage, DiffThread } from '../../lib/diff-review';
import { DiffViewerComponent } from './diff-viewer.component';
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
export const CART_OLD = `import { Injectable } from '@angular/core';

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
export const CART_NEW = `import { Injectable } from '@angular/core';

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
export const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
/** Not an image: a picture that fails to load. */
export const BROKEN = 'data:image/png;base64,bm90IGFuIGltYWdl';

export const DANA: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person', avatarUrl: PHOTO };
export const GIL: DiffAuthor = { id: 'gil', name: 'Gil Avraham', kind: 'person' };
export const BOT: DiffAuthor = { id: 'review-bot', name: 'Review bot', kind: 'agent', agent: { product: 'Claude Code', model: 'Opus 5.5' } };
export const GEMINI: DiffAuthor = { id: 'gemini', name: 'Gemini review', kind: 'agent', agent: { product: 'Gemini Carbon' }, avatarUrl: PHOTO };
export const GEMINI_LITE: DiffAuthor = { id: 'gemini-lite', name: 'Gemini', kind: 'agent', agent: { product: 'Gemini Carbon Lite' } };
export const BROKEN_AGENT: DiffAuthor = { id: 'lint-bot', name: 'Lint bot', kind: 'agent', agent: { product: 'Lint' }, avatarUrl: BROKEN };
export const BROKEN_PERSON: DiffAuthor = { id: 'noa', name: 'Noa Peretz', kind: 'person', avatarUrl: BROKEN };

export const message = (id: string, author: DiffAuthor, body: string, extra: Partial<DiffMessage> = {}): DiffMessage => ({
    id,
    author,
    body,
    createdAt: '2026-12-13T08:00:00Z',
    ...extra,
});

export const DISCOUNT_LINE = '      sum += line.quantity * line.unitPrice * (1 - line.discount);';
export const SELECTED = '* (1 - line.discount)';
export const SELECTED_AT = DISCOUNT_LINE.indexOf(SELECTED);

/** An agent's error on a selection, with a suggestion, answered back and forth. */
export const DISCOUNT: DiffThread = {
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
export const CLEAR: DiffThread = {
    id: 'clear',
    anchor: { side: 'new', startLine: 14, endLine: 14, text: '  clear(cartId: string) {' },
    severity: 'info',
    state: 'resolved',
    messages: [message('c1', GEMINI, 'Missing return type on clear().'), message('c2', GIL, 'Added.')],
};

/** Outdated and open: written on a line that has since changed. */
export const CHECKOUT: DiffThread = {
    id: 'checkout',
    anchor: { side: 'new', startLine: 18, endLine: 18, text: '  async checkout(cartId) {' },
    severity: 'warning',
    state: 'open',
    outdated: true,
    messages: [message('k1', DANA, 'Should checkout retry when the payment call times out?')],
};

/** People only, on the removed side of the modified line. */
export const PEOPLE: DiffThread = {
    id: 'people',
    anchor: { side: 'old', startLine: 8, endLine: 8, text: '      sum += line.quantity * line.unitPrice;' },
    state: 'open',
    messages: [message('p1', GIL, 'Why did this never round?'), message('p2', DANA, 'It rounds in the template.', { replyTo: 'p1' })],
};

export const REVIEW = [DISCOUNT, CLEAR, CHECKOUT, PEOPLE];

export function create(inputs: Record<string, unknown>): ComponentFixture<DiffViewerComponent> {
    const fixture = TestBed.createComponent(DiffViewerComponent);
    fixture.componentRef.setInput('autoUnifiedBelow', 0);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture;
}

/** A 1,200-line diff, virtualized, with one thread near the top the reader may write in, and a way to scroll it. */
export async function virtualReview(): Promise<{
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

export async function settled(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

export const threadEl = (root: HTMLElement, id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-slot="diff-viewer-thread"][data-thread="${id}"]`);

/** The rendered lines in order: a code line as the text of its anchored side, a thread as `#id`. */
export function sequence(root: HTMLElement): string[] {
    const items = root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-row"], [data-slot="diff-viewer-thread"]');
    return Array.from(items, (item) => {
        if (item.dataset['slot'] === 'diff-viewer-thread') return `#${item.dataset['thread']}`;
        const lines = Array.from(item.querySelectorAll('[data-slot="diff-viewer-line"]'), (line) => line.textContent?.trim());
        return lines.join(' | ');
    });
}

/** What an avatar shows when its picture does not: initials, or the bot. */
export function fallbackShown(avatar: HTMLElement): string {
    const initials = avatar.querySelector('[data-slot="diff-viewer-initials"]')?.textContent;
    if (initials) return initials;
    return avatar.querySelector('[data-slot="diff-viewer-agent-icon"]') ? 'bot' : '';
}

/** The entry right before thread `id` in {@link sequence}. */
export function lineBefore(root: HTMLElement, id: string): string | undefined {
    const order = sequence(root);
    return order[order.indexOf(`#${id}`) - 1];
}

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
export class ReviewApp {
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

export type ReviewEvent =
    | DiffThreadCreateEvent
    | DiffMessageCreateEvent
    | DiffMessageEditEvent
    | DiffMessageDeleteEvent
    | DiffThreadResolveEvent
    | DiffSuggestionAcceptEvent
    | DiffSuggestionDeclineEvent
    | DiffAgentReplyRequest;

export function app(): { fixture: ComponentFixture<ReviewApp>; root: HTMLElement; events: () => [string, ReviewEvent][] } {
    const fixture = TestBed.createComponent(ReviewApp);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement, events: () => fixture.componentInstance.events as [string, ReviewEvent][] };
}

/** Click the button in slot `slot` inside `scope`. */
export function press(fixture: ComponentFixture<unknown>, scope: Element | null | undefined, slot: string): void {
    const button = scope?.querySelector<HTMLButtonElement>(`[data-slot="${slot}"] button, button[data-slot="${slot}"]`);
    if (!button) throw new Error(`no button ${slot}`);
    button.click();
    fixture.detectChanges();
}

/** Type into the open composer in `scope` and post it with Ctrl+Enter. */
export function write(fixture: ComponentFixture<unknown>, scope: Element | null | undefined, text: string): void {
    const field = scope?.querySelector<HTMLTextAreaElement>('[data-slot="diff-viewer-composer"] textarea');
    if (!field) throw new Error('no composer');
    field.value = text;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    fixture.detectChanges();
}

export const messagesOf = (thread: HTMLElement | null): string[] =>
    Array.from(thread?.querySelectorAll('[data-slot="diff-viewer-message-body"]') ?? [], (body) => body.textContent?.trim() ?? '');
