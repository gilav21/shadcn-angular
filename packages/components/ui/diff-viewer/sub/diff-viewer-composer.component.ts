import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    Injector,
    input,
    model,
    output,
    signal,
} from '@angular/core';
import type { DiffAuthor } from '../../../lib/diff-review';
import { interpolate } from '../../../lib/i18n';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { TextareaComponent } from '../../textarea';
import type { DiffViewerLocale } from '../diff-viewer.locales';
import { mentionedAgents, mentionOptions, mentionQuery, type DiffMentionQuery } from '../diff-viewer.mentions';

/** Keys that move the caret without an input event. */
const MOVES = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** What the reader posted: the text, trimmed, and the agents they mentioned. */
export interface DiffComposerSubmit {
    readonly body: string;
    readonly mentions: readonly string[];
}

/**
 * Where a review message is written: a reply, an edit of one's own message, or the first
 * message of a new thread. Ctrl/⌘+Enter posts and Escape cancels. It only emits: the viewer
 * turns a post into its own event, and the text shows in the thread once the app adds it.
 *
 * Typing `@` lists the agents it may mention (`agents`); arrows move, Enter or Tab picks,
 * Escape closes the list, and a tap picks too. Focus stays in the text field throughout, and a
 * status line announces the agent the arrows are on.
 */
@Component({
    selector: 'ui-diff-viewer-composer',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ButtonComponent, TextareaComponent],
    template: `
        <form class="grid gap-2" (submit)="submit($event)">
            <ui-textarea
                [(value)]="value"
                [rows]="3"
                [ariaLabel]="label()"
                [placeholder]="placeholder()"
                class="min-h-16 text-sm"
                (keydown)="onKeydown($event)"
                (input)="follow($event)"
                (click)="follow($event)"
                (keyup)="onKeyup($event)"
            />
            @if (options().length > 0) {
                <div data-slot="diff-viewer-mentions" role="listbox" [attr.aria-label]="t().mentionList" class="grid max-h-48 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground">
                    @for (agent of options(); track agent.id; let i = $index) {
                        <button
                            type="button"
                            role="option"
                            data-slot="diff-viewer-mention"
                            [attr.aria-selected]="i === active()"
                            [class]="optionClasses(i)"
                            (mousedown)="$event.preventDefault()"
                            (click)="pick(agent)"
                        >
                            <span class="truncate">{{ agent.name }}</span>
                            @if (agent.agent?.product; as product) {
                                <span class="truncate text-xs text-muted-foreground">{{ product }}</span>
                            }
                        </button>
                    }
                </div>
            }
            <span data-slot="diff-viewer-mention-status" class="sr-only" role="status">{{ announced() }}</span>
            <div class="flex flex-wrap items-center justify-end gap-2">
                <ui-button data-slot="diff-viewer-composer-cancel" variant="ghost" size="sm" class="pointer-coarse:min-h-11" (click)="cancelled.emit()">{{ t().cancel }}</ui-button>
                <ui-button data-slot="diff-viewer-composer-submit" type="submit" variant="outline" size="sm" class="pointer-coarse:min-h-11" [disabled]="empty()">{{ submitLabel() }}</ui-button>
            </div>
        </form>
    `,
    host: {
        '[attr.data-slot]': '"diff-viewer-composer"',
        '[class]': 'classes()',
    },
})
export class DiffViewerComposerComponent {
    /** The resolved locale dictionary of the viewer. */
    readonly t = input.required<DiffViewerLocale>();
    /** The text: what it opens with (an edited message's body, a kept draft, or empty) and what the reader types. */
    readonly value = model('');
    /** Take focus when it opens: off when it comes back with a kept draft as its thread scrolls into view. */
    readonly focusOnOpen = input(true);
    /** The accessible name of the text field. */
    readonly label = input.required<string>();
    /** Hint shown in the empty text field. */
    readonly placeholder = input('');
    /** The post button's text. */
    readonly submitLabel = input.required<string>();
    /** The agents the reader may mention with `@`; none turns the list off. */
    readonly agents = input<readonly DiffAuthor[]>([]);
    /** Extra classes merged onto the composer. */
    readonly class = input('');

