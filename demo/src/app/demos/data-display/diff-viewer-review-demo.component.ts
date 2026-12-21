import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import {
  anchorThreads,
  BadgeComponent,
  ButtonComponent,
  CodeBlockComponent,
  DiffThreadTemplateDirective,
  DiffViewerComponent,
  RichTextViewComponent,
  type DiffAgentReplyRequest,
  type DiffAuthor,
  type DiffMessage,
  type DiffMessageDeleteEvent,
  type DiffMessageEditEvent,
  type DiffNewMessage,
  type DiffReplyLayout,
  type DiffSuggestionAcceptEvent,
  type DiffThread,
  type DiffThreadCreateEvent,
  type DiffThreadFilter,
  type DiffViewerMarkdownRenderer,
} from '../../../../../packages/components/ui';
import { GITHUB_MENTION, GITHUB_REVIEW_FORMAT, type GitHubReview } from '../../../../../packages/components/ui/diff-viewer/addons/github';
import { parseMentions } from '../../../../../packages/components/lib/diff-review-format';
import { UI_LOCALE_ID } from '../../../../../packages/components/lib/i18n';
import { DIFF_VIEWER_DEMO_LOCALES } from './diff-viewer-demo.locales';

const READER: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person' };
const TEAMMATE: DiffAuthor = { id: 'gil', name: 'Gil Avraham', kind: 'person' };
const CLAUDE: DiffAuthor = { id: 'claude', name: 'Claude', kind: 'agent', agent: { product: 'Claude Code', model: 'Opus 5.5' } };
const LINTER: DiffAuthor = { id: 'lint-bot', name: 'Lint bot', kind: 'agent', agent: { product: 'Lint' } };

const DISCOUNT_LINE = '      sum += line.quantity * line.unitPrice * (1 - line.discount);';
const CLAMPED_LINE = '      sum += line.quantity * line.unitPrice * (1 - Math.min(line.discount, 1));';
const at = (time: string) => ({ createdAt: `2026-12-13T${time}:00Z` });

/**
 * The review the page opens with: an agent's error with a suggestion and a person/agent
 * conversation under it, a resolved thread on a removed line, a lint warning on a range, and an
 * outdated thread showing the code it was written on.
 */
const REVIEW: readonly DiffThread[] = [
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
        suggestion: { text: CLAMPED_LINE, state: 'open' },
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
    anchor: {
      side: 'new',
      startLine: 17,
      endLine: 19,
      text: '  /** Empties the cart without placing an order. */\n  clear(cartId: string) {\n    return this.http.delete(`/api/carts/${cartId}`);',
    },
    severity: 'warning',
    state: 'open',
    messages: [{ id: 'c1', author: LINTER, body: '`clear` has no test.', ...at('08:01') }],
  },
  {
    id: 'checkout',
    anchor: { side: 'new', startLine: 22, endLine: 22, text: '  async checkout(cartId) {' },
    severity: 'info',
    state: 'open',
    outdated: true,
    messages: [{ id: 'k1', author: TEAMMATE, body: 'Does this still need to be async?', ...at('07:30') }],
  },
];

/** The words an agent's streamed answer arrives in. */
const AGENT_ANSWER = 'Good point. The clamp keeps a **bad** discount from turning a sale into a refund; I would also reject it in the admin form.'.split(' ');

