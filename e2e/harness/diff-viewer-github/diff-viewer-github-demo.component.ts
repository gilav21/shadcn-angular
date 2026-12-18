import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DiffViewerComponent } from '@/components/ui/diff-viewer';
import { GITHUB_REVIEW_FORMAT, type GitHubReview } from '@/components/ui/diff-viewer/addons/github';

const PATH = 'src/settings.ts';
const BEFORE = Array.from({ length: 12 }, (...[, i]) => `export const setting${i} = ${i};`);
const AFTER = BEFORE.map((line, i) => (i === 4 ? line.replace(';', ' * 2;') : line));

/** Review comments as GitHub's REST API returns them, with the GraphQL thread states. */
const REVIEW: GitHubReview = {
    comments: [
        {
            id: 1,
            path: PATH,
            line: 5,
            side: 'RIGHT',
            body: 'Doubling breaks the cap:\n\n```suggestion\nexport const setting4 = Math.min(4 * 2, 6);\n```',
            user: { login: 'review-bot[bot]', type: 'Bot' },
            created_at: '2026-12-13T08:00:00Z',
        },
        {
            id: 2,
            in_reply_to_id: 1,
            path: PATH,
            line: 5,
            side: 'RIGHT',
            body: '@review-bot[bot] the cap is gone in this release.',
            user: { login: 'dana-levi', name: 'Dana Levi', type: 'User' },
            created_at: '2026-12-13T08:10:00Z',
        },
        {
            id: 3,
            path: PATH,
            start_line: 8,
            line: 9,
            side: 'RIGHT',
            start_side: 'RIGHT',
            body: 'These two belong together.',
            user: { login: 'gil-avraham', name: 'Gil Avraham', type: 'User' },
            created_at: '2026-12-13T07:50:00Z',
        },
    ],
    threads: [
        { isResolved: false, comments: { nodes: [{ databaseId: 1 }, { databaseId: 2 }] } },
        { isResolved: true, comments: { nodes: [{ databaseId: 3 }] } },
    ],
};

/**
 * Consumer-install harness for the `diff-viewer/github` addon: GitHub review
 * JSON read into threads for `ui-diff-viewer`, and written back.
 */
@Component({
    selector: 'app-diff-viewer-github-demo',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [DiffViewerComponent],
    template: `
        <main class="p-8">
            <p data-testid="skipped">{{ read.skipped.length }} skipped</p>
            @if (written) {
                <p data-testid="written">{{ written.data.comments.length }} comments written back</p>
            }
            <ui-diff-viewer [oldText]="before" [newText]="after" language="typescript" [newLabel]="path" mode="unified" [threads]="read.threads" />
        </main>
    `,
})
export class DiffViewerGithubDemoComponent {
    protected readonly path = PATH;
    protected readonly before = BEFORE.join('\n');
    protected readonly after = AFTER.join('\n');
    protected readonly read = GITHUB_REVIEW_FORMAT.read(REVIEW, { path: PATH, oldText: this.before, newText: this.after });
    protected readonly written = GITHUB_REVIEW_FORMAT.write?.(this.read.threads, { path: PATH, oldText: this.before, newText: this.after });
}
