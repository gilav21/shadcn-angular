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
    selector: 'ui-word-rotate',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './word-rotate.component.html',
    styleUrl: './word-rotate.component.css',
    host: { class: 'contents' },
})
export class WordRotateComponent {
    /**
     * Extra classes merged onto the `relative inline-block overflow-hidden`
     * wrapper. The wrapper clips its children, so give it an explicit height
     * (or font sizing) if the rotating words need more room than one line.
     */
    class = input('');
    /**
     * Words cycled through in order, wrapping back to the first. All of them are
     * rendered stacked and offset vertically; only the active one is visible.
     * The timer runs while there are 2 or more entries, however late they arrive.
     */
    words = input<string[]>([]);
    /**
     * Milliseconds each word stays on screen before the next slides up. Read
     * when the timer starts — changing it later does not restart it. The timer
     * is never started when the user prefers reduced motion, or on the server.
     */
    duration = input(2000);

    currentIndex = signal(0);
    private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
    private readonly canRotate = computed(() => this.words().length > 1);

    classes = computed(() => cn(
        'relative inline-block overflow-hidden',
        this.class()
    ));

    /**
     * Transform/opacity utilities positioning the word at `index` in the
     * vertical carousel: the active word sits at rest, the one before it is
     * parked above (already exited) and everything else waits below. Called
     * from the template for each word on every index change.
     */
    wordClasses(index: number): string {
        const count = this.words().length;
        // The list can shrink below the running index.
        const current = this.currentIndex() % count;
        if (index === current) return 'translate-y-0 opacity-100';
        if (index === (current - 1 + count) % count) {
            return '-translate-y-full opacity-0';
        }
        return 'translate-y-full opacity-0';
    }

    /** A server render would wait for this timer to end, which it never does. */
    protected readonly rotateWhileSeveral = effect((onCleanup) => {
        if (!this.canRotate() || !this.isBrowser) return;
        untracked(() => {
            if (prefersReducedMotion()) return;
            const id = setInterval(() => {
                this.currentIndex.update(i => (i + 1) % Math.max(1, this.words().length));
            }, this.duration());
            onCleanup(() => clearInterval(id));
        });
    });
}