/** Review comments as GitHub's REST API returns them, with the GraphQL thread states. */
const GITHUB_JSON: GitHubReview = {
  comments: [
    {
      id: 101,
      path: 'src/app/cart.service.ts',
      line: 12,
      side: 'RIGHT',
      body: `A discount above 1 makes the line negative. Clamp it:\n\n\`\`\`suggestion\n${CLAMPED_LINE}\n\`\`\``,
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
      start_line: 17,
      line: 19,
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

/**
 * The review section of the diff viewer demo. The viewer is controlled: every action emits, and
 * this component applies it to its own threads and passes them back, as an app would through its
 * backend. It also plays the agents, streaming their answers word by word.
 */
@Component({
  selector: 'app-diff-viewer-review-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DiffViewerComponent, DiffThreadTemplateDirective, BadgeComponent, ButtonComponent, CodeBlockComponent, RichTextViewComponent],
  template: `
    <h3 class="mt-4 font-semibold">{{ t().labelReview }}</h3>
    <p class="text-sm text-muted-foreground">{{ t().reviewHint }}</p>
    <div role="group" [attr.aria-label]="t().replyLayoutLabel" class="flex flex-wrap items-center gap-2">
      <span class="text-sm text-muted-foreground" aria-hidden="true">{{ t().replyLayoutLabel }}</span>
      @for (layout of replyLayouts; track layout) {
        <ui-button size="sm" [variant]="replyLayout() === layout ? 'secondary' : 'outline'" [aria-pressed]="replyLayout() === layout" (click)="replyLayout.set(layout)">
          {{ layout === 'quote' ? t().replyQuote : t().replyNested }}
        </ui-button>
      }
    </div>
    <ui-diff-viewer
      [oldText]="before()"
      [newText]="newText()"
      language="typescript"
      oldLabel="cart.service.ts"
      newLabel="cart.service.ts"
      mode="unified"
      [threads]="threads()"
      [(threadFilter)]="filter"
      [replyLayout]="replyLayout()"
      commentable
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
    <ui-code-block [code]="snippets.review" language="typescript" />

    <h3 class="mt-4 font-semibold">{{ t().labelRail }}</h3>
    <p class="text-sm text-muted-foreground">{{ t().railHint }}</p>
    <ui-diff-viewer
      [oldText]="before()"
      [newText]="newText()"
      language="typescript"
      oldLabel="cart.service.ts"
      newLabel="cart.service.ts"
      mode="unified"
      threadLayout="rail"
      [autoInlineBelow]="900"
      [threads]="threads()"
      commentable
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
    <ui-code-block [code]="snippets.rail" language="html" />

    <h3 class="mt-4 font-semibold">{{ t().labelCustomThread }}</h3>
    <ui-diff-viewer
      [oldText]="before()"
      [newText]="newText()"
      language="typescript"
      mode="unified"
      [threads]="threads()"
      commentable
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
            <ui-badge variant="outline">{{ severityLabel(thread) }}</ui-badge>
            <span class="text-muted-foreground">{{ thread.state === 'open' ? t().cardOpen : t().cardResolved }}{{ thread.outdated ? ' · ' + t().cardOutdated : '' }}</span>
          </div>
          @for (message of thread.messages; track message.id) {
            <div class="min-w-0">
              <b>{{ message.author.name }}</b>
              <ui-rich-text-view [value]="message.body" />
            </div>
          }
          @if (canWrite) {
            <div class="flex flex-wrap gap-2">
              @if (suggestion && acceptBlock === null) {
                <ui-button size="sm" variant="outline" (click)="accept()">{{ t().applyFix }}</ui-button>
                <ui-button size="sm" variant="ghost" (click)="decline()">{{ t().dismiss }}</ui-button>
              }
              <ui-button size="sm" variant="ghost" (click)="reply(t().quickReplyText)">{{ t().quickReply }}</ui-button>
              @if (thread.state === 'open') {
                <ui-button size="sm" variant="ghost" (click)="resolve()">{{ t().done }}</ui-button>
              } @else {
                <ui-button size="sm" variant="ghost" (click)="reopen()">{{ t().reopen }}</ui-button>
              }
            </div>
          }
        </div>
      </ng-template>
    </ui-diff-viewer>
    <ui-code-block [code]="snippets.customThread" language="html" />

    <h3 class="mt-4 font-semibold">{{ t().labelGitHub }}</h3>
    <p class="text-sm text-muted-foreground">{{ t().githubHint }}</p>
    <ui-diff-viewer
      [oldText]="before()"
      [newText]="after()"
      language="typescript"
      newLabel="src/app/cart.service.ts"
      mode="unified"
      [threads]="githubThreads()"
      [markdownRenderer]="markdown"
    />
    <ui-code-block [code]="snippets.github" language="typescript" />
  `,
})
export class DiffViewerReviewDemoComponent {
  /** The file under review, before and after. */
  readonly before = input.required<string>();
  readonly after = input.required<string>();

  private readonly localeId = inject(UI_LOCALE_ID);
  protected readonly t = computed(() => DIFF_VIEWER_DEMO_LOCALES[this.localeId()] ?? DIFF_VIEWER_DEMO_LOCALES['en']);

  /** The new text, until an accepted suggestion patches it. */
  private readonly patched = signal<string | null>(null);
  protected readonly newText = computed(() => this.patched() ?? this.after());
  protected readonly threads = signal<readonly DiffThread[]>(REVIEW);
  protected readonly filter = signal<DiffThreadFilter>('all');
  protected readonly replyLayouts: readonly DiffReplyLayout[] = ['quote', 'nested'];
  protected readonly replyLayout = signal<DiffReplyLayout>('quote');
  protected readonly reader = READER;
  protected readonly agents = [CLAUDE, LINTER];
  protected readonly markdown: DiffViewerMarkdownRenderer = () =>
    import('../../../../../packages/components/ui/rich-text-view').then((m) => m.RichTextViewComponent);

  protected readonly githubThreads = computed(
    () => GITHUB_REVIEW_FORMAT.read(GITHUB_JSON, { path: 'src/app/cart.service.ts', oldText: this.before(), newText: this.after() }).threads,
  );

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
    this.patched.set(event.text);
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

  protected severityLabel(thread: DiffThread): string {
    const t = this.t();
    switch (thread.severity) {
      case 'error':
        return t.cardError;
      case 'warning':
        return t.cardWarning;
      case 'info':
        return t.cardInfo;
      default:
        return t.cardNote;
    }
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

  /** Copy-paste code for each example above, in the order shown. */
  protected readonly snippets = {
    review: `// The viewer is controlled: it emits, you update your threads, it re-renders.
@Component({
  imports: [DiffViewerComponent],
  template: \`
    <!-- replyLayout: 'quote' (default) quotes the message a reply answers; 'nested' indents the reply under it. -->
    <ui-diff-viewer [oldText]="before" [newText]="after()" language="typescript" replyLayout="nested"
      [threads]="threads()" commentable [currentUser]="me" [agents]="agents"
      (threadCreate)="create($event)"
      (messageCreate)="reply($event.thread, $event.message)"
      (threadResolve)="update($event.thread, { state: $event.state })"
      (suggestionAccept)="accept($event)"
      (agentReplyRequest)="runAgent($event)" />
  \`,
})
export class ReviewPage {
  readonly before = 'the old text';
  readonly me: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person' };
  readonly agents: DiffAuthor[] = [
    { id: 'claude', name: 'Claude', kind: 'agent', agent: { product: 'Claude Code' } },
  ];
  readonly threads = signal<readonly DiffThread[]>([]);
  readonly after = signal('the new text');

  create(event: DiffThreadCreateEvent) {
    const id = crypto.randomUUID();
    this.threads.update((all) => [...all,
      { id, anchor: event.anchor, state: 'open', messages: [{ ...event.message, id: id + '-1' }] }]);
  }

  reply(thread: DiffThread, message: DiffNewMessage) {
    // An event carries the thread as the viewer showed it: append to your current copy.
    this.threads.update((all) => all.map((t) =>
      t.id === thread.id ? { ...t, messages: [...t.messages, { ...message, id: crypto.randomUUID() }] } : t));
  }

  update(thread: DiffThread, change: Partial<DiffThread>) {
    this.threads.update((all) => all.map((t) => (t.id === thread.id ? { ...t, ...change } : t)));
  }

  accept({ thread, message, text }: DiffSuggestionAcceptEvent) {
    const before = this.after();
    this.after.set(text);
    const accepted = (m: DiffMessage): DiffMessage =>
      m.id === message.id && m.suggestion ? { ...m, suggestion: { ...m.suggestion, state: 'accepted' } } : m;
    // Mark it accepted, then re-anchor: the patch moves the lines below it.
    this.threads.update((all) => anchorThreads(
      all.map((t) => (t.id === thread.id ? { ...t, messages: t.messages.map(accepted) } : t)),
      { newText: text }, { newText: before }));
  }

  /** Call your agent; post its answer (replyTo: the message it answers) with status 'streaming' while it arrives, then 'sent'. */
  runAgent(request: DiffAgentReplyRequest) { /* … */ }
}`,
    rail: `<!-- Threads beside their lines; inline again when the viewer is narrower than 900 px. -->
<ui-diff-viewer [oldText]="before" [newText]="after" language="typescript"
  threadLayout="rail" [autoInlineBelow]="900"
  [threads]="threads()" commentable [currentUser]="me"
  (threadCreate)="create($event)"
  (messageCreate)="reply($event.thread, $event.message)" />`,
    customThread: `<ui-diff-viewer [oldText]="before" [newText]="after()" [threads]="threads()"
  commentable [currentUser]="me"
  (threadCreate)="create($event)"
  (messageCreate)="reply($event.thread, $event.message)"
  (threadResolve)="update($event.thread, { state: $event.state })"
  (suggestionAccept)="accept($event)">
  <ng-template uiDiffThread let-thread let-canWrite="canWrite" let-suggestion="suggestion"
    let-acceptBlock="acceptBlock" let-reply="reply" let-resolve="resolve" let-accept="accept">
    <!-- The viewer frames each thread (border, severity edge, resolved tint): draw inside it. -->
    <div class="grid gap-2 p-3 text-sm">
      <ui-badge variant="outline">{{ thread.severity ?? 'note' }}</ui-badge>
      @for (message of thread.messages; track message.id) {
        <b>{{ message.author.name }}</b>
        <ui-rich-text-view [value]="message.body" />
      }
      @if (canWrite) {
        @if (suggestion && acceptBlock === null) {
          <ui-button size="sm" variant="outline" (click)="accept()">Apply fix</ui-button>
        }
        <ui-button size="sm" variant="ghost" (click)="reply('Thanks, looking into it.')">Quick reply</ui-button>
        <ui-button size="sm" variant="ghost" (click)="resolve()">Done</ui-button>
      }
    </div>
  </ng-template>
</ui-diff-viewer>`,
    github: `// npx shadcn-angular add diff-viewer/github
import { GITHUB_REVIEW_FORMAT, type GitHubReview } from './components/ui/diff-viewer/addons/github';

// comments: GET /repos/{owner}/{repo}/pulls/{n}/comments
// threads:  the pull request's reviewThreads from GraphQL (for the resolved state), optional
const review: GitHubReview = { comments, threads };
const { threads, skipped } = GITHUB_REVIEW_FORMAT.read(review, {
  path: 'src/app/cart.service.ts',
  oldText: before,
  newText: after,
});
// <ui-diff-viewer [oldText]="before" [newText]="after" [threads]="threads" />`,
  };
}
