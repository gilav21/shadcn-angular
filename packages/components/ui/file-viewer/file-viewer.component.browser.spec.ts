import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cdp, page } from 'vitest/browser';
import { FileViewerComponent } from './file-viewer.component';
import { RichTextAllowDirective } from '../rich-text-editor';

/**
 * Browser-only file-viewer cases: scroll positions need real layout (jsdom
 * never overflows, so scrollTop stays 0 whatever the code does).
 */
interface PagedInternals {
    pdfPages: { set(v: ReadonlyArray<{ html: string }>): void };
    pdfGlobalCss: { set(v: string): void };
    pptxSlides: { set(v: ReadonlyArray<{ html: string; width: number; height: number }>): void };
}

function scrollRegions(host: HTMLElement): { content: HTMLElement; inner: HTMLElement | null } {
    const content: HTMLElement = host.querySelector('[data-slot="file-viewer-content"]')!;
    return { content, inner: content.querySelector('.overflow-auto') };
}

describe('FileViewerComponent (browser)', () => {
    it('scrolls the content region back to the top on page change', () => {
        const fixture = TestBed.createComponent(FileViewerComponent);
        const component = fixture.componentInstance;
        const api = component as unknown as PagedInternals;
        fixture.detectChanges();

        // PDF: the page scrolls inside the region's own .overflow-auto child.
        component.state.set('loaded');
        component.detectedType.set('pdf');
        api.pdfPages.set([{ html: '<div style="height:3000px">a</div>' }, { html: '<div style="height:3000px">b</div>' }]);
        api.pdfGlobalCss.set('');
        component.totalPages.set(2);
        component.currentPage.set(1);
        fixture.detectChanges();
        const pdf = scrollRegions(fixture.nativeElement);
        pdf.inner!.scrollTop = 500;
        expect(pdf.inner!.scrollTop).toBe(500);
        component.nextPage();
        expect(pdf.inner!.scrollTop).toBe(0);

        // PPTX: a tall slide overflows the content region itself.
        component.detectedType.set('pptx');
        api.pptxSlides.set([
            { html: '<p>s1</p>', width: 400, height: 3000 },
            { html: '<p>s2</p>', width: 400, height: 3000 },
        ]);
        component.currentPage.set(1);
        fixture.detectChanges();
        const pptx = scrollRegions(fixture.nativeElement);
        pptx.content.scrollTop = 500;
        expect(pptx.content.scrollTop).toBe(500);
        component.nextPage();
        expect(pptx.content.scrollTop).toBe(0);
    });
});

/**
 * Switches Chromium's touch emulation, which is what flips `(pointer: coarse)`
 * and `(hover: none)` — `Emulation.setEmulatedMedia` silently ignores the
 * `pointer` feature.
 */
async function emulateTouch(enabled: boolean): Promise<void> {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: 1 });
}

describe('FileViewerComponent toolbar (browser)', () => {
    afterEach(() => emulateTouch(false));

    async function toolbarControlRects(): Promise<DOMRect[]> {
        const fixture = TestBed.createComponent(FileViewerComponent);
        const component = fixture.componentInstance;
        fixture.componentRef.setInput('filename', 'quarterly-report.pdf');
        fixture.detectChanges();
        component.state.set('loaded');
        component.detectedType.set('pdf');
        (component as unknown as PagedInternals).pdfPages.set([{ html: '<p>one</p>' }, { html: '<p>two</p>' }]);
        component.downloadUrl.set('data:application/pdf;base64,');
        fixture.detectChanges();
        await fixture.whenStable();
        const toolbar = (fixture.nativeElement as HTMLElement).querySelector('[data-slot="file-viewer-toolbar"]')!;
        const rects = ['Previous page', 'Next page', 'Zoom out', 'Zoom in']
            .map((label) => toolbar.querySelector(`button[aria-label="${label}"]`)!)
            .concat(toolbar.querySelector('a[title="Download"]')!)
            .map((control) => control.getBoundingClientRect());
        fixture.destroy();
        return rects;
    }

    /** WCAG 2.5.8: every toolbar control, the download link included, is a 44x44 target on a touch screen and stays 28x28 for a mouse. */
    it('grows every toolbar control to a 44x44 touch target on a coarse pointer only', async () => {
        await emulateTouch(false);
        const fine = await toolbarControlRects();
        await emulateTouch(true);
        const coarse = await toolbarControlRects();

        expect(fine.map((r) => [r.width, r.height])).toEqual(new Array(5).fill([28, 28]));
        for (const r of coarse) {
            expect(r.width).toBeGreaterThanOrEqual(44);
            expect(r.height).toBeGreaterThanOrEqual(44);
        }
    });
});

