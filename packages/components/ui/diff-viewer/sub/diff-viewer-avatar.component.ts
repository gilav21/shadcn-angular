import { ChangeDetectionStrategy, Component, computed, input, viewChild } from '@angular/core';
import type { DiffAuthor } from '../../../lib/diff-review';
import { cn } from '../../../lib/utils';
import { AvatarComponent, AvatarFallbackComponent, AvatarImageComponent } from '../../avatar';
import { IconComponent } from '../../icon';

/**
 * An author's avatar (D14). A person is a circle: their picture, else their initials. An agent
 * always reads as an agent: a rounded square showing the default agent avatar (a bot), or its
 * picture with an agent badge in the corner, so a face never passes for a person. A picture
 * that fails to load falls back the same way.
 */
@Component({
    selector: 'ui-diff-viewer-avatar',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AvatarComponent, AvatarImageComponent, AvatarFallbackComponent, IconComponent],
    template: `
        <ui-avatar [class]="avatarClasses()">
            @if (author().avatarUrl; as url) {
                <ui-avatar-image [src]="url" alt="" />
            }
            <ui-avatar-fallback [class]="fallbackClasses()">
                @if (agent()) {
                    <ui-icon data-slot="diff-viewer-agent-icon" name="bot-message-square" size="xs" aria-hidden="true" />
                } @else {
                    <span data-slot="diff-viewer-initials" aria-hidden="true">{{ initials() }}</span>
                }
            </ui-avatar-fallback>
        </ui-avatar>
        @if (badged()) {
            <span data-slot="diff-viewer-agent-badge" class="diff-agent-badge" aria-hidden="true">
                <ui-icon name="bot-message-square" class="size-2" />
            </span>
        }
    `,
    host: {
        class: 'relative inline-flex shrink-0',
        '[attr.data-slot]': '"diff-viewer-avatar"',
        '[attr.data-kind]': 'author().kind',
    },
    styleUrl: './diff-viewer-avatar.component.css',
})
export class DiffViewerAvatarComponent {
    /** Whose avatar to draw. */
    readonly author = input.required<DiffAuthor>();
    /** Extra classes merged onto the avatar. */
    readonly class = input('');

    private readonly avatar = viewChild(AvatarComponent);

    protected readonly agent = computed(() => this.author().kind === 'agent');

    /** An agent's own picture gets the badge; a failed one shows the bot, which needs none. */
    protected readonly badged = computed(() => this.agent() && !!this.author().avatarUrl && this.avatar()?.status() !== 'error');

    protected readonly initials = computed(() => initialsOf(this.author().name));

    protected readonly avatarClasses = computed(() =>
        cn('size-6 text-[0.625rem] font-medium', this.agent() ? 'rounded-md' : 'rounded-full', this.class()),
    );

    protected readonly fallbackClasses = computed(() =>
        cn(this.agent() ? 'rounded-md bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] text-primary' : 'rounded-full'),
    );
}

/** Up to two initials, from the first and last words of a name, in any script. */
export function initialsOf(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return '?';
    const first = Array.from(words[0])[0] ?? '';
    const last = words.length > 1 ? (Array.from(words.at(-1) ?? '')[0] ?? '') : '';
    return (first + last).toUpperCase();
}
