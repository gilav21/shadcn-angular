import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  BadgeComponent,
  ButtonComponent,
  CodeBlockComponent,
  computeTextDiff,
  DiffViewerComponent,
  DiffViewerHeaderComponent,
  type DiffChangeFocus,
  type DiffViewerMode,
} from '../../../../../packages/components/ui';
import { interpolate, UI_LOCALE_ID } from '../../../../../packages/components/lib/i18n';
import { DIFF_VIEWER_DEMO_LOCALES } from './diff-viewer-demo.locales';
import { DiffViewerReviewDemoComponent } from './diff-viewer-review-demo.component';

@Component({
  selector: 'app-diff-viewer-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DiffViewerComponent, DiffViewerHeaderComponent, DiffViewerReviewDemoComponent, BadgeComponent, ButtonComponent, CodeBlockComponent],
  template: `
    <section class="space-y-4">
      <h2 id="diff-viewer" class="text-2xl font-semibold scroll-m-20">{{ t().heading }}</h2>
      <p class="text-muted-foreground">{{ t().description }}</p>

      <h3 class="mt-4 font-semibold">{{ t().labelCode }}</h3>
      <ui-diff-viewer
        [oldText]="serviceBefore"
        [newText]="serviceAfter"
        language="typescript"
        oldLabel="cart.service.ts"
        newLabel="cart.service.ts"
        [(mode)]="mode"
      />
      <ui-code-block [code]="snippets.code" language="html" />

      <h3 class="mt-4 font-semibold">{{ t().labelJson }}</h3>
      <ui-diff-viewer
        [oldText]="configBefore"
        [newText]="configAfter"
        language="json"
        mode="unified"
        oldLabel="config.v1.json"
        newLabel="config.v2.json"
      />
      <ui-code-block [code]="snippets.json" language="html" />

      <h3 class="mt-4 font-semibold">{{ t().labelPrecomputed }}</h3>
      <div class="flex flex-wrap items-center gap-2">
        <ui-button size="sm" variant="outline" (click)="navigated.previousChange()">{{ t().previous }}</ui-button>
        <ui-button size="sm" variant="outline" (click)="navigated.nextChange()">{{ t().next }}</ui-button>
        <span class="text-sm text-muted-foreground" aria-hidden="true">{{ focusText() }}</span>
      </div>
      <ui-diff-viewer
        #navigated
        [diff]="precomputed"
        language="json"
        [context]="1"
        wrap
        oldLabel="config.v1.json"
        newLabel="config.v2.json"
        (changeFocus)="focused.set($event)"
      />
      <ui-code-block [code]="snippets.precomputed" language="html" />

      <h3 class="mt-4 font-semibold">{{ t().labelIgnore }}</h3>
      <ui-diff-viewer [oldText]="sqlBefore" [newText]="sqlAfter" language="sql" ignoreWhitespace ignoreCase [collapseUnchanged]="false" />
      <ui-code-block [code]="snippets.ignore" language="html" />

      <h3 class="mt-4 font-semibold">{{ t().labelProse }}</h3>
      <div dir="rtl">
        <ui-diff-viewer [oldText]="notesBefore" [newText]="notesAfter" locale="he" oldLabel="2.4" newLabel="2.5" />
      </div>
      <ui-code-block [code]="snippets.prose" language="html" />

      <h3 class="mt-4 font-semibold">{{ t().labelFiles }}</h3>
      <p class="text-sm text-muted-foreground" aria-live="polite">{{ viewedText() }}</p>
      <div class="flex flex-col gap-3">
        @for (file of prFiles; track file.name) {
          <ui-diff-viewer
            [oldText]="file.before"
            [newText]="file.after"
            [language]="file.language"
            [oldLabel]="file.name"
            [newLabel]="file.name"
            reviewable
            [reviewed]="viewed().has(file.name)"
            (reviewedChange)="setViewed(file.name, $event)"
          />
        }
      </div>
      <ui-code-block [code]="snippets.files" language="html" />

      <h3 class="mt-4 font-semibold">{{ t().labelFindCopy }}</h3>
      <p class="text-sm text-muted-foreground">{{ t().findCopyHint }}</p>
      <ui-diff-viewer [oldText]="routesBefore" [newText]="routesAfter" language="typescript" oldLabel="a/routes.ts" newLabel="b/routes.ts" />
      <ui-code-block [code]="snippets.findCopy" language="html" />

      <h3 class="mt-4 font-semibold">{{ t().labelCustomHeader }}</h3>
      <ui-diff-viewer [oldText]="configBefore" [newText]="configAfter" language="json">
        <ui-diff-viewer-header>
          <ng-template let-summary>
            <span class="font-medium">config.json</span>
            <ui-badge variant="outline">+{{ summary.added }}</ui-badge>
            <ui-badge variant="outline">−{{ summary.removed }}</ui-badge>
            <span class="flex-1"></span>
            <ui-button size="sm" variant="outline" (click)="decision.set('rejected')">
              {{ decision() === 'rejected' ? t().rejected : t().reject }}
            </ui-button>
            <ui-button size="sm" (click)="decision.set('accepted')">
              {{ decision() === 'accepted' ? t().accepted : t().accept }}
            </ui-button>
          </ng-template>
        </ui-diff-viewer-header>
      </ui-diff-viewer>
      <ui-code-block [code]="snippets.customHeader" language="html" />

      <app-diff-viewer-review-demo [before]="serviceBefore" [after]="serviceAfter" />

      <h3 class="mt-4 font-semibold">{{ t().labelUsage }}</h3>
      <ui-code-block [code]="usage" language="html" />
    </section>
  `,
})
export class DiffViewerDemoComponent {
  private readonly localeId = inject(UI_LOCALE_ID);
  protected readonly t = computed(() => DIFF_VIEWER_DEMO_LOCALES[this.localeId()] ?? DIFF_VIEWER_DEMO_LOCALES['en']);

