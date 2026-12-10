import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import { QueryBuilderComponent } from '@/components/ui/query-builder';
import { emptyQuery, type QueryField, type QueryGroup } from '@/components/lib/query';

/** A consumer's builder over three typed fields, with the query it emits shown as JSON. */
@Component({
    selector: 'app-query-builder-demo',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [QueryBuilderComponent, JsonPipe],
    template: `
        <main class="p-8">
            <ui-query-builder data-testid="root" [fields]="fields" [(query)]="query" />
            <pre data-testid="json">{{ query() | json }}</pre>
        </main>
    `,
})
export class QueryBuilderDemoComponent {
    protected readonly fields: QueryField[] = [
        { name: 'name', label: 'Name', type: 'text' },
        { name: 'age', label: 'Age', type: 'number' },
        {
            name: 'country',
            label: 'Country',
            type: 'select',
            options: [
                { label: 'Germany', value: 'DE' },
                { label: 'Israel', value: 'IL' },
            ],
        },
    ];

    protected readonly query = signal<QueryGroup>(emptyQuery());
}
