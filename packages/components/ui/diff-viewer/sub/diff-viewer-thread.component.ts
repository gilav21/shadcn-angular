import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    Injector,
    input,
    effect,
    linkedSignal,
    signal,
    type OnInit,
    type TemplateRef,
    type Type,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { knownSeverity, type DiffAnchor, type DiffMessage, type DiffSeverity, type DiffThread } from '../../../lib/diff-review';
import { interpolate } from '../../../lib/i18n';
import { cn } from '../../../lib/utils';
import { BadgeComponent } from '../../badge';
import { ButtonComponent } from '../../button';
import { IconComponent } from '../../icon';
import type { DiffViewerLocale } from '../diff-viewer.locales';
import type { DiffAvatarContext, DiffThreadContext } from '../diff-viewer.types';
import { DiffViewerComposerComponent, type DiffComposerSubmit } from './diff-viewer-composer.component';
import { postedBody } from '../diff-viewer.utils';
import { DiffViewerMessageComponent, type DiffSuggestionView } from './diff-viewer-message.component';

/**
 * One review thread: a header (severity, the lines it points at, its state) and the
 * conversation. A resolved thread folds to its header until "Show"; an outdated one shows the
 * code it was written against. Placement (inline under its line, or in the rail) is the
 * viewer's: the thread is the same in both.
 */
@Component({
    selector: 'ui-diff-viewer-thread',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet, BadgeComponent, ButtonComponent, IconComponent, DiffViewerComposerComponent, DiffViewerMessageComponent],
    templateUrl: './diff-viewer-thread.component.html',
    styleUrl: './diff-viewer-thread.component.css',
    host: {
        '[attr.data-slot]': '"diff-viewer-thread"',
        '[attr.data-thread]': 'thread().id',
        '[attr.data-mark]': 'mark()',
        '[attr.data-state]': 'thread().state',
        '[attr.data-outdated]': 'thread().outdated ? "" : null',
        '[attr.data-current]': 'current() ? "" : null',
        '[class]': 'classes()',
        '(focusin)': 'onFocusIn()',
        '(focusout)': 'onFocusOut($event)',
    },
})
export class DiffViewerThreadComponent implements OnInit {
    /** The thread and its actions, as the viewer builds them. */
    readonly context = input.required<DiffThreadContext>();
    /** The resolved locale dictionary of the viewer. */
    readonly t = input.required<DiffViewerLocale>();
    /** The component rendering markdown bodies, or `null` for plain text. */
    readonly markdown = input<Type<unknown> | null>(null);
    /** The app's own avatar template (`uiDiffAvatar`), or `null` for the default. */
    readonly avatarTemplate = input<TemplateRef<DiffAvatarContext> | null>(null);
    /** The app's own thread template (`uiDiffThread`), rendered in the frame in place of the default conversation. */
    readonly template = input<TemplateRef<DiffThreadContext> | null>(null);
    /** Thread navigation last went here. */
    readonly current = input(false);
    /** Extra classes merged onto the thread. */
    readonly class = input('');

    protected readonly thread = computed(() => this.context().thread);
    protected readonly resolved = computed(() => this.thread().state === 'resolved');

    /**
     * The conversation shown: the same object while its thread changes, a new one once an app that
     * swaps the diff's file gives another thread the id this component is kept by.
     */
    private readonly conversation = linkedSignal<DiffThread, object>({
        source: this.thread,
        computation: (thread, previous) => (previous && sameConversation(previous.source, thread) ? previous.value : {}),
    });
    private readonly foldInputs = computed(() => ({ resolved: this.resolved(), conversation: this.conversation() }));

    /** A resolved thread folds to its header; a thread resolved or reopened later folds or opens again. */
    protected readonly expanded = linkedSignal({ source: this.foldInputs, computation: ({ resolved }) => !resolved });

    /** The colour key: the severity of an open thread, `none` without one, `resolved` once resolved. */
    protected readonly mark = computed(() => (this.resolved() ? 'resolved' : (knownSeverity(this.thread().severity) ?? 'none')));