  protected readonly mode = signal<DiffViewerMode>('split');
  protected readonly decision = signal<'accepted' | 'rejected' | null>(null);
  protected readonly focused = signal<DiffChangeFocus | null>(null);
  protected readonly focusText = computed(() => {
    const focus = this.focused();
    return focus ? this.t().focused.replace('{index}', String(focus.index + 1)).replace('{total}', String(focus.total)) : '';
  });

  protected readonly serviceBefore = `import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Logger } from './logger';

@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly http = inject(HttpClient);

  /** The cart total after line discounts. */
  total(lines: CartLine[]): number {
    let sum = 0;
    for (const line of lines) {
      sum += line.quantity * line.unitPrice;
    }
    return Math.round(sum * 100) / 100;
  }

  checkout(cartId: string) {
    return this.http.post(\`/api/carts/\${cartId}/checkout\`, {});
  }
}
`;

  protected readonly serviceAfter = `import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';

@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly http = inject(HttpClient);

  /** The cart total after line discounts. */
  total(lines: CartLine[]): number {
    let sum = 0;
    for (const line of lines) {
      sum += line.quantity * line.unitPrice * (1 - line.discount);
    }
    return Math.round(sum * 100) / 100;
  }

  /** Empties the cart without placing an order. */
  clear(cartId: string) {
    return this.http.delete(\`/api/carts/\${cartId}\`);
  }

  checkout(cartId: string) {
    return this.http.post(\`/api/carts/\${cartId}/checkout\`, {});
  }
}
`;

  protected readonly configBefore = `{
  "name": "storefront-api",
  "version": "2.3.1",
  "port": 8080,
  "logLevel": "info",
  "database": { "host": "db.internal", "port": 5432, "pool": 10 },
  "cache": { "driver": "redis", "ttlSeconds": 300 },
  "features": {
    "checkoutV2": false,
    "giftCards": true,
    "wishlist": true,
    "reviews": true
  },
  "cors": ["https://shop.example.com"],
  "rateLimit": { "windowMs": 60000, "max": 120 },
  "telemetry": { "enabled": true, "sampleRate": 0.1 }
}
`;

  protected readonly configAfter = `{
  "name": "storefront-api",
  "version": "2.4.0",
  "port": 8080,
  "logLevel": "info",
  "database": { "host": "db.internal", "port": 5432, "pool": 10 },
  "cache": { "driver": "redis", "ttlSeconds": 300 },
  "features": {
    "checkoutV2": true,
    "giftCards": true,
    "wishlist": true,
    "reviews": true
  },
  "cors": ["https://shop.example.com"],
  "rateLimit": { "windowMs": 60000, "max": 120 },
  "telemetry": { "enabled": true, "exporter": "otlp", "sampleRate": 0.25 }
}
`;

  /** The config diff computed once, as a server or a worker would, and handed to the viewer. */
  protected readonly precomputed = computeTextDiff(this.configBefore, this.configAfter, { context: 1 });

  protected readonly sqlBefore = `SELECT id, name
FROM customers
WHERE active = 1
ORDER BY name;
`;

  protected readonly sqlAfter = `select id,   name
from customers
where active = 1 and region = 'EU'
order by name;
`;

  protected readonly notesBefore = `גרסה 2.4 כוללת שיפורי ביצועים.
התמיכה בדפדפנים ישנים הוסרה.
תודה לכל התורמים!
`;

  protected readonly notesAfter = `גרסה 2.5 כוללת שיפורי ביצועים ותיקוני באגים.
התמיכה בדפדפנים ישנים הוסרה.
נוספה תמיכה מלאה בעברית.
תודה לכל התורמים!
`;

