import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { Meta, StoryObj, moduleMetadata } from '@storybook/angular';
import { anchorThreads, type DiffAuthor, type DiffMessage, type DiffThread } from '../../lib/diff-review';
import { parseMentions } from '../../lib/diff-review-format';
import { GITHUB_MENTION, GITHUB_REVIEW_FORMAT, type GitHubReview } from '../../lib/diff-review-github';
import { computeTextDiff, DEFAULT_MAX_COST } from '../../lib/text-diff';
import { BadgeComponent } from '../badge';
import { ButtonComponent } from '../button';
import { RichTextViewComponent } from '../rich-text-view';
import { DiffViewerComponent } from './diff-viewer.component';
import { DIFF_VIEWER_LOCALES } from './diff-viewer.locales';
import type {
    DiffAgentReplyRequest,
    DiffMessageDeleteEvent,
    DiffMessageEditEvent,
    DiffNewMessage,
    DiffSuggestionAcceptEvent,
    DiffThreadCreateEvent,
    DiffThreadFilter,
    DiffViewerMarkdownRenderer,
} from './diff-viewer.types';
import { DiffViewerHeaderComponent } from './sub/diff-viewer-header.component';
import { DiffThreadTemplateDirective } from './sub/diff-viewer-thread.directive';

const tsBefore = `import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Logger } from './logger';

@Injectable({ providedIn: 'root' })
export class CartService {
    private readonly http = inject(HttpClient);

    /** The cart total after line discounts. */
    total(lines: CartLine[]): number {
        let sum = 0;
        for (const line of lines) {
            sum += line.quantity * line.unitPrice;
        }
        return Math.round(sum * 100) / 100;
    }

    checkout(cartId: string) {
        return this.http.post(\`/api/carts/\${cartId}/checkout\`, {});
    }
}
`;

const tsAfter = `import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';

@Injectable({ providedIn: 'root' })
export class CartService {
    private readonly http = inject(HttpClient);

    /** The cart total after line discounts. */
    total(lines: CartLine[]): number {
        let sum = 0;
        for (const line of lines) {
            sum += line.quantity * line.unitPrice * (1 - line.discount);
        }
        return Math.round(sum * 100) / 100;
    }

    /** Empties the cart without placing an order. */
    clear(cartId: string) {
        return this.http.delete(\`/api/carts/\${cartId}\`);
    }

    checkout(cartId: string) {
        return this.http.post(\`/api/carts/\${cartId}/checkout\`, {});
    }
}
`;

const jsonBefore = `{
  "name": "storefront-api",
  "version": "2.3.1",
  "port": 8080,
  "features": {
    "checkoutV2": false,
    "giftCards": true
  },
  "telemetry": { "enabled": true, "sampleRate": 0.1 }
}
`;

const jsonAfter = `{
  "name": "storefront-api",
  "version": "2.4.0",
  "port": 8080,
  "features": {
    "checkoutV2": true,
    "giftCards": true,
    "wishlist": true
  },
  "telemetry": { "enabled": true, "sampleRate": 0.25 }
}
`;

const hebrewBefore = `גרסה 2.4 כוללת שיפורי ביצועים.
התמיכה בדפדפנים ישנים הוסרה.
תודה לכל התורמים!
`;

const hebrewAfter = `גרסה 2.5 כוללת שיפורי ביצועים ותיקוני באגים.
התמיכה בדפדפנים ישנים הוסרה.
נוספה תמיכה בעברית מלאה.
תודה לכל התורמים!
`;

const hugeBefore = Array.from({ length: 5000 }, (...[, i]) => `export const setting${i} = compute(${i});`).join('\n');
const hugeAfter = hugeBefore
    .split('\n')
    .map((line, i) => (i % 250 === 17 ? line.replace('compute', 'computeFast') : line))
    .join('\n');

