import {
    Component,
    ChangeDetectionStrategy,
    input,
    output,
    computed,
    signal,
    effect,
    inject,
    OnDestroy,
    Directive,
    ElementRef,
    model,
    viewChild,
    type Type,
    untracked,
    contentChild,
} from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { customMode } from '../../lib/custom-mode';
import { DomSanitizer, type SafeHtml, type SafeUrl } from '@angular/platform-browser';
import type { PixelPerfectPage } from '../../lib/parsers/pdf-pixel-perfect';
import { cn } from '../../lib/utils';
import { cssColor, cssFontFamily, imageDataUrl, safeLinkHref } from '../../lib/parsers/markup-safety';
import { createLocaleBindings, localeForChild, type LocaleInput } from '../../lib/i18n';
import { FILE_VIEWER_LOCALES, type FileViewerLocale } from './file-viewer.locales';
import { SpinnerComponent, SPINNER_LOCALES } from '../spinner';
import { ToggleGroupComponent, ToggleGroupItemComponent } from '../toggle-group';
import type { FileViewerType, FileTypeResult } from '../../lib/parsers/file-type-detector';
import type {
    PptxTextFrame, PptxTextRun, PptxBullet,
    PptxShapeElement, PptxConnectorElement, PptxTableElement,
    PptxParagraph, PptxGradientFill, PptxPatternFill, PptxEffects,
    PptxUnderlineStyle, PptxTabStop,
} from '../../lib/parsers/pptx-parser';

type ViewerState = 'idle' | 'loading' | 'loaded' | 'error';

export interface FileViewerLoadedEvent {
    readonly type: FileViewerType;
    readonly filename: string;
}

export interface FileViewerErrorEvent {
    readonly type: string;
    readonly message: string;
}

/** How a markdown file is shown: through the markdown renderer, or as its source text. */
export type FileViewerMarkdownView = 'rendered' | 'text';

/**
 * Loads the component that renders a markdown file. The component is given the
 * file's text on its `value` input, so `RichTextViewComponent` fits as it is:
 * `() => import('./ui/rich-text-view').then(m => m.RichTextViewComponent)`.
 * A loader, not a component, so the renderer's code is fetched only when a
 * markdown file is opened.
 */
export type FileViewerMarkdownRenderer = () => Promise<Type<unknown>>;

/*
 * The viewer sniffs bytes, and markdown has no magic bytes: it is plain text.
 * Only the name or the MIME type the file came with says it is markdown.
 */
const MARKDOWN_NAME = /\.(?:md|markdown)$/i;
const MARKDOWN_MIME = new Set(['text/markdown', 'text/x-markdown']);

/** The file and the shown name are both asked: a display `filename` must not hide README.md. */
function isMarkdownSource(names: readonly string[], mime: string): boolean {
    // Only the essence: a fetched type keeps its parameters ("text/markdown; charset=utf-8").
    // Blob types are lower case already (File API).
    const essence = mime.split(';')[0].trim();
    return MARKDOWN_MIME.has(essence) || names.some(name => MARKDOWN_NAME.test(name));
}

/**
 * Runs a renderer loader outside the calling effect; a loader that throws rejects like one that fails.
 * Not an `async` function: a native one picks the loader's promise up a tick later, by when zone.js has
 * already reported its rejection as unhandled.
 */
function loadRenderer(loader: FileViewerMarkdownRenderer): Promise<Type<unknown>> {
    return new Promise((resolve, reject) => {
        untracked(loader).then(resolve, reject);
    });
}

// eslint-disable-next-line @angular-eslint/directive-selector -- element-selector projection slot; follows the ui- element convention
@Directive({ selector: 'ui-file-viewer-toolbar' })
export class FileViewerToolbarDirective {}

// eslint-disable-next-line @angular-eslint/directive-selector -- element-selector projection slot; follows the ui- element convention
@Directive({ selector: 'ui-file-viewer-content' })
export class FileViewerContentDirective {}

const TWIPS_PER_PT = 20;

/*
 * DOCX, DOC and PPT/PPTX files are rendered by building markup from parsed
 * document values and handing it to `bypassSecurityTrustHtml`. Angular's own
 * sanitizer cannot be used instead: it strips every `style` attribute, and the
 * rendering is made of inline styles. So every document-controlled value is made
 * safe (`lib/parsers/markup-safety`), for the context it lands in, before it
 * reaches the markup.
 */

/** A border shorthand; an unusable document colour falls back to `currentColor`. */
function cssBorder(side: string, size: number, color: string): string {
    const safeColor = cssColor(color);
    return safeColor ? `border-${side}:${size}pt solid ${safeColor}` : `border-${side}:${size}pt solid`;
}

const HEADING_CLASSES: Record<number, string> = {
    1: 'text-4xl font-bold mt-6 mb-3',
    2: 'text-3xl font-bold mt-5 mb-3',
    3: 'text-2xl font-bold mt-4 mb-2',
    4: 'text-xl font-bold mt-4 mb-2',
    5: 'text-lg font-bold mt-3 mb-2',
    6: 'text-base font-bold mt-3 mb-2',
};

@Component({
    selector: 'ui-file-viewer',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SpinnerComponent, ToggleGroupComponent, ToggleGroupItemComponent, NgComponentOutlet],
    styleUrl: './file-viewer.component.css',
    templateUrl: './file-viewer.component.html',
    host: { class: 'contents' },
})
export class FileViewerComponent implements OnDestroy {
    /**
     * Numbers every connector's arrowhead markers across all viewers. `url(#id)`
     * resolves against the whole document, so a marker id shared by two
     * connectors (or two viewers on a page) gives both the first one's colour.
     */
    private static markerSequence = 0;