    protected readonly severityLabel = computed(() => {
        const severity = knownSeverity(this.thread().severity);
        return severity ? severityName(this.t(), severity) : '';
    });

    protected readonly linesLabel = computed(() => anchorLabel(this.t(), this.thread().anchor));

    /** The selected text a column anchor points at, quoted in the header. */
    protected readonly quote = computed(() => selectedText(this.thread().anchor));

    protected readonly countLabel = computed(() => {
        const count = this.thread().messages.length;
        return count === 1 ? this.t().messagesOne : interpolate(this.t().messagesMany, { count });
    });

    /** The region's name: who opened it, severity, lines, state. */
    protected readonly label = computed(() => {
        const t = this.t();
        const thread = this.thread();
        const first = thread.messages[0]?.author;
        const details = [
            this.severityLabel(),
            this.linesLabel(),
            this.resolved() ? t.resolved : t.open,
            thread.outdated ? t.outdated : '',
        ].filter(Boolean);
        if (!first) return interpolate(t.threadLabelNoAuthor, { details: details.join(', ') });
        return interpolate(t.threadLabel, { author: `${first.name} (${authorKind(t, first.kind)})`, details: details.join(', ') });
    });

    protected readonly classes = computed(() => cn('diff-thread block min-w-0', this.class()));

    /** Open composers by thread id, kept by the viewer so they outlive this component. */
    readonly drafts = input<Map<string, DiffThreadDraft>>(new Map());
    /** The time messages are dated against. */
    readonly now = input(Date.now());

    /** The reply composer is open. */
    protected readonly replying = linkedSignal({ source: this.conversation, computation: () => false });
    protected readonly replyTargetId = linkedSignal<object, string | null>({ source: this.conversation, computation: () => null });
    /** The message the open reply answers, or `null` for the thread as a whole: a message deleted meanwhile cannot be answered. */
    protected readonly replyTarget = computed(() => this.thread().messages.find((message) => message.id === this.replyTargetId()) ?? null);
    /** The id of the reader's message open in the editor. */
    protected readonly editing = linkedSignal<object, string | null>({ source: this.conversation, computation: () => null });
    protected readonly replyText = linkedSignal({ source: this.conversation, computation: () => '' });
    /** What the reader typed in each message they opened to edit, by message id: opening another keeps it. */
    protected readonly editTexts = linkedSignal<object, ReadonlyMap<string, string>>({ source: this.conversation, computation: () => new Map() });
    /** A composer takes focus when the reader opens it, not when it comes back with a kept draft. */
    protected readonly focusComposer = signal(true);

    /** Keep what is open and typed, for when a virtualized body destroys this thread and builds it again. */
    protected readonly keepDraft = effect(() => {
        const id = this.context().thread.id;
        const draft: DiffThreadDraft = {
            thread: this.context().thread,
            replying: this.replying(),
            replyTo: this.replyTargetId(),
            replyText: this.replyText(),
            editing: this.editing(),
            editTexts: this.editTexts(),
        };
        if (draft.replying || draft.editing !== null || draft.editTexts.size > 0) this.drafts().set(id, draft);
        else this.drafts().delete(id);
    });

    protected readonly replyTargetLabel = computed(() => {
        const target = this.replyTarget();
        return target ? interpolate(this.t().replyTo, { name: target.author.name }) : '';
    });

    /** The message that `message`, at `index`, answers; `null` when it is the one right above, where its place says so. */
    protected answeredBy(message: DiffMessage, index: number): DiffMessage | null {
        const { messages } = this.thread();
        const at = message.replyTo === undefined ? -1 : messages.findIndex(({ id }) => id === message.replyTo);
        return at >= 0 && at < index - 1 ? messages[at] : null;
    }

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    /** Focus is in the thread: set on focus in, cleared when the reader moves it elsewhere. */
    private holdsFocus = false;