const unrelatedBefore = Array.from({ length: 3000 }, (...[, i]) => `old record ${i * 7919}`).join('\n');
const unrelatedAfter = Array.from({ length: 3000 }, (...[, i]) => `new record ${i * 104729}`).join('\n');

type DiffViewerStoryProps = DiffViewerComponent & { oldText: string; newText: string };

const meta: Meta<DiffViewerStoryProps> = {
    title: 'UI/DiffViewer',
    component: DiffViewerComponent,
    tags: ['autodocs'],
    decorators: [moduleMetadata({ imports: [DiffViewerComponent, DiffViewerHeaderComponent, BadgeComponent, ButtonComponent] })],
    argTypes: {
        oldText: { control: 'text', description: 'The original text.' },
        newText: { control: 'text', description: 'The changed text.' },
        mode: { control: 'radio', options: ['split', 'unified'], description: 'Side by side or one column.' },
        language: { control: 'text', description: 'Highlighting language; unset means prose.' },
        context: { control: { type: 'number', min: 0, max: 20 }, description: 'Unchanged lines kept around each change.' },
        collapseUnchanged: { control: 'boolean', description: 'Collapse long unchanged runs.' },
        wordDiff: { control: 'boolean', description: 'Emphasise changed words.' },
        ignoreWhitespace: { control: 'boolean', description: 'Whitespace-only differences compare equal.' },
        ignoreCase: { control: 'boolean', description: 'Case-only differences compare equal.' },
        lineNumbers: { control: 'boolean', description: 'Show the line-number gutters.' },
        wrap: { control: 'boolean', description: 'Wrap long lines instead of scrolling the body sideways; the header toggle flips it ([(wrap)]).' },
        wrapChange: { action: 'wrapChange', description: 'Emits when the reader flips the wrap toggle.' },
        collapsed: { control: 'boolean', description: 'Start with the body folded; the header chevron folds and unfolds it ([(collapsed)]).' },
        collapsedChange: { action: 'collapsedChange', description: 'Emits when the reader folds or unfolds the file.' },
        reviewable: { control: 'boolean', description: 'Show a "Viewed" checkbox: checking folds the file, unchecking unfolds it.' },
        reviewed: { control: 'boolean', description: 'The file is marked viewed (two-way: [(reviewed)]).' },
        oldLabel: { control: 'text', description: 'Name of the original side.' },
        newLabel: { control: 'text', description: 'Name of the changed side.' },
        autoUnifiedBelow: { control: 'number', description: 'Host width (px) below which split renders unified.' },
        maxCost: { control: 'number', description: 'Search steps before the diff degrades to one block replacement.' },
        diff: { control: false, description: 'A precomputed computeTextDiff() result; wins over the texts (see Custom Header).' },
        class: { control: 'text', description: 'Extra classes merged onto the viewer.' },
        changeFocus: { action: 'changeFocus', description: 'Emits { index, total } when navigation moves to a change.' },
        locale: { control: 'select', options: Object.keys(DIFF_VIEWER_LOCALES), description: 'Locale key.' },
    },
    args: {
        oldText: tsBefore,
        newText: tsAfter,
        mode: 'split',
        language: 'typescript',
        context: 3,
        maxCost: DEFAULT_MAX_COST,
        class: '',
        collapseUnchanged: true,
        wordDiff: true,
        ignoreWhitespace: false,
        ignoreCase: false,
        lineNumbers: true,
        wrap: false,
        collapsed: false,
        reviewable: true,
        reviewed: false,
        oldLabel: 'cart.service.ts',
        newLabel: 'cart.service.ts',
        autoUnifiedBelow: 640,
        locale: 'en',
    },
};

export default meta;
type Story = StoryObj<DiffViewerStoryProps>;