  /** A 400-route table with three edits far apart: most of it folds away, and find still reaches it. */
  protected readonly routesBefore = Array.from({ length: 400 }, (...[, i]) => `  { path: 'page-${i}', loadComponent: () => import('./pages/page-${i}') },`).join('\n');
  protected readonly routesAfter = this.routesBefore
    .replace("'page-12'", "'page-12', canActivate: [authGuard]")
    .replace("path: 'page-200'", "path: 'pages/200'")
    .replace("'./pages/page-388'", "'./pages/legacy/page-388'");

  /** The files of a small pull request, each with its own Viewed checkbox. */
  protected readonly prFiles = [
    { name: 'cart.service.ts', before: this.serviceBefore, after: this.serviceAfter, language: 'typescript' },
    { name: 'config.json', before: this.configBefore, after: this.configAfter, language: 'json' },
    { name: 'customers.sql', before: this.sqlBefore, after: this.sqlAfter, language: 'sql' },
  ];
  protected readonly viewed = signal<ReadonlySet<string>>(new Set());
  protected readonly viewedText = computed(() =>
    interpolate(this.t().filesViewed, { viewed: this.viewed().size, total: this.prFiles.length }),
  );

  protected setViewed(name: string, viewed: boolean): void {
    const next = new Set(this.viewed());
    if (viewed) next.add(name);
    else next.delete(name);
    this.viewed.set(next);
  }

  /** Copy-paste markup for each example above, in the order shown. */
  protected readonly snippets = {
    files: `<!-- In the component: readonly viewed = signal(new Set<string>()); -->
<p>{{ viewed().size }} of {{ files.length }} files viewed</p>
@for (file of files; track file.name) {
  <ui-diff-viewer [oldText]="file.before" [newText]="file.after" [language]="file.language"
    [oldLabel]="file.name" [newLabel]="file.name" reviewable
    [reviewed]="viewed().has(file.name)" (reviewedChange)="setViewed(file.name, $event)" />
}`,
    findCopy: `<!-- The labels name the sides in "Copy as patch": a/ and b/ make it git-apply ready. -->
<ui-diff-viewer [oldText]="before" [newText]="after" language="typescript"
  oldLabel="a/routes.ts" newLabel="b/routes.ts" />`,
    code: `<ui-diff-viewer [oldText]="before" [newText]="after" language="typescript"
  oldLabel="cart.service.ts" newLabel="cart.service.ts" [(mode)]="mode" />`,
    json: `<ui-diff-viewer [oldText]="before" [newText]="after" language="json" mode="unified"
  oldLabel="config.v1.json" newLabel="config.v2.json" />`,
    precomputed: `<!-- In the component (or on a server, or in a worker): -->
<!-- readonly diff = computeTextDiff(before, after, { context: 1 }); -->
<ui-button size="sm" variant="outline" (click)="viewer.previousChange()">Previous</ui-button>
<ui-button size="sm" variant="outline" (click)="viewer.nextChange()">Next</ui-button>
<ui-diff-viewer #viewer [diff]="diff" language="json" [context]="1" wrap
  (changeFocus)="focused.set($event)" />`,
    ignore: `<ui-diff-viewer [oldText]="before" [newText]="after" language="sql"
  ignoreWhitespace ignoreCase [collapseUnchanged]="false" />`,
    prose: `<div dir="rtl">
  <ui-diff-viewer [oldText]="before" [newText]="after" locale="he" oldLabel="2.4" newLabel="2.5" />
</div>`,
    customHeader: `<!-- In the component: readonly decision = signal<'accepted' | 'rejected' | null>(null); -->
<ui-diff-viewer [oldText]="before" [newText]="after" language="json">
  <ui-diff-viewer-header>
    <ng-template let-summary>
      <span class="font-medium">config.json</span>
      <ui-badge variant="outline">+{{ summary.added }}</ui-badge>
      <ui-badge variant="outline">−{{ summary.removed }}</ui-badge>
      <span class="flex-1"></span>
      <ui-button size="sm" variant="outline" (click)="decision.set('rejected')">Reject</ui-button>
      <ui-button size="sm" (click)="decision.set('accepted')">Accept</ui-button>
    </ng-template>
  </ui-diff-viewer-header>
</ui-diff-viewer>`,
  };

  protected readonly usage = `<!-- Simple: two texts -->
<ui-diff-viewer [oldText]="before" [newText]="after" language="json"
  oldLabel="config.v1.json" newLabel="config.v2.json" />

<!-- Custom: precomputed diff (diff = computeTextDiff(before, after)), controlled mode, own header -->
<ui-diff-viewer [diff]="diff" [(mode)]="mode" [context]="5">
  <ui-diff-viewer-header>
    <ng-template let-summary>
      <ui-badge>+{{ summary.added }}</ui-badge>
      <ui-badge>−{{ summary.removed }}</ui-badge>
      <ui-button size="sm" (click)="decision.set('accepted')">Accept</ui-button>
    </ng-template>
  </ui-diff-viewer-header>
</ui-diff-viewer>`;
}
