import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  ButtonComponent,
  CodeBlockComponent,
  FileViewerComponent,
  type FileViewerMarkdownRenderer
} from '../../../../../packages/components/ui';
import { UI_LOCALE_ID } from '../../../../../packages/components/lib/i18n';
import { FILE_VIEWER_DEMO_LOCALES } from './file-viewer-demo.locales';

@Component({
  selector: 'app-file-viewer-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonComponent,
    CodeBlockComponent,
    FileViewerComponent
  ],
  template: `
    <section class="space-y-8">
      <div>
        <h2 id="file-viewer" class="text-2xl font-semibold scroll-m-20">{{ t().heading }}</h2>
        <p class="text-muted-foreground mt-1">{{ t().description }}</p>
      </div>

      <div class="space-y-2">
        <h3 class="text-lg font-medium">{{ t().quickDemosHeading }}</h3>
        <div class="flex flex-wrap gap-2">
          <ui-button variant="outline" size="sm" (click)="setFileViewerDemo('text')">{{ t().buttonTextFile }}</ui-button>
          <ui-button variant="outline" size="sm" (click)="setFileViewerDemo('markdown')">{{ t().buttonMarkdownFile }}</ui-button>
          <ui-button variant="outline" size="sm" (click)="setFileViewerDemo('svg')">{{ t().buttonSvgImage }}</ui-button>
          @for (example of examplePdfs; track example.file) {
            <ui-button variant="outline" size="sm" (click)="loadExamplePdf(example.file)">{{ example.label }}</ui-button>
          }
        </div>
      </div>

      <div class="space-y-2">
        <h3 class="text-lg font-medium">{{ t().tryOwnFileHeading }}</h3>
        <div class="border-2 border-dashed rounded-lg p-8 text-center text-muted-foreground cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
             (dragover)="$event.preventDefault()"
             (drop)="onFileViewerDrop($event)">
          <p class="mb-2">{{ t().dropzoneText }}</p>
          <label class="inline-flex items-center gap-1.5 text-sm text-primary hover:underline cursor-pointer">
            <input type="file" class="hidden" (change)="onFileViewerSelect($event)" />
            {{ t().dropzoneBrowse }}
          </label>
          <p class="text-xs mt-2">{{ t().dropzoneFormats }}</p>
        </div>
      </div>

      @if (fileViewerFile()) {
        <div class="space-y-2">
          <h3 class="text-lg font-medium">{{ t().simpleModeHeading }}</h3>
          <p class="text-sm text-muted-foreground">{{ t().simpleModeDescription }}</p>
          <ui-file-viewer [file]="fileViewerFile()" height="1000px" [markdownRenderer]="loadRichTextView" />
        </div>
      }

      <div class="space-y-2">
        <h3 class="text-lg font-medium">{{ t().usageHeading }}</h3>
        <ui-code-block language="html" [code]="usageCode" />
      </div>
    </section>
  `,
})
export class FileViewerDemoComponent {
  private readonly localeId = inject(UI_LOCALE_ID);
  protected readonly t = computed(() => FILE_VIEWER_DEMO_LOCALES[this.localeId()] ?? FILE_VIEWER_DEMO_LOCALES['en']);

  readonly fileViewerFile = signal<File | null>(null);

  /** rich-text-view renders (and sanitizes) markdown files; fetched only when one opens. */
  readonly loadRichTextView: FileViewerMarkdownRenderer = () =>
    import('../../../../../packages/components/ui/rich-text-view').then(m => m.RichTextViewComponent);

  readonly usageCode = `<!-- Simple mode: just pass a file -->
<ui-file-viewer [file]="myFile" height="500px" />

<!-- Markdown: Rendered / Text toggle, rendered by rich-text-view (loaded lazily) -->
<ui-file-viewer [file]="readme" [markdownRenderer]="loadRichTextView" [(markdownView)]="view" />
<!-- loadRichTextView = () => import('./ui/rich-text-view').then(m => m.RichTextViewComponent) -->

<!-- With URL source -->
<ui-file-viewer src="https://example.com/document.pdf" />

<!-- Custom mode: full control -->
<ui-file-viewer [file]="myFile">
  <ui-file-viewer-toolbar>
    <div class="px-3 py-2 border-b">Custom toolbar</div>
  </ui-file-viewer-toolbar>
  <ui-file-viewer-content />
</ui-file-viewer>

<!-- With event handling -->
<ui-file-viewer
  [file]="myFile"
  height="600px"
  [zoom]="1"
  [page]="1"
  filename="report.pdf"
  (loaded)="onLoaded($event)"
  (loadError)="onError($event)"
  (pageChange)="onPage($event)"
  (zoomChange)="onZoom($event)" />`;

  onFileViewerDrop(event: DragEvent): void {
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file) this.fileViewerFile.set(file);
  }

  onFileViewerSelect(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.fileViewerFile.set(file);
  }

  /** Fictional example documents shipped with the demo under /examples. */
  readonly examplePdfs = [
    { file: 'invoice.pdf', label: 'Invoice (PDF)' },
    { file: 'newsletter.pdf', label: 'Newsletter (PDF)' },
    { file: 'quarterly-report.pdf', label: 'Report (PDF)' },
    { file: 'hebrew-receipt.pdf', label: 'Hebrew receipt (PDF)' },
    { file: 'registration-form.pdf', label: 'Form (PDF)' },
  ];

  loadExamplePdf(name: string): void {
    fetch(`/examples/${name}`)
      .then(r => r.blob())
      .then(blob => {
        this.fileViewerFile.set(new File([blob], name, { type: 'application/pdf' }));
      });
  }

  setFileViewerDemo(type: string): void {
    const demos: Record<string, () => File> = {
      text: () => new File(
        ['Meeting notes, 12 March\n\n- Ship the search speed-up on Friday\n- Dana reviews the migration guide\n- Next sync: Tuesday 10:00\n'],
        'notes.txt', { type: 'text/plain' }
      ),
      markdown: () => new File(
        ['# Hello World\n\nThis is a **sample** markdown file. Use the toolbar to switch between **Rendered** and **Text**.\n\n- Item 1\n- Item 2\n- Item 3\n\n| Plan | Seats |\n| --- | --- |\n| Team | 10 |\n| Business | 50 |\n\n```typescript\nconst greeting = "Hello!";\nconsole.log(greeting);\n```\n'],
        'readme.md', { type: 'text/markdown' }
      ),
      svg: () => new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#4F46E5"/><stop offset="100%" stop-color="#7C3AED"/></linearGradient></defs><rect width="200" height="200" rx="20" fill="url(#g)"/><text x="100" y="110" text-anchor="middle" fill="white" font-size="24" font-family="sans-serif">SVG</text></svg>'],
        'logo.svg', { type: 'image/svg+xml' }
      ),
    };
    const fn = demos[type];
    if (fn) this.fileViewerFile.set(fn());
  }
}