const template = `
  <ui-diff-viewer
    [oldText]="oldText" [newText]="newText" [mode]="mode" [language]="language" [context]="context"
    [collapseUnchanged]="collapseUnchanged" [wordDiff]="wordDiff" [ignoreWhitespace]="ignoreWhitespace"
    [ignoreCase]="ignoreCase" [lineNumbers]="lineNumbers" [wrap]="wrap" (wrapChange)="wrapChange($event)" [collapsed]="collapsed" (collapsedChange)="collapsedChange($event)" [reviewable]="reviewable" [(reviewed)]="reviewed" [oldLabel]="oldLabel"
    [newLabel]="newLabel" [autoUnifiedBelow]="autoUnifiedBelow" [locale]="locale" [maxCost]="maxCost" [class]="class"
    (changeFocus)="changeFocus($event)" />
`;

/**
 * Every input wired to a control. Select across rows to copy code without signs or numbers (in
 * split, from one column); each change has Copy original / Copy modified, and the header copies
 * either text or a unified patch.
 */
export const Split: Story = {
    render: (args) => ({ props: args, template }),
};

export const Unified: Story = {
    args: { mode: 'unified' },
    render: (args) => ({ props: args, template }),
};

export const HighlightedTypeScriptDark: Story = {
    args: { mode: 'unified' },
    render: (args) => ({ props: args, template: `<div class="dark bg-background text-foreground p-4">${template}</div>` }),
};

export const Json: Story = {
    args: { oldText: jsonBefore, newText: jsonAfter, language: 'json', oldLabel: 'config.v1.json', newLabel: 'config.v2.json' },
    render: (args) => ({ props: args, template }),
};

export const HebrewProse: Story = {
    args: {
        oldText: hebrewBefore,
        newText: hebrewAfter,
        language: undefined,
        locale: 'he',
        oldLabel: 'הערות גרסה 2.4',
        newLabel: 'הערות גרסה 2.5',
    },
    render: (args) => ({ props: args, template: `<div dir="rtl">${template}</div>` }),
};

/**
 * 5,000 lines with 20 scattered edits, collapsed to about 160 lines; expand four or more bars and
 * the body virtualizes (above 1,000 lines). Find (the search button, or Ctrl+F inside the viewer)
 * reaches folded lines too: search `setting2500 ` and the run around it opens.
 */
export const HugeFile: Story = {
    args: { oldText: hugeBefore, newText: hugeAfter, oldLabel: 'settings.ts', newLabel: 'settings.ts' },
    render: (args) => ({ props: args, template }),
};

/** Two unrelated texts past the cost cap: one block replacement, flagged in the header. */
export const Degraded: Story = {
    args: { oldText: unrelatedBefore, newText: unrelatedAfter, language: undefined, maxCost: 10_000, oldLabel: 'a.log', newLabel: 'b.log' },
    render: (args) => ({ props: args, template }),
};

/** A precomputed diff and a projected header with its own actions, including find and Copy as patch from the header context. */
export const CustomHeader: Story = {
    render: () => ({
        props: { diff: computeTextDiff(jsonBefore, jsonAfter), accepted: false },
        template: `
          <ui-diff-viewer [diff]="diff" language="json">
            <ui-diff-viewer-header>
              <ng-template let-summary let-next="nextChange" let-openFind="openFind" let-copy="copy">
                <span class="font-medium">config.json</span>
                <ui-badge variant="outline">+{{ summary.added }}</ui-badge>
                <ui-badge variant="outline">−{{ summary.removed }}</ui-badge>
                <span class="flex-1"></span>
                <ui-button size="sm" variant="outline" (click)="next()">Next change</ui-button>
                <ui-button size="sm" variant="outline" (click)="openFind()">Find</ui-button>
                <ui-button size="sm" variant="outline" (click)="copy('patch')">Copy patch</ui-button>
                <ui-button size="sm" (click)="accepted = true">{{ accepted ? 'Accepted' : 'Accept' }}</ui-button>
              </ng-template>
            </ui-diff-viewer-header>
          </ui-diff-viewer>
        `,
    }),
};

/*
 * Review threads. The viewer is controlled (D2): it emits, and the app below applies each event to
 * its own threads and passes them back, as a real app would through its backend.
 */
