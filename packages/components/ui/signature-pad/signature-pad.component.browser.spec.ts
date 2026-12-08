// Signature-pad cases that need a real canvas: its layout box (strokes are
// normalised to it), a real PNG/JPEG encoder, a real image load for a value
// written in from outside, and the component stylesheet's resolved
// `touch-action`. jsdom has none of these.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { SignaturePadComponent } from './signature-pad.component';

@Component({
    imports: [SignaturePadComponent],
    template: `<ui-signature-pad [(value)]="signature" [penColor]="pen()" />`,
})
class HostComponent {
    readonly signature = signal<string | null>(null);
    readonly pen = signal('currentColor');
}

/** A saved signature as a form would hold it: a real (1x1) PNG data URL. */
const SAVED_PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

@Component({
    imports: [SignaturePadComponent, ReactiveFormsModule],
    template: `<ui-signature-pad [formControl]="control" />`,
})
class PresetHostComponent {
    readonly control = new FormControl<string | null>(SAVED_PNG);
}

describe('SignaturePadComponent (browser)', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;

    function pad(): SignaturePadComponent {
        return fixture.debugElement.children[0].componentInstance as SignaturePadComponent;
    }

    function canvas(): HTMLCanvasElement {
        return fixture.nativeElement.querySelector('[data-slot="signature-pad-canvas"]');
    }

    function inkedPixels(): number {
        const surface = canvas();
        const { data } = surface.getContext('2d')!.getImageData(0, 0, surface.width, surface.height);
        let inked = 0;
        for (let alpha = 3; alpha < data.length; alpha += 4) {
            if (data[alpha] > 0) inked++;
        }
        return inked;
    }

    /** Brightness (0-255) of the bottom-right pixel of an image, which no stroke in these tests reaches. */
    async function cornerOf(url: string): Promise<number> {
        const image = new Image();
        image.src = url;
        await image.decode();
        const probe = document.createElement('canvas');
        probe.width = image.naturalWidth;
        probe.height = image.naturalHeight;
        const context = probe.getContext('2d')!;
        context.drawImage(image, 0, 0);
        const [red, green, blue] = context.getImageData(probe.width - 2, probe.height - 2, 1, 1).data;
        return (red + green + blue) / 3;
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    function pointer(type: string, x: number, y: number): PointerEvent {
        const rect = canvas().getBoundingClientRect();
        return new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            isPrimary: true,
            pointerType: 'mouse',
            clientX: rect.left + x,
            clientY: rect.top + y,
        });
    }

    async function draw(points: readonly (readonly [number, number])[]): Promise<void> {
        const [first, ...rest] = points;
        canvas().dispatchEvent(pointer('pointerdown', first[0], first[1]));
        for (const [x, y] of rest) {
            canvas().dispatchEvent(pointer('pointermove', x, y));
        }
        canvas().dispatchEvent(pointer('pointerup', ...points[points.length - 1]));
        await settle();
    }

    beforeEach(async () => {
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        await settle();
    });

    afterEach(() => fixture.destroy());

    /** Risk R-3 — a form writing in must not look like a user drawing. */
    it('does NOT emit when a value is written in from outside', async () => {
        let emissions = 0;
        pad().value.subscribe(() => emissions++);

        pad().writeValue(SAVED_PNG);
        // The image is adopted as the backdrop once it has loaded.
        await vi.waitFor(() => expect(pad().hasSignature()).toBe(true));
        await settle();

        expect(emissions).toBe(0);
        expect(host.signature()).toBeNull();
    });

    it('is erased by a null write after a saved signature was loaded into it', async () => {
        pad().writeValue(SAVED_PNG);
        await vi.waitFor(() => expect(pad().hasSignature()).toBe(true));

        pad().writeValue(null);

        expect(pad().hasSignature()).toBe(false);
    });

    it('does not restore a saved signature whose image loads after the value was cleared', async () => {
        const loaded = new Promise<void>(resolve => {
            const probe = new Image();
            probe.addEventListener('load', () => resolve());
            pad().writeValue(SAVED_PNG);
            pad().writeValue(null);
            probe.src = SAVED_PNG;
        });
        await loaded;
        await settle();

        expect(pad().hasSignature()).toBe(false);
    });

    it('shows none of the previous signature when the next one is a broken image', async () => {
        pad().writeValue(SAVED_PNG);
        await vi.waitFor(() => expect(inkedPixels()).toBeGreaterThan(0));

        pad().writeValue('data:image/png;base64,AAAA');
        await settle();

        expect(pad().hasSignature()).toBe(false);
        expect(inkedPixels()).toBe(0);
    });

    it('shows the signature a form already holds when the pad is created', async () => {
        const preset = TestBed.createComponent(PresetHostComponent);
        preset.detectChanges();
        const created = preset.debugElement.children[0].componentInstance as SignaturePadComponent;

        await vi.waitFor(() => expect(created.hasSignature()).toBe(true));
        preset.destroy();
    });

    it('stays blank when a finished stroke is rejected from strokeEnd', async () => {
        pad().strokeEnd.subscribe(() => pad().writeValue(null));

        await draw([
            [10, 10],
            [40, 40],
        ]);
        // The committed image, had it been taken back, would have loaded before this one.
        await new Promise<void>(resolve => {
            const probe = new Image();
            probe.addEventListener('load', () => resolve());
            probe.src = host.signature()!;
        });
        await settle();

        expect(pad().hasSignature()).toBe(false);
    });

    it('records a stroke', async () => {
        await draw([
            [10, 10],
            [40, 40],
            [80, 20],
        ]);

        // Stored normalised to the canvas box, so a resize cannot distort it.
        const { width, height } = canvas().getBoundingClientRect();
        const strokes = pad().strokes();
        expect(strokes).toHaveLength(1);
        expect(strokes[0].map(p => [p.x, p.y])).toEqual([
            [10 / width, 10 / height],
            [40 / width, 40 / height],
            [80 / width, 20 / height],
        ].map(([x, y]) => [expect.closeTo(x, 6), expect.closeTo(y, 6)]));
    });

    it('removes the last stroke only', async () => {
        await draw([
            [10, 10],
            [40, 40],
        ]);
        await draw([
            [50, 50],
            [70, 70],
        ]);
        const committed = host.signature();

        const undo = fixture.nativeElement.querySelector('[data-slot="signature-pad-undo"] button')
            ?? fixture.nativeElement.querySelector('[data-slot="signature-pad-undo"]');
        (undo as HTMLButtonElement).click();
        await settle();

        const { width, height } = canvas().getBoundingClientRect();
        const remaining = pad().strokes();
        expect(remaining).toHaveLength(1);
        expect(remaining[0][0].x).toBeCloseTo(10 / width, 6);
        expect(remaining[0][0].y).toBeCloseTo(10 / height, 6);
        expect(host.signature()).not.toBe(committed);
        expect(host.signature()).toMatch(/^data:image\/png/);
    });

    it('paints the ink onto the canvas and erases it on clear', async () => {
        await draw([
            [10, 10],
            [80, 40],
        ]);
        expect(inkedPixels()).toBeGreaterThan(0);

        pad().clear();
        await settle();
        expect(inkedPixels()).toBe(0);
    });

    it('emits a PNG data URL when a stroke finishes', async () => {
        await draw([
            [10, 10],
            [40, 40],
            [80, 20],
        ]);

        expect(host.signature()).toMatch(/^data:image\/png;base64,/);
    });

    /** JPEG has no alpha: the ink has to land on a paper it can be read on, whatever the theme. */
    it.each([
        ['dark ink', '#111827', 255],
        ['light ink', '#f9fafb', 0],
        ['the text colour of a dark theme', 'currentColor', 0],
    ])('puts %s on a paper it shows against in a JPEG', async (...[, ink, paper]) => {
        fixture.nativeElement.style.color = '#f9fafb';
        host.pen.set(ink);
        await settle();
        await draw([
            [10, 10],
            [40, 40],
        ]);

        expect(await cornerOf(pad().toDataURL('image/jpeg')!)).toBeCloseTo(paper, -1);
    });

    it('puts the ink of a loaded-in signature on a paper it shows against, whatever the pen is', async () => {
        const saved = document.createElement('canvas');
        saved.width = 40;
        saved.height = 20;
        const ink = saved.getContext('2d')!;
        ink.fillStyle = '#111827';
        ink.fillRect(0, 0, 20, 10);
        fixture.nativeElement.style.color = '#f9fafb';
        pad().writeValue(saved.toDataURL('image/png'));
        await vi.waitFor(() => expect(inkedPixels()).toBeGreaterThan(0));

        expect(await cornerOf(pad().toDataURL('image/jpeg')!)).toBeCloseTo(255, -1);
    });

    it('offers a JPEG without changing the value type', async () => {
        await draw([
            [10, 10],
            [40, 40],
        ]);

        expect(pad().toDataURL('image/jpeg')).toMatch(/^data:image\/jpeg/);
        expect(host.signature()).toMatch(/^data:image\/png/);
    });

    /** The page must not scroll out from under a stroke. */
    it('takes the touch gesture rather than letting the page have it', () => {
        expect(getComputedStyle(canvas()).touchAction).toBe('none');
    });

    it('lets the density variable move the toolbar padding', () => {
        const toolbar = fixture.nativeElement.querySelector('[data-slot="signature-pad-toolbar"]') as HTMLElement;
        fixture.nativeElement.style.setProperty('--density', '2');
        expect(getComputedStyle(toolbar).paddingTop).toBe('16px');
    });
});
