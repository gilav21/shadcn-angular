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
/** The `@` at the caret, with the text before it (which tells one `@` at an offset from another). */
interface CaretMention extends DiffMentionQuery {
    readonly lead: string;
}
/** The rest of the word the caret is in, which a pick replaces with the name. */
const WORD_TAIL = /^[\p{L}\p{N}_]*/u;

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
                (focusout)="closeList()"
                (compositionend)="onCompositionEnd()"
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
                <ui-button data-slot="diff-viewer-composer-cancel" variant="ghost" size="sm" class="pointer-coarse:min-h-11 pointer-coarse:min-w-11" (click)="cancelled.emit()">{{ t().cancel }}</ui-button>
                <ui-button data-slot="diff-viewer-composer-submit" type="submit" variant="outline" size="sm" class="pointer-coarse:min-h-11 pointer-coarse:min-w-11" [disabled]="empty()">{{ submitLabel() }}</ui-button>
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
    private readonly mention = signal<CaretMention | null>(null);
    /**
     * The mention last picked (its name) or dismissed (its query): its `@` lists nothing while the
     * text before it is unchanged and what follows still starts with that, so typing on after a pick
     * or Escape keeps the list shut, and erasing back past it opens it again.
     */
    private readonly settled = signal<CaretMention | null>(null);
    /** A composition just ended, and the key that ended it (if any) has not yet been handled. */
    private composed = false;
    /** The agents picked from the list, by their `@`: where two names fit that `@`, the picked one is meant. */
    private readonly picks = new Map<number, { readonly id: string; readonly name: string; readonly lead: string }>();
    /** The option the arrows are on, as last moved. */
    private readonly moved = signal(0);
    protected readonly options = computed(() => {
        const mention = this.mention();
        return mention && !this.isSettled(mention) ? mentionOptions(mention.query, this.agents()) : [];
    });
    /** The option the arrows are on, within the list even after `[agents]` shrank under it. */
    protected readonly active = computed(() => Math.min(this.moved(), this.options().length - 1));
    protected readonly announced = computed(() => {
        const options = this.options();
        const agent = options.at(this.active());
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
        const text = this.value();
        const body = text.trim();
        if (body) this.submitted.emit({ body, mentions: mentionedAgents(text, this.agents(), this.livePicks(text)) });
    }

    /** Track the `@` at the caret as the reader types or moves it. */
    protected follow(event: Event): void {
        const field = event.target;
        if (!(field instanceof HTMLTextAreaElement)) return;
        const found = mentionQuery(field.value, field.selectionEnd);
        const mention = found && { ...found, lead: field.value.slice(0, found.start) };
        if (mention?.start !== this.mention()?.start || mention?.query !== this.mention()?.query) this.moved.set(0);
        // Leaving the closed @ (or erasing it) forgets it: an @ typed there again lists anew.
        if (mention?.start !== this.settled()?.start) this.settled.set(null);
        this.mention.set(mention);
    }

    /**
     * A composition ended. Safari sends the key that ended it right after, no longer composing, so
     * that one key is skipped; one ended by a click sends none, so the skip lapses a task later.
     */
    protected onCompositionEnd(): void {
        this.composed = true;
        setTimeout(() => (this.composed = false));
    }

    /** Focus left the field: the list goes with it (a tap on an option keeps focus, so it still picks). */
    protected closeList(): void {
        this.mention.set(null);
    }

    /** Arrows, Home/End and Page keys move the caret without an input event (Up/Down only when the list is shut). */
    protected onKeyup(event: KeyboardEvent): void {
        this.composed = false;
        if (MOVES.has(event.key)) this.follow(event);
    }

    /**
     * Replace the `@` being typed, and the rest of the word the caret is in, with the agent's name
     * and a space (unless one follows), the caret after both.
     */
    protected pick(agent: DiffAuthor): void {
        const mention = this.mention();
        const field = this.element.nativeElement.querySelector('textarea');
        if (!mention) return;
        // The field's own text: the offsets came from it, and the model can trail it (IME composition).
        const text = field?.value ?? this.value();
        const after = text.slice(mention.start + 1 + mention.query.length);
        const rest = after.slice(WORD_TAIL.exec(after)?.[0].length ?? 0);
        // A space or tab already there serves; a line break keeps the caret on this line, after a space.
        const inserted = /^[ \t]/.test(rest) ? `@${agent.name}` : `@${agent.name} `;
        const caret = mention.start + `@${agent.name} `.length;
        this.value.set(text.slice(0, mention.start) + inserted + rest);
        const lead = text.slice(0, mention.start);
        this.picks.set(mention.start, { id: agent.id, name: agent.name, lead });
        this.settled.set({ start: mention.start, query: agent.name, lead });
        this.mention.set({ start: mention.start, query: `${agent.name} `, lead });
        // ui-textarea writes through ngModel, from a promise its render queues, and that write puts the
        // caret at the end: place it after the render and after that promise.
        afterNextRender(
            () =>
                void Promise.resolve().then(() => {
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
        // A key that ends an IME composition is the IME's, not the list's or the form's. Safari fires
        // that keydown after compositionend, when isComposing is already false.
        if (event.isComposing || this.composed) return;
        // The caret may have moved with no key we follow (⌘←, Ctrl+A, a touch handle): read it again.
        if (this.mention() !== null) this.follow(event);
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
                this.moved.set((this.active() + 1) % count);
                return true;
            case 'ArrowUp':
                this.moved.set((this.active() - 1 + count) % count);
                return true;
            case 'Enter':
            case 'Tab':
                // Ctrl/⌘+Enter still posts, and Shift+Tab still leaves the field.
                if (event.ctrlKey || event.metaKey || event.shiftKey) return false;
                this.pick(this.options()[this.active()]);
                return true;
            case 'Escape':
                this.settled.set(this.mention());
                return true;
            default:
                return false;
        }
    }

    /** The picks still standing in `text`: the text before their `@` unchanged, and their name still there. */
    private livePicks(text: string): Map<number, string> {
        const live = new Map<number, string>();
        for (const [start, pick] of this.picks) {
            if (text.slice(0, start) === pick.lead && text.startsWith(`@${pick.name}`, start)) live.set(start, pick.id);
        }
        return live;
    }

    /** `mention` still continues the one last picked or dismissed at its `@`. */
    private isSettled(mention: CaretMention): boolean {
        const settled = this.settled();
        return (
            settled !== null &&
            settled.start === mention.start &&
            settled.lead === mention.lead &&
            mention.query.toLowerCase().startsWith(settled.query.toLowerCase())
        );
    }
}
