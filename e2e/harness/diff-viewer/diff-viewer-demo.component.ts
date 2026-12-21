import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import {
    DiffViewerComponent,
    type DiffAuthor,
    type DiffNewMessage,
    type DiffThread,
    type DiffThreadCreateEvent,
    type DiffThreadState,
} from '@/components/ui/diff-viewer';

const BEFORE = Array.from({ length: 60 }, (...[, i]) => `export const setting${i} = ${i};`);
const AFTER = BEFORE.map((line, i) => (i === 2 || i === 57 ? line.replace(';', ' * 2;') : line));

/**
 * Consumer-install harness for `ui-diff-viewer`: a 60-line module with an edit
 * near each end, so the middle collapses and there are two changes to visit.
 * With `?review` it is a code review instead: an app that owns its threads and
 * applies every event the viewer emits, as a consumer wires it.
 */
@Component({
    selector: 'app-diff-viewer-demo',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [DiffViewerComponent],
    template: `
        <main class="p-8">
            @if (review) {
                <ui-diff-viewer
                    [oldText]="before"
                    [newText]="after"
                    language="typescript"
                    oldLabel="settings.ts"
                    newLabel="settings.ts"
                    mode="unified"
                    [threads]="threads()"
                    commentable
                    [currentUser]="reader"
                    (threadCreate)="create($event)"
                    (messageCreate)="reply($event.thread, $event.message)"
                    (threadResolve)="resolve($event.thread, $event.state)"
                />
            } @else {
                <ui-diff-viewer
                    [oldText]="before"
                    [newText]="after"
                    language="typescript"
                    oldLabel="settings.ts"
                    newLabel="settings.ts"
                />
            }
        </main>
    `,
})
export class DiffViewerDemoComponent {
    protected readonly review = new URLSearchParams(globalThis.location.search).has('review');
    protected readonly before = BEFORE.join('\n');
    protected readonly after = AFTER.join('\n');
    protected readonly reader: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person' };
    protected readonly threads = signal<readonly DiffThread[]>([]);
    private ids = 0;

    protected create(event: DiffThreadCreateEvent): void {
        const id = `t${++this.ids}`;
        this.threads.update((threads) => [...threads, { id, anchor: event.anchor, state: 'open', messages: [{ ...event.message, id: `${id}-1` }] }]);
    }

    protected reply(thread: DiffThread, message: DiffNewMessage): void {
        this.change(thread, (current) => ({ ...current, messages: [...current.messages, { ...message, id: `m${++this.ids}` }] }));
    }

    protected resolve(thread: DiffThread, state: DiffThreadState): void {
        this.change(thread, (current) => ({ ...current, state }));
    }

    private change(thread: DiffThread, update: (current: DiffThread) => DiffThread): void {
        this.threads.update((threads) => threads.map((candidate) => (candidate.id === thread.id ? update(candidate) : candidate)));
    }
}
