import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FileUploadComponent } from './file-upload.component';
import type { CropResult } from './file-upload.types';
import { cropImageFile } from './file-upload.utils';

/**
 * The inline crop step (T-17) on real image data: these specs decode and
 * re-encode genuine PNG pixels through `canvas`, `createImageBitmap` and
 * `URL.createObjectURL`, none of which jsdom implements — so they run only in
 * the real browser. The crop geometry helpers and the non-image bypass stay in
 * `file-upload.features.spec.ts`, which ships with `add --include-tests`.
 */

/** A real 4x4 PNG, so `createImageBitmap` and `canvas.toBlob` operate on genuine pixels. */
async function pngFile(name = 'pic.png'): Promise<File> {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 4;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 4, 4);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), 'image/png'));
    return new File([blob], name, { type: 'image/png' });
}

describe('file-upload.utils — cropImageFile', () => {
    it('produces a file of the requested size, keeping the name', async () => {
        const source = await pngFile('avatar.png');
        const cropped = await cropImageFile(source, { x: 1, y: 1, width: 2, height: 2 });

        expect(cropped.name).toBe('avatar.png');
        expect(cropped.type).toBe('image/png');
        const bitmap = await createImageBitmap(cropped);
        expect([bitmap.width, bitmap.height]).toEqual([2, 2]);
        bitmap.close();
    });

    it('renames a file the canvas could not re-encode in its own format', async () => {
        const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='), c => c.codePointAt(0)!);

        const cropped = await cropImageFile(new File([gif], 'my.holiday.gif', { type: 'image/gif' }), { x: 0, y: 0, width: 1, height: 1 });

        expect([cropped.name, cropped.type]).toEqual(['my.holiday.png', 'image/png']);

        const dated = await cropImageFile(new File([gif], 'scan 2024.01.05', { type: 'image/gif' }), { x: 0, y: 0, width: 1, height: 1 });
        expect(dated.name).toBe('scan 2024.01.05.png');
    });
});

@Component({
    imports: [FileUploadComponent],
    template: `
        <ui-file-upload
            [cropImages]="cropImages()"
            [cropAspect]="cropAspect()"
            [maxFiles]="maxFiles()"
            [maxSize]="maxSize()"
            [accept]="accept()"
            (cropped)="crops.push($event)"
            (fileError)="errors.push($event.error); rejected.push($event.file.name)"
        />
    `,
})
class FeaturesHostComponent {
    readonly cropImages = signal(false);
    readonly cropAspect = signal<number | null>(null);
    readonly maxFiles = signal<number | null>(null);
    readonly maxSize = signal<number | null>(null);
    readonly accept = signal('');
    readonly crops: CropResult[] = [];
    readonly errors: string[] = [];
    readonly rejected: string[] = [];
}

