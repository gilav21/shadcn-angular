import { ChangeDetectionStrategy, Component, computed, input, output, type TemplateRef, type Type } from '@angular/core';
import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import type { DiffMessage } from '../../../lib/diff-review';
import { interpolate } from '../../../lib/i18n';
import { BadgeComponent } from '../../badge';
import { ButtonComponent } from '../../button';
import { IconComponent } from '../../icon';
import { TooltipDirective } from '../../tooltip';
import type { DiffViewerLocale } from '../diff-viewer.locales';
import type { DiffAvatarContext } from '../diff-viewer.types';
import { DiffViewerAvatarComponent } from './diff-viewer-avatar.component';
import { DiffViewerComposerComponent } from './diff-viewer-composer.component';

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
        class: 'diff-message grid min-w-0 grid-cols-[1.5rem_minmax(0,1fr)] gap-2',
        '[attr.data-slot]': '"diff-viewer-message"',
        '[attr.data-kind]': 'message().author.kind',
        '[attr.data-status]': 'message().status ?? "sent"',
        '[attr.data-message]': 'message().id',
    },
})
export class DiffViewerMessageComponent {
    readonly message = input.required<DiffMessage>();
    /** The resolved locale dictionary of the viewer. */
    readonly t = input.required<DiffViewerLocale>();
    /** The component rendering markdown bodies, or `null` for plain text. */
    readonly markdown = input<Type<unknown> | null>(null);
    /** The app's own avatar template (`uiDiffAvatar`), or `null` for the default. */
    readonly avatarTemplate = input<TemplateRef<DiffAvatarContext> | null>(null);
    /** The reader may answer this message. */
    readonly canReply = input(false);
    /** The reader wrote this message, so may edit or delete it. */
    readonly own = input(false);
    /** The message is open in the editor. */
    readonly editing = input(false);

    /** Reply to this message. */
    readonly replyTo = output<void>();
    /** Open the editor on this message. */
    readonly editStarted = output<void>();
    /** The edited text was saved. */
    readonly edited = output<string>();
    readonly editCancelled = output<void>();
    /** Delete was pressed. */
    readonly removed = output<void>();

    /** A message still being written, or a draft, takes no actions yet. */
    protected readonly actionable = computed(() => {
        const status = this.message().status;
        return (this.canReply() || this.own()) && status !== 'streaming' && status !== 'pending';
    });

    protected readonly replyLabel = computed(() => interpolate(this.t().replyToMessage, { name: this.message().author.name }));

    protected readonly streaming = computed(() => this.message().status === 'streaming');

    /** "Agent · Claude Code · Opus 5.5", or "Person". */
    protected readonly kindLabel = computed(() => {
        const { author } = this.message();
        const t = this.t();
        if (author.kind !== 'agent') return t.person;
        return [t.agent, author.agent?.product, author.agent?.model].filter(Boolean).join(' · ');
    });

    protected readonly time = computed(() => relativeTime(this.message().createdAt, this.t().code, Date.now()));

    protected readonly replying = computed(() => interpolate(this.t().replying, { name: this.message().author.name }));

    protected readonly avatarContext = computed<DiffAvatarContext>(() => {
        const { author } = this.message();
        return { $implicit: author, author };
    });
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
