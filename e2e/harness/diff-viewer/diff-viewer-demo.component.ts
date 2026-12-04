import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DiffViewerComponent } from '@/components/ui/diff-viewer';

const BEFORE = Array.from({ length: 60 }, (...[, i]) => `export const setting${i} = ${i};`);
const AFTER = BEFORE.map((line, i) => (i === 2 || i === 57 ? line.replace(';', ' * 2;') : line));

/**
 * Consumer-install harness for `ui-diff-viewer`: a 60-line module with an edit
 * near each end, so the middle collapses and there are two changes to visit.
 */
@Component({
    selector: 'app-diff-viewer-demo',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [DiffViewerComponent],
    template: `
        <main class="p-8">
            <ui-diff-viewer
                data-testid="root"
                [oldText]="before"
                [newText]="after"
                language="typescript"
                oldLabel="settings.ts"
                newLabel="settings.ts"
            />
        </main>
    `,
})
export class DiffViewerDemoComponent {
    protected readonly before = BEFORE.join('\n');
    protected readonly after = AFTER.join('\n');
}
