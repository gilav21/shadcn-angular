import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    signal,
    effect,
    output,
    OnDestroy,
    untracked,
} from '@angular/core';
import { cn } from '../../lib/utils';
import { prefersReducedMotion } from '../../lib/media';

/** How long the text must stay caught up before it is offered to screen readers: a stream pauses between chunks. */
const ANNOUNCE_AFTER_MS = 1000;

@Component({
    selector: 'ui-streaming-text',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './streaming-text.component.html',
    host: { 'aria-live': 'polite' },
})
export class StreamingTextComponent implements OnDestroy {
    /**
     * Target text. Designed for streaming: as long as each new value still
     * starts with the previous one, typing simply continues from where it was.
     * A value that diverges from the previous prefix is treated as a new message
     * and restarts the animation from an empty string.
     */
    text = input('');
    /**
     * Milliseconds between characters. Read when a typing run starts, so
     * changing it mid-run only takes effect after the current run finishes and
     * a new one begins.
     */
    speed = input(30);
    /** Extra classes merged onto the `whitespace-pre-wrap` text container — newlines and runs of spaces in {@link text} are preserved by default. */
    class = input('');
    /** Shows the blinking caret after the typed text. Purely decorative; it does not affect {@link complete} or the typing timing. */
    showCursor = input(true);

    /**
     * Emitted when the displayed text has caught up with {@link text}. Fires
     * once per typing run, so a stream that keeps appending emits repeatedly as
     * it drains — and it fires immediately (with the full text shown) when the
     * user prefers reduced motion. Empty text completes nothing.
     */
    complete = output<void>();

    displayedText = signal('');
    isTyping = signal(false);
    /**
     * Whether screen readers get the text. It is hidden from them while it types,
     * so a finished message is announced once instead of character by character.
     */
    protected readonly settled = signal(true);

    classes = computed(() => cn('whitespace-pre-wrap', this.class()));

    private intervalId: ReturnType<typeof setInterval> | null = null;
    private settleId: ReturnType<typeof setTimeout> | null = null;
    private lastInput = '';

    constructor() {
        effect(() => {
            const current = this.text();

            // If new text doesn't start with what we already knew, it's a new message -> reset
            if (!current.startsWith(this.lastInput)) {
                this.displayedText.set('');
                this.lastInput = '';
            }

            this.lastInput = current;
            untracked(() => {
                if (current) {
                    this.startTyping();
                } else {
                    this.stopTyping();
                    this.clearSettle();
                    this.settled.set(true);
                }
            });
        });
    }

    private startTyping(): void {
        this.clearSettle();
        this.settled.set(false);
        if (this.intervalId) return; // Already typing

        if (prefersReducedMotion()) {
            this.displayedText.set(this.text());
            this.finish();
            return;
        }

        this.isTyping.set(true);

        this.intervalId = setInterval(() => {
            const fullText = this.text();
            const currentLength = this.displayedText().length;

            if (currentLength < fullText.length) {
                // By code point, so an emoji never shows as half a surrogate pair.
                const next = String.fromCodePoint(fullText.codePointAt(currentLength) ?? 0);
                this.displayedText.update(t => t + next);
            } else {
                this.stopTyping();
                this.finish();
            }
        }, this.speed());
    }

    private stopTyping(): void {
        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }
        this.isTyping.set(false);
    }

    private finish(): void {
        this.settleId = setTimeout(() => this.settled.set(true), ANNOUNCE_AFTER_MS);
        this.complete.emit();
    }

    private clearSettle(): void {
        if (this.settleId) {
            clearTimeout(this.settleId);
            this.settleId = null;
        }
    }

    ngOnDestroy(): void {
        this.stopTyping();
        this.clearSettle();
    }
}