    /** Extra classes merged onto the bordered viewer frame; the height comes from {@link height}, not from here. */
    readonly class = input('');
    /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID` when not set. */
    readonly locale = input<LocaleInput<FileViewerLocale>>();
    private readonly i18n = createLocaleBindings(this.locale, FILE_VIEWER_LOCALES);
    protected readonly t = this.i18n.t;
    protected readonly spinnerLocale = localeForChild(this.t, SPINNER_LOCALES);
    protected readonly dir = this.i18n.dir;
    /**
     * File to render, read fully into memory (`arrayBuffer()`) and parsed in-browser —
     * nothing is uploaded. Takes precedence over {@link src}; setting it back to `null`
     * with no `src` returns the viewer to its idle placeholder. Every new value
     * re-parses from scratch.
     */
    readonly file = input<File | Blob | null>(null);
    /**
     * URL fetched with `fetch()` and then treated exactly like {@link file} — subject to
     * the server's CORS policy, and the filename is taken from the URL path unless
     * {@link filename} is set. Ignored while `file` is non-null.
     */
    readonly src = input('');
    /**
     * Forces a viewer kind instead of sniffing the bytes with the file-type detector.
     * Use it when magic-byte detection guesses wrong; an unsupported value renders the
     * unknown-type placeholder rather than erroring.
     */
    readonly type = input<FileViewerType | ''>('');
    /** CSS height of the viewer frame (default `'600px'`); content scrolls inside it. Any CSS length works. */
    readonly height = input('600px');
    /**
     * Initial zoom factor (`1` = 100%). Only a seed — the toolbar's own +/- buttons
     * clamp to `0.25…3` in 0.25 steps and report through {@link zoomChange}; pushing a
     * new value here overwrites whatever the user picked.
     */
    readonly zoom = input(1);
    /**
     * Initial 1-based page/slide for paginated types (PDF, PPT/PPTX). Same
     * seed-not-binding semantics as {@link zoom} — read {@link pageChange} for the live
     * value. Ignored by non-paginated types.
     */
    readonly page = input(1);
    /** Overrides the title-bar name. Falls back to `File.name`, the URL's last segment, or `'File'`. */
    readonly filename = input('');
    /**
     * Loads the component that renders markdown files (`.md`, `.markdown`, or a
     * `text/markdown` file). Unset, markdown shows as plain text with no toggle —
     * which is also what happens while the loader is pending or when it rejects.
     * The usual value, with `rich-text-view` installed (it sanitizes the markdown):
     * `() => import('./ui/rich-text-view').then(m => m.RichTextViewComponent)`.
     *
     * Rendered markdown loads the remote images it links to, which plain text
     * never did: a previewed file's tracking pixel fires. To limit the hosts,
     * wrap the viewer in rich-text-view's policy, which reaches the renderer:
     * `<div [uiRichTextAllow]="{ imageHosts: ['docs.acme.com'] }"><ui-file-viewer …/></div>`.
     * A blocked image keeps its alt text and loads nothing.
     */
    readonly markdownRenderer = input<FileViewerMarkdownRenderer | null>(null);
    /**
     * Whether a markdown file shows rendered or as text; the toolbar's Rendered /
     * Text toggle writes it back (two-way: `[(markdownView)]`). Defaults to
     * `'rendered'`: a markdown file is written to be read rendered, and the
     * source is one click away. Without a {@link markdownRenderer} the text shows
     * whatever this says.
     */
    readonly markdownView = model<FileViewerMarkdownView>('rendered');

    /**
     * Emitted once a file has been parsed and rendered, carrying the *resolved* type —
     * the cheapest way to learn what the detector decided when {@link type} was left empty.
     */
    readonly loaded = output<FileViewerLoadedEvent>();
    /**
     * Emitted for a failed fetch, an unreadable/corrupt file, or a media element that
     * refuses the codec. The viewer shows its own error state, so handle this only to
     * log or to swap in your own UI.
     */
    readonly loadError = output<FileViewerErrorEvent>();
    /** Emitted with the new 1-based page after {@link prevPage}/{@link nextPage}; not emitted for the initial page. */
    readonly pageChange = output<number>();
    /** Emitted with the new clamped zoom factor after {@link zoomIn}/{@link zoomOut}. */
    readonly zoomChange = output<number>();

    private readonly customToolbar = contentChild(FileViewerToolbarDirective);
    private readonly customContent = contentChild(FileViewerContentDirective);

    readonly hasCustomContent = customMode(() => !!this.customToolbar() || !!this.customContent());

    readonly state = signal<ViewerState>('idle');
    readonly errorMessage = signal('');
    readonly detectedType = signal<FileViewerType>('unknown');

    readonly currentPage = signal(1);
    readonly totalPages = signal(1);
    readonly currentZoom = signal(1);

    readonly textContent = signal('');
    readonly imageSrc = signal<SafeUrl>('');
    readonly mediaSrc = signal<SafeUrl>('');
    private readonly pdfPages = signal<ReadonlyArray<PixelPerfectPage>>([]);
    private readonly pdfGlobalCss = signal('');
    readonly downloadUrl = signal<SafeUrl>('');

    private readonly xlsxData = signal<{ sheets: ReadonlyArray<{ name: string; data: string[][] }>; truncated?: boolean } | null>(null);
    readonly activeSheetIndex = signal(0);
    private readonly docxRenderedHtml = signal('');
    protected readonly docxRtl = signal(false);
    private readonly pptxSlides = signal<ReadonlyArray<{ html: string; width: number; height: number }>>([]);

    private readonly blobUrls: string[] = [];

    /**
     * Name and MIME type of the file being shown, the only marks markdown carries.
     * A new object per load, so whatever reads it hears every file, even a second
     * README after a first one.
     */
    private readonly source = signal<{ readonly name: string; readonly mime: string }>({ name: '', mime: '' });

    /** The component {@link markdownRenderer} resolved to; null until it has. */
    protected readonly markdownComponent = signal<Type<unknown> | null>(null);
    /** The loader {@link markdownComponent} came from, or is being fetched from. */
    private requestedRenderer: FileViewerMarkdownRenderer | null = null;
    private readonly markdownToggle = viewChild(ToggleGroupComponent);

    /** True when the loaded text file is markdown, by its name or its MIME type. */
    readonly isMarkdown = computed(() =>
        this.detectedType() === 'text' && isMarkdownSource([this.filename(), this.source().name], this.source().mime));

    /** The Rendered / Text toggle shows only for a shown markdown file, and once there is something to render it with. */
    readonly showMarkdownToggle = computed(() =>
        this.state() === 'loaded' && this.isMarkdown() && this.markdownComponent() !== null);

    readonly showRenderedMarkdown = computed(() => this.showMarkdownToggle() && this.markdownView() === 'rendered');

    protected readonly markdownRendererLoad = effect(() => {
        const loader = this.markdownRenderer();
        if (!loader) {
            this.requestedRenderer = null;
            this.markdownComponent.set(null);
            return;
        }
        // Read on every load, so a loader that failed is tried again by the next file.
        this.source();
        // Fetched once per loader, and only when a markdown file needs it.
        // Custom mode renders projected content only, so the renderer would never show.
        if (this.hasCustomContent() || !this.isMarkdown() || loader === this.requestedRenderer) return;
        this.requestedRenderer = loader;
        this.markdownComponent.set(null);
        loadRenderer(loader).then(
            component => {
                if (this.requestedRenderer === loader) this.markdownComponent.set(component);
            },
            () => {
                // No renderer: the text view stays and the toggle never shows. Forget
                // the loader so the next markdown file opened after the failure tries
                // again (a chunk that failed on a flaky network may load later).
                if (this.requestedRenderer === loader) this.requestedRenderer = null;
            },
        );
    });

    readonly displayFilename = computed(() => {
        if (this.filename()) return this.filename();
        const f = this.file();
        if (f instanceof File) return f.name;
        return this.t().defaultFilename;
    });

    readonly isPaginated = computed(() => {
        const t = this.detectedType();
        return t === 'pptx' || t === 'ppt' || t === 'pdf';
    });

    readonly isZoomable = computed(() => {
        const t = this.detectedType();
        return t === 'image' || t === 'docx' || t === 'doc' || t === 'pptx' || t === 'ppt' || t === 'text' || t === 'pdf';
    });

    readonly zoomPercent = computed(() => Math.round(this.currentZoom() * 100));

    readonly xlsxSheetNames = computed(() => {
        const data = this.xlsxData();
        if (!data) return [];
        return data.sheets.map(s => s.name);
    });

    readonly xlsxTruncated = computed(() => {
        const data = this.xlsxData();
        return data?.truncated ?? false;
    });

    readonly xlsxHeaderRow = computed<string[] | null>(() => {
        const data = this.xlsxData();
        if (!data) return null;
        const sheet = data.sheets[this.activeSheetIndex()];
        if (!sheet || sheet.data.length === 0) return null;
        return sheet.data[0];
    });

    readonly xlsxDataRows = computed<string[][]>(() => {
        const data = this.xlsxData();
        if (!data) return [];
        const sheet = data.sheets[this.activeSheetIndex()];
        if (!sheet || sheet.data.length <= 1) return [];
        return sheet.data.slice(1);
    });

    readonly docxHtml = computed<SafeHtml>(() => {
        return this.sanitizer.bypassSecurityTrustHtml(this.docxRenderedHtml());
    });

    readonly currentPdfPageHtml = computed<SafeHtml>(() => {
        const pages = this.pdfPages();
        const idx = this.currentPage() - 1;
        if (idx >= 0 && idx < pages.length) {
            const css = this.pdfGlobalCss();
            const html = `<style>${css}</style>${pages[idx].html}`;
            return this.sanitizer.bypassSecurityTrustHtml(html);
        }
        return '';
    });


    readonly currentSlideHtml = computed<SafeHtml>(() => {
        const slides = this.pptxSlides();
        const idx = this.currentPage() - 1;
        if (idx >= 0 && idx < slides.length) {
            return this.sanitizer.bypassSecurityTrustHtml(slides[idx].html);
        }
        return '';
    });

    readonly pptxDisplayWidth = computed(() => {
        const slides = this.pptxSlides();
        if (slides.length > 0) return slides[0].width;
        return 960;
    });

    readonly pptxDisplayHeight = computed(() => {
        const slides = this.pptxSlides();
        if (slides.length > 0) return slides[0].height;
        return 540;
    });

    readonly containerClasses = computed(() => cn(
        'flex flex-col border rounded-lg overflow-hidden bg-background',
        this.class()
    ));

    private readonly sanitizer = inject(DomSanitizer);
    private readonly el = inject(ElementRef<HTMLElement>);

    constructor() {

        effect(() => {
            this.currentZoom.set(this.zoom());
        });

        effect(() => {
            this.currentPage.set(this.page());
        });

        effect(() => {
            const file = this.file();
            const src = this.src();
            if (file) {
                void this.loadFile(file);
            } else if (src) {
                void this.loadFromUrl(src);
            } else {
                this.state.set('idle');
            }
        });
    }

    ngOnDestroy(): void {
        for (const url of this.blobUrls) {
            URL.revokeObjectURL(url);
        }
    }

    /**
     * Steps back one page/slide (clamped at 1), emits {@link pageChange} and scrolls the
     * content pane back to the top. Emits even when already on page 1.
     */
    prevPage(): void {
        const p = Math.max(1, this.currentPage() - 1);
        this.currentPage.set(p);
        this.pageChange.emit(p);
        this.scrollContentToTop();
    }

    /**
     * Steps forward one page/slide (clamped at the parsed total), emits
     * {@link pageChange} and scrolls the content pane to the top. Only PDF and
     * PPT/PPTX are paginated — for every other type the total is 1.
     */
    nextPage(): void {
        const p = Math.min(this.totalPages(), this.currentPage() + 1);
        this.currentPage.set(p);
        this.pageChange.emit(p);
        this.scrollContentToTop();
    }

    private scrollContentToTop(): void {
        const content = this.el.nativeElement.querySelector('[data-slot="file-viewer-content"]');
        if (content) content.scrollTop = 0;
        const pdfScroll = content?.querySelector('.overflow-auto');
        if (pdfScroll) pdfScroll.scrollTop = 0;
    }

    /** Zooms in one 0.25 step, capped at 3× (300%), and emits {@link zoomChange}. */
    zoomIn(): void {
        const z = Math.min(3, Math.round((this.currentZoom() + 0.25) * 100) / 100);
        this.currentZoom.set(z);
        this.zoomChange.emit(z);
    }

    /** Zooms out one 0.25 step, floored at 0.25× (25%), and emits {@link zoomChange}. */
    zoomOut(): void {
        const z = Math.max(0.25, Math.round((this.currentZoom() - 0.25) * 100) / 100);
        this.currentZoom.set(z);
        this.zoomChange.emit(z);
    }

    /**
     * Switches the visible spreadsheet tab by zero-based index (XLSX only). Sheets are
     * not pages — this does not emit {@link pageChange}, and an out-of-range index
     * simply renders an empty grid.
     */
    setActiveSheet(index: number): void {
        this.activeSheetIndex.set(index);
    }

    /**
     * `(valueChange)` of the Rendered / Text toggle. Pressing the pressed item
     * would clear a single-select group and leave the file with no view, so the
     * group is put back instead.
     */
    protected onMarkdownViewToggle(value: string | string[] | undefined): void {
        if (value === 'rendered' || value === 'text') {
            this.markdownView.set(value);
        } else {
            this.markdownToggle()?.value.set(this.markdownView());
        }
    }

    /**
     * `(error)` handler for the `<img>` / `<video>` / `<audio>` elements — parsing
     * succeeded but the browser refused the codec or data. Switches the viewer to its
     * error state and emits {@link loadError} with `message`.
     */
    onMediaError(message: string): void {
        this.handleError(message);
    }

    private async loadFromUrl(url: string): Promise<void> {
        this.state.set('loading');
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();
            const file = new File([blob], this.extractFilename(url), { type: blob.type });
            await this.loadFile(file);
        } catch (err) {
            this.handleError(err instanceof Error ? err.message : this.t().loadFailed);
        }
    }

    private extractFilename(url: string): string {
        try {
            const u = new URL(url, globalThis.location?.href);
            const path = u.pathname;
            const name = path.split('/').pop();
            return name || 'file';
        } catch {
            return 'file';
        }
    }

    private async loadFile(file: File | Blob): Promise<void> {
        this.state.set('loading');
        this.errorMessage.set('');

        try {
            const buffer = await file.arrayBuffer();
            const bytes = new Uint8Array(buffer);
            this.source.set({ name: file instanceof File ? file.name : '', mime: file.type });

            const typeResult = this.type()
                ? { type: this.type() as FileViewerType, mimeType: '', extension: '' }
                : await this.detectTypeResult(bytes);
            const fileType = typeResult.type;
            this.detectedType.set(fileType);

            const blobUrl = URL.createObjectURL(file);
            this.blobUrls.push(blobUrl);
            this.downloadUrl.set(this.sanitizer.bypassSecurityTrustUrl(blobUrl));

            await this.processFile(fileType, bytes, file, typeResult.mimeType);

            this.state.set('loaded');
            this.loaded.emit({
                type: fileType,
                filename: this.displayFilename(),
            });
        } catch (err) {
            this.handleError(err instanceof Error ? err.message : this.t().processFailed);
        }
    }

    private async detectTypeResult(bytes: Uint8Array): Promise<FileTypeResult> {
        const { detectFileType } = await import('../../lib/parsers/file-type-detector');
        return detectFileType(bytes);
    }

    private async processFile(type: FileViewerType, bytes: Uint8Array, file: File | Blob, mimeType: string): Promise<void> {
        switch (type) {
            case 'image':
                await this.processImage(bytes, file);
                break;
            case 'pdf':
                await this.processPdf(bytes);
                break;
            case 'xlsx':
                await this.processXlsx(bytes);
                break;
            case 'docx':
                await this.processDocx(bytes);
                break;
            case 'doc':
                await this.processDoc(bytes);
                break;
            case 'pptx':
                await this.processPptx(bytes);
                break;
            case 'ppt':
                await this.processLegacyPpt(bytes);
                break;
            case 'text':
                this.processText(bytes);
                break;
            case 'video':
            case 'audio':
                this.processMedia(bytes, mimeType);
                break;
            default:
                break;
        }
    }

    private async processImage(bytes: Uint8Array, file: File | Blob): Promise<void> {
        const isSvg = this.checkIfSvg(bytes);
        if (isSvg) {
            const svgText = new TextDecoder().decode(bytes);
            const { sanitizeSvg } = await import('../../lib/parsers/svg-sanitizer');
            const sanitized = sanitizeSvg(svgText);
            if (!sanitized) throw new Error(this.t().invalidSvg);
            const blob = new Blob([sanitized], { type: 'image/svg+xml' });
            const url = URL.createObjectURL(blob);
            this.blobUrls.push(url);
            this.imageSrc.set(this.sanitizer.bypassSecurityTrustUrl(url));
        } else {
            const url = URL.createObjectURL(file);
            this.blobUrls.push(url);
            this.imageSrc.set(this.sanitizer.bypassSecurityTrustUrl(url));
        }
    }

    private checkIfSvg(bytes: Uint8Array): boolean {
        let offset = 0;
        if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
            offset = 3;
        }
        const length = Math.min(bytes.length, 256);
        let text = '';
        for (let i = offset; i < length; i++) {
            text += String.fromCodePoint(bytes[i]);
        }
        const trimmed = text.trimStart().toLowerCase();
        return trimmed.startsWith('<svg') || trimmed.startsWith('<?xml');
    }

    private async processPdf(bytes: Uint8Array): Promise<void> {
        const { renderPixelPerfectPaged } = await import('../../lib/parsers/pdf-pixel-perfect');
        const result = await renderPixelPerfectPaged(bytes.buffer as ArrayBuffer);
        this.pdfPages.set(result.pages);
        this.pdfGlobalCss.set(result.globalCss);
        this.totalPages.set(result.totalPages);
        this.currentPage.set(1);
    }

    private async processXlsx(bytes: Uint8Array): Promise<void> {
        const { parseXlsx } = await import('../../lib/parsers/xlsx-reader');
        const result = parseXlsx(bytes);
        this.xlsxData.set(result);
        this.activeSheetIndex.set(0);
    }

    private async processDocx(bytes: Uint8Array): Promise<void> {
        const { parseDocx } = await import('../../lib/parsers/docx-parser');
        const result = parseDocx(bytes);
        this.docxRtl.set(this.detectDocumentRtl(result.elements));
        const headerHtml = this.renderDocxHeadersFooters(result.headers, 'header');
        const bodyHtml = this.renderDocxToHtml(result.elements);
        const footerHtml = this.renderDocxHeadersFooters(result.footers, 'footer');
        const footnotesHtml = this.renderDocxFootnotes(result.footnotes, result.endnotes);
        const commentsHtml = this.renderDocxComments(result.comments);
        this.docxRenderedHtml.set(headerHtml + bodyHtml + footerHtml + footnotesHtml + commentsHtml);
    }

    private async processDoc(bytes: Uint8Array): Promise<void> {
        const { parseDocEnhanced } = await import('../../lib/parsers/doc-enhanced-parser');
        const result = parseDocEnhanced(bytes);
        this.docxRtl.set(this.detectDocumentRtl(result.elements));
        this.docxRenderedHtml.set(this.renderDocxToHtml(result.elements));
    }

    private detectDocumentRtl(elements: ReadonlyArray<{ type: string }>): boolean {
        let rtlCount = 0;
        let totalCount = 0;
        for (const el of elements) {
            if (el.type === 'paragraph') {
                const para = el as { type: string; rtl?: boolean };
                totalCount++;
                if (para.rtl) rtlCount++;
            }
        }
        return totalCount > 0 && rtlCount > totalCount / 2;
    }

    private renderDocxToHtml(elements: ReadonlyArray<unknown>): string {
        const parts: string[] = [];
        for (const el of elements) {
            const element = el as { type: string };
            if (element.type === 'paragraph') {
                parts.push(this.renderDocxParagraph(el));
            } else if (element.type === 'table') {
                parts.push(this.renderDocxTable(el));
            } else if (element.type === 'image') {
                parts.push(this.renderDocxImage(el));
            }
        }
        return parts.join('\n');
    }

    private renderDocxParagraph(el: unknown): string {
        const para = el as {
            runs: ReadonlyArray<{
                text: string;
                href?: string;
                breakType?: string;
                isInserted?: boolean;
                isDeleted?: boolean;
                anchorId?: string;
                style: {
                    bold?: boolean; italic?: boolean; underline?: boolean;
                    strikethrough?: boolean; doubleStrikethrough?: boolean;
                    caps?: boolean; smallCaps?: boolean;
                    fontSize?: number; color?: string; fontFamily?: string;
                    highlight?: string; backgroundColor?: string;
                    vertAlign?: string; rtl?: boolean;
                    charSpacing?: number; hidden?: boolean;
                };
            }>;
            style: string;
            listLevel?: number; listType?: string;
            rtl?: boolean; alignment?: string;
            spacingBefore?: number; spacingAfter?: number; lineSpacing?: number;
            indentLeft?: number; indentRight?: number; indentHanging?: number;
            indentFirstLine?: number;
            shading?: string;
            borders?: {
                top?: { style: string; color: string; size: number };
                bottom?: { style: string; color: string; size: number };
                left?: { style: string; color: string; size: number };
                right?: { style: string; color: string; size: number };
            };
        };

        const content = para.runs.map(run => this.buildRunHtml(run)).join('');
        if (!content.trim()) {
            const hasPageBreak = para.runs.some(r => r.breakType === 'page');
            if (hasPageBreak) return '<hr class="my-8 border-t-2 border-dashed border-muted-foreground/30" />';
            return '';
        }

        const attrs = this.buildParagraphAttrs(para);
        const tag = this.getParagraphTag(para);

        return `<${tag.tag} ${attrs}>${tag.prefix}${content}${tag.suffix}</${tag.tag}>`;
    }

    private buildRunHtml(run: {
        text: string;
        href?: string;
        breakType?: string;
        isInserted?: boolean;
        isDeleted?: boolean;
        anchorId?: string;
        style: {
            bold?: boolean; italic?: boolean; underline?: boolean;
            strikethrough?: boolean; doubleStrikethrough?: boolean;
            caps?: boolean; smallCaps?: boolean;
            fontSize?: number; color?: string; fontFamily?: string;
            highlight?: string; backgroundColor?: string;
            vertAlign?: string; rtl?: boolean;
            charSpacing?: number; hidden?: boolean;
        };
    }): string {
        if (run.style.hidden) return '';
        if (run.breakType === 'page') return '<hr class="my-8 border-t-2 border-dashed border-muted-foreground/30" />';
        if (run.anchorId) return `<a id="${this.escapeHtml(run.anchorId)}"></a>`;

        let text = this.wrapRunInlineFormatting(this.escapeHtml(run.text), run);

        const styles = this.buildRunStyles(run.style);
        const dirAttr = run.style.rtl ? ' dir="rtl"' : '';
        if (styles || dirAttr) {
            text = `<span${dirAttr}${this.styleAttr(styles)}>${text}</span>`;
        }

        const href = run.href ? safeLinkHref(run.href) : undefined;
        if (href) {
            text = `<a href="${this.escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
        }

        return text;
    }

    private wrapRunInlineFormatting(text: string, run: {
        isInserted?: boolean; isDeleted?: boolean;
        style: {
            bold?: boolean; italic?: boolean; underline?: boolean;
            strikethrough?: boolean; doubleStrikethrough?: boolean;
            vertAlign?: string;
        };
    }): string {
        if (run.style.bold) text = `<strong>${text}</strong>`;
        if (run.style.italic) text = `<em>${text}</em>`;
        if (run.style.underline) text = `<u>${text}</u>`;
        if (run.style.strikethrough || run.style.doubleStrikethrough) text = `<s>${text}</s>`;
        if (run.style.vertAlign === 'superscript') text = `<sup>${text}</sup>`;
        if (run.style.vertAlign === 'subscript') text = `<sub>${text}</sub>`;
        if (run.isInserted) text = `<ins class="bg-green-100 dark:bg-green-900/30">${text}</ins>`;
        if (run.isDeleted) text = `<del class="bg-red-100 dark:bg-red-900/30 text-muted-foreground">${text}</del>`;
        return text;
    }

    private buildRunStyles(style: {
        fontSize?: number; color?: string; fontFamily?: string;
        highlight?: string; backgroundColor?: string;
        doubleStrikethrough?: boolean; caps?: boolean; smallCaps?: boolean;
        charSpacing?: number;
    }): string {
        const parts: string[] = [];
        const color = cssColor(style.color);
        if (color) parts.push(`color:${color}`);
        if (style.fontSize) parts.push(`font-size:${style.fontSize}pt`);
        if (style.fontFamily) parts.push(`font-family:${cssFontFamily(style.fontFamily)},sans-serif`);
        const background = cssColor(style.highlight) ?? cssColor(style.backgroundColor);
        if (background) parts.push(`background-color:${background}`);
        if (style.doubleStrikethrough) parts.push('text-decoration-style:double');
        if (style.caps) parts.push('text-transform:uppercase');
        if (style.smallCaps) parts.push('font-variant:small-caps');
        if (style.charSpacing) parts.push(`letter-spacing:${style.charSpacing}pt`);
        return parts.join(';');
    }

    private buildParagraphAttrs(para: {
        rtl?: boolean; alignment?: string;
        spacingBefore?: number; spacingAfter?: number; lineSpacing?: number;
        indentLeft?: number; indentRight?: number; indentHanging?: number;
        indentFirstLine?: number; listLevel?: number;
        shading?: string;
        borders?: {
            top?: { style: string; color: string; size: number };
            bottom?: { style: string; color: string; size: number };
            left?: { style: string; color: string; size: number };
            right?: { style: string; color: string; size: number };
        };
    }): string {
        const attrs: string[] = [];
        if (para.rtl) attrs.push('dir="rtl"');

        const styles = this.buildParagraphStyles(para);
        if (styles) attrs.push(this.styleAttr(styles).trimStart());

        return attrs.join(' ');
    }

    private buildParagraphStyles(para: {
        alignment?: string; spacingBefore?: number; spacingAfter?: number;
        lineSpacing?: number; indentLeft?: number; indentRight?: number;
        indentHanging?: number; indentFirstLine?: number; listLevel?: number;
        shading?: string;
        borders?: {
            top?: { style: string; color: string; size: number };
            bottom?: { style: string; color: string; size: number };
            left?: { style: string; color: string; size: number };
            right?: { style: string; color: string; size: number };
        };
    }): string {
        const parts: string[] = [];
        if (para.alignment) parts.push(`text-align:${this.mapDocxAlignment(para.alignment)}`);
        if (para.spacingBefore) parts.push(`margin-top:${para.spacingBefore}pt`);
        if (para.spacingAfter) parts.push(`margin-bottom:${para.spacingAfter}pt`);
        if (para.lineSpacing && para.lineSpacing > 0) parts.push(`line-height:${para.lineSpacing}`);
        if (para.indentLeft) parts.push(`margin-left:${para.indentLeft}pt`);
        if (para.indentRight) parts.push(`margin-right:${para.indentRight}pt`);
        if (para.indentHanging) parts.push(`text-indent:-${para.indentHanging}pt`);
        if (para.indentFirstLine) parts.push(`text-indent:${para.indentFirstLine}pt`);
        if (para.listLevel !== undefined) parts.push(`margin-left:${(para.listLevel) * 24}px`);
        const shading = cssColor(para.shading);
        if (shading) parts.push(`background-color:${shading};padding:4px 8px`);
        if (para.borders) {
            this.appendBorderStyles(parts, para.borders);
        }
        return parts.join(';');
    }

    private appendBorderStyles(parts: string[], borders: {
        top?: { style: string; color: string; size: number };
        bottom?: { style: string; color: string; size: number };
        left?: { style: string; color: string; size: number };
        right?: { style: string; color: string; size: number };
    }): void {
        if (borders.top) parts.push(cssBorder('top', borders.top.size, borders.top.color));
        if (borders.bottom) parts.push(cssBorder('bottom', borders.bottom.size, borders.bottom.color));
        if (borders.left) parts.push(cssBorder('left', borders.left.size, borders.left.color));
        if (borders.right) parts.push(cssBorder('right', borders.right.size, borders.right.color));
        if (borders.top || borders.bottom || borders.left || borders.right) {
            parts.push('padding:4px 8px');
        }
    }

    private getParagraphTag(para: {
        style: string; listType?: string; listLevel?: number;
    }): { tag: string; prefix: string; suffix: string } {
        const headingMatch = /Heading(\d)/.exec(para.style);
        if (headingMatch) {
            const level = Number.parseInt(headingMatch[1], 10);
            if (level >= 1 && level <= 6) {
                const cls = HEADING_CLASSES[level] ?? 'font-bold mt-4 mb-2';
                return { tag: `h${level} class="${cls}"`, prefix: '', suffix: '' };
            }
        }
        if (para.listType) {
            return { tag: 'li', prefix: '', suffix: '' };
        }
        return { tag: 'p class="mb-3 leading-relaxed"', prefix: '', suffix: '' };
    }

    private mapDocxAlignment(alignment: string): string {
        switch (alignment) {
            case 'right': return 'right';
            case 'center': return 'center';
            case 'justify': return 'justify';
            default: return 'left';
        }
    }

    private renderDocxTable(el: unknown): string {
        const table = el as {
            rows: ReadonlyArray<{
                cells: ReadonlyArray<{
                    elements: ReadonlyArray<{ type: string }>;
                    colSpan: number;
                    rowSpan: number;
                    cellStyle?: {
                        backgroundColor?: string; verticalAlign?: string;
                        width?: number; widthUnit?: string;
                        borders?: {
                            top?: { size: number; color: string };
                            bottom?: { size: number; color: string };
                            left?: { size: number; color: string };
                            right?: { size: number; color: string };
                        };
                        paddings?: {
                            top?: number; bottom?: number; left?: number; right?: number;
                        };
                    };
                }>;
                rowStyle?: { height?: number; isHeader?: boolean };
            }>;
            tableStyle?: {
                width?: number; widthUnit?: string;
            };
        };

        const tableWidth = this.buildTableWidth(table.tableStyle);
        let html = `<table class="w-full border-collapse my-4 text-sm"${tableWidth}>`;

        let inThead = false;
        for (const row of table.rows) {
            const isHeader = row.rowStyle?.isHeader ?? false;
            if (isHeader && !inThead) { html += '<thead>'; inThead = true; }
            if (!isHeader && inThead) { html += '</thead><tbody>'; inThead = false; }

            const rowHeight = row.rowStyle?.height ? ` style="height:${row.rowStyle.height}pt"` : '';
            html += `<tr${rowHeight}>`;
            for (const cell of row.cells) {
                if (cell.rowSpan === 0) continue;
                html += this.renderDocxTableCell(cell, isHeader);
            }
            html += '</tr>';
        }

        if (inThead) html += '</thead>';
        html += '</table>';
        return html;
    }

    private buildTableWidth(tableStyle?: { width?: number; widthUnit?: string }): string {
        if (!tableStyle?.width) return '';
        if (tableStyle.widthUnit === 'pct') return ` style="width:${tableStyle.width / 50}%"`;
        return ` style="width:${tableStyle.width / TWIPS_PER_PT}pt"`;
    }

    private renderDocxTableCell(cell: {
        elements: ReadonlyArray<{ type: string }>;
        colSpan: number;
        rowSpan: number;
        cellStyle?: {
            backgroundColor?: string; verticalAlign?: string;
            width?: number; widthUnit?: string;
            borders?: {
                top?: { size: number; color: string };
                bottom?: { size: number; color: string };
                left?: { size: number; color: string };
                right?: { size: number; color: string };
            };
            paddings?: {
                top?: number; bottom?: number; left?: number; right?: number;
            };
        };
    }, isHeader: boolean): string {
        const tag = isHeader ? 'th' : 'td';
        const content = this.renderDocxCellContent(cell.elements);
        const colspan = cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '';
        const rowspan = cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '';
        const cellStyles = this.buildCellStyles(cell.cellStyle);

        return `<${tag} class="border border-border px-2 py-1"${colspan}${rowspan}${cellStyles}>${content}</${tag}>`;
    }

    private renderDocxCellContent(elements: ReadonlyArray<{ type: string }>): string {
        const parts: string[] = [];
        for (const el of elements) {
            if (el.type === 'paragraph') {
                const paraHtml = this.renderDocxParagraph(el);
                if (paraHtml) parts.push(paraHtml);
            } else if (el.type === 'table') {
                parts.push(this.renderDocxTable(el));
            }
        }
        return parts.join('');
    }

    private buildCellStyles(cellStyle?: {
        backgroundColor?: string; verticalAlign?: string;
        width?: number; widthUnit?: string;
        borders?: {
            top?: { size: number; color: string };
            bottom?: { size: number; color: string };
            left?: { size: number; color: string };
            right?: { size: number; color: string };
        };
        paddings?: {
            top?: number; bottom?: number; left?: number; right?: number;
        };
    }): string {
        if (!cellStyle) return '';
        const parts: string[] = [];
        const background = cssColor(cellStyle.backgroundColor);
        if (background) parts.push(`background-color:${background}`);
        if (cellStyle.verticalAlign) parts.push(`vertical-align:${this.mapVerticalAlign(cellStyle.verticalAlign)}`);
        this.appendCellWidth(cellStyle, parts);
        this.appendCellBorders(cellStyle.borders, parts);
        this.appendCellPaddings(cellStyle.paddings, parts);
        return this.styleAttr(parts.join(';'));
    }

    private appendCellWidth(cellStyle: { width?: number; widthUnit?: string }, parts: string[]): void {
        if (!cellStyle.width) return;
        if (cellStyle.widthUnit === 'pct') {
            parts.push(`width:${cellStyle.width / 50}%`);
        } else {
            parts.push(`width:${cellStyle.width / TWIPS_PER_PT}pt`);
        }
    }

    private appendCellBorders(borders: {
        top?: { size: number; color: string }; bottom?: { size: number; color: string };
        left?: { size: number; color: string }; right?: { size: number; color: string };
    } | undefined, parts: string[]): void {
        if (!borders) return;
        if (borders.top) parts.push(cssBorder('top', borders.top.size, borders.top.color));
        if (borders.bottom) parts.push(cssBorder('bottom', borders.bottom.size, borders.bottom.color));
        if (borders.left) parts.push(cssBorder('left', borders.left.size, borders.left.color));
        if (borders.right) parts.push(cssBorder('right', borders.right.size, borders.right.color));
    }

    private appendCellPaddings(paddings: {
        top?: number; bottom?: number; left?: number; right?: number;
    } | undefined, parts: string[]): void {
        if (!paddings) return;
        if (paddings.top) parts.push(`padding-top:${paddings.top}pt`);
        if (paddings.bottom) parts.push(`padding-bottom:${paddings.bottom}pt`);
        if (paddings.left) parts.push(`padding-left:${paddings.left}pt`);
        if (paddings.right) parts.push(`padding-right:${paddings.right}pt`);
    }

    private mapVerticalAlign(val: string): string {
        if (val === 'middle') return 'middle';
        if (val === 'bottom') return 'bottom';
        return 'top';
    }

    private renderDocxImage(el: unknown): string {
        const img = el as { dataUrl: string; width: number; height: number; altText: string };
        const src = imageDataUrl(img.dataUrl);
        if (!src) return '';
        return `<img src="${src}" width="${img.width}" height="${img.height}" alt="${this.escapeHtml(img.altText)}" class="my-2 max-w-full" />`;
    }

    private renderDocxFootnotes(
        footnotes: ReadonlyArray<{ id: string; paragraphs: ReadonlyArray<unknown> }>,
        endnotes: ReadonlyArray<{ id: string; paragraphs: ReadonlyArray<unknown> }>,
    ): string {
        const allNotes = [...footnotes, ...endnotes];
        if (allNotes.length === 0) return '';

        let html = '<hr class="my-6 border-t border-border" />';
        html += '<section class="text-xs text-muted-foreground space-y-1">';
        for (const note of allNotes) {
            const content = note.paragraphs.map(p => this.renderDocxParagraph(p)).join('');
            html += `<div><sup>${this.escapeHtml(note.id)}</sup> ${content}</div>`;
        }
        html += '</section>';
        return html;
    }

    private renderDocxComments(
        comments: ReadonlyArray<{ id: string; author: string; date: string; paragraphs: ReadonlyArray<unknown> }>,
    ): string {
        if (comments.length === 0) return '';

        let html = '<hr class="my-6 border-t border-border" />';
        html += '<section class="text-xs text-muted-foreground space-y-2">';
        html += '<h4 class="font-semibold text-sm text-foreground">Comments</h4>';
        for (const comment of comments) {
            const content = comment.paragraphs.map(p => this.renderDocxParagraph(p)).join('');
            const authorHtml = comment.author ? `<strong>${this.escapeHtml(comment.author)}</strong>` : '';
            html += `<div class="border-l-2 border-muted pl-2"><sup>*${this.escapeHtml(comment.id)}</sup> ${authorHtml} ${content}</div>`;
        }
        html += '</section>';
        return html;
    }

    private renderDocxHeadersFooters(
        sections: ReadonlyArray<ReadonlyArray<unknown>>,
        type: 'header' | 'footer',
    ): string {
        if (sections.length === 0) return '';

        const first = sections[0];
        if (!first || first.length === 0) return '';

        const borderClass = type === 'header' ? 'border-b mb-4 pb-2' : 'border-t mt-4 pt-2';
        let html = `<section class="text-xs text-muted-foreground ${borderClass} border-border">`;
        html += this.renderDocxToHtml(first);
        html += '</section>';
        return html;
    }

    private async processPptx(bytes: Uint8Array): Promise<void> {
        const { parsePptx } = await import('../../lib/parsers/pptx-parser');
        const result = parsePptx(bytes);

        const slides = result.slides.map(slide => ({
            html: this.renderSlideToHtml(slide),
            width: result.slideWidth,
            height: result.slideHeight,
        }));

        this.pptxSlides.set(slides);
        this.totalPages.set(result.slides.length);
        this.currentPage.set(Math.min(this.page(), result.slides.length));
    }

    private async processLegacyPpt(bytes: Uint8Array): Promise<void> {
        const { parsePpt } = await import('../../lib/parsers/ppt-parser');
        const result = parsePpt(bytes);

        const slides = result.slides.map(slide => ({
            html: this.renderSlideToHtml(slide),
            width: result.slideWidth,
            height: result.slideHeight,
        }));

        this.pptxSlides.set(slides);
        this.totalPages.set(result.slides.length);
        this.currentPage.set(Math.min(this.page(), result.slides.length));
    }

    private renderSlideToHtml(slide: {
        elements: ReadonlyArray<{ type: string; x: number; y: number; width: number; height: number }>;
        backgroundColor?: string;
        backgroundImage?: string;
    }): string {
        const bgStyles = ['position:relative', 'width:100%', 'height:100%'];
        bgStyles.push(`background-color:${cssColor(slide.backgroundColor) ?? '#fff'}`);
        const backgroundImage = imageDataUrl(slide.backgroundImage);
        if (backgroundImage) {
            bgStyles.push(`background-image:url(${backgroundImage})`, 'background-size:cover', 'background-position:center');
        }
        let html = `<div${this.styleAttr(bgStyles.join(';'))}>`;
        for (const el of slide.elements) {
            html += this.renderSlideElement(el);
        }
        html += '</div>';
        return html;
    }

    private renderSlideElement(el: { type: string; x: number; y: number; width: number; height: number }): string {
        if (el.type === 'text') {
            return this.renderSlideTextFrame(el as unknown as PptxTextFrame);
        }
        if (el.type === 'image') {
            const img = el as unknown as { dataUrl: string; x: number; y: number; width: number; height: number };
            const src = imageDataUrl(img.dataUrl);
            if (!src) return '';
            return `<img src="${src}" style="position:absolute;left:${img.x}px;top:${img.y}px;width:${img.width}px;height:${img.height}px;object-fit:contain;z-index:2" />`;
        }
        if (el.type === 'table') {
            return this.renderSlideTable(el as unknown as PptxTableElement);
        }
        if (el.type === 'shape') {
            return this.renderSlideShape(el as unknown as PptxShapeElement);
        }
        if (el.type === 'connector') {
            return this.renderSlideConnector(el as unknown as PptxConnectorElement);
        }
        return '';
    }

    private renderSlideTextFrame(tf: PptxTextFrame): string {
        let content = '';
        let autoNumCounter = 0;
        for (const para of tf.paragraphs) {
            if (para.bullet?.type === 'autoNum') {
                autoNumCounter++;
            } else {
                autoNumCounter = 0;
            }
            content += this.renderSlideParagraph(para, autoNumCounter);
        }
        const styles = this.buildTextFrameStyles(tf);
        if (tf.fontScale && tf.fontScale < 1) {
            const invScale = Math.round(100 / tf.fontScale);
            const innerStyle = `transform:scale(${tf.fontScale});transform-origin:top left;width:${invScale}%`;
            return `<div${this.styleAttr(styles.join(';'))}><div style="${innerStyle}">${content}</div></div>`;
        }
        return `<div${this.styleAttr(styles.join(';'))}>${content}</div>`;
    }

    private renderSlideParagraph(para: PptxParagraph, autoNumCounter: number): string {
        let content = '';
        if (para.bullet && para.bullet.type !== 'none') {
            content += this.renderBulletPrefix(para.bullet, autoNumCounter);
        }
        for (const run of para.runs) {
            // Handle tab characters in run text
            if (run.text.includes('\t')) {
                const tabRendered = this.renderTabContent(run.text, para.tabs, para.defaultTabSize);
                const runWithReplacedText = { ...run, text: '' };
                const runHtml = this.renderSlideRun(runWithReplacedText);
                // Insert tab-rendered content into the span
                content += runHtml.replace('></span>', `>${tabRendered}</span>`).replace(/^$/, tabRendered);
            } else {
                content += this.renderSlideRun(run);
            }
        }
        if (!content) content = '<br/>';
        const styles = this.buildSlideParagraphStyles(para);
        const dirAttr = para.rtl ? ' dir="rtl"' : '';
        return `<div${this.styleAttr(styles.join(';'))}${dirAttr}>${content}</div>`;
    }

    private renderSlideRun(run: PptxTextRun): string {
        let text = this.wrapSlideRunFormatting(this.escapeHtml(run.text), run);

        const styles: string[] = [];
        if (run.fontSize) styles.push(`font-size:${run.fontSize}pt`);
        if (run.fontFamily) styles.push(`font-family:${cssFontFamily(run.fontFamily)},sans-serif`);

        this.applyRunFillStyles(run, styles);
        this.applyRunDecorationStyles(run, styles);
        this.applyRunTextEffects(run, styles);
        this.applySlideRunUnderline(run, styles);
        this.applySlideRunHyperlinkDefaults(run, styles);

        if (run.isHyperlink && !run.underline && !run.underlineStyle) {
            text = `<u>${text}</u>`;
        }

        const attrs: string[] = [];
        if (styles.length > 0) attrs.push(this.styleAttr(styles.join(';')).trimStart());
        if (run.hoverTooltip) attrs.push(`title="${this.escapeHtml(run.hoverTooltip)}"`);

        if (attrs.length > 0) text = `<span ${attrs.join(' ')}>${text}</span>`;
        return text;
    }

    private wrapSlideRunFormatting(text: string, run: PptxTextRun): string {
        if (run.bold) text = `<strong>${text}</strong>`;
        if (run.italic) text = `<em>${text}</em>`;
        if (run.strikethrough) text = `<s>${text}</s>`;
        if (run.baseline && run.baseline > 0) text = `<sup>${text}</sup>`;
        if (run.baseline && run.baseline < 0) text = `<sub>${text}</sub>`;
        if (run.underline && !run.underlineStyle) text = `<u>${text}</u>`;
        return text;
    }

    private applySlideRunUnderline(run: PptxTextRun, styles: string[]): void {
        if (run.underlineStyle) {
            styles.push(...this.buildUnderlineCss(run.underlineStyle));
        }
    }

    private applySlideRunHyperlinkDefaults(run: PptxTextRun, styles: string[]): void {
        if (run.isHyperlink && !run.color && !run.gradientFill && !run.noFill) {
            styles.push('color:#0563C1');
        }
    }

    private applyRunFillStyles(run: PptxTextRun, styles: string[]): void {
        if (run.noFill) {
            styles.push('color:transparent');
            return;
        }
        if (run.gradientFill) {
            styles.push(`background:${this.buildGradientCss(run.gradientFill)}`, '-webkit-background-clip:text', 'background-clip:text', 'color:transparent');
            return;
        }
        const imageFill = imageDataUrl(run.imageFill);
        if (imageFill) {
            styles.push(`background-image:url(${imageFill})`, 'background-size:cover', '-webkit-background-clip:text', 'background-clip:text', 'color:transparent');
            return;
        }
        if (run.patternFill) {
            styles.push(this.buildPatternCss(run.patternFill), '-webkit-background-clip:text', 'background-clip:text', 'color:transparent');
            return;
        }
        const color = cssColor(run.color);
        if (color) styles.push(`color:${color}`);
    }

    private applyRunDecorationStyles(run: PptxTextRun, styles: string[]): void {
        if (run.cap === 'all') styles.push('text-transform:uppercase');
        if (run.cap === 'small') styles.push('font-variant:small-caps');
        if (run.spc != null) styles.push(`letter-spacing:${run.spc}pt`);
        const highlight = cssColor(run.highlight);
        if (highlight) styles.push(`background-color:${highlight}`);
    }

    private applyRunTextEffects(run: PptxTextRun, styles: string[]): void {
        if (run.textOutline) {
            styles.push(`-webkit-text-stroke-width:${run.textOutline.width}pt`);
            const outlineColor = cssColor(run.textOutline.color);
            if (outlineColor) styles.push(`-webkit-text-stroke-color:${outlineColor}`);
            styles.push('paint-order:stroke fill');
        }
        if (run.effects) styles.push(...this.buildEffectsCss(run.effects, 'text'));
    }

    private renderBulletPrefix(bullet: PptxBullet, autoNumCounter: number): string {
        // Image bullet
        const bulletImage = imageDataUrl(bullet.imageDataUrl);
        if (bulletImage) {
            return `<img src="${bulletImage}" style="height:1em;vertical-align:middle;margin-right:0.25em;display:inline-block" />`;
        }

        let text = '';
        if (bullet.type === 'char') {
            text = bullet.char ?? '•';
        } else if (bullet.type === 'autoNum') {
            const startAt = bullet.startAt ?? 1;
            text = this.formatAutoNumber(bullet.autoNumScheme ?? 'arabicPeriod', autoNumCounter, startAt);
        }

        const styles: string[] = ['display:inline-block', 'min-width:1.5em', 'margin-right:0.25em'];
        const color = cssColor(bullet.color);
        if (color) styles.push(`color:${color}`);
        if (bullet.fontFamily) styles.push(`font-family:${cssFontFamily(bullet.fontFamily)},sans-serif`);
        if (bullet.sizePoints) styles.push(`font-size:${bullet.sizePoints}pt`);

        return `<span${this.styleAttr(styles.join(';'))}>${this.escapeHtml(text)}</span>`;
    }

    private formatAutoNumber(scheme: string, counter: number, startAt: number): string {
        const n = counter - 1 + startAt;
        switch (scheme) {
            case 'arabicPeriod': return `${n}.`;
            case 'arabicParenR': return `${n})`;
            case 'romanUcPeriod': return `${this.toRoman(n)}.`;
            case 'romanLcPeriod': return `${this.toRoman(n).toLowerCase()}.`;
            case 'alphaUcPeriod': return `${this.toAlpha(n)}.`;
            case 'alphaLcPeriod': return `${this.toAlpha(n).toLowerCase()}.`;
            default: return `${n}.`;
        }
    }

    private toRoman(n: number): string {
        const vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
        const syms = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I'];
        let result = '';
        let remaining = n;
        for (let i = 0; i < vals.length; i++) {
            while (remaining >= vals[i]) {
                result += syms[i];
                remaining -= vals[i];
            }
        }
        return result;
    }

    private toAlpha(n: number): string {
        if (n <= 0) return '';
        let result = '';
        let remaining = n;
        while (remaining > 0) {
            remaining--;
            result = String.fromCodePoint(65 + (remaining % 26)) + result;
            remaining = Math.floor(remaining / 26);
        }
        return result;
    }

    private buildTextFrameStyles(tf: {
        readonly x: number; readonly y: number; readonly width: number; readonly height: number;
        readonly fillColor?: string; readonly borderColor?: string;
        readonly borderWidth?: number; readonly rotation?: number;
    }): string[] {
        const styles = [
            'position:absolute',
            `left:${tf.x}px`, `top:${tf.y}px`,
            `width:${tf.width}px`,
            'padding:4px', 'box-sizing:border-box',
            'z-index:4',
        ];
        const fillColor = cssColor(tf.fillColor);
        if (fillColor) styles.push(`background-color:${fillColor}`);
        const borderColor = cssColor(tf.borderColor);
        if (borderColor) styles.push(`border:${tf.borderWidth ?? 1}px solid ${borderColor}`);
        if (tf.rotation) styles.push(`transform:rotate(${tf.rotation}deg)`);
        return styles;
    }

    private buildSlideParagraphStyles(para: PptxParagraph): string[] {
        const styles: string[] = ['margin:0'];
        if (para.alignment) styles.push(`text-align:${this.mapSlideAlignment(para.alignment)}`);
        if (para.spacingBefore) styles.push(`margin-top:${para.spacingBefore}pt`);
        if (para.spacingAfter) styles.push(`margin-bottom:${para.spacingAfter}pt`);
        if (para.lineSpacing) styles.push(`line-height:${para.lineSpacing}`);
        if (para.marginLeft) styles.push(`margin-left:${para.marginLeft}px`);
        if (para.indent) styles.push(`text-indent:${para.indent}px`);
        if (para.level) styles.push(`padding-left:${para.level * 24}px`);
        if (para.fontAlign) {
            const vaMap: Record<string, string> = { auto: 'baseline', t: 'top', ctr: 'middle', base: 'baseline', b: 'bottom' };
            styles.push(`vertical-align:${vaMap[para.fontAlign] ?? 'baseline'}`);
        }
        return styles;
    }

    private renderSlideShape(shape: PptxShapeElement): string {
        const styles: string[] = [
            'position:absolute',
            `left:${shape.x}px`, `top:${shape.y}px`,
            `width:${shape.width}px`, `height:${shape.height}px`,
            'z-index:1',
        ];

        this.applyShapeFillStyles(shape, styles);

        const borderColor = cssColor(shape.borderColor);
        if (borderColor) {
            const borderStyle = this.mapDashStyleToCss(shape.dashStyle);
            styles.push(`border:${shape.borderWidth ?? 1}px ${borderStyle} ${borderColor}`);
        }
        if (shape.rotation) styles.push(`transform:rotate(${shape.rotation}deg)`);

        const borderRadius = this.getShapeBorderRadius(shape.shapeType);
        if (borderRadius) styles.push(`border-radius:${borderRadius}`);

        const clipPath = this.getShapeClipPath(shape.shapeType);
        if (clipPath) styles.push(`clip-path:${clipPath}`);

        if (shape.effects) styles.push(...this.buildEffectsCss(shape.effects, 'shape'));

        return `<div${this.styleAttr(styles.join(';'))}></div>`;
    }

    private applyShapeFillStyles(shape: PptxShapeElement, styles: string[]): void {
        const imageFill = imageDataUrl(shape.imageFill);
        const fillColor = cssColor(shape.fillColor);
        if (shape.gradientFill) {
            styles.push(`background:${this.buildGradientCss(shape.gradientFill)}`);
        } else if (imageFill) {
            styles.push(`background-image:url(${imageFill})`, 'background-size:cover');
        } else if (shape.patternFill) {
            styles.push(this.buildPatternCss(shape.patternFill));
        } else if (fillColor) {
            styles.push(`background-color:${fillColor}`);
        }
    }

    private getShapeBorderRadius(shapeType: string): string {
        switch (shapeType) {
            case 'roundRect': return '8px';
            case 'ellipse': return '50%';
            default: return '';
        }
    }

    private getShapeClipPath(shapeType: string): string {
        switch (shapeType) {
            case 'rightArrow':
            case 'notchedRightArrow':
                return 'polygon(0 20%, 70% 20%, 70% 0, 100% 50%, 70% 100%, 70% 80%, 0 80%)';
            case 'leftArrow':
                return 'polygon(30% 0, 30% 20%, 100% 20%, 100% 80%, 30% 80%, 30% 100%, 0 50%)';
            case 'upArrow':
                return 'polygon(50% 0, 100% 30%, 80% 30%, 80% 100%, 20% 100%, 20% 30%, 0 30%)';
            case 'downArrow':
                return 'polygon(20% 0, 80% 0, 80% 70%, 100% 70%, 50% 100%, 0 70%, 20% 70%)';
            case 'leftRightArrow':
                return 'polygon(0 50%, 15% 20%, 15% 35%, 85% 35%, 85% 20%, 100% 50%, 85% 80%, 85% 65%, 15% 65%, 15% 80%)';
            case 'upDownArrow':
                return 'polygon(50% 0, 80% 15%, 65% 15%, 65% 85%, 80% 85%, 50% 100%, 20% 85%, 35% 85%, 35% 15%, 20% 15%)';
            case 'chevron':
                return 'polygon(0 0, 80% 0, 100% 50%, 80% 100%, 0 100%, 20% 50%)';
            case 'homePlate':
                return 'polygon(0 0, 85% 0, 100% 50%, 85% 100%, 0 100%)';
            default:
                return '';
        }
    }

    private mapDashStyleToCss(dashStyle?: string): string {
        if (!dashStyle) return 'solid';
        switch (dashStyle) {
            case 'dot':
            case 'sysDot': return 'dotted';
            case 'dash':
            case 'sysDash':
            case 'lgDash':
            case 'dashDot':
            case 'lgDashDot':
            case 'sysDashDot':
            case 'lgDashDotDot':
            case 'sysDashDotDot': return 'dashed';
            default: return 'solid';
        }
    }

    private renderSlideConnector(conn: PptxConnectorElement): string {
        const color = cssColor(conn.color) ?? '#000';
        const lw = conn.lineWidth ?? 1;
        const pad = lw + 2;
        const w = Math.max(conn.width, 0);
        const h = Math.max(conn.height, 0);
        const svgW = w + pad * 2;
        const svgH = h + pad * 2;

        const dashAttr = this.getConnectorDashAttr(conn.dashStyle);
        const markerId = `pptx-arrow-${FileViewerComponent.markerSequence++}`;
        const markerDefs = this.getConnectorMarkerDefs(conn, color, markerId);
        const markerAttrs = this.getConnectorMarkerAttrs(conn, markerId);

        const pathD = this.buildConnectorPath(conn.connectorType, w, h, conn.flipH, conn.flipV, pad);

        const rotateStyle = conn.rotation ? `transform:rotate(${conn.rotation}deg);transform-origin:center;` : '';
        return `<svg style="position:absolute;left:${conn.x - pad}px;top:${conn.y - pad}px;width:${svgW}px;height:${svgH}px;${rotateStyle}pointer-events:none;z-index:1">${markerDefs}<path d="${pathD}" stroke="${color}" stroke-width="${lw}" fill="none"${dashAttr}${markerAttrs}/></svg>`;
    }

    private flipPoint(x: number, y: number, w: number, h: number, fH?: boolean, fV?: boolean): [number, number] {
        return [fH ? w - x : x, fV ? h - y : y];
    }

    private buildConnectorPath(
        connType: string | undefined, w: number, h: number, flipH?: boolean, flipV?: boolean, pad = 0,
    ): string {
        if (connType?.startsWith('bentConnector')) {
            return this.buildBentConnectorPath(connType, w, h, flipH, flipV, pad);
        }
        if (connType?.startsWith('curvedConnector')) {
            return this.buildCurvedConnectorPath(w, h, flipH, flipV, pad);
        }
        // Straight line: start at (0,0), end at (w,h) in logical space, then flip + offset by pad
        const [x1, y1] = this.flipPoint(0, 0, w, h, flipH, flipV);
        const [x2, y2] = this.flipPoint(w, h, w, h, flipH, flipV);
        return `M${x1 + pad},${y1 + pad} L${x2 + pad},${y2 + pad}`;
    }

    private buildBentConnectorPath(
        connType: string, w: number, h: number, flipH?: boolean, flipV?: boolean, pad = 0,
    ): string {
        const midX = w / 2;
        const fp = (x: number, y: number): [number, number] => {
            const [fx, fy] = this.flipPoint(x, y, w, h, flipH, flipV);
            return [fx + pad, fy + pad];
        };

        if (connType === 'bentConnector2') {
            const [x0, y0] = fp(0, 0);
            const [x1, y1] = fp(w, 0);
            const [x2, y2] = fp(w, h);
            return `M${x0},${y0} L${x1},${y1} L${x2},${y2}`;
        }

        // bentConnector3+: Z-shape horizontal-first
        const [x0, y0] = fp(0, 0);
        const [x1, y1] = fp(midX, 0);
        const [x2, y2] = fp(midX, h);
        const [x3, y3] = fp(w, h);
        return `M${x0},${y0} L${x1},${y1} L${x2},${y2} L${x3},${y3}`;
    }

    private buildCurvedConnectorPath(
        w: number, h: number, flipH?: boolean, flipV?: boolean, pad = 0,
    ): string {
        const fp = (x: number, y: number): [number, number] => {
            const [fx, fy] = this.flipPoint(x, y, w, h, flipH, flipV);
            return [fx + pad, fy + pad];
        };
        const [x0, y0] = fp(0, 0);
        const [cx1, cy1] = fp(w / 2, 0);
        const [cx2, cy2] = fp(w / 2, h);
        const [x1, y1] = fp(w, h);
        return `M${x0},${y0} C${cx1},${cy1} ${cx2},${cy2} ${x1},${y1}`;
    }

    private getConnectorDashAttr(dashStyle?: string): string {
        if (!dashStyle) return '';
        switch (dashStyle) {
            case 'dot':
            case 'sysDot': return ' stroke-dasharray="2,4"';
            case 'dash':
            case 'sysDash': return ' stroke-dasharray="8,4"';
            case 'lgDash': return ' stroke-dasharray="12,4"';
            case 'dashDot':
            case 'sysDashDot': return ' stroke-dasharray="8,4,2,4"';
            case 'lgDashDot': return ' stroke-dasharray="12,4,2,4"';
            case 'lgDashDotDot':
            case 'sysDashDotDot': return ' stroke-dasharray="12,4,2,4,2,4"';
            default: return '';
        }
    }

    private getConnectorMarkerDefs(conn: PptxConnectorElement, color: string, markerId: string): string {
        if (!conn.headEnd && !conn.tailEnd) return '';
        let defs = '<defs>';
        if (conn.tailEnd) {
            defs += `<marker id="${markerId}-end" markerWidth="10" markerHeight="7" refX="10" refY="3.5" orient="auto"><polygon points="0 0, 10 3.5, 0 7" fill="${color}"/></marker>`;
        }
        if (conn.headEnd) {
            defs += `<marker id="${markerId}-start" markerWidth="10" markerHeight="7" refX="0" refY="3.5" orient="auto"><polygon points="10 0, 0 3.5, 10 7" fill="${color}"/></marker>`;
        }
        defs += '</defs>';
        return defs;
    }

    private getConnectorMarkerAttrs(conn: PptxConnectorElement, markerId: string): string {
        let attrs = '';
        if (conn.tailEnd) attrs += ` marker-end="url(#${markerId}-end)"`;
        if (conn.headEnd) attrs += ` marker-start="url(#${markerId}-start)"`;
        return attrs;
    }

    private renderSlideTable(table: PptxTableElement): string {
        let html = `<div style="position:absolute;left:${table.x}px;top:${table.y}px;width:${table.width}px;height:${table.height}px;overflow:hidden;z-index:3">`;
        html += '<table style="width:100%;border-collapse:collapse;font-size:12px;">';

        if (table.columnWidths) {
            html += '<colgroup>';
            for (const w of table.columnWidths) {
                html += `<col style="width:${w}px">`;
            }
            html += '</colgroup>';
        }

        for (const row of table.rows) {
            html += '<tr>';
            for (const cell of row) {
                const text = this.escapeHtml(cell.text);
                const content = cell.bold ? `<strong>${text}</strong>` : text;
                const cellStyles: string[] = ['border:1px solid #ccc', 'padding:2px 4px'];
                const fillColor = cssColor(cell.fillColor);
                if (fillColor) cellStyles.push(`background:${fillColor}`);
                const color = cssColor(cell.color);
                if (color) cellStyles.push(`color:${color}`);
                html += `<td${this.styleAttr(cellStyles.join(';'))}>${content}</td>`;
            }
            html += '</tr>';
        }
        html += '</table></div>';
        return html;
    }

    private buildGradientCss(grad: PptxGradientFill): string {
        const stopStr = grad.stops.map(s => `${cssColor(s.color) ?? 'transparent'} ${s.position}%`).join(', ');
        if (grad.type === 'linear') {
            return `linear-gradient(${grad.angle ?? 0}deg, ${stopStr})`;
        }
        return `radial-gradient(ellipse at center, ${stopStr})`;
    }

    private buildPatternCss(pat: PptxPatternFill): string {
        const fg = cssColor(pat.fgColor) ?? '#000000';
        const bg = cssColor(pat.bgColor) ?? '#FFFFFF';
        const preset = pat.preset;

        if (preset.startsWith('pct')) {
            const pct = Number.parseInt(preset.replace('pct', ''), 10);
            const size = Math.max(4, Math.round(20 - pct / 6));
            return `background-color:${bg};background-image:radial-gradient(circle, ${fg} 1px, transparent 1px);background-size:${size}px ${size}px`;
        }

        return this.buildPatternCssForPreset(preset, fg, bg);
    }

    private resolvePatternGradient(preset: string): { angle: number; width: number } | null {
        const thin: Record<string, number> = {
            horz: 0, ltHorz: 0, narHorz: 0,
            vert: 90, ltVert: 90, narVert: 90,
            dnDiag: 45, ltDnDiag: 45,
            upDiag: 135, ltUpDiag: 135,
        };
        const thick: Record<string, number> = {
            dkHorz: 0,
            dkVert: 90,
            dkDnDiag: 45,
            dkUpDiag: 135,
        };
        if (preset in thin) return { angle: thin[preset], width: 1 };
        if (preset in thick) return { angle: thick[preset], width: 2 };
        return null;
    }

    private buildPatternCssForPreset(preset: string, fg: string, bg: string): string {
        const single = this.resolvePatternGradient(preset);
        if (single) {
            const { angle, width } = single;
            const gap = width === 1 ? 8 : 6;
            return `background-color:${bg};background-image:repeating-linear-gradient(${angle}deg,${fg},${fg} ${width}px,transparent ${width}px,transparent ${gap}px)`;
        }
        if (preset === 'cross' || preset === 'smGrid' || preset === 'lgGrid') {
            return `background-color:${bg};background-image:repeating-linear-gradient(0deg,${fg},${fg} 1px,transparent 1px,transparent 8px),repeating-linear-gradient(90deg,${fg},${fg} 1px,transparent 1px,transparent 8px)`;
        }
        if (preset === 'diagCross') {
            return `background-color:${bg};background-image:repeating-linear-gradient(45deg,${fg},${fg} 1px,transparent 1px,transparent 8px),repeating-linear-gradient(135deg,${fg},${fg} 1px,transparent 1px,transparent 8px)`;
        }
        return `background-color:${bg};background-image:repeating-linear-gradient(45deg,${fg},${fg} 1px,transparent 1px,transparent 8px)`;
    }

    private buildEffectsCss(effects: PptxEffects, context: 'text' | 'shape'): string[] {
        const result: string[] = [];
        const filters: string[] = [];

        if (effects.outerShadow) {
            const s = effects.outerShadow;
            const color = cssColor(s.color) ?? 'transparent';
            if (context === 'text') {
                result.push(`text-shadow:${s.offsetX}px ${s.offsetY}px ${s.blur}px ${color}`);
            } else {
                result.push(`box-shadow:${s.offsetX}px ${s.offsetY}px ${s.blur}px ${color}`);
            }
        }

        if (effects.innerShadow && context === 'shape') {
            const s = effects.innerShadow;
            result.push(`box-shadow:inset ${s.offsetX}px ${s.offsetY}px ${s.blur}px ${cssColor(s.color) ?? 'transparent'}`);
        }

        if (effects.glow) {
            const color = cssColor(effects.glow.color) ?? 'transparent';
            if (context === 'text') {
                filters.push(`drop-shadow(0 0 ${effects.glow.radius}px ${color})`);
            } else {
                result.push(`box-shadow:0 0 ${effects.glow.radius}px ${color}`);
            }
        }

        if (effects.blur) filters.push(`blur(${effects.blur}px)`);
        if (effects.softEdge) {
            result.push(`mask-image:radial-gradient(ellipse, black ${Math.max(0, 100 - effects.softEdge)}%, transparent 100%)`);
        }
        if (effects.reflection) {
            const r = effects.reflection;
            result.push(`-webkit-box-reflect:below ${r.distance}px linear-gradient(transparent, rgba(0,0,0,${r.startOpacity}))`);
        }
        if (filters.length > 0) result.push(`filter:${filters.join(' ')}`);

        return result;
    }

    private buildUnderlineCss(uStyle: PptxUnderlineStyle): string[] {
        const result: string[] = ['text-decoration-line:underline'];
        const color = cssColor(uStyle.color);
        if (color) result.push(`text-decoration-color:${color}`);
        if (uStyle.width) result.push(`text-decoration-thickness:${uStyle.width}pt`);

        if (uStyle.compound === 'dbl' || uStyle.compound === 'tri') {
            result.push('text-decoration-style:double');
        } else if (uStyle.dashStyle) {
            result.push(`text-decoration-style:${this.mapDashToDecorationStyle(uStyle.dashStyle)}`);
        }

        return result;
    }

    private mapDashToDecorationStyle(dashStyle: string): string {
        switch (dashStyle) {
            case 'dot':
            case 'sysDot': return 'dotted';
            case 'dash':
            case 'sysDash':
            case 'lgDash':
            case 'dashDot':
            case 'lgDashDot':
            case 'sysDashDot': return 'dashed';
            default: return 'solid';
        }
    }

    private renderTabContent(text: string, tabs?: ReadonlyArray<PptxTabStop>, defaultTabSize?: number): string {
        if (!text.includes('\t')) return this.escapeHtml(text);

        const parts = text.split('\t');
        let result = this.escapeHtml(parts[0]);

        for (let i = 1; i < parts.length; i++) {
            if (tabs && tabs.length >= i) {
                const tab = tabs[i - 1];
                const alignMap: Record<string, string> = { r: 'right', ctr: 'center' };
                const align = alignMap[tab.alignment ?? ''] ?? 'left';
                result += `<span style="display:inline-block;min-width:${tab.position}px;text-align:${align}"></span>`;
            } else {
                const tabWidth = defaultTabSize ?? 48;
                result += `<span style="display:inline-block;width:${tabWidth}px"></span>`;
            }
            result += this.escapeHtml(parts[i]);
        }

        return result;
    }

    private mapSlideAlignment(alignment: string): string {
        switch (alignment) {
            case 'ctr': return 'center';
            case 'r': return 'right';
            case 'just': return 'justify';
            default: return 'left';
        }
    }

    private processText(bytes: Uint8Array): void {
        this.textContent.set(new TextDecoder().decode(bytes));
    }

    private processMedia(bytes: Uint8Array, mimeType = 'application/octet-stream'): void {
        const effectiveMime = mimeType || 'application/octet-stream';
        const blob = new Blob([bytes as BlobPart], { type: effectiveMime });
        const url = URL.createObjectURL(blob);
        this.blobUrls.push(url);
        this.mediaSrc.set(this.sanitizer.bypassSecurityTrustUrl(url));
    }

    private handleError(message: string): void {
        this.state.set('error');
        this.errorMessage.set(message);
        this.loadError.emit({ type: this.detectedType(), message });
    }

    /** Escapes text for element content or for a double-quoted attribute value — the only attribute quoting this file emits. */
    private escapeHtml(str: string): string {
        return str
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;');
    }

    /**
     * ` style="…"` for a declaration list, attribute-escaped so no value inside it can
     * end the attribute; `''` when there are no declarations.
     */
    private styleAttr(css: string): string {
        return css ? ` style="${this.escapeHtml(css)}"` : '';
    }
}
