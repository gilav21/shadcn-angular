import {
    Directive,
    DestroyRef,
    Injector,
    ViewContainerRef,
    afterNextRender,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    type ComponentRef,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { first, firstValueFrom, type Observable, type Subscription } from 'rxjs';
import { addonSetting, type RichTextAddonSetting, type RichTextAddonState,
    RichTextEditorAddonHost,
    RichTextSanitizerService,
    RichTextPasteNormalizerService,
 } from '../..';
import { isValidImageDataUrl } from '../../../../lib/parsers/image-validator';
import { createLocaleBindings, type LocaleInput } from '../../../../lib/i18n';
import {
    RICH_TEXT_IMAGES_LOCALES,
    type RichTextImagesLocale,
} from './rich-text-images.locales';
import {
    RICH_TEXT_IMAGES_BUTTON_CONTEXT,
    type RichTextImagesButtonContext,
    type RichTextImageSources,
} from './rich-text-images.context';
import { RichTextImagesButtonComponent } from './rich-text-images-button.component';
import {
    RichTextImagesOverlayComponent,
    type ImageUploadErrorEntry,
} from './rich-text-images-overlay.component';
import type { RichTextImageResizerLabels } from './rich-text-images-resizer.component';
import {
    type ImageAlignment,
    type ImageInsertDefaults,
    TRANSPARENT_PIXEL,
    createImageElement,
    placeImageAtSelection,
    dataUrlToFile,
    readFileAsDataUrl,
} from './rich-text-images.utils';

const IMAGE_SLOT_ID = 'images.insert';
const AUTO_UPLOAD_STYLE_ID = 'ui-rte-auto-upload-styles';
const AUTO_UPLOAD_STYLES = `
    @keyframes ui-auto-upload-shimmer {
        0% { background-position: 200% 0; }
        100% { background-position: -200% 0; }
    }
    img[data-auto-upload-status="uploading"] {
        background: linear-gradient(90deg, hsl(var(--muted)) 25%, hsl(var(--muted-foreground) / 0.1) 50%, hsl(var(--muted)) 75%);
        background-size: 200% 100%;
        animation: ui-auto-upload-shimmer 1.5s ease-in-out infinite;
        border-radius: 0.375rem;
    }
    img[data-auto-upload-status="error"] {
        opacity: 0.4;
        border: 2px dashed hsl(var(--destructive));
        border-radius: 0.375rem;
    }
`;

/** How many live directives currently need the shared upload styles. */
let autoUploadStyleUsers = 0;

interface AutoUploadPending {
    readonly subscription: Subscription;
    readonly img: HTMLImageElement;
}

/**
 * Opt-in images addon for `<ui-rich-text-editor>`. Attaches via DI to the
 * `RichTextEditorAddonHost` the base provides and owns the whole image feature:
 * the toolbar image button + insert popover, image paste and drag-and-drop, the
 * upload pipeline (`uiRteImagesUpload`), and the
 * resize/align overlay on a selected image. The base editor keeps only
 * content-level image support (sanitizer + markdown); every image control is
 * opt-in through this directive.
 *
 * Inserts route through the host transaction (`mutateContent`) after the base
 * sanitizer validates the source, so an unsafe URL is rejected exactly as the
 * former built-in did. Paste/drop divert through the host's paste/drop
 * interceptor seams; the resize overlay mounts in the host's positioned
 * container. Strings resolve from `[uiRteImagesLocale]` (a registry key or a
 * full dictionary) or the app-wide `UI_LOCALE_ID` token — NOT the editor's own
 * `[locale]` input.
 *
 * ```html
 * <ui-rich-text-editor uiRteImages [uiRteImagesUpload]="{ uploader: upload }" />
 * ```
 */
/**
 * How images reach their final URL. Every field optional; unset fields keep
 * the defaults shown.
 */
export interface RichTextImagesUploadOptions {
    /** Turns a picked, dropped or pasted `File` into the URL stored in the document. Without it, files are refused. */
    readonly uploader?: (file: File) => Observable<string>;
    /** Also send base64 images that were pasted or typed through `uploader`. Default `false`. */
    readonly auto?: boolean;
    /** Which sources the insert popover offers. Default `'all'`. */
    readonly sources?: RichTextImageSources;
}

/**
 * How inserted images are sized and placed. Every field optional; unset
 * fields keep the defaults shown.
 */
export interface RichTextImagesLayoutOptions {
    /** Drag handles on a selected image. Default `true`. */
    readonly resize?: boolean;
    /** Alignment buttons on a selected image. Default `true`. */
    readonly alignment?: boolean;
    /** Width applied to every inserted image (px or any CSS length). */
    readonly defaultWidth?: number | string;
    /** Height applied to every inserted image (px or any CSS length). */
    readonly defaultHeight?: number | string;
    /** Alignment applied to every inserted image. Default `'inline'`. */
    readonly defaultAlignment?: ImageAlignment;
    /** Lower clamp for drag-resizing, in px. Default `20`. */
    readonly minWidth?: number;
    /** Upper clamp for drag-resizing, in px. No ceiling when unset. */
    readonly maxWidth?: number;
    /** Keep the aspect ratio while resizing. Default `true`. */
    readonly lockAspectRatio?: boolean;
}

const DEFAULT_UPLOAD: Required<Pick<RichTextImagesUploadOptions, 'auto' | 'sources'>> = { auto: false, sources: 'all' };
const DEFAULT_LAYOUT: Required<Pick<RichTextImagesLayoutOptions, 'resize' | 'alignment' | 'defaultAlignment' | 'minWidth' | 'lockAspectRatio'>> = {
    resize: true,
    alignment: true,
    defaultAlignment: 'inline',
    minWidth: 20,
    lockAspectRatio: true,
};

@Directive({
    selector: 'ui-rich-text-editor[uiRteImages], ui-rich-text-editor[uiRteFull]',
    standalone: true,
})
export class RichTextImagesDirective {
    private readonly host = inject(RichTextEditorAddonHost);
    private readonly sanitizer = inject(RichTextSanitizerService);
    private readonly pasteNormalizer = inject(RichTextPasteNormalizerService);
    private readonly injector = inject(Injector);
    private readonly vcr = inject(ViewContainerRef);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);

    /** Locale for the addon UI: a registry key (`'en'`/`'he'`/…) or a full dictionary. */
    readonly uiRteImagesLocale = input<LocaleInput<RichTextImagesLocale>>();
    /**
     * Enable the addon (the bare `uiRteImages` attribute), or tune it: `[uiRteImages]="{ toolbar: false }"` keeps the feature without its button, `{ order: 100 }` moves the button.
     * See {@link RichTextAddonOptions}.
     */
    readonly uiRteImages = input<RichTextAddonState, RichTextAddonSetting>(addonSetting(325)(true), { transform: addonSetting(325) });

    /** Read this, not the whole setting, where only on/off matters: an options change must not remount the feature. */
    private readonly enabled = computed(() => this.uiRteImages().enabled);
    /**
     * How images get uploaded — see {@link RichTextImagesUploadOptions}. Set
     * only the fields you change: `{ uploader, auto: true }`.
     */
    readonly uiRteImagesUpload = input<RichTextImagesUploadOptions>({});
    /**
     * How inserted images are sized and placed — see
     * {@link RichTextImagesLayoutOptions}. Set only the fields you change:
     * `{ defaultWidth: 240, maxWidth: 480 }`.
     */
    readonly uiRteImagesLayout = input<RichTextImagesLayoutOptions>({});

    private readonly upload = computed(() => ({ ...DEFAULT_UPLOAD, ...this.uiRteImagesUpload() }));
    private readonly layout = computed(() => ({ ...DEFAULT_LAYOUT, ...this.uiRteImagesLayout() }));

    /** Emits the `File` when an image upload begins. */
    readonly imageUploadStart = output<File>();
    /** Emits the final URL when an image upload completes. */
    readonly imageUploadComplete = output<string>();
    /** Emits an error message when an image upload fails. */
    readonly imageUploadError = output<string>();
    /** Emits the final URL when a base64 auto-upload completes. */
    readonly autoImageUploadComplete = output<string>();
    /** Emits an error message when a base64 auto-upload fails. */
    readonly autoImageUploadError = output<string>();

    private readonly i18n = createLocaleBindings(this.uiRteImagesLocale, RICH_TEXT_IMAGES_LOCALES);
    private readonly viewReady = signal(false);

    private readonly selectedImage = signal<HTMLImageElement | null>(null);
    private readonly uploading = signal(false);
    private readonly autoUploadErrors =
        signal<Map<string, { dataUrl: string; imgElement: HTMLImageElement }>>(new Map());

    private readonly autoUploadMap = new Map<string, AutoUploadPending>();
    /**
     * The src this directive last wrote to each image (placeholder or upload
     * result). An image whose src is still that value is never auto-uploaded.
     * The observer sees the directive's own edits too -- its records arrive as a
     * microtask, after any flag set around the edit is cleared -- so eligibility,
     * not timing, keeps a placeholder or a data-URL result from being sent.
     */
    private readonly writtenSources = new WeakMap<HTMLImageElement, string>();
    private autoUploadCounter = 0;
    private autoUploadObserver: MutationObserver | null = null;

    private overlayRef?: ComponentRef<RichTextImagesOverlayComponent>;
    /**
     * Whether this directive has been torn down.
     *
     * An upload is a network round-trip the user can easily outlive — routing
     * away, closing a dialog, toggling a tab. Teardown cancels every in-flight
     * upload, which settles the manual insert/drop/paste promise; this flag
     * stops that settled promise, and a file read still in progress, from
     * committing into a dead editor or emitting outputs whose owning directive
     * no longer exists (NG0953).
     */
    private destroyed = false;

    private readonly resizerLabels = computed<RichTextImageResizerLabels>(() => {
        const l = this.i18n.t();
        return {
            inline: l.inline,
            floatLeft: l.floatLeft,
            center: l.center,
            floatRight: l.floatRight,
            deleteImage: l.deleteImage,
            resizeHandles: l.resizeHandles,
        };
    });

    private readonly errorEntries = computed<ImageUploadErrorEntry[]>(() => {
        const errors = this.autoUploadErrors();
        const container = this.host.contentRoot;
        if (!container || errors.size === 0) return [];
        const cRect = container.getBoundingClientRect();
        const entries: ImageUploadErrorEntry[] = [];
        errors.forEach((entry, id) => {
            if (!entry.imgElement.isConnected) return;
            const r = entry.imgElement.getBoundingClientRect();
            entries.push({
                id,
                top: r.top - cRect.top,
                left: r.left - cRect.left,
                width: Math.max(r.width, 120),
                height: Math.max(r.height, 80),
            });
        });
        return entries;
    });

    private readonly clickProbe = (event: Event): void => this.onContentClick(event);

    constructor() {
        afterNextRender(() => this.viewReady.set(true));
        this.registerToolbarSlot();
        this.registerPasteSeam();
        this.registerDropSeams();
        this.registerImageFileSeam();
        this.registerClickProbe();
        this.registerAutoUpload();
        this.mountOverlay();
        this.destroyRef.onDestroy(() => this.teardown());
    }


    private canUseUpload(): boolean {
        const s = this.upload().sources;
        return s === 'all' || s === 'upload';
    }

    private canUseUrl(): boolean {
        const s = this.upload().sources;
        return s === 'all' || s === 'url';
    }

    private insertDefaults(): ImageInsertDefaults {
        return {
            width: this.layout().defaultWidth,
            height: this.layout().defaultHeight,
            alignment: this.layout().defaultAlignment,
        };
    }


    private registerToolbarSlot(): void {
        const context: RichTextImagesButtonContext = {
            locale: computed(() => this.i18n.t()),
            sources: computed(() => this.upload().sources),
            onOpen: () => this.host.saveSelection(),
            onInsertUrl: (url, alt) => this.insertFromUrl(url, alt),
            onUploadFile: (file) => void this.insertImageFile(file),
        };
        const slotInjector = Injector.create({
            providers: [{ provide: RICH_TEXT_IMAGES_BUTTON_CONTEXT, useValue: context }],
            parent: this.injector,
        });
        effect((onCleanup) => {
            if (!this.enabled() || !this.uiRteImages().toolbar) return;
            onCleanup(this.host.toolbarSlots.register({
                id: IMAGE_SLOT_ID,
                order: this.uiRteImages().order,
                component: RichTextImagesButtonComponent,
                injector: slotInjector,
            }));
        });
    }


    private registerPasteSeam(): void {
        effect((onCleanup) => {
            onCleanup(this.host.registerPasteInterceptor((event) => this.onPaste(event)));
        });
    }

    private registerDropSeams(): void {
        effect((onCleanup) => {
            onCleanup(this.host.registerDropInterceptor((event) => this.onDrop(event)));
        });
        effect((onCleanup) => {
            onCleanup(this.host.registerDropZonePredicate(() => this.canAcceptDrag()));
        });
    }

    /**
     * Claim image files for the whole editor, so other addons (the file-import
     * picker) route theirs into this same upload/insert pipeline instead of
     * inserting images of their own.
     */
    private registerImageFileSeam(): void {
        effect((onCleanup) => {
            if (!this.enabled() || !this.canUseUpload()) return;
            onCleanup(this.host.registerImageFileHandler((file) => void this.insertImageFile(file)));
        });
    }

    private onPaste(event: ClipboardEvent): boolean {
        if (!this.enabled()) return false;
        const imageFile = Array.from(event.clipboardData?.files ?? [])
            .find((f) => f.type.startsWith('image/'));
        if (!imageFile) return false;
        const html = event.clipboardData?.getData('text/html') ?? null;
        const text = event.clipboardData?.getData('text/plain') ?? '';
        if (this.pasteNormalizer.detectSource(html, text) === 'excel') return false;
        void this.insertImageFile(imageFile);
        return true;
    }

    private onDrop(event: DragEvent): boolean {
        if (!this.canAcceptDrag()) return false;
        const imageFile = Array.from(event.dataTransfer?.files ?? [])
            .find((f) => f.type.startsWith('image/'));
        if (!imageFile) return false;
        event.preventDefault();
        void this.insertImageFile(imageFile);
        return true;
    }

    private canAcceptDrag(): boolean {
        return this.enabled() && (this.canUseUpload() || this.canUseUrl());
    }


    private insertFromUrl(url: string, alt: string): void {
        const safe = this.sanitizer.sanitizeImageSrc(url);
        if (safe) {
            this.doInsert(safe, alt);
        } else {
            this.imageUploadError.emit('Invalid image URL.');
        }
    }

    private doInsert(safeSrc: string, alt: string): void {
        this.host.restoreSelection();
        this.host.mutateContent((root) => {
            const doc = root.ownerDocument;
            const img = createImageElement(doc, safeSrc, alt, this.insertDefaults());
            placeImageAtSelection(doc, root, img);
        });
    }

    private async insertImageFile(file: File): Promise<void> {
        const uploader = this.upload().uploader;
        if (this.canUseUpload() && uploader) {
            await this.uploadImageFile(file, uploader);
            return;
        }
        if (this.canUseUrl()) {
            await this.insertImageAsDataUrl(file);
            return;
        }
        if (this.canUseUpload() && !uploader) {
            this.imageUploadError.emit('No imageUploader configured.');
        }
    }

    private async insertImageAsDataUrl(file: File): Promise<void> {
        try {
            const dataUrl = await readFileAsDataUrl(file);
            if (this.destroyed) return;
            if (!dataUrl.toLowerCase().startsWith('data:image/')) {
                this.imageUploadError.emit('Pasted image is not allowed by sanitizer policy.');
                return;
            }
            this.doInsert(dataUrl, file.name);
            this.imageUploadComplete.emit(dataUrl);
        } catch {
            if (!this.destroyed) this.imageUploadError.emit('Could not read image file.');
        }
    }

    private async uploadImageFile(file: File, uploader: (file: File) => Observable<string>): Promise<void> {
        this.uploading.set(true);
        this.imageUploadStart.emit(file);
        try {
            const uploadedUrl = await firstValueFrom(uploader(file).pipe(takeUntilDestroyed(this.destroyRef)));
            if (this.destroyed) return;
            const safeSrc = this.sanitizer.sanitizeImageSrc(uploadedUrl);
            if (!safeSrc) {
                this.imageUploadError.emit('Uploaded image URL is not allowed by sanitizer policy.');
                return;
            }
            this.doInsert(safeSrc, file.name);
            this.imageUploadComplete.emit(safeSrc);
        } catch (error: unknown) {
            if (this.destroyed) return;
            const message = error instanceof Error ? error.message : undefined;
            this.imageUploadError.emit(message ?? 'Image upload failed.');
        } finally {
            this.uploading.set(false);
        }
    }


    private registerClickProbe(): void {
        effect((onCleanup) => {
            if (!this.viewReady()) return;
            const root = this.host.contentRoot;
            root.addEventListener('click', this.clickProbe);
            onCleanup(() => root.removeEventListener('click', this.clickProbe));
        });
    }

    private onContentClick(event: Event): void {
        if (!this.enabled()) {
            this.selectedImage.set(null);
            return;
        }
        const target = event.target as HTMLElement;
        this.selectedImage.set(target.tagName === 'IMG' ? (target as HTMLImageElement) : null);
    }

    private onResizeEnd(): void {
        this.host.mutateContent(() => { /* size already applied live; record one entry */ });
    }

    private onAlignmentChange(): void {
        this.host.mutateContent(() => { /* alignment already applied live; record one entry */ });
    }

    private onImageRemove(img: HTMLImageElement): void {
        this.host.mutateContent(() => img.remove());
        this.selectedImage.set(null);
    }


    private registerAutoUpload(): void {
        effect((onCleanup) => {
            if (!this.viewReady()) return;
            const enabled = this.enabled() && this.upload().auto;
            if (!enabled) return;
            this.injectAutoUploadStyles();
            onCleanup(() => this.releaseAutoUploadStyles());
            const editor = this.host.contentRoot;
            const observer = new MutationObserver(() => {
                this.cancelDetachedUploads();
                this.scanForBase64Images();
            });
            observer.observe(editor, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['src'],
            });
            this.autoUploadObserver = observer;
            this.scanForBase64Images();
            onCleanup(() => {
                observer.disconnect();
                this.autoUploadObserver = null;
            });
        });
    }

    /**
     * Add the upload-progress styles to `document.head`, refcounted.
     *
     * These rules style images *inside* an editor, so they cannot live in the
     * component's own scoped stylesheet -- the shimmer keyframes are global by
     * nature. They were previously appended once and never removed, so they
     * outlived every editor and stayed applied app-wide, which the project's own
     * rule against leaking component styles forbids. The refcount lets several
     * editors share one tag while still removing it when the last one goes.
     */
    private injectAutoUploadStyles(): void {
        autoUploadStyleUsers++;
        if (this.document.getElementById(AUTO_UPLOAD_STYLE_ID)) return;
        const style = this.document.createElement('style');
        style.id = AUTO_UPLOAD_STYLE_ID;
        style.textContent = AUTO_UPLOAD_STYLES;
        this.document.head.appendChild(style);
    }

    private releaseAutoUploadStyles(): void {
        autoUploadStyleUsers = Math.max(0, autoUploadStyleUsers - 1);
        if (autoUploadStyleUsers > 0) return;
        this.document.getElementById(AUTO_UPLOAD_STYLE_ID)?.remove();
    }

    private scanForBase64Images(): void {
        if (!this.upload().uploader || this.host.isDisabled() || this.host.readonly()) return;
        const editor = this.host.contentRoot;
        if (!editor) return;
        for (const img of Array.from(editor.querySelectorAll('img'))) {
            if (this.isAutoUploadCandidate(img)) this.processAutoUploadImage(img);
        }
    }

    /**
     * A base64 image that is not already uploading and whose src this directive
     * did not write. The placeholder pixel is also refused by value, because
     * undo or setContent restore a rejected image as a new element that
     * {@link writtenSources} has never seen.
     */
    private isAutoUploadCandidate(img: HTMLImageElement): boolean {
        const src = img.getAttribute('src') ?? '';
        return src.startsWith('data:image/')
            && src !== TRANSPARENT_PIXEL
            && this.writtenSources.get(img) !== src
            && img.dataset['autoUploadId'] === undefined;
    }

    /**
     * Cancel every upload whose image has left the editor -- deleted, inside a
     * removed subtree, or replaced by undo/setContent. Checked against the
     * document when the records arrive, so an image moved within the editor
     * (removed and re-added in one batch) keeps its upload.
     */
    private cancelDetachedUploads(): void {
        const root = this.host.contentRoot;
        for (const [uploadId, pending] of this.autoUploadMap) {
            if (root.contains(pending.img)) continue;
            pending.subscription.unsubscribe();
            this.autoUploadMap.delete(uploadId);
        }
    }

    private writeSrc(img: HTMLImageElement, src: string): void {
        img.setAttribute('src', src);
        this.writtenSources.set(img, src);
    }

    private processAutoUploadImage(img: HTMLImageElement): void {
        const uploader = this.upload().uploader;
        if (!uploader) return;
        const uploadId = `auto-upload-${++this.autoUploadCounter}`;
        const dataUrl = img.getAttribute('src') ?? '';
        this.markImageAsUploading(img, uploadId);
        this.host.commitContent();
        if (!isValidImageDataUrl(dataUrl)) {
            this.revertInvalidUploadImage(img);
            return;
        }
        this.startAutoUploadSubscription(img, uploadId, dataUrl, uploader);
    }

    private markImageAsUploading(img: HTMLImageElement, uploadId: string): void {
        const width = img.naturalWidth || img.width || Number.parseInt(img.getAttribute('width') ?? '0', 10) || 200;
        const height = img.naturalHeight || img.height || Number.parseInt(img.getAttribute('height') ?? '0', 10) || 150;
        img.dataset['autoUploadId'] = uploadId;
        img.dataset['autoUploadStatus'] = 'uploading';
        if (!img.getAttribute('width')) img.setAttribute('width', String(width));
        if (!img.getAttribute('height')) img.setAttribute('height', String(height));
        this.writeSrc(img, TRANSPARENT_PIXEL);
    }

    private revertInvalidUploadImage(img: HTMLImageElement): void {
        delete img.dataset['autoUploadId'];
        delete img.dataset['autoUploadStatus'];
        this.writeSrc(img, TRANSPARENT_PIXEL);
        this.host.commitContent();
        this.autoImageUploadError.emit(this.i18n.t().uploadNotImage);
    }

    private startAutoUploadSubscription(
        img: HTMLImageElement,
        uploadId: string,
        dataUrl: string,
        uploader: (file: File) => Observable<string>,
    ): void {
        const ext = (/data:image\/([\w+]+)/.exec(dataUrl)?.[1] ?? 'png').replace('+xml', '');
        const file = dataUrlToFile(dataUrl, `pasted-image-${uploadId}.${ext}`);
        // Subscribed directly, not through a promise: unsubscribing must reach the
        // uploader so teardown or removing the image cancels the request itself.
        const subscription = uploader(file).pipe(first()).subscribe({
            next: (uploadedUrl) => this.onAutoUploadSuccess(img, uploadId, dataUrl, uploadedUrl),
            error: (err: unknown) => {
                const message = err instanceof Error ? err.message : 'Auto image upload failed.';
                this.handleAutoUploadError(uploadId, img, dataUrl, message);
            },
        });
        this.autoUploadMap.set(uploadId, { subscription, img });
    }

    private onAutoUploadSuccess(img: HTMLImageElement, uploadId: string, dataUrl: string, uploadedUrl: string): void {
        // An upload is a network round-trip, and undo/redo/setContent replace the
        // editable's innerHTML wholesale — so by the time this resolves the image
        // it started for may be detached. Writing to it would change nothing on
        // screen while still reporting success, so drop the result instead.
        if (!img.isConnected) {
            this.autoUploadMap.delete(uploadId);
            return;
        }
        const safeSrc = this.sanitizer.sanitizeImageSrc(uploadedUrl);
        if (!safeSrc) {
            this.handleAutoUploadError(uploadId, img, dataUrl, 'Uploaded image URL is not allowed by sanitizer policy.');
            return;
        }
        this.writeSrc(img, safeSrc);
        delete img.dataset['autoUploadId'];
        delete img.dataset['autoUploadStatus'];
        this.autoUploadMap.delete(uploadId);
        this.host.mutateContent(() => { /* src swapped live; record one entry */ });
        this.autoImageUploadComplete.emit(safeSrc);
    }

    private handleAutoUploadError(uploadId: string, img: HTMLImageElement, dataUrl: string, message: string): void {
        // Same race as the success path: a detached image has no badge to show
        // and no retry target, and its entry would sit in the error map forever.
        if (!img.isConnected) {
            this.autoUploadMap.delete(uploadId);
            this.autoImageUploadError.emit(message);
            return;
        }
        img.dataset['autoUploadStatus'] = 'error';
        this.autoUploadMap.delete(uploadId);
        const errors = new Map(this.autoUploadErrors());
        errors.set(uploadId, { dataUrl, imgElement: img });
        this.autoUploadErrors.set(errors);
        this.host.commitContent();
        this.autoImageUploadError.emit(message);
    }

    private retryAutoUpload(uploadId: string): void {
        const errors = new Map(this.autoUploadErrors());
        const entry = errors.get(uploadId);
        if (!entry) return;
        const img = entry.imgElement;
        errors.delete(uploadId);
        this.autoUploadErrors.set(errors);
        if (!img.isConnected) return;
        delete img.dataset['autoUploadId'];
        delete img.dataset['autoUploadStatus'];
        img.setAttribute('src', entry.dataUrl);
        this.processAutoUploadImage(img);
    }

    private removeAutoUploadImage(uploadId: string): void {
        const errors = new Map(this.autoUploadErrors());
        const entry = errors.get(uploadId);
        if (entry?.imgElement?.isConnected) {
            entry.imgElement.remove();
        }
        errors.delete(uploadId);
        this.autoUploadErrors.set(errors);
        this.host.mutateContent(() => { /* element already removed */ });
    }


    private mountOverlay(): void {
        effect(() => {
            if (!this.viewReady()) return;
            if (!this.overlayRef) this.createOverlay();
            this.syncOverlayInputs();
        });
    }

    private createOverlay(): void {
        const ref = this.vcr.createComponent(RichTextImagesOverlayComponent, { injector: this.injector });
        ref.instance.resizeEnd.subscribe(() => this.onResizeEnd());
        ref.instance.alignmentChange.subscribe(() => this.onAlignmentChange());
        ref.instance.imageRemove.subscribe((img) => this.onImageRemove(img));
        ref.instance.retryError.subscribe((id) => this.retryAutoUpload(id));
        ref.instance.removeError.subscribe((id) => this.removeAutoUploadImage(id));
        this.host.overlayAnchor.appendChild(ref.location.nativeElement);
        this.overlayRef = ref;
    }

    private syncOverlayInputs(): void {
        const ref = this.overlayRef;
        if (!ref) return;
        ref.setInput('locale', this.i18n.t());
        ref.setInput('resizerLabels', this.resizerLabels());
        ref.setInput('container', this.host.contentRoot);
        ref.setInput('target', this.enabled() ? this.selectedImage() : null);
        ref.setInput('resizable', this.layout().resize);
        ref.setInput('showAlignment', this.layout().alignment);
        ref.setInput('minWidth', this.layout().minWidth);
        ref.setInput('maxWidth', this.layout().maxWidth);
        ref.setInput('lockAspectRatio', this.layout().lockAspectRatio);
        ref.setInput('uploading', this.uploading());
        ref.setInput('errorEntries', this.errorEntries());
        ref.changeDetectorRef.markForCheck();
    }

    private teardown(): void {
        this.destroyed = true;
        this.autoUploadObserver?.disconnect();
        this.autoUploadObserver = null;
        this.autoUploadMap.forEach((entry) => entry.subscription.unsubscribe());
        this.autoUploadMap.clear();
        this.overlayRef?.destroy();
        this.overlayRef = undefined;
    }
}