const READER: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person' };
const TEAMMATE: DiffAuthor = { id: 'gil', name: 'Gil Avraham', kind: 'person' };
const CLAUDE: DiffAuthor = { id: 'claude', name: 'Claude', kind: 'agent', agent: { product: 'Claude Code', model: 'Opus 5.5' } };
const LINTER: DiffAuthor = { id: 'lint-bot', name: 'Lint bot', kind: 'agent', agent: { product: 'Lint' } };

const DISCOUNT_LINE = '            sum += line.quantity * line.unitPrice * (1 - line.discount);';
const at = (createdAt: string) => ({ createdAt: `2026-12-13T${createdAt}:00Z` });

const REVIEW_THREADS: readonly DiffThread[] = [
    {
        id: 'discount',
        anchor: { side: 'new', startLine: 12, endLine: 12, text: DISCOUNT_LINE },
        severity: 'error',
        state: 'open',
        messages: [
            {
                id: 'd1',
                author: CLAUDE,
                body: 'A discount above 1 makes the line **negative**. Clamp it:',
                suggestion: { text: '            sum += line.quantity * line.unitPrice * (1 - Math.min(line.discount, 1));', state: 'open' },
                ...at('08:00'),
            },
            { id: 'd2', author: TEAMMATE, body: 'Discounts come from our own admin, can they exceed 1?', replyTo: 'd1', ...at('08:12') },
            { id: 'd3', author: CLAUDE, body: 'The admin form accepts `150` as a percentage and stores `1.5`.', replyTo: 'd2', ...at('08:13') },
        ],
    },
    {
        id: 'logger',
        anchor: { side: 'old', startLine: 3, endLine: 3, text: "import { Logger } from './logger';" },
        state: 'resolved',
        messages: [
            { id: 'l1', author: TEAMMATE, body: 'Was the logger unused?', ...at('07:40') },
            { id: 'l2', author: READER, body: 'Yes, nothing called it.', ...at('07:45') },
        ],
    },
    {
        id: 'clear',
        anchor: { side: 'new', startLine: 17, endLine: 19, text: '    /** Empties the cart without placing an order. */\n    clear(cartId: string) {\n        return this.http.delete(`/api/carts/${cartId}`);' },
        severity: 'warning',
        state: 'open',
        messages: [{ id: 'c1', author: LINTER, body: '`clear` has no test.', ...at('08:01') }],
    },
    {
        id: 'checkout',
        anchor: { side: 'new', startLine: 22, endLine: 22, text: '    async checkout(cartId) {' },
        severity: 'info',
        state: 'open',
        outdated: true,
        messages: [{ id: 'k1', author: TEAMMATE, body: 'Does this still need to be async?', ...at('07:30') }],
    },
];

/** The words an agent's streamed answer arrives in. */
const AGENT_ANSWER = 'Good point. The clamp keeps a **bad** discount from turning a sale into a refund; I would also reject it in the admin form.'.split(' ');

