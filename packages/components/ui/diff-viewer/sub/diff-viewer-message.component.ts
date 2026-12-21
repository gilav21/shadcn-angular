import { ChangeDetectionStrategy, Component, computed, input, output, type TemplateRef, type Type } from '@angular/core';
import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { selectionReplaced, type DiffAnchor, type DiffAuthor, type DiffMessage } from '../../../lib/diff-review';
import { interpolate } from '../../../lib/i18n';
import { splitLines } from '../../../lib/text-diff';
import { cn } from '../../../lib/utils';
import { BadgeComponent } from '../../badge';
import { ButtonComponent } from '../../button';
import { IconComponent } from '../../icon';
import { TooltipDirective } from '../../tooltip';
import type { DiffViewerLocale } from '../diff-viewer.locales';
import type { DiffAvatarContext } from '../diff-viewer.types';
import { DiffViewerAvatarComponent } from './diff-viewer-avatar.component';
import { DiffViewerComposerComponent, type DiffComposerSubmit } from './diff-viewer-composer.component';

/**
 * One message of a review thread: the author's avatar, name and kind (an agent with its product
 * and model), when it was written, and its markdown body. A message still `streaming` shows its
 * text as it arrives, unparsed, with "<agent> is replying…"; it turns into markdown once complete.
 */
@Component({
    selector: 'ui-diff-viewer-message',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        NgComponentOutlet,
        NgTemplateOutlet,
        BadgeComponent,
        ButtonComponent,
        IconComponent,
        TooltipDirective,
        DiffViewerAvatarComponent,
        DiffViewerComposerComponent,
    ],
    templateUrl: './diff-viewer-message.component.html',
    styleUrl: './diff-viewer-message.component.css',
    host: {
        '[class]': 'classes()',
        '[attr.data-slot]': '"diff-viewer-message"',
        // Focusable by script only: pressing a reply's quote moves the reader to the message it answers.
        tabindex: '-1',
        '[attr.data-kind]': 'message().author.kind',
        '[attr.data-status]': 'message().status ?? "sent"',
        '[attr.data-message]': 'message().id',
    },
})
export class DiffViewerMessageComponent {
    /** The message to show. */
    readonly message = input.required<DiffMessage>();
    /** Extra classes merged onto the message. */
    readonly class = input('');
    /** The resolved locale dictionary of the viewer. */
    readonly t = input.required<DiffViewerLocale>();
    /** The component rendering markdown bodies, or `null` for plain text. */
    readonly markdown = input<Type<unknown> | null>(null);
    /** The app's own avatar template (`uiDiffAvatar`), or `null` for the default. */
    readonly avatarTemplate = input<TemplateRef<DiffAvatarContext> | null>(null);
    /** The earlier message this one answers, named and quoted above the body. */
    readonly answers = input<DiffMessage | null>(null);
    /** It sits under the message it answers: only a screen reader still needs that said. */
    readonly placed = input(false);
    /** The reader may answer this message. */
    readonly canReply = input(false);
    /** The reader wrote this message, so may edit or delete it. */
    readonly own = input(false);
    /** The message is open in the editor. */
    readonly editing = input(false);
    /** The editor's kept text, or `null` to open on the body. */
    readonly draft = input<string | null>(null);
    /** The editor takes focus when it opens. */
    readonly focusEdit = input(true);
    /** The time the message is dated against. */
    readonly now = input(Date.now());
    /** The anchor of the thread, which a suggestion replaces. */
    readonly anchor = input<DiffAnchor | null>(null);
    /**
     * Where this message's suggestion stands: `active` (the thread's actionable one), `revised`
     * (an open one a later suggestion replaced), `pending` (still being written), `accepted` or
     * `declined`; `null` without one.
     */
    readonly suggestionState = input<DiffSuggestionView | null>(null);
    /** The agents the reader may mention with `@` while editing. */
    readonly agents = input<readonly DiffAuthor[]>([]);

    /** Reply to this message. */
    readonly replyTo = output<void>();
    /** Show the message this one answers, by id. */
    readonly showAnswered = output<string>();
    /** Open the editor on this message. */
    readonly editStarted = output<void>();
    /** The edited text was saved. */
    readonly edited = output<DiffComposerSubmit>();
    /** The edit was cancelled. */
    readonly editCancelled = output<void>();
    /** The reader typed in the editor. */
    readonly draftChange = output<string>();
    /** Delete was pressed. */
    readonly removed = output<void>();