    /**
     * The app answers an action with new threads, which can remove the pressed control (Resolve
     * folds the thread, Delete removes the message). Focus would fall to the page: put it on what
     * the thread still shows, so the keyboard keeps its place.
     */
    protected readonly keepFocus = effect(() => {
        this.context();
        afterNextRender(() => this.restoreFocus(), { injector: this.injector });
    });

    ngOnInit(): void {
        const draft = this.drafts().get(this.context().thread.id);
        // An app reusing the viewer for another file may reuse the id: a draft returns only to its own thread.
        if (!draft || !sameConversation(draft.thread, this.context().thread)) return;
        this.focusComposer.set(false);
        this.replying.set(draft.replying);
        this.replyTargetId.set(draft.replyTo);
        this.replyText.set(draft.replyText);
        this.editing.set(draft.editing);
        this.editTexts.set(draft.editTexts);
    }

    protected onFocusIn(): void {
        this.holdsFocus = true;
    }

    protected onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        if (next instanceof Node && this.element.nativeElement.contains(next)) return;
        const from = event.target;
        if (next !== null || !(from instanceof Element)) {
            this.holdsFocus = false;
            return;
        }
        // Focus went nowhere: the reader clicked page text, or a re-render removed the focused
        // control. Only the second leaves the thread its claim on focus.
        // The window losing focus leaves the control focused: that keeps the claim too.
        queueMicrotask(() => {
            if (from.isConnected && document.activeElement !== from) this.holdsFocus = false;
        });
    }

    private restoreFocus(): void {
        const active = document.activeElement;
        if (!this.holdsFocus || (active !== null && active !== document.body)) return;
        const root = this.element.nativeElement;
        const target = ['diff-viewer-resolve', 'diff-viewer-reopen', 'diff-viewer-thread-toggle', 'diff-viewer-reply']
            .map((slot) => root.querySelector<HTMLElement>(`[data-slot="${slot}"] button`))
            .find((button) => button !== null);
        // A projected thread has none of the default's controls: its frame keeps the keyboard in the thread.
        (target ?? root.querySelector<HTMLElement>('[data-slot="diff-viewer-thread-frame"]'))?.focus();
    }

    /** Where a message's suggestion stands; only the thread's actionable one is `active`. */
    protected suggestionState(message: DiffMessage): DiffSuggestionView | null {
        const suggestion = message.suggestion;
        if (!suggestion) return null;
        if (suggestion.state !== 'open') return suggestion.state;
        if (message.status !== undefined && message.status !== 'sent') return 'pending';
        return message === this.context().suggestion ? 'active' : 'revised';
    }

    /** Why Accept (D13: an outline button with a green accent) is disabled, or `''` when it is not. */
    protected readonly acceptReason = computed(() => {
        const block = this.context().acceptBlock;
        if (block === 'old-side') return this.t().suggestionOldSide;
        return block === 'stale' ? this.t().suggestionStale : '';
    });

    /** The reader wrote `message`. */
    protected own(message: DiffMessage): boolean {
        return this.context().canWrite && message.author.id === this.context().currentUser?.id;
    }

    protected openReply(target: DiffMessage | null): void {
        this.focusComposer.set(true);
        this.replyTargetId.set(target?.id ?? null);
        this.replying.set(true);
    }

    protected startEdit(message: DiffMessage): void {
        this.focusComposer.set(true);
        this.editing.set(message.id);
    }

    protected keepEdit(id: string, text: string): void {
        this.editTexts.update((texts) => new Map(texts).set(id, text));
    }

    /** Post the reply. Nothing shows in the thread until the app passes it back (D2). */
    protected postReply(posted: DiffComposerSubmit): void {
        this.context().reply(posted.body, { replyTo: this.replyTarget()?.id, mentions: posted.mentions });
        this.closeReply();
    }

    protected closeReply(): void {
        this.replying.set(false);
        this.replyTargetId.set(null);
        this.replyText.set('');
        this.focusSlot('diff-viewer-reply');
    }

    protected saveEdit(message: DiffMessage, posted: DiffComposerSubmit): void {
        // The composer trims what it posts: an untouched body with a trailing newline is no edit.
        if (postedBody(posted.body) !== postedBody(message.body)) this.context().edit(message, posted.body, { mentions: posted.mentions });
        this.closeEdit(message);
    }

    protected closeEdit(message: DiffMessage): void {
        this.editing.set(null);
        this.editTexts.update((texts) => new Map(Array.from(texts).filter(([id]) => id !== message.id)));
        afterNextRender(
            () => {
                // Matched by dataset, not a selector built from the id: an app's id may hold a quote.
                const messages = this.element.nativeElement.querySelectorAll<HTMLElement>('[data-message]');
                const shown = Array.from(messages).find((element) => element.dataset['message'] === message.id);
                shown?.querySelector<HTMLElement>('[data-slot="diff-viewer-edit"] button')?.focus();
            },
            { injector: this.injector },
        );
    }

    /** Give focus back to a control once it renders again, so the keyboard is not dropped to the page. */
    private focusSlot(slot: string): void {
        afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>(`[data-slot="${slot}"] button`)?.focus(), {
            injector: this.injector,
        });
    }
}

