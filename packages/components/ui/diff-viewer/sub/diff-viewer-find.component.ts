import { ChangeDetectionStrategy, Component, computed, input, model, output, viewChild } from '@angular/core';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { IconComponent } from '../../icon';
import { InputComponent } from '../../input';
import { TooltipDirective } from '../../tooltip';
import type { DiffViewerLocale } from '../diff-viewer.locales';
import { ImeKeys } from '../diff-viewer.utils';

/**
 * The find bar of `ui-diff-viewer`: the search field, Match case and Whole word, the "3 of 17"
 * position (a live region), previous / next, and close. Enter goes to the next match, Shift+Enter
 * to the previous one, Escape closes. The viewer owns the search; this bar only edits its terms.
 */
@Component({
    selector: 'ui-diff-viewer-find',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ButtonComponent, IconComponent, InputComponent, TooltipDirective],
    template: `
        <div role="search" class="flex flex-wrap items-center gap-1" (keydown)="onKeydown($event)" (keyup)="ime.up()" (compositionend)="ime.end()">
            <ui-input
                data-slot="diff-viewer-find-input"
                type="text"
                class="h-8 w-full min-w-0 text-sm sm:w-56 pointer-coarse:min-h-11"
                [ariaLabel]="t().find"
                [placeholder]="t().findPlaceholder"
                [value]="query()"
                (valueChange)="query.set($event)"
            />
            <span class="inline-flex" [uiTooltip]="t().matchCase">
                <ui-button
                    data-slot="diff-viewer-find-case"
                    variant="ghost"
                    size="icon-sm"
                    class="pointer-coarse:size-11 aria-pressed:bg-muted aria-pressed:text-foreground"
                    [ariaLabel]="t().matchCase"
                    [aria-pressed]="matchCase()"
                    (click)="matchCase.set(!matchCase())"
                ><ui-icon name="case-upper" size="sm" /></ui-button>
            </span>
            <span class="inline-flex" [uiTooltip]="t().wholeWord">
                <ui-button
                    data-slot="diff-viewer-find-word"
                    variant="ghost"
                    size="icon-sm"
                    class="pointer-coarse:size-11 aria-pressed:bg-muted aria-pressed:text-foreground"
                    [ariaLabel]="t().wholeWord"
                    [aria-pressed]="wholeWord()"
                    (click)="wholeWord.set(!wholeWord())"
                ><ui-icon name="whole-word" size="sm" /></ui-button>
            </span>
            <span data-slot="diff-viewer-find-status" role="status" aria-live="polite" aria-atomic="true" class="min-w-16 text-xs tabular-nums text-muted-foreground">{{ status() }}</span>
            <span class="inline-flex" [uiTooltip]="t().previousMatch">
                <ui-button
                    data-slot="diff-viewer-find-previous"
                    variant="ghost"
                    size="icon-sm"
                    class="pointer-coarse:size-11"
                    [ariaLabel]="t().previousMatch"
                    [disabled]="!navigable()"
                    (click)="previous.emit()"
                ><ui-icon name="arrow-up" size="sm" /></ui-button>
            </span>
            <span class="inline-flex" [uiTooltip]="t().nextMatch">
                <ui-button
                    data-slot="diff-viewer-find-next"
                    variant="ghost"
                    size="icon-sm"
                    class="pointer-coarse:size-11"
                    [ariaLabel]="t().nextMatch"
                    [disabled]="!navigable()"
                    (click)="next.emit()"
                ><ui-icon name="arrow-down" size="sm" /></ui-button>
            </span>
            <span class="inline-flex" [uiTooltip]="t().closeFind">
                <ui-button
                    data-slot="diff-viewer-find-close"
                    variant="ghost"
                    size="icon-sm"
                    class="pointer-coarse:size-11"
                    [ariaLabel]="t().closeFind"
                    (click)="closed.emit()"
                ><ui-icon name="x" size="sm" /></ui-button>
            </span>
        </div>
    `,
    styles: `
        :host {
            --_d: var(--density-diff-viewer, var(--density, 1));
            display: block;
        }
        @layer components {
            :host {
                padding: calc(0.25rem * var(--_d)) calc(0.5rem * var(--_d));
            }
            @media (min-width: 640px) {
                :host {
                    padding-inline: calc(0.75rem * var(--_d));
                }
            }
        }
    `,
    host: {
        '[class]': 'classes()',
        '[attr.data-slot]': '"diff-viewer-find"',
    },
})
export class DiffViewerFindComponent {
    /** The search text. */
    readonly query = model('');
    /** Compare case-sensitively. */
    readonly matchCase = model(false);
    /** Match whole words only. */
    readonly wholeWord = model(false);
    /** "3 of 17", "No results", or empty before anything is typed. Announced politely. */
    readonly status = input('');
    /** There is a match to move to. */
    readonly navigable = input(false);
    /** The resolved locale dictionary of the viewer. */
    readonly t = input.required<DiffViewerLocale>();
    /** Extra classes merged onto the bar. */
    readonly class = input('');

    /** Go to the next match (Enter, or the down arrow button). */
    readonly next = output<void>();
    /** Go to the previous match (Shift+Enter, or the up arrow button). */
    readonly previous = output<void>();
    /** Close the bar (Escape, or the close button). */
    readonly closed = output<void>();

    private readonly field = viewChild.required(InputComponent);
    protected readonly ime = new ImeKeys();

    protected readonly classes = computed(() => cn('diff-viewer-find border-b border-border bg-muted/20', this.class()));

    /** Focus the search field and select its text, so typing replaces the last search. */
    focus(): void {
        this.field().focus();
        this.field().inputRef()?.nativeElement.select();
    }

    protected onKeydown(event: KeyboardEvent): void {
        // Enter and Escape that pick or drop an IME candidate are the IME's.
        if (this.ime.owns(event)) return;
        if (event.key === 'Escape') {
            // Escape is the bar's: a dialog around the viewer must not close with it.
            event.stopPropagation();
            this.closed.emit();
        } else if (event.key === 'Enter' && isField(event.target)) {
            if (event.shiftKey) this.previous.emit();
            else this.next.emit();
        } else {
            return;
        }
        event.preventDefault();
    }
}

function isField(target: EventTarget | null): boolean {
    return target instanceof HTMLInputElement;
}
