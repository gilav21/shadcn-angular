import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    signal,
    effect,
    inject,
    untracked,
    PLATFORM_ID,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { cn } from '../../lib/utils';
import { prefersReducedMotion } from '../../lib/media';

@Component({
    selector: 'ui-morphing-text',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './morphing-text.component.html',
    styleUrl: './morphing-text.component.css',
    host: { class: 'contents' },
})
export class MorphingTextComponent {
    /** Extra classes merged onto the `relative inline-block` wrapper — use it to set the font size/weight the morphing text inherits. */
    class = input('');
    /**
     * Phrases cycled through, in order, looping back to the first. The wrapper
     * is sized to the longest entry so the surrounding layout never reflows
     * mid-cycle. With 0 or 1 entries the single value (or nothing) is shown
     * statically; the timer runs while there are 2 or more, however late they arrive.
     */
    texts = input<string[]>([]);
    /**
     * Milliseconds for a full swap cycle. The internal timer actually fires
     * every `interval / 2` — one tick fades out, the next advances and fades in
     * — and the CSS transition is `min(interval / 3, 500)ms`. The timer reads it
     * when it starts; later changes do not restart the timer.
     */
    interval = input(3000);

    private readonly textIndex = signal(0);
    currentVisible = signal(true);
    private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
    private readonly canMorph = computed(() => this.texts().length > 1);

    classes = computed(() => cn('relative inline-block', this.class()));
    transitionDuration = computed(() => `calc(${Math.min(this.interval() / 3, 500)}ms * var(--motion, 1))`);

    currentText = computed(() => {
        const t = this.texts();
        return t.length > 0 ? t[this.textIndex() % t.length] : '';
    });

    nextText = computed(() => {
        const t = this.texts();
        return t.length > 0 ? t[(this.textIndex() + 1) % t.length] : '';
    });

    longestText = computed(() => {
        const t = this.texts();
        return t.reduce((longest, text) => text.length > longest.length ? text : longest, '');
    });

    /** A server render would wait for this timer to end, which it never does. */
    protected readonly morphWhileSeveral = effect((onCleanup) => {
        if (!this.canMorph() || !this.isBrowser) return;
        untracked(() => {
            if (prefersReducedMotion()) return;
            const id = setInterval(() => {
                this.currentVisible.update(v => !v);
                if (this.currentVisible()) {
                    this.textIndex.update(i => (i + 1) % Math.max(1, this.texts().length));
                }
            }, this.interval() / 2);
            onCleanup(() => {
                clearInterval(id);
                // Stopped mid-fade, the next run would open on the phrase after the current one.
                this.currentVisible.set(true);
            });
        });
    });
}
