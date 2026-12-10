import { ChangeDetectionStrategy, Component } from '@angular/core';
import {
    TreeSelectComponent,
    TreeSelectTriggerComponent,
    TreeSelectContentComponent,
} from '@/components/ui/tree-select';

/**
 * Harness for the `tree-select` component: the projected-slot mode, then the data-driven mode
 * (named by a label, and with an empty list) as a consumer install builds them.
 */
@Component({
    selector: 'app-tree-select-demo',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [TreeSelectComponent, TreeSelectTriggerComponent, TreeSelectContentComponent],
    template: `
        <main class="p-8 space-y-4">
            <ui-tree-select data-testid="root">
                <ui-tree-select-trigger data-testid="tree-select-trigger"></ui-tree-select-trigger>
                <ui-tree-select-content data-testid="tree-select-content"></ui-tree-select-content>
            </ui-tree-select>

            <label for="category">Category</label>
            <ui-tree-select data-testid="labelled" elementId="category" placeholder="Pick one" [nodes]="nodes" />

            <ui-tree-select data-testid="empty" ariaLabel="Region" placeholder="Nothing yet" [nodes]="[]" />
        </main>
    `,
})
export class TreeSelectDemoComponent {
    readonly nodes = [
        { key: 'docs', label: 'Documents', children: [{ key: 'report', label: 'Report.docx' }] },
        { key: 'images', label: 'Images' },
    ];
}
