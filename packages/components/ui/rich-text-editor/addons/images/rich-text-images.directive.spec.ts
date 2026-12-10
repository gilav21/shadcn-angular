import { Component, signal, type WritableSignal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { RichTextImagesOverlayComponent } from './rich-text-images-overlay.component';

/** jsdom lacks ResizeObserver; the resize overlay's tracking effect constructs one. */
class ResizeObserverStub {
    observe(): void { /* no-op */ }
    unobserve(): void { /* no-op */ }
    disconnect(): void { /* no-op */ }
}
type ResizeObserverGlobal = { ResizeObserver?: typeof ResizeObserver };
const originalResizeObserver = (globalThis as ResizeObserverGlobal).ResizeObserver;

beforeEach(() => {
    (globalThis as ResizeObserverGlobal).ResizeObserver =
        ResizeObserverStub as unknown as typeof ResizeObserver;
});

afterEach(() => {
    if (originalResizeObserver) {
        (globalThis as ResizeObserverGlobal).ResizeObserver = originalResizeObserver;
    } else {
        delete (globalThis as ResizeObserverGlobal).ResizeObserver;
    }
});
import { RichTextImagesDirective } from './rich-text-images.directive';
import { RichTextImagesButtonComponent } from './rich-text-images-button.component';
import { RichTextImageResizerComponent } from './rich-text-images-resizer.component';
import type { RichTextImagesButtonContext } from './rich-text-images.context';
import type { RichTextImageSources } from './rich-text-images.context';
import { RichTextEditorComponent } from '../..';
import { RICH_TEXT_IMAGES_LOCALES } from './rich-text-images.locales';

const TINY_BASE64 =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const TRANSPARENT_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

@Component({
    standalone: true,
    imports: [RichTextEditorComponent, RichTextImagesDirective],
    template: `<ui-rich-text-editor mode="html" [disabled]="disabled()" [readonly]="readonly()"
        [uiRteImages]="enabled() && { toolbar: toolbar() }" [uiRteImagesLocale]="locale()"
        [uiRteImagesUpload]="{ sources: sources(), auto: autoUpload(), uploader: uploader() }"
        [uiRteImagesLayout]="{ defaultWidth: defaultWidth(), defaultAlignment: defaultAlignment() }"
        (imageUploadComplete)="uploadComplete.push($event)"
        (imageUploadError)="uploadError.push($event)"
        (autoImageUploadComplete)="autoComplete.push($event)"
        (autoImageUploadError)="autoError.push($event)"></ui-rich-text-editor>`,
})
class HostCmp {
    readonly disabled = signal(false);
    readonly readonly = signal(false);
    readonly enabled = signal(true);
    readonly toolbar = signal(true);
    readonly locale = signal<string | undefined>(undefined);
    readonly sources = signal<RichTextImageSources>('all');
    readonly autoUpload = signal(false);
    readonly uploader = signal<((file: File) => Observable<string>) | undefined>(undefined);
    readonly defaultWidth = signal<number | string | undefined>(undefined);
    readonly defaultAlignment = signal<'inline' | 'left' | 'center' | 'right'>('inline');
    uploadComplete: string[] = [];
    uploadError: string[] = [];
    autoComplete: string[] = [];
    autoError: string[] = [];
}

type ButtonProbe = { context: RichTextImagesButtonContext };

interface FakeClipboard {
    files: File[];
    getData: (type: string) => string;
}

describe('RichTextImagesDirective', () => {
    const fixtures: ComponentFixture<HostCmp>[] = [];

    function createFixture(): ComponentFixture<HostCmp> {
        const fixture = TestBed.createComponent(HostCmp);
        fixtures.push(fixture);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        // The overlay is created in an effect gated on `viewReady`, flipped from
        // an afterNextRender callback the zone leg doesn't flush here — force it
        // and re-run CD. Under the zoneless leg afterNextRender already ran, so
        // this is a harmless no-op.
        const directive = fixture.debugElement.query(By.directive(RichTextImagesDirective))
            ?.injector.get(RichTextImagesDirective);
        (directive as unknown as { viewReady?: { set(v: boolean): void } } | undefined)?.viewReady?.set(true);
        fixture.detectChanges();
        return fixture;
    }

    function editorOf(fixture: ComponentFixture<HostCmp>): { el: HTMLElement; cmp: RichTextEditorComponent } {
        const cmp = fixture.debugElement.query(By.directive(RichTextEditorComponent))
            .componentInstance as RichTextEditorComponent;
        const el = fixture.nativeElement.querySelector('[data-slot="rich-text-editor"]') as HTMLElement;
        return { el, cmp };
    }

    function buttonContext(fixture: ComponentFixture<HostCmp>): RichTextImagesButtonContext {
        const probe = fixture.debugElement.query(By.directive(RichTextImagesButtonComponent))
            .componentInstance as unknown as ButtonProbe;
        return probe.context;
    }

    function resizer(fixture: ComponentFixture<HostCmp>): RichTextImageResizerComponent | null {
        const de = fixture.debugElement.query(By.directive(RichTextImageResizerComponent));
        return de ? (de.componentInstance as RichTextImageResizerComponent) : null;
    }

    const LOCALE_EN = RICH_TEXT_IMAGES_LOCALES['en'];

    /** An overlay button (resize handle or toolbar button) by its accessible name. */
    function overlayButton(fixture: ComponentFixture<HostCmp>, label: string): HTMLButtonElement {
        const btn = (fixture.nativeElement as HTMLElement)
            .querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
        expect(btn).not.toBeNull();
        return btn!;
    }

    /** The Retry button on the first auto-upload error badge. */
    function retryButton(fixture: ComponentFixture<HostCmp>): HTMLButtonElement {
        fixture.detectChanges();
        const btn = Array.from((fixture.nativeElement as HTMLElement)
            .querySelectorAll<HTMLButtonElement>('[data-slot="rte-images-error"] button'))
            .find((b) => b.textContent?.trim() === LOCALE_EN.uploadRetry);
        expect(btn).toBeDefined();
        return btn!;
    }

    function errorBadges(fixture: ComponentFixture<HostCmp>): number {
        fixture.detectChanges();
        return (fixture.nativeElement as HTMLElement).querySelectorAll('[data-slot="rte-images-error"]').length;
    }

    function setContent(fixture: ComponentFixture<HostCmp>, html: string): { el: HTMLElement; cmp: RichTextEditorComponent } {
        const ctx = editorOf(fixture);
        ctx.el.innerHTML = html;
        ctx.el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        return ctx;
    }

    function caretAtEnd(el: HTMLElement): void {
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        const sel = document.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
    }

    function pasteEvent(files: File[], html = '', text = ''): ClipboardEvent {
        const data: FakeClipboard = {
            files,
            getData: (t) => (t === 'text/html' ? html : text),
        };
        return {
            preventDefault: vi.fn(),
            clipboardData: data as unknown as DataTransfer,
        } as unknown as ClipboardEvent;
    }

    function dropEvent(files: File[]): DragEvent {
        return {
            preventDefault: vi.fn(),
            dataTransfer: {
                types: ['Files'],
                files: files as unknown as FileList,
                items: files.map((f) => ({ kind: 'file', type: f.type })) as unknown as DataTransferItemList,
            } as unknown as DataTransfer,
        } as unknown as DragEvent;
    }

    /**
     * A sleep for the negative assertions ("nothing happened") and for work with
     * no observable completion. 20 ms is ten times what a tiny FileReader or the
     * mutation-observer hop takes; anything that WAITS for a result uses
     * `untilImage` instead, which returns the moment it lands.
     */
    const wait = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms));

    /** Resolves once an image is in the editor: the FileReader completes on its own clock. */
    async function untilImage(fixture: ComponentFixture<HostCmp>, el: HTMLElement): Promise<void> {
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('img')).toBeTruthy();
        }, { interval: 2 });
    }

    afterEach(() => {
        for (const f of fixtures) {
            f.nativeElement.remove();
            f.destroy();
        }
        fixtures.length = 0;
    });

    it('registers the image toolbar slot and renders the button', () => {
        const fixture = createFixture();
        const { cmp } = editorOf(fixture);
        expect(cmp.toolbarSlots.slots().some((s) => s.id === 'images.insert')).toBe(true);
        expect(fixture.debugElement.query(By.directive(RichTextImagesButtonComponent))).toBeTruthy();
    });

    it('inserts an image from the URL field with sanitized src and alt', () => {
        const fixture = createFixture();
        const { el } = setContent(fixture, '<p>here</p>');
        caretAtEnd(el.querySelector('p')!);
        const ctx = buttonContext(fixture);
        ctx.onOpen();
        ctx.onInsertUrl('https://cdn.test/pic.png', 'A picture');
        fixture.detectChanges();

        const img = el.querySelector('img')!;
        expect(img.getAttribute('src')).toBe('https://cdn.test/pic.png');
        expect(img.getAttribute('alt')).toBe('A picture');
    });

    it('applies default width and alignment to an inserted image', () => {
        const fixture = createFixture();
        fixture.componentInstance.defaultWidth.set(320);
        fixture.componentInstance.defaultAlignment.set('center');
        fixture.detectChanges();
        const { el } = setContent(fixture, '<p>here</p>');
        caretAtEnd(el.querySelector('p')!);
        const ctx = buttonContext(fixture);
        ctx.onOpen();
        ctx.onInsertUrl('https://cdn.test/pic.png', 'x');
        fixture.detectChanges();

        const img = el.querySelector('img')!;
        expect(img.style.width).toBe('320px');
        expect(img.dataset['align']).toBe('center');
        expect(img.style.display).toBe('block');
        expect(img.style.marginLeft).toBe('auto');
    });

    it('rejects an unsafe image URL and surfaces an error', () => {
        const fixture = createFixture();
        const { el } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);
        buttonContext(fixture).onInsertUrl('javascript:evil()', 'x');
        fixture.detectChanges();

        expect(el.querySelector('img')).toBeNull();
        expect(fixture.componentInstance.uploadError).toContain('Invalid image URL.');
    });

    it('does not allow attribute injection through the alt text', () => {
        const fixture = createFixture();
        const { el } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);
        const ctx = buttonContext(fixture);
        ctx.onOpen();
        ctx.onInsertUrl('https://example.com/safe.png', 'x" onerror="alert(1)" data-x="1');
        fixture.detectChanges();

        const img = el.querySelector('img')!;
        expect(img.getAttribute('onerror')).toBeNull();
        expect(img.getAttribute('alt')).toBe('x" onerror="alert(1)" data-x="1');
    });

    it('pastes a clipboard image as a data URL when no uploader is configured', async () => {
        const fixture = createFixture();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);
        const file = new File(['paste-image'], 'clip.png', { type: 'image/png' });
        cmp.onPaste(pasteEvent([file]));
        await untilImage(fixture, el);

        expect(el.innerHTML).toContain('<img');
        expect(el.innerHTML).toContain('data:image/png;base64');
        expect(fixture.componentInstance.uploadComplete).toHaveLength(1);
    });

    it('pastes a clipboard image via the uploader when configured', async () => {
        const fixture = createFixture();
        fixture.componentInstance.sources.set('upload');
        fixture.componentInstance.uploader.set(() => of('https://cdn.example.com/clip.png'));
        fixture.detectChanges();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);
        cmp.onPaste(pasteEvent([new File(['img'], 'clip.png', { type: 'image/png' })]));
        await wait();
        fixture.detectChanges();

        expect(el.innerHTML).toContain('https://cdn.example.com/clip.png');
        expect(fixture.componentInstance.uploadComplete).toContain('https://cdn.example.com/clip.png');
    });

    it('drops a manual upload that resolves after the editor is destroyed', async () => {
        // An upload is a network round-trip the user can outlive by routing
        // away, closing a dialog or toggling a tab. The auto-upload path already
        // unsubscribes on destroy; this one awaited its promise with nothing
        // watching, then committed into a dead editor and emitted outputs whose
        // owning directive no longer existed (Angular logs NG0953).
        const fixture = createFixture();
        const upload$ = new Subject<string>();
        fixture.componentInstance.sources.set('upload');
        fixture.componentInstance.uploader.set(() => upload$);
        fixture.detectChanges();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);

        cmp.insertImageFile(new File(['img'], 'late.png', { type: 'image/png' }));
        await wait();

        fixture.destroy();
        expect(upload$.observed).toBe(false);
        const completedBefore = [...fixture.componentInstance.uploadComplete];

        upload$.next('https://cdn.example.com/late.png');
        upload$.complete();
        await wait();

        expect(el.innerHTML).not.toContain('late.png');
        expect(fixture.componentInstance.uploadComplete).toEqual(completedBefore);
    });

    it('claims image files for the editor, so other addons route through the uploader', async () => {
        const fixture = createFixture();
        fixture.componentInstance.sources.set('upload');
        fixture.componentInstance.uploader.set(() => of('https://cdn.example.com/picked.png'));
        fixture.detectChanges();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);

        expect(cmp.hasImageFileHandler()).toBe(true);
        expect(cmp.insertImageFile(new File(['img'], 'picked.png', { type: 'image/png' }))).toBe(true);
        await wait();
        fixture.detectChanges();

        expect(el.innerHTML).toContain('https://cdn.example.com/picked.png');
        expect(fixture.componentInstance.uploadComplete).toContain('https://cdn.example.com/picked.png');
    });

    it('applies the insert defaults to a routed image, as for any other source', async () => {
        const fixture = createFixture();
        fixture.componentInstance.defaultWidth.set(320);
        fixture.componentInstance.defaultAlignment.set('center');
        fixture.detectChanges();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);

        cmp.insertImageFile(new File(['img'], 'picked.png', { type: 'image/png' }));
        await untilImage(fixture, el);

        const img = el.querySelector('img');
        expect(img?.dataset['align']).toBe('center');
        expect(img?.style.width).toBe('320px');
    });

    it('releases the image-file claim when the addon is disabled', () => {
        const fixture = createFixture();
        const { cmp } = editorOf(fixture);
        expect(cmp.hasImageFileHandler()).toBe(true);

        fixture.componentInstance.enabled.set(false);
        fixture.detectChanges();

        expect(cmp.hasImageFileHandler()).toBe(false);
        expect(cmp.insertImageFile(new File(['img'], 'x.png', { type: 'image/png' }))).toBe(false);
    });

    it('defers an Excel-sourced paste back to the base (no image insert)', async () => {
        const fixture = createFixture();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);
        const excelHtml = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table><tr><td>1</td></tr></table></body></html>';
        cmp.onPaste(pasteEvent([new File(['img'], 'x.png', { type: 'image/png' })], excelHtml, '1'));
        await wait();
        fixture.detectChanges();

        expect(el.querySelector('img')).toBeNull();
        expect(el.querySelector('table')).toBeTruthy();
    });

    it('inserts a dropped image file as a data URL', async () => {
        const fixture = createFixture();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);
        await cmp.onEditorDrop(dropEvent([new File(['img'], 'drop.png', { type: 'image/png' })]));
        await untilImage(fixture, el);

        expect(el.querySelector('img')).toBeTruthy();
        expect(fixture.componentInstance.uploadComplete).toHaveLength(1);
    });

    it('highlights the drop zone when an image drag enters', () => {
        const fixture = createFixture();
        const { cmp } = editorOf(fixture);
        cmp.onEditorDragOver(dropEvent([]));
        expect(cmp.dragOver()).toBe(true);
    });

    it('does not drop when readonly', async () => {
        const fixture = createFixture();
        fixture.componentInstance.readonly.set(true);
        fixture.detectChanges();
        const { el, cmp } = editorOf(fixture);
        await cmp.onEditorDrop(dropEvent([new File(['img'], 'd.png', { type: 'image/png' })]));
        await wait();
        expect(el.querySelector('img')).toBeNull();
    });

    it('auto-uploads a base64 image and swaps in the returned URL', async () => {
        const fixture = createFixture();
        const sent: string[] = [];
        const replies: Subject<string>[] = [];
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set((file) => {
            sent.push(file.name);
            const reply = new Subject<string>();
            replies.push(reply);
            return reply;
        });
        fixture.detectChanges();
        const { el } = editorOf(fixture);

        // A returned data URL (a client-side compressor, say) is written by the
        // directive itself, so it must not be picked up and sent again.
        for (const returned of ['https://cdn.example.com/uploaded.png', TINY_BASE64]) {
            const img = await appendBase64(el, TINY_BASE64);
            expect(img.dataset['autoUploadStatus']).toBe('uploading');
            expect(img.getAttribute('src')).toBe(TRANSPARENT_PIXEL);

            replies.at(-1)!.next(returned);
            replies.at(-1)!.complete();
            await wait();

            expect(img.getAttribute('src')).toBe(returned);
            expect('autoUploadId' in img.dataset).toBe(false);
            expect(fixture.componentInstance.autoComplete.at(-1)).toBe(returned);
        }
        el.appendChild(document.createElement('p'));
        await wait();
        expect(sent).toHaveLength(2);
    });

    it('drops an auto-upload result whose image was detached mid-flight', async () => {
        // An upload is a network round-trip; undo/redo/setContent replace the
        // editable's innerHTML wholesale in that window. Writing the returned
        // URL to the detached node changes nothing on screen, so reporting
        // success would tell the consumer a swap happened that did not; a
        // failure has no badge to show and no image to retry.
        const fixture = createFixture();
        const uploads: Subject<string>[] = [];
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => {
            const upload$ = new Subject<string>();
            uploads.push(upload$);
            return upload$;
        });
        fixture.detectChanges();
        const { el } = editorOf(fixture);

        const succeeding = document.createElement('img');
        succeeding.setAttribute('src', TINY_BASE64);
        const failing = document.createElement('img');
        failing.setAttribute('src', TINY_BASE64);
        el.append(succeeding, failing);
        await wait();
        expect(succeeding.dataset['autoUploadStatus']).toBe('uploading');
        expect(failing.dataset['autoUploadStatus']).toBe('uploading');

        el.innerHTML = '<p>replaced while the uploads were in flight</p>';
        expect(succeeding.isConnected).toBe(false);

        uploads[0].next('https://cdn.example.com/uploaded.png');
        uploads[0].complete();
        uploads[1].error(new Error('Network error'));
        await wait();
        fixture.detectChanges();

        expect(succeeding.getAttribute('src')).not.toBe('https://cdn.example.com/uploaded.png');
        expect(fixture.componentInstance.autoComplete).not.toContain('https://cdn.example.com/uploaded.png');
        expect(fixture.componentInstance.autoError).toEqual(['Network error']);
        expect(failing.dataset['autoUploadStatus']).toBe('uploading');
        expect(fixture.nativeElement.querySelector('[data-slot="rte-images-error"]')).toBeNull();
        expect(el.innerHTML).toContain('replaced while the uploads were in flight');
    });

    it('surfaces an auto-upload failure as an error overlay entry', async () => {
        const fixture = createFixture();
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => throwError(() => new Error('Network error')));
        fixture.detectChanges();
        const { el } = editorOf(fixture);

        const img = document.createElement('img');
        img.setAttribute('src', TINY_BASE64);
        el.appendChild(img);
        await wait();
        fixture.detectChanges();

        expect(img.dataset['autoUploadStatus']).toBe('error');
        expect(fixture.componentInstance.autoError).toContain('Network error');
        expect(fixture.nativeElement.querySelector('[data-slot="rte-images-error"]')).toBeTruthy();
    });

    it('selects an image on click and drives the resize overlay', () => {
        const fixture = createFixture();
        const { el } = setContent(fixture, '<p><img src="https://cdn.test/a.png" alt="a"></p>');
        const img = el.querySelector('img')!;
        img.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        expect(resizer(fixture)?.target()).toBe(img);
    });

    it('names the resize handles from the addon locale', () => {
        const fixture = createFixture();
        fixture.componentInstance.locale.set('he');
        const { el } = setContent(fixture, '<p><img src="https://cdn.test/a.png" alt="a"></p>');
        el.querySelector('img')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();

        // The edge handles show only with the aspect ratio unlocked; the corners always do.
        const { nw, ne, sw, se } = RICH_TEXT_IMAGES_LOCALES['he'].resizeHandles;
        for (const label of [nw, ne, sw, se]) overlayButton(fixture, label);
    });

    it('records a drag resize as one undoable step', () => {
        const fixture = createFixture();
        const { el, cmp } = setContent(fixture, '<p><img src="https://cdn.test/a.png" alt="a"></p>');
        cmp.flushPendingHistoryPush();
        const img = el.querySelector('img')!;
        Object.defineProperty(img, 'getBoundingClientRect', {
            value: () => ({ width: 100, height: 80, top: 0, left: 0, right: 100, bottom: 80 }),
        });
        img.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();

        overlayButton(fixture, resizer(fixture)!.handleLabel('se'))
            .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 0, clientY: 0 }));
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 40, bubbles: true }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        expect([img.style.width, img.style.height]).toEqual(['140px', '112px']);

        cmp.undo();
        const restored = el.querySelector('img');
        expect(restored).not.toBeNull();
        expect(restored!.style.width).toBe('');

        cmp.redo();
        expect(el.querySelector('img')?.style.width).toBe('140px');
    });

    it('changes image alignment through the overlay as one undoable step', () => {
        const fixture = createFixture();
        const { el, cmp } = setContent(fixture, '<p><img src="https://cdn.test/a.png" alt="a"></p>');
        cmp.flushPendingHistoryPush();
        const img = el.querySelector('img')!;
        img.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();

        overlayButton(fixture, LOCALE_EN.floatRight)
            .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        expect(img.dataset['align']).toBe('right');
        expect(img.style.float).toBe('right');

        cmp.undo();
        const restored = el.querySelector('img');
        expect(restored).not.toBeNull();
        expect(restored!.dataset['align']).toBeUndefined();
        expect(restored!.style.float).toBe('');
    });

    it('removes the selected image through the overlay', () => {
        const fixture = createFixture();
        const { el } = setContent(fixture, '<p><img src="https://cdn.test/a.png" alt="a"></p>');
        const img = el.querySelector('img')!;
        img.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        resizer(fixture)!.onDeleteClick(new MouseEvent('mousedown'));
        fixture.detectChanges();
        expect(el.querySelector('img')).toBeNull();
    });

    // ── Edge / error / defensive paths ────────────────────────────────

    interface DirectiveInternals {
        autoUploadErrors: WritableSignal<Map<string, { dataUrl: string; imgElement: HTMLImageElement }>>;
    }

    function directiveOf(fixture: ComponentFixture<HostCmp>): RichTextImagesDirective {
        return fixture.debugElement.query(By.directive(RichTextImagesDirective))
            .injector.get(RichTextImagesDirective);
    }

    function internalsOf(fixture: ComponentFixture<HostCmp>): DirectiveInternals {
        return directiveOf(fixture) as unknown as DirectiveInternals;
    }

    function overlayOf(fixture: ComponentFixture<HostCmp>): RichTextImagesOverlayComponent {
        return fixture.debugElement.query(By.directive(RichTextImagesOverlayComponent))
            .componentInstance as RichTextImagesOverlayComponent;
    }

    function imageFile(name = 'p.png'): File {
        return new File(['img'], name, { type: 'image/png' });
    }

    /** Append a base64 image and let the mutation observer + microtasks settle. */
    async function appendBase64(el: HTMLElement, src: string): Promise<HTMLImageElement> {
        const img = document.createElement('img');
        img.setAttribute('src', src);
        el.appendChild(img);
        await wait();
        return img;
    }

    it('imports a file through the toolbar upload callback as a data URL', async () => {
        const fixture = createFixture();
        setContent(fixture, '<p>x</p>');
        buttonContext(fixture).onUploadFile(imageFile());
        await untilImage(fixture, editorOf(fixture).el);
    });

    it('omits the toolbar slot when the toolbar contribution is disabled', () => {
        const fixture = createFixture();
        fixture.componentInstance.toolbar.set(false);
        fixture.detectChanges();
        expect(editorOf(fixture).cmp.toolbarSlots.slots().some((s) => s.id === 'images.insert')).toBe(false);
    });

    it('defers a paste while the image feature is disabled', async () => {
        const fixture = createFixture();
        fixture.componentInstance.enabled.set(false);
        fixture.detectChanges();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);
        cmp.onPaste(pasteEvent([imageFile()], '', 'pasted words'));
        await wait();
        expect(el.querySelector('img')).toBeNull();
        expect(el.textContent).toContain('pasted words');
    });

    it('defers a paste that carries no image file', async () => {
        const fixture = createFixture();
        const { el, cmp } = setContent(fixture, '<p>x</p>');
        caretAtEnd(el.querySelector('p')!);
        cmp.onPaste(pasteEvent([new File(['t'], 'a.txt', { type: 'text/plain' })], '', 'pasted words'));
        await wait();
        expect(el.querySelector('img')).toBeNull();
        expect(el.textContent).toContain('pasted words');
    });

    it('defers a drop while the image feature is disabled', async () => {
        const fixture = createFixture();
        fixture.componentInstance.enabled.set(false);
        fixture.detectChanges();
        const { el, cmp } = editorOf(fixture);
        await cmp.onEditorDrop(dropEvent([imageFile()]));
        await wait();
        expect(el.querySelector('img')).toBeNull();
    });

    it('defers a drop that carries no image file', async () => {
        const fixture = createFixture();
        const { el, cmp } = editorOf(fixture);
        const drop = dropEvent([new File(['t'], 'a.txt', { type: 'text/plain' })]);
        await cmp.onEditorDrop(drop);
        await wait();
        // Unclaimed: the browser's default drop handling stays in charge.
        expect(drop.preventDefault).not.toHaveBeenCalled();
        expect(el.querySelector('img')).toBeNull();
        expect(fixture.componentInstance.uploadError).toEqual([]);
    });

    it('errors when upload is the only source but no uploader is configured', async () => {
        const fixture = createFixture();
        fixture.componentInstance.sources.set('upload');
        fixture.detectChanges();
        buttonContext(fixture).onUploadFile(imageFile());
        await wait();
        expect(fixture.componentInstance.uploadError).toContain('No imageUploader configured.');
    });

    it('rejects a non-image file when inserting as a data URL', async () => {
        const fixture = createFixture();
        fixture.componentInstance.sources.set('url');
        fixture.detectChanges();
        buttonContext(fixture).onUploadFile(new File(['plain'], 'a.bin'));
        await wait();
        expect(fixture.componentInstance.uploadError).toContain('Pasted image is not allowed by sanitizer policy.');
    });

    it('surfaces a read failure when the data-URL reader errors', async () => {
        const fixture = createFixture();
        fixture.componentInstance.sources.set('url');
        fixture.detectChanges();
        const readAsDataURL = vi.spyOn(FileReader.prototype, 'readAsDataURL')
            .mockImplementation(function (this: FileReader): void {
                this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>);
            });
        buttonContext(fixture).onUploadFile(imageFile());
        await wait();
        expect(fixture.componentInstance.uploadError).toContain('Could not read image file.');
        readAsDataURL.mockRestore();
    });

    it('rejects an uploaded URL the sanitizer disallows', async () => {
        const fixture = createFixture();
        fixture.componentInstance.sources.set('upload');
        fixture.componentInstance.uploader.set(() => of('javascript:alert(1)'));
        fixture.detectChanges();
        buttonContext(fixture).onUploadFile(imageFile());
        await wait();
        expect(fixture.componentInstance.uploadError)
            .toContain('Uploaded image URL is not allowed by sanitizer policy.');
    });

    it('surfaces an uploader Error message', async () => {
        const fixture = createFixture();
        fixture.componentInstance.sources.set('upload');
        fixture.componentInstance.uploader.set(() => throwError(() => new Error('upstream down')));
        fixture.detectChanges();
        buttonContext(fixture).onUploadFile(imageFile());
        await wait();
        expect(fixture.componentInstance.uploadError).toContain('upstream down');
    });

    it('falls back to a generic message when the uploader throws a non-Error', async () => {
        const fixture = createFixture();
        fixture.componentInstance.sources.set('upload');
        fixture.componentInstance.uploader.set(() => throwError(() => 'nope'));
        fixture.detectChanges();
        buttonContext(fixture).onUploadFile(imageFile());
        await wait();
        expect(fixture.componentInstance.uploadError).toContain('Image upload failed.');
    });

    it('clears the selection on click while the image feature is disabled', async () => {
        const fixture = createFixture();
        fixture.componentInstance.enabled.set(false);
        fixture.detectChanges();
        const { el } = setContent(fixture, '<p><img src="https://cdn.test/a.png" alt="a"></p>');
        await wait();
        el.querySelector('img')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        expect(resizer(fixture)?.target() ?? null).toBeNull();
    });

    it('skips auto-upload scanning when no uploader is configured', async () => {
        const fixture = createFixture();
        fixture.componentInstance.autoUpload.set(true);
        fixture.detectChanges();
        const { el } = editorOf(fixture);
        const img = await appendBase64(el, TINY_BASE64);
        expect('autoUploadStatus' in img.dataset).toBe(false);
    });

    it('reverts and reports a base64 image that is not a valid image', async () => {
        const fixture = createFixture();
        const sent: string[] = [];
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set((file) => {
            sent.push(file.name);
            return of('https://cdn.example.com/ok.png');
        });
        fixture.detectChanges();
        const { el, cmp } = editorOf(fixture);
        const img = await appendBase64(el, 'data:image/png;base64,QUJD');
        expect(fixture.componentInstance.autoError)
            .toEqual(['The image could not be uploaded because its content is not a valid image.']);

        // The placeholder left behind is itself a data URL; no later edit may
        // send it, nor a copy restored as a new element, as undo does.
        el.appendChild(document.createElement('p'));
        await wait();
        cmp.setContent(el.innerHTML);
        await wait();
        expect(el.querySelector('img')?.getAttribute('src')).toBe(TRANSPARENT_PIXEL);

        expect(sent).toEqual([]);
        expect(fixture.componentInstance.autoComplete).toEqual([]);
        expect(img.getAttribute('src')).toBe(TRANSPARENT_PIXEL);
    });

    it('reports an auto-upload whose returned URL the sanitizer disallows', async () => {
        const fixture = createFixture();
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => of('javascript:evil()'));
        fixture.detectChanges();
        const { el } = editorOf(fixture);
        const img = await appendBase64(el, TINY_BASE64);
        expect(img.dataset['autoUploadStatus']).toBe('error');
        expect(fixture.componentInstance.autoError)
            .toContain('Uploaded image URL is not allowed by sanitizer policy.');
    });

    it('retries a failed auto-upload from the error overlay', async () => {
        const fixture = createFixture();
        const sent: string[] = [];
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set((file) => {
            sent.push(file.type);
            return sent.length === 1
                ? throwError(() => new Error('flaky'))
                : of('https://cdn.example.com/retried.png');
        });
        fixture.detectChanges();
        const { el } = editorOf(fixture);
        const img = await appendBase64(el, TINY_BASE64);
        expect(img.dataset['autoUploadStatus']).toBe('error');

        retryButton(fixture).click();
        await wait();

        // The retry re-sends the original image, not the placeholder.
        expect(sent).toEqual(['image/png', 'image/png']);
        expect(img.getAttribute('src')).toBe('https://cdn.example.com/retried.png');
        expect(fixture.componentInstance.autoComplete).toEqual(['https://cdn.example.com/retried.png']);
        expect(errorBadges(fixture)).toBe(0);
    });

    it('ignores a retry when the errored image is disconnected', async () => {
        const fixture = createFixture();
        let attempts = 0;
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => {
            attempts++;
            return throwError(() => new Error('flaky'));
        });
        fixture.detectChanges();
        const { el } = editorOf(fixture);
        const img = await appendBase64(el, TINY_BASE64);
        const retry = retryButton(fixture);

        img.remove();
        retry.click();
        await wait();

        expect(attempts).toBe(1);
        expect(img.dataset['autoUploadStatus']).toBe('error');
    });

    it('removes a failed auto-upload image from the error overlay', async () => {
        const fixture = createFixture();
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => throwError(() => new Error('flaky')));
        fixture.detectChanges();
        const { el } = editorOf(fixture);
        const img = await appendBase64(el, TINY_BASE64);
        const id = [...internalsOf(fixture).autoUploadErrors().keys()][0];
        overlayOf(fixture).removeError.emit(id);
        await wait();
        expect(img.isConnected).toBe(false);
        expect(internalsOf(fixture).autoUploadErrors().has(id)).toBe(false);
    });

    it('cancels an upload as soon as its image leaves the editor', async () => {
        const fixture = createFixture();
        const uploads: Subject<string>[] = [];
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => {
            const upload$ = new Subject<string>();
            uploads.push(upload$);
            return upload$;
        });
        fixture.detectChanges();
        const { el, cmp } = editorOf(fixture);

        // Deleted along with the paragraph that holds it.
        const paragraph = document.createElement('p');
        el.appendChild(paragraph);
        const deleted = await appendBase64(paragraph, TINY_BASE64);
        expect(deleted.dataset['autoUploadStatus']).toBe('uploading');
        paragraph.remove();
        await wait();
        expect(uploads[0].observed).toBe(false);

        // Moved within the editor: removed and re-added in one batch.
        const moved = await appendBase64(el, TINY_BASE64);
        const target = document.createElement('p');
        el.appendChild(target);
        target.appendChild(moved);
        await wait();
        expect(uploads[1].observed).toBe(true);

        cmp.setContent('<p>replaced</p>');
        await wait();
        expect(uploads[1].observed).toBe(false);
    });

    it('drops the badge of an errored image that has left the document', async () => {
        const fixture = createFixture();
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => throwError(() => new Error('flaky')));
        fixture.detectChanges();
        const { el } = editorOf(fixture);
        const first = await appendBase64(el, TINY_BASE64);
        expect(errorBadges(fixture)).toBe(1);

        first.remove();
        // A second failure re-lays the badges out.
        await appendBase64(el, TINY_BASE64);
        expect(errorBadges(fixture)).toBe(1);
    });

    it('leaves a retried image as it is once the uploader has been removed', async () => {
        const fixture = createFixture();
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => throwError(() => new Error('flaky')));
        fixture.detectChanges();
        const { el } = editorOf(fixture);
        const img = await appendBase64(el, TINY_BASE64);
        const retry = retryButton(fixture);

        fixture.componentInstance.uploader.set(undefined);
        fixture.detectChanges();
        retry.click();
        await wait();

        expect(img.getAttribute('src')).toBe(TINY_BASE64);
        expect('autoUploadStatus' in img.dataset).toBe(false);
    });

    it('drops an in-flight auto-upload result after teardown', async () => {
        const fixture = createFixture();
        const upload$ = new Subject<string>();
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => upload$);
        fixture.detectChanges();
        const { el } = editorOf(fixture);
        const img = await appendBase64(el, TINY_BASE64);
        expect(img.dataset['autoUploadStatus']).toBe('uploading');

        fixture.destroy();
        expect(upload$.observed).toBe(false);
        upload$.next('https://cdn.example.com/late.png');
        upload$.complete();
        await wait();

        expect(img.getAttribute('src')).toBe(TRANSPARENT_PIXEL);
        expect(fixture.componentInstance.autoComplete).toEqual([]);
    });

    it('tears down auto-upload scanning when the feature is turned off', async () => {
        const fixture = createFixture();
        fixture.componentInstance.autoUpload.set(true);
        fixture.componentInstance.uploader.set(() => of('https://cdn.example.com/ok.png'));
        fixture.detectChanges();
        await wait();

        fixture.componentInstance.autoUpload.set(false);
        fixture.detectChanges();
        await wait();

        const { el } = editorOf(fixture);
        const img = await appendBase64(el, TINY_BASE64);
        expect('autoUploadStatus' in img.dataset).toBe(false);
    });

    it('resolves Hebrew locale strings for the button and RTL flag', () => {
        const fixture = createFixture();
        fixture.componentInstance.locale.set('he');
        fixture.detectChanges();
        const ctx = buttonContext(fixture);
        expect(ctx.locale().tooltip).toBe('הוספת תמונה');
        expect(ctx.locale().rtl).toBe(true);
    });

    describe('shared upload styles (round-15 audit)', () => {
        const styleTag = (): HTMLElement | null =>
            document.getElementById('ui-rte-auto-upload-styles');

        it('keeps the tag while another editor still needs it', () => {
            const a = createFixture();
            a.componentInstance.autoUpload.set(true);
            a.detectChanges();
            const b = createFixture();
            b.componentInstance.autoUpload.set(true);
            b.detectChanges();
            expect(styleTag()).toBeTruthy();

            a.destroy();
            expect(styleTag()).toBeTruthy();

            b.destroy();
            expect(styleTag()).toBeNull();
        });
    });
});