describe('FileViewerComponent markdown (browser)', () => {
    afterEach(() => emulateTouch(false));

    async function openMarkdown(markdown: string, name = 'CONTRIBUTING.md', locale = 'en'): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(FileViewerComponent);
        fixture.componentRef.setInput('locale', locale);
        fixture.componentRef.setInput('markdownRenderer', () => import('../rich-text-view').then(m => m.RichTextViewComponent));
        fixture.componentRef.setInput('file', new File([markdown], name));
        fixture.detectChanges();
        const el: HTMLElement = fixture.nativeElement;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('[data-slot="rich-text-view"]')).not.toBeNull();
        });
        return el;
    }

    it('renders untrusted markdown through the sanitizer: no script, no javascript: link, no handler', async () => {
        const probe = globalThis as { pwned?: boolean };
        const el = await openMarkdown([
            '# Contributing',
            '',
            '<script>globalThis.pwned = true</script>',
            '',
            'Read the [guide](javascript:globalThis.pwned=true) first.',
            '',
            '<img src="missing.png" onerror="globalThis.pwned = true">',
        ].join('\n'));
        const view = el.querySelector('[data-slot="rich-text-view"]')!;
        // Give an error handler that slipped through the chance to fire.
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(view.querySelector('h1')?.textContent).toBe('Contributing');
        expect(view.textContent).toContain('guide');
        expect(view.querySelector('script')).toBeNull();
        expect(Array.from(view.querySelectorAll('a')).filter(a => /^\s*javascript:/i.test(a.getAttribute('href') ?? ''))).toEqual([]);
        expect(view.querySelector('[onerror]')).toBeNull();
        expect(probe.pwned).toBeUndefined();
    });

    /** WCAG 2.5.8, as for the rest of the toolbar. */
    it('grows the Rendered / Text items to 44x44 touch targets on a coarse pointer', async () => {
        await emulateTouch(true);
        const el = await openMarkdown('# Title\n');
        const items = Array.from(el.querySelectorAll('[data-slot="file-viewer-markdown-view"] button'));

        expect(items.map(b => b.textContent?.trim())).toEqual(['Rendered', 'Text']);
        for (const r of items.map(b => b.getBoundingClientRect())) {
            expect(r.width).toBeGreaterThanOrEqual(44);
            expect(r.height).toBeGreaterThanOrEqual(44);
        }
    });
});

describe('FileViewerComponent toolbar layout (browser)', () => {
    afterEach(async () => {
        await emulateTouch(false);
        await page.viewport(1280, 720);
    });

    async function toolbarOf(width: number, name: string, locale: string): Promise<{ toolbar: DOMRect; controls: DOMRect[] }> {
        await page.viewport(width, 720);
        const fixture = TestBed.createComponent(FileViewerComponent);
        fixture.componentRef.setInput('locale', locale);
        fixture.componentRef.setInput('markdownRenderer', () => import('../rich-text-view').then(m => m.RichTextViewComponent));
        fixture.componentRef.setInput('file', new File(['# Notes\n'], name));
        fixture.detectChanges();
        const el: HTMLElement = fixture.nativeElement;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('[data-slot="file-viewer-markdown-view"]')).not.toBeNull();
        });
        const bar = el.querySelector('[data-slot="file-viewer-toolbar"]')!;
        const rects = { toolbar: bar.getBoundingClientRect(), controls: Array.from(bar.querySelectorAll('button, a'), c => c.getBoundingClientRect()) };
        fixture.destroy();
        return rects;
    }

    it('keeps every control inside the toolbar on a 320px touch screen, in the longest labels', async () => {
        await emulateTouch(true);
        const { toolbar, controls } = await toolbarOf(320, 'README.md', 'ru');

        expect(controls).toHaveLength(5);
        for (const r of controls) {
            expect(r.left).toBeGreaterThanOrEqual(toolbar.left);
            expect(r.right).toBeLessThanOrEqual(toolbar.right);
        }
    });

    it('truncates a long name on a wide viewer instead of pushing the controls to a second row', async () => {
        const short = await toolbarOf(600, 'README.md', 'en');
        const long = await toolbarOf(600, 'quarterly-results-final-revised-approved-for-board-README.md', 'en');

        expect(long.toolbar.height).toBe(short.toolbar.height);
    });
});

@Component({
    template: `
        <div [uiRichTextAllow]="{ imageHosts: ['docs.example.com'] }">
            <ui-file-viewer [file]="file" [markdownRenderer]="renderer" />
        </div>
    `,
    imports: [FileViewerComponent, RichTextAllowDirective],
})
class PolicyHostComponent {
    readonly file = new File([
        '# Onboarding\n\n![Architecture](https://docs.example.com/architecture.png)\n\n![](https://tracker.example/p.gif?id=123)\n',
    ], 'ONBOARDING.md');
    readonly renderer = () => import('../rich-text-view').then(m => m.RichTextViewComponent);
}

describe('FileViewerComponent markdown image policy (browser)', () => {
    it('applies an enclosing [uiRichTextAllow] image policy to the rendered markdown, so a tracking pixel is not fetched', async () => {
        const fixture = TestBed.createComponent(PolicyHostComponent);
        fixture.detectChanges();
        const el: HTMLElement = fixture.nativeElement;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelectorAll('[data-slot="rich-text-view"] img')).toHaveLength(2);
        });
        const [allowed, blocked] = Array.from(el.querySelectorAll<HTMLImageElement>('[data-slot="rich-text-view"] img'));

        expect(allowed.getAttribute('src')).toBe('https://docs.example.com/architecture.png');
        expect(blocked.getAttribute('src')).toBeNull();
        expect(blocked.dataset['blockedSrc']).toBe('https://tracker.example/p.gif?id=123');
    });
});