/** A thread's open composers and their text. */
export interface DiffThreadDraft {
    /** The thread it was typed in: {@link sameConversation} tells it from another under its id. */
    readonly thread: DiffThread;
    readonly replying: boolean;
    readonly replyTo: string | null;
    readonly replyText: string;
    readonly editing: string | null;
    readonly editTexts: ReadonlyMap<string, string>;
}

/**
 * Whether two threads of one id are one conversation at two moments. A message id is not enough: a
 * linter's log numbers its findings per file. So a message both hold must keep its words and its time,
 * or, where it was edited or the log dated anew by a read, one of them on the same code. Without such a
 * message (its id was the app's until the host gave one), the words must be the same on the same code.
 * In doubt it is one conversation: what the reader has typed is not thrown away.
 */
function sameConversation(a: DiffThread, b: DiffThread): boolean {
    const ids = new Map(a.messages.map((message) => [message.id, message]));
    const shared = b.messages.find((message) => ids.has(message.id));
    const x = shared ? ids.get(shared.id) : a.messages.at(0);
    const y = shared ?? b.messages.at(0);
    const sameCode = a.anchor.text === b.anchor.text;
    const sameWords = x?.body === y?.body;
    const sameTime = shared !== undefined && x?.createdAt === y?.createdAt;
    return sameCode ? sameWords || sameTime : sameWords && sameTime;
}

/** "Person" or "Agent". */
const authorKind = (t: DiffViewerLocale, kind: 'person' | 'agent'): string => (kind === 'agent' ? t.agent : t.person);

/** The localized name of a severity. */
export function severityName(t: DiffViewerLocale, severity: DiffSeverity): string {
    if (severity === 'error') return t.severityError;
    return severity === 'warning' ? t.severityWarning : t.severityInfo;
}

/** "new line 12", "old lines 3–5". */
export function anchorLabel(t: DiffViewerLocale, anchor: Pick<DiffAnchor, 'side' | 'startLine' | 'endLine'>): string {
    const side = anchor.side === 'old' ? t.sideOld : t.sideNew;
    if (anchor.endLine <= anchor.startLine) return interpolate(t.lineOne, { side, line: anchor.startLine });
    return interpolate(t.lineRange, { side, start: anchor.startLine, end: anchor.endLine });
}

/** The text a column anchor selects inside its lines, or `''` for a whole-line anchor. */
export function selectedText(anchor: DiffAnchor): string {
    if (anchor.startColumn === undefined && anchor.endColumn === undefined) return '';
    const lines = anchor.text.split(/\r\n|\r|\n/);
    const last = lines.length - 1;
    return lines
        .map((line, i) => {
            const from = i === 0 ? (anchor.startColumn ?? 0) : 0;
            const to = i === last ? (anchor.endColumn ?? line.length) : line.length;
            return line.slice(from, to);
        })
        .join('\n');
}