    /** Posted: the text, trimmed, never empty. */
    readonly submitted = output<DiffComposerSubmit>();
    /** Cancel or Escape. */
    readonly cancelled = output<void>();

    protected readonly empty = computed(() => this.value().trim() === '');

    /** The `@` the caret is in, as last seen. */
    private readonly mention = signal<DiffMentionQuery | null>(null);
    /** Where the last mention picked or dismissed starts: that `@` lists nothing until a new one is typed. */
    private readonly settledAt = signal(-1);
    /** The option the arrows are on. */
    protected readonly active = signal(0);
    protected readonly options = computed(() => {
        const mention = this.mention();
        return mention && mention.start !== this.settledAt() ? mentionOptions(mention.query, this.agents()) : [];
    });
    protected readonly announced = computed(() => {
        const options = this.options();
        const agent = options[this.active()];
        return agent ? interpolate(this.t().mentionActive, { name: agent.name, index: this.active() + 1, total: options.length }) : '';
    });
    protected readonly classes = computed(() => cn('block min-w-0', this.class()));

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    constructor() {
        afterNextRender(() => {
            if (this.focusOnOpen()) this.element.nativeElement.querySelector('textarea')?.focus();
        });
    }

    protected submit(event: Event): void {
        event.preventDefault();
        const body = this.value().trim();
        if (body) this.submitted.emit({ body, mentions: mentionedAgents(body, this.agents()) });
    }

    /** Track the `@` at the caret as the reader types or moves it. */
    protected follow(event: Event): void {
        const field = event.target;
        if (!(field instanceof HTMLTextAreaElement)) return;
        const mention = mentionQuery(field.value, field.selectionEnd);
        if (mention?.start !== this.mention()?.start || mention?.query !== this.mention()?.query) this.active.set(0);
        if (mention === null || mention.start !== this.settledAt()) this.settledAt.set(-1);
        this.mention.set(mention);
    }

    /** Arrows and Home/End move the caret without an input event. */
    protected onKeyup(event: KeyboardEvent): void {
        if (MOVES.has(event.key) && this.options().length === 0) this.follow(event);
    }

    /** Replace the `@` being typed with the agent's name and a space (unless one follows), the caret after both. */
    protected pick(agent: DiffAuthor): void {
        const mention = this.mention();
        if (!mention) return;
        const text = this.value();
        const rest = text.slice(mention.start + 1 + mention.query.length);
        const inserted = /^\s/.test(rest) ? `@${agent.name}` : `@${agent.name} `;
        const caret = mention.start + `@${agent.name} `.length;
        const next = text.slice(0, mention.start) + inserted + rest;
        this.value.set(next);
        this.settledAt.set(mention.start);
        // ui-textarea writes through ngModel, from a promise its render queues, and that write puts the
        // caret at the end: place it after the render and after that promise.
        afterNextRender(
            () =>
                void Promise.resolve().then(() => {
                    const field = this.element.nativeElement.querySelector('textarea');
                    field?.focus();
                    field?.setSelectionRange(caret, caret);
                }),
            { injector: this.injector },
        );
    }

    protected optionClasses(index: number): string {
        return cn(
            'flex min-w-0 items-baseline gap-2 rounded-sm px-2 py-1.5 text-start text-sm outline-none hover:bg-accent pointer-coarse:min-h-11',
            index === this.active() && 'bg-accent text-accent-foreground',
        );
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (this.options().length > 0 && this.onListKey(event)) {
            event.preventDefault();
            event.stopPropagation();
        } else if (event.key === 'Escape') {
            event.stopPropagation();
            this.cancelled.emit();
        } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            this.submit(event);
        }
    }

    /** Handle a key while the list shows; `false` for a key the list leaves to the field. */
    private onListKey(event: KeyboardEvent): boolean {
        const count = this.options().length;
        switch (event.key) {
            case 'ArrowDown':
                this.active.update((index) => (index + 1) % count);
                return true;
            case 'ArrowUp':
                this.active.update((index) => (index - 1 + count) % count);
                return true;
            case 'Enter':
            case 'Tab':
                if (event.ctrlKey || event.metaKey) return false;
                this.pick(this.options()[this.active()]);
                return true;
            case 'Escape':
                this.settledAt.set(this.mention()?.start ?? -1);
                return true;
            default:
                return false;
        }
    }
}