/** An app that owns the review: it applies every event to its threads, and plays an agent that streams its answers. */
@Component({
    selector: 'diff-viewer-review-story',
    imports: [DiffViewerComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <ui-diff-viewer
            [oldText]="oldText"
            [newText]="newText()"
            language="typescript"
            oldLabel="cart.service.ts"
            newLabel="cart.service.ts"
            [mode]="mode()"
            [locale]="locale()"
            [threadLayout]="layout()"
            [replyLayout]="replyLayout()"
            [autoInlineBelow]="autoInlineBelow()"
            [threads]="threads()"
            [(threadFilter)]="filter"
            [commentable]="commentable()"
            [currentUser]="reader"
            [agents]="agents"
            [markdownRenderer]="markdown"
            (threadCreate)="create($event)"
            (messageCreate)="reply($event.thread, $event.message)"
            (messageEdit)="edit($event)"
            (messageDelete)="remove($event)"
            (threadResolve)="update($event.thread, { state: $event.state })"
            (suggestionAccept)="accept($event)"
            (suggestionDecline)="decide($event.thread, $event.message, 'declined')"
            (agentReplyRequest)="answer($event)"
        />
    `,
})
class DiffViewerReviewStoryComponent {
    readonly mode = input<'split' | 'unified'>('unified');
    readonly layout = input<'inline' | 'rail'>('inline');
    readonly replyLayout = input<'quote' | 'nested'>('quote');
    readonly autoInlineBelow = input(900);
    readonly locale = input('en');
    readonly commentable = input(true);

    protected readonly oldText = tsBefore;
    protected readonly newText = signal(tsAfter);
    protected readonly threads = signal<readonly DiffThread[]>(REVIEW_THREADS);
    protected readonly filter = signal<DiffThreadFilter>('all');
    protected readonly reader = READER;
    protected readonly agents = [CLAUDE, LINTER];
    protected readonly markdown: DiffViewerMarkdownRenderer = () => import('../rich-text-view').then((m) => m.RichTextViewComponent);
    private ids = 0;
    /** The id create() gave the latest thread: an agent asked into a new thread answers there. */
    private created: string | undefined;
    private readonly timers = new Set<ReturnType<typeof setInterval>>();

    constructor() {
        inject(DestroyRef).onDestroy(() => this.timers.forEach((timer) => clearInterval(timer)));
    }

    protected create(event: DiffThreadCreateEvent): void {
        const id = `new-${++this.ids}`;
        this.created = id;
        this.threads.update((threads) => [...threads, { id, anchor: event.anchor, state: 'open', messages: [{ ...event.message, id: `${id}-1` }] }]);
    }

    protected reply(thread: DiffThread, message: DiffNewMessage | DiffMessage): void {
        const posted: DiffMessage = { id: `m-${++this.ids}`, ...message };
        this.update(thread, { messages: [...this.current(thread).messages, posted] });
    }

    protected edit(event: DiffMessageEditEvent): void {
        // The event lists the agents the body names; the people it names are read in the host's syntax.
        const mentions = [...new Set([...event.mentions, ...parseMentions(event.body, GITHUB_MENTION)])];
        this.setMessage(event.thread, event.message.id, (message) => ({ ...message, body: event.body, mentions }));
    }

    protected remove(event: DiffMessageDeleteEvent): void {
        // The replies to it move up to the message it answered: they stay in their conversation.
        const { id, replyTo } = event.message;
        const messages = this.current(event.thread)
            .messages.filter((message) => message.id !== id)
            .map((message) => (message.replyTo === id ? { ...message, replyTo } : message));
        if (messages.length > 0) this.update(event.thread, { messages });
        // As on GitHub, a thread goes with its last message, rather than staying as an empty card.
        else this.threads.update((threads) => threads.filter((thread) => thread.id !== event.thread.id));
    }

    protected accept(event: DiffSuggestionAcceptEvent): void {
        const before = this.newText();
        this.newText.set(event.text);
        this.decide(event.thread, event.message, 'accepted');
        // The patch moves the lines below it: re-anchor, or threads point at the wrong lines.
        this.threads.update((threads) => anchorThreads(threads, { newText: event.text }, { newText: before }));
    }

    protected decide(thread: DiffThread, message: DiffMessage, state: 'accepted' | 'declined'): void {
        this.setMessage(thread, message.id, (found) => (found.suggestion ? { ...found, suggestion: { ...found.suggestion, state } } : found));
    }

    /** Play the agent: its answer arrives word by word as a streaming message, then is sent. */
    protected answer(request: DiffAgentReplyRequest): void {
        // A new thread arrives with (threadCreate) just before its request, so it is the one create() added last.
        const thread = request.thread ?? this.threads().find((candidate) => candidate.id === this.created);
        if (!thread) return;
        const id = `a-${++this.ids}`;
        // The request carries the message as posted, before create() or reply() gave it an id.
        const asked = this.current(thread).messages.find(({ createdAt }) => createdAt === request.message.createdAt);
        this.reply(thread, { id, author: request.agent, replyTo: asked?.id, body: '', createdAt: new Date().toISOString(), status: 'streaming' });
        let words = 0;
        const timer = setInterval(() => {
            words++;
            const done = words >= AGENT_ANSWER.length;
            this.setMessage(thread, id, (message) => ({ ...message, body: AGENT_ANSWER.slice(0, words).join(' '), status: done ? 'sent' : 'streaming' }));
            if (done) {
                clearInterval(timer);
                this.timers.delete(timer);
            }
        }, 120);
        this.timers.add(timer);
    }

    /** The app's current copy of `thread`: an event carries the one the viewer showed. */
    private current(thread: DiffThread): DiffThread {
        return this.threads().find((candidate) => candidate.id === thread.id) ?? thread;
    }

    protected update(thread: DiffThread, change: Partial<DiffThread>): void {
        this.threads.update((threads) => threads.map((candidate) => (candidate.id === thread.id ? { ...candidate, ...change } : candidate)));
    }

    private setMessage(thread: DiffThread, id: string, change: (message: DiffMessage) => DiffMessage): void {
        this.update(thread, { messages: this.current(thread).messages.map((message) => (message.id === id ? change(message) : message)) });
    }
}

/**
 * A code review with people and agents: an agent's error with a suggestion (Accept applies it to
 * the changed text), a resolved thread on a removed line, a warning on a range, and an outdated
 * thread showing the code it was written on. Reply to the agent's thread and it streams an
 * answer. Start a thread from a line's "+" or by selecting text and pressing "Comment". The
 * header's filter and arrows move between threads.
 */
export const ReviewThreads: Story = {
    render: (args) => ({
        props: args,
        moduleMetadata: { imports: [DiffViewerReviewStoryComponent] },
        template: `<diff-viewer-review-story [mode]="mode" [locale]="locale" />`,
    }),
    args: { mode: 'unified' },
};

/** Replies indented under the message they answer (`replyLayout="nested"`), instead of quoting it in the order written. */
export const ReviewThreadsNested: Story = {
    render: (args) => ({
        props: args,
        moduleMetadata: { imports: [DiffViewerReviewStoryComponent] },
        template: `<diff-viewer-review-story [mode]="mode" [replyLayout]="replyLayout" [locale]="locale" />`,
    }),
    argTypes: { replyLayout: { control: 'radio', options: ['quote', 'nested'], description: 'Quote the answered message, or indent the reply under it.' } },
    args: { mode: 'unified', replyLayout: 'nested' },
};

/** The same review side by side: each thread follows the row it points at, under either column. */
export const ReviewThreadsSplit: Story = {
    ...ReviewThreads,
    args: { mode: 'split' },
};

/**
 * The review in a rail: each thread beside the line it points at, numbered like the marker in
 * that line, and pushed down rather than overlapping the one above. On a host narrower than
 * `autoInlineBelow` (900 px) the threads render inline.
 */
export const ReviewThreadsRail: Story = {
    render: (args) => ({
        props: args,
        moduleMetadata: { imports: [DiffViewerReviewStoryComponent] },
        template: `<diff-viewer-review-story [mode]="mode" [layout]="threadLayout" [autoInlineBelow]="autoInlineBelow" [locale]="locale" />`,
    }),
    argTypes: {
        threadLayout: { control: 'radio', options: ['inline', 'rail'], description: 'Threads under their lines, or in a rail beside the code.' },
        autoInlineBelow: { control: 'number', description: 'Host width (px) below which a rail renders inline; 0 never falls back.' },
    },
    args: { mode: 'unified', threadLayout: 'rail', autoInlineBelow: 900 },
};

/**
 * Bringing an agent in (D15): type `@` in a reply or a new comment to list the agents the app
 * offers (`[agents]`: Claude and Lint bot here). Arrows and Enter, or a tap, pick one. Posting
 * asks each agent mentioned to answer (`agentReplyRequest`), and it streams its reply into the
 * thread. Try it in a reply, or on a new comment started from a line's "+".
 */
export const ReviewThreadsAgents: Story = {
    ...ReviewThreads,
    args: { mode: 'unified' },
};

/** Hebrew: thread chrome, dates and announcements follow the locale, right to left. */
export const ReviewThreadsHebrew: Story = {
    render: (args) => ({
        props: args,
        moduleMetadata: { imports: [DiffViewerReviewStoryComponent] },
        template: `<div dir="rtl"><diff-viewer-review-story [mode]="mode" locale="he" /></div>`,
    }),
    args: { mode: 'unified' },
};

/** Without `commentable` the review is read-only: threads show, nothing can be written. */
export const ReviewThreadsReadOnly: Story = {
    render: (args) => ({
        props: args,
        moduleMetadata: { imports: [DiffViewerReviewStoryComponent] },
        template: `<diff-viewer-review-story [mode]="mode" [commentable]="false" />`,
    }),
    args: { mode: 'unified' },
};

/** The same app, rendering every thread its own way: custom mode (UC-17). */
@Component({
    selector: 'diff-viewer-custom-thread-story',
    imports: [DiffViewerComponent, DiffThreadTemplateDirective, BadgeComponent, ButtonComponent, RichTextViewComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <ui-diff-viewer
            [oldText]="oldText"
            [newText]="newText()"
            language="typescript"
            oldLabel="cart.service.ts"
            newLabel="cart.service.ts"
            [mode]="mode()"
            [threads]="threads()"
            [commentable]="commentable()"
            [currentUser]="reader"
            [agents]="agents"
            (threadCreate)="create($event)"
            (messageCreate)="reply($event.thread, $event.message)"
            (threadResolve)="update($event.thread, { state: $event.state })"
            (suggestionAccept)="accept($event)"
            (suggestionDecline)="decide($event.thread, $event.message, 'declined')"
            (agentReplyRequest)="answer($event)"
        >
            <ng-template
                uiDiffThread
                let-thread
                let-agents="agents"
                let-canWrite="canWrite"
                let-suggestion="suggestion"
                let-acceptBlock="acceptBlock"
                let-reply="reply"
                let-resolve="resolve"
                let-reopen="reopen"
                let-accept="accept"
                let-decline="decline"
            >
                <div class="grid gap-2 p-3 text-sm">
                    <div class="flex flex-wrap items-center gap-2">
                        <ui-badge variant="outline">{{ thread.severity ?? 'note' }}</ui-badge>
                        <span class="text-muted-foreground">{{ thread.state }}{{ thread.outdated ? ' · outdated' : '' }}</span>
                        @if (agents.length) {
                            <span class="text-xs text-muted-foreground">with {{ agents[0].name }}</span>
                        }
                    </div>
                    @for (message of thread.messages; track message.id) {
                        <div class="flex min-w-0 gap-2">
                            <span class="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold" aria-hidden="true">{{ message.author.kind === 'agent' ? '✦' : message.author.name[0] }}</span>
                            <div class="min-w-0">
                                <b>{{ message.author.name }}</b>
                                <ui-rich-text-view [value]="message.body" />
                            </div>
                        </div>
                    }
                    @if (canWrite) {
                        <div class="flex flex-wrap gap-2">
                            @if (suggestion && acceptBlock === null) {
                                <ui-button size="sm" variant="outline" (click)="accept()">Apply fix</ui-button>
                                <ui-button size="sm" variant="ghost" (click)="decline()">Dismiss</ui-button>
                            }
                            <ui-button size="sm" variant="ghost" (click)="reply('Thanks, looking into it.')">Quick reply</ui-button>
                            @if (thread.state === 'open') {
                                <ui-button size="sm" variant="ghost" (click)="resolve()">Done</ui-button>
                            } @else {
                                <ui-button size="sm" variant="ghost" (click)="reopen()">Reopen</ui-button>
                            }
                        </div>
                    }
                </div>
            </ng-template>
        </ui-diff-viewer>
    `,
})
class DiffViewerCustomThreadStoryComponent extends DiffViewerReviewStoryComponent {}

/**
 * Custom mode: project `<ng-template uiDiffThread>` to render each thread your own way. The
 * template gets the thread and the same actions the default uses (`reply`, `resolve`, `reopen`,
 * `accept`, `decline`, `edit`, `remove`), so the app's own card posts, resolves and applies fixes
 * through the same events. The card draws its own avatars and renders the markdown bodies with
 * `ui-rich-text-view`. Placement, line marks and thread navigation stay the viewer's.
 */
export const ReviewThreadsCustom: Story = {
    render: (args) => ({
        props: args,
        moduleMetadata: { imports: [DiffViewerCustomThreadStoryComponent] },
        template: `<diff-viewer-custom-thread-story [mode]="mode" />`,
    }),
    args: { mode: 'unified' },
};

/** Review comments as GitHub's REST API returns them, with the GraphQL thread states. */
const GITHUB_JSON: GitHubReview = {
    comments: [
        {
            id: 101,
            path: 'src/app/cart.service.ts',
            line: 12,
            side: 'RIGHT',
            body: 'A discount above 1 makes the line negative. Clamp it:\n\n```suggestion\n            sum += line.quantity * line.unitPrice * (1 - Math.min(line.discount, 1));\n```',
            user: { login: 'review-bot[bot]', type: 'Bot' },
            created_at: '2026-12-13T08:00:00Z',
        },
        {
            id: 102,
            in_reply_to_id: 101,
            path: 'src/app/cart.service.ts',
            line: 12,
            side: 'RIGHT',
            body: '@review-bot[bot] the admin form caps it at 100%, is this still needed?',
            user: { login: 'dana-levi', name: 'Dana Levi', type: 'User' },
            created_at: '2026-12-13T08:10:00Z',
        },
        {
            id: 103,
            path: 'src/app/cart.service.ts',
            start_line: 18,
            line: 20,
            side: 'RIGHT',
            start_side: 'RIGHT',
            body: '`clear` needs a test.',
            user: { login: 'gil-avraham', name: 'Gil Avraham', type: 'User' },
            created_at: '2026-12-13T07:50:00Z',
        },
    ],
    threads: [
        { isResolved: false, comments: { nodes: [{ databaseId: 101 }, { databaseId: 102 }] } },
        { isResolved: true, comments: { nodes: [{ databaseId: 103 }] } },
    ],
};

@Component({
    selector: 'diff-viewer-github-story',
    imports: [DiffViewerComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<ui-diff-viewer [oldText]="oldText" [newText]="newText" language="typescript" newLabel="src/app/cart.service.ts" [threads]="threads" mode="unified" />`,
})
class DiffViewerGitHubStoryComponent {
    protected readonly oldText = tsBefore;
    protected readonly newText = tsAfter;
    protected readonly threads = GITHUB_REVIEW_FORMAT.read(GITHUB_JSON, { path: 'src/app/cart.service.ts', oldText: tsBefore, newText: tsAfter }).threads;
}

/**
 * A review from GitHub: `GITHUB_REVIEW_FORMAT.read(json, { path, oldText, newText }).threads`
 * (from the `diff-viewer/github` addon) turns review comments into threads, with the bot as an
 * agent, its suggestion block as a suggestion, the reply chain and the resolved state. GitLab,
 * Gitea/Forgejo, Bitbucket, Azure DevOps, Gerrit, SARIF and rdjson have formats of the same shape.
 */
export const ReviewFromGitHub: Story = {
    render: () => ({
        moduleMetadata: { imports: [DiffViewerGitHubStoryComponent] },
        template: `<diff-viewer-github-story />`,
    }),
};
