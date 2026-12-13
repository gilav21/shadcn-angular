import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    input,
    model,
    output,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { TextareaComponent } from '../../textarea';
import type { DiffViewerLocale } from '../diff-viewer.locales';

/** What the reader posted: the text, trimmed, and the agents they mentioned. */
export interface DiffComposerSubmit {
    readonly body: string;
    readonly mentions: readonly string[];
}

/**
 * Where a review message is written: a reply, an edit of one's own message, or the first
 * message of a new thread. Ctrl/⌘+Enter posts and Escape cancels. It only emits: the viewer
 * turns a post into its own event, and the text shows in the thread once the app adds it.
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
            />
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
    /** Extra classes merged onto the composer. */
    readonly class = input('');

    /** Posted: the text, trimmed, never empty. */
    readonly submitted = output<DiffComposerSubmit>();
    /** Cancel or Escape. */
    readonly cancelled = output<void>();

    protected readonly empty = computed(() => this.value().trim() === '');
    protected readonly classes = computed(() => cn('block min-w-0', this.class()));

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

    constructor() {
        afterNextRender(() => {
            if (this.focusOnOpen()) this.element.nativeElement.querySelector('textarea')?.focus();
        });
    }

    protected submit(event: Event): void {
        event.preventDefault();
        const body = this.value().trim();
        if (body) this.submitted.emit({ body, mentions: [] });
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.cancelled.emit();
        } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            this.submit(event);
        }
    }
}