    /** A message still being written, or a draft, takes no actions yet. */
    protected readonly actionable = computed(() => {
        const status = this.message().status;
        return (this.canReply() || this.own()) && status !== 'streaming' && status !== 'pending';
    });

    /** The suggestion as a small diff: the anchored lines out, the lines they would become in. */
    protected readonly preview = computed(() => {
        const suggestion = this.message().suggestion;
        const anchor = this.anchor();
        return suggestion && anchor ? suggestionPreview(anchor, suggestion.text) : null;
    });

    protected readonly suggestionLabel = computed(() => {
        const t = this.t();
        const state = this.suggestionState();
        if (state === 'accepted') return t.suggestionAccepted;
        if (state === 'declined') return t.suggestionDeclined;
        return state === 'revised' ? t.suggestionRevised : '';
    });

    protected readonly answersLabel = computed(() => interpolate(this.t().replyTo, { name: this.answers()?.author.name ?? '' }));
    protected readonly firstWords = firstWords;

    protected readonly replyLabel = computed(() => interpolate(this.t().replyToMessage, { name: this.message().author.name }));

    protected readonly classes = computed(() => cn('diff-message grid min-w-0 grid-cols-[1.5rem_minmax(0,1fr)] gap-2', this.class()));

    protected readonly streaming = computed(() => this.message().status === 'streaming');

    /** "Agent · Claude Code · Opus 5.5", or "Person". */
    protected readonly kindLabel = computed(() => {
        const { author } = this.message();
        const t = this.t();
        if (author.kind !== 'agent') return t.person;
        return [t.agent, author.agent?.product, author.agent?.model].filter(Boolean).join(' · ');
    });

    protected readonly time = computed(() => relativeTime(this.message().createdAt, this.t().code, this.now()));

    protected readonly replying = computed(() => interpolate(this.t().replying, { name: this.message().author.name }));

    protected readonly avatarContext = computed<DiffAvatarContext>(() => {
        const { author } = this.message();
        return { $implicit: author, author };
    });
}

/** A body's first line of text, enough to recognise it by: no quote, comment or fence, nor heading, list, link, bold or code marks. */
function firstWords(body: string): string {
    const line = body.split(/\r\n|\r|\n/).find((text) => text.trim() !== '' && !/^\s*(?:`{3}|~{3}|>|<!--)/.test(text)) ?? '';
    return line
        .slice(0, 500)
        .replace(/^\s*(?:#{1,6}|[-*+]|\d+[.)])\s+/, '')
        .replace(/!?\[([^[\]]*)\]\([^()]*\)/g, '$1')
        .replace(/\*\*|`/g, '')
        .trim();
}

/** How a message's suggestion shows. */
export type DiffSuggestionView = 'active' | 'revised' | 'pending' | 'accepted' | 'declined';

/**
 * The lines a suggestion takes out and puts in. A line anchor swaps whole lines; a column anchor
 * replaces only the selection, so the lines it touches are shown as they would read after it.
 */
export function suggestionPreview(anchor: DiffAnchor, replacement: string): { removed: string[]; added: string[] } {
    const removed = anchor.text.split(/\r\n|\r|\n/);
    const selection = anchor.startColumn !== undefined || anchor.endColumn !== undefined;
    if (!selection) return { removed, added: splitLines(replacement) };
    return { removed, added: selectionReplaced(anchor, replacement).split(/\r\n|\r|\n/) };
}

const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 365 * 24 * 3600],
    ['month', 30 * 24 * 3600],
    ['week', 7 * 24 * 3600],
    ['day', 24 * 3600],
    ['hour', 3600],
    ['minute', 60],
];

/** "2 hours ago", "just now" in the viewer's language; `''` for a time that does not parse. */
export function relativeTime(iso: string, locale: string, now: number): string {
    const at = Date.parse(iso);
    if (Number.isNaN(at)) return '';
    const seconds = Math.round((at - now) / 1000);
    const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    for (const [unit, size] of UNITS) {
        if (Math.abs(seconds) >= size) return format.format(Math.trunc(seconds / size), unit);
    }
    return format.format(0, 'second');
}