describe('FileUploadComponent — inline crop', () => {
    let fixture: ComponentFixture<FeaturesHostComponent>;
    let host: FeaturesHostComponent;
    let upload: FileUploadComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [FeaturesHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(FeaturesHostComponent);
        host = fixture.componentInstance;
        host.cropImages.set(true);
        fixture.detectChanges();
        upload = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance;
    });

    afterEach(() => { TestBed.resetTestingModule(); });

    /** The panel measures a real `<img>`; seed the natural size the way `(load)` would. */
    function seedNatural(width: number, height: number): void {
        upload.onCropImageLoad({ target: { naturalWidth: width, naturalHeight: height } } as unknown as Event);
        fixture.detectChanges();
    }

    it('starts no crop drag from a right or middle press, on the box or its resize handle', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        seedNatural(400, 400);
        upload.setCropRect({ x: 0, y: 0, width: 100, height: 100 });
        fixture.detectChanges();
        const part = (slot: string): HTMLElement => fixture.nativeElement.querySelector(`[data-slot="${slot}"]`);
        const box = part('file-upload-crop-box');
        const before = box.getAttribute('style');

        for (const target of [box, part('file-upload-crop-move'), part('file-upload-crop-handle')]) {
            for (const button of [1, 2]) {
                target.dispatchEvent(new MouseEvent('mousedown', { button, clientX: 10, clientY: 10, bubbles: true, cancelable: true }));
                globalThis.dispatchEvent(new MouseEvent('mousemove', { clientX: 60, clientY: 60 }));
                fixture.detectChanges();
                expect(box.getAttribute('style')).toBe(before);
                globalThis.dispatchEvent(new MouseEvent('mouseup', { button }));
            }
        }
    });

    it('a touch drag moves the crop box by the grabbing finger, not one already resting', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        seedNatural(400, 400);
        upload.setCropRect({ x: 0, y: 0, width: 100, height: 100 });
        fixture.detectChanges();

        const frame = document.createElement('div');
        frame.style.width = '200px';
        frame.style.height = '200px';
        document.body.appendChild(frame);
        const resting = { identifier: 1, clientX: 300, clientY: 300 };
        const finger = (clientX: number) => ({ identifier: 7, clientX, clientY: 10 });
        const touch = (type: string, touches: object[], changedTouches: object[]): TouchEvent =>
            Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches }) as unknown as TouchEvent;

        upload.startCropMove(touch('touchstart', [resting, finger(10)], [finger(10)]), frame);
        const second = { identifier: 9, clientX: 150, clientY: 10 };
        upload.startCropMove(touch('touchstart', [resting, finger(10), second], [second]), frame);
        globalThis.dispatchEvent(touch('touchmove', [resting, finger(60)], [finger(60)]));
        fixture.detectChanges();

        // The frame shows 400 source pixels across 200 CSS pixels.
        expect(fixture.nativeElement.querySelector('[data-slot="file-upload-crop-box"]').style.left).toBe('25%');
        globalThis.dispatchEvent(touch('touchend', [], [finger(60)]));
        frame.remove();
    });

    it('holds an image back and opens the panel instead of queueing it', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();

        expect(upload.isCropOpen()).toBe(true);
        expect(upload.files()).toHaveLength(0);
        expect(fixture.nativeElement.querySelector('[data-slot="file-upload-crop"]')).not.toBeNull();
    });

    it('never opens the panel while cropImages is off', async () => {
        host.cropImages.set(false);
        fixture.detectChanges();

        upload.addFiles([await pngFile()]);
        fixture.detectChanges();

        expect(upload.isCropOpen()).toBe(false);
        expect(upload.files()).toHaveLength(1);
    });

    it('emits the cropped file and queues it in place of the original', async () => {
        const original = await pngFile('avatar.png');
        upload.addFiles([original]);
        fixture.detectChanges();
        seedNatural(4, 4);

        upload.setCropRect({ x: 1, y: 1, width: 2, height: 2 });
        await upload.applyCrop();
        fixture.detectChanges();

        expect(upload.isCropOpen()).toBe(false);
        expect(upload.files()).toHaveLength(1);
        expect(host.crops).toHaveLength(1);
        expect(host.crops[0].original).toBe(original);
        expect(host.crops[0].rect).toEqual({ x: 1, y: 1, width: 2, height: 2 });

        const bitmap = await createImageBitmap(upload.files()[0].file);
        expect([bitmap.width, bitmap.height]).toEqual([2, 2]);
        bitmap.close();
    });

    it('skipCrop queues the original untouched and emits no crop', async () => {
        const original = await pngFile();
        upload.addFiles([original]);
        fixture.detectChanges();

        upload.skipCrop();
        fixture.detectChanges();

        expect(upload.files()[0].file).toBe(original);
        expect(host.crops).toHaveLength(0);
        expect(upload.isCropOpen()).toBe(false);
    });

    /** 400x400 of seeded noise saved at a low JPEG quality: re-encoding it at the crop step's 0.92 makes it larger. */
    async function noisyJpeg(): Promise<File> {
        const canvas = document.createElement('canvas');
        canvas.width = 400;
        canvas.height = 400;
        const ctx = canvas.getContext('2d')!;
        const pixels = ctx.createImageData(400, 400);
        let seed = 1;
        for (let i = 0; i < pixels.data.length; i++) {
            seed = (seed * 1664525 + 1013904223) % 4294967296;
            pixels.data[i] = i % 4 === 3 ? 255 : seed >>> 24;
        }
        ctx.putImageData(pixels, 0, 0);
        const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), 'image/jpeg', 0.5));
        return new File([blob], 'noise.jpg', { type: 'image/jpeg' });
    }

    /** Adds `file` under limits it meets, then tightens `maxSize` before the crop is applied. */
    async function cropWithin(file: File, maxSize: number): Promise<void> {
        host.maxSize.set(file.size);
        upload.addFiles([file]);
        fixture.detectChanges();
        seedNatural(400, 400);
        host.maxSize.set(maxSize);
        fixture.detectChanges();

        await upload.applyCrop();
        fixture.detectChanges();
    }

    it('re-encodes a JPEG at lower quality until the crop fits maxSize', async () => {
        const original = await noisyJpeg();
        const limit = Math.ceil(original.size * 1.2);

        await cropWithin(original, limit);

        const [item] = upload.files();
        expect(item.file).not.toBe(original);
        expect(item.file.type).toBe('image/jpeg');
        expect(item.file.size).toBeLessThanOrEqual(limit);
        expect(host.crops).toHaveLength(1);
        expect(host.errors).toEqual([]);
    });

    it('keeps the panel open, with the limit message, when no re-encode fits maxSize', async () => {
        const original = await noisyJpeg();

        await cropWithin(original, Math.floor(original.size / 2));

        expect(upload.isCropOpen()).toBe(true);
        expect(upload.files()).toHaveLength(0);
        expect(host.crops).toHaveLength(0);
        expect(host.errors).toEqual([]);
        expect(fixture.nativeElement.querySelector('[data-slot="file-upload-crop-error"]').textContent).toContain('File exceeds maximum size of');

        upload.skipCrop();
        expect(upload.files()[0].file).toBe(original);
    });

    it('keeps a cropped PNG that meets the limits', async () => {
        host.maxSize.set(100_000);
        host.accept.set('image/png');
        const original = await pngFile('avatar.png');
        upload.addFiles([original]);
        fixture.detectChanges();
        seedNatural(4, 4);

        upload.setCropRect({ x: 1, y: 1, width: 2, height: 2 });
        await upload.applyCrop();
        fixture.detectChanges();

        expect(upload.files()[0].file).not.toBe(original);
        expect(host.crops).toHaveLength(1);
        expect(host.errors).toEqual([]);
    });

    it('cancelCrop discards the held image and everything queued behind it', async () => {
        upload.addFiles([await pngFile('a.png'), await pngFile('b.png')]);
        fixture.detectChanges();
        expect(upload.cropRemaining()).toBe(1);

        upload.cancelCrop();
        fixture.detectChanges();

        expect(upload.files()).toHaveLength(0);
        expect(upload.cropRemaining()).toBe(0);
        expect(upload.isCropOpen()).toBe(false);
        expect(upload.cropPending()).toBe(false);
    });

    it('walks a batch one image at a time, in order', async () => {
        upload.addFiles([await pngFile('a.png'), await pngFile('b.png')]);
        fixture.detectChanges();
        expect(upload.cropFile()?.name).toBe('a.png');

        upload.skipCrop();
        fixture.detectChanges();

        expect(upload.isCropOpen()).toBe(true);
        expect(upload.cropFile()?.name).toBe('b.png');

        upload.skipCrop();
        fixture.detectChanges();

        expect(upload.isCropOpen()).toBe(false);
        expect(upload.files().map(f => f.file.name)).toEqual(['a.png', 'b.png']);
    });

    it('counts images waiting to be cropped against maxFiles', async () => {
        host.maxFiles.set(2);
        fixture.detectChanges();
        const pdf = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' });

        upload.addFiles([await pngFile('a.png'), await pngFile('b.png')]);
        fixture.detectChanges();
        const picker: HTMLInputElement = fixture.nativeElement.querySelector('input[type="file"]');
        expect(picker.disabled).toBe(true);

        upload.addFiles([pdf('c.pdf'), pdf('d.pdf')]);
        upload.skipCrop();
        upload.skipCrop();
        fixture.detectChanges();

        expect(upload.files().map(f => f.file.name)).toEqual(['a.png', 'b.png']);
        expect(host.rejected).toEqual(['c.pdf', 'd.pdf']);
    });

    it('seeds a centred selection honouring cropAspect', async () => {
        host.cropAspect.set(1);
        fixture.detectChanges();
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();

        seedNatural(200, 100);

        expect(upload.cropRect()).toEqual({ x: 50, y: 0, width: 100, height: 100 });
    });

    it('clamps a programmatic rect to the image', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        seedNatural(100, 100);

        upload.setCropRect({ x: -50, y: -50, width: 40, height: 40 });

        expect(upload.cropRect()).toEqual({ x: 0, y: 0, width: 40, height: 40 });
    });

    it('moves the box with the keyboard and consumes the key', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        seedNatural(100, 100);
        upload.setCropRect({ x: 10, y: 10, width: 20, height: 20 });

        const event = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
        upload.onCropKeydown(event);

        expect(upload.cropRect().x).toBe(11);
        expect(event.defaultPrevented).toBe(true);
    });

    it('leaves an unrelated key alone', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        seedNatural(100, 100);
        const before = upload.cropRect();

        const event = new KeyboardEvent('keydown', { key: 'q', cancelable: true });
        upload.onCropKeydown(event);

        expect(upload.cropRect()).toEqual(before);
        expect(event.defaultPrevented).toBe(false);
    });

    it('positions the box as percentages of the displayed image', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        seedNatural(200, 100);
        upload.setCropRect({ x: 50, y: 25, width: 100, height: 50 });

        expect(upload.cropBoxStyle()).toEqual({
            left: '25%', top: '25%', width: '50%', height: '50%',
        });
    });

    it('has no box before the image has been measured', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();

        expect(upload.cropBoxStyle()).toBeNull();
    });

    it('renders how many images are still waiting', async () => {
        upload.addFiles([await pngFile('a.png'), await pngFile('b.png'), await pngFile('c.png')]);
        fixture.detectChanges();

        const badge = fixture.nativeElement.querySelector('[data-slot="file-upload-crop-remaining"]');
        expect(badge.textContent).toContain('2');
    });

    it('keeps the cropAspect ratio when a resize runs past the image or down to nothing', async () => {
        host.cropAspect.set(1);
        fixture.detectChanges();
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        seedNatural(400, 200);

        upload.onCropKeydown(new KeyboardEvent('keydown', { key: '+', shiftKey: true, cancelable: true }));
        expect(upload.cropRect()).toMatchObject({ width: 200, height: 200 });

        const frame = document.createElement('div');
        frame.style.width = '400px';
        document.body.appendChild(frame);
        upload.startCropResize(new MouseEvent('mousedown', { button: 0, clientX: 0, clientY: 0, cancelable: true }), frame);
        globalThis.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 150, clientY: 0 }));
        globalThis.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
        frame.remove();
        expect(upload.cropRect()).toMatchObject({ width: 200, height: 200 });

        host.cropAspect.set(2);
        fixture.detectChanges();
        for (let press = 0; press < 30; press++) {
            upload.onCropKeydown(new KeyboardEvent('keydown', { key: '-', shiftKey: true, cancelable: true }));
        }
        expect(upload.cropRect()).toMatchObject({ width: 2, height: 1 });
    });

    it('resizes from the left handle in right-to-left, keeping the right edge', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        seedNatural(400, 400);
        upload.setCropRect({ x: 100, y: 0, width: 100, height: 100 });
        fixture.detectChanges();
        const part = (slot: string): HTMLElement => fixture.nativeElement.querySelector(`[data-slot="${slot}"]`);
        fixture.nativeElement.dir = 'ltr';
        part('file-upload').dir = 'rtl';
        expect(part('file-upload-crop-handle').getBoundingClientRect().left)
            .toBeLessThan(part('file-upload-crop-box').getBoundingClientRect().left);
        const frame = document.createElement('div');
        frame.style.width = '400px';
        frame.style.direction = 'rtl';
        document.body.appendChild(frame);

        upload.startCropResize(new MouseEvent('mousedown', { button: 0, clientX: 100, clientY: 0, cancelable: true }), frame);
        globalThis.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 50, clientY: 0 }));
        globalThis.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
        frame.remove();

        expect(upload.cropRect()).toMatchObject({ x: 50, width: 150 });
    });

    it('cannot apply a crop before the image has been measured', async () => {
        upload.addFiles([await pngFile()]);
        fixture.detectChanges();
        const apply = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
            .find(button => button.textContent?.trim() === 'Apply')!;

        await upload.applyCrop();

        expect(apply.disabled).toBe(true);
        expect(upload.files()).toHaveLength(0);
        expect(upload.isCropOpen()).toBe(true);
    });

    it('queues an image the browser cannot show as it is, and says the crop failed', async () => {
        const broken = new File(['not an image'], 'photo.heic', { type: 'image/heic' });
        upload.addFiles([broken]);
        fixture.detectChanges();
        const img: HTMLImageElement = fixture.nativeElement.querySelector('[data-slot="file-upload-crop-frame"] img');
        await new Promise(resolve => img.addEventListener('error', resolve, { once: true }));
        fixture.detectChanges();

        await upload.applyCrop();

        expect(upload.files().map(f => f.file)).toEqual([broken]);
        expect(host.errors.at(-1)).toContain('crop');
    });

    it.each([
        ['Skip', () => upload.skipCrop(), ['a.png'], 'b.png'],
        ['Cancel', () => upload.cancelCrop(), [], undefined],
        ['the component going away', () => fixture.destroy(), [], undefined],
    ] as const)('drops the result of a crop still encoding after %s', async (...[, interrupt, queued, held]) => {
        const first = await pngFile('a.png');
        upload.addFiles([first, await pngFile('b.png')]);
        fixture.detectChanges();
        seedNatural(4, 4);
        upload.setCropRect({ x: 0, y: 0, width: 2, height: 2 });

        const encoding = upload.applyCrop();
        interrupt();
        await encoding;

        expect(upload.files().map(f => f.file.name)).toEqual(queued);
        expect(upload.files().every(f => f.file === first)).toBe(true);
        expect(upload.cropFile()?.name).toBe(held);
        expect(host.crops).toHaveLength(0);
    });

    it('keeps the file rather than losing it when the re-encode fails', async () => {
        const original = await pngFile('broken.png');
        upload.addFiles([original]);
        fixture.detectChanges();
        seedNatural(4, 4);

        const decode = globalThis.createImageBitmap;
        vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('decode failed')));
        try {
            await upload.applyCrop();
        } finally {
            vi.stubGlobal('createImageBitmap', decode);
        }
        fixture.detectChanges();

        expect(upload.files()).toHaveLength(1);
        expect(upload.files()[0].file).toBe(original);
        expect(host.crops).toHaveLength(0);
        expect(host.errors.at(-1)).toContain('crop');
    });
});
