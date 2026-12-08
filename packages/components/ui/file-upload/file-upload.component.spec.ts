import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FileUploadComponent, FileUploadItem } from './file-upload.component';

// jsdom (esp. under jest) does not implement the object-URL APIs the component
// uses for image previews — polyfill them only when absent so both runners work.
const urlApi = URL as unknown as {
    createObjectURL?: (blob: unknown) => string;
    revokeObjectURL?: (url: string) => void;
};
urlApi.createObjectURL ??= () => 'blob:mock';
urlApi.revokeObjectURL ??= () => undefined;

// Test host
@Component({
    template: `
        <div [dir]="dir()">
            <ui-file-upload
                [accept]="accept()"
                [multiple]="multiple()"
                [maxFiles]="maxFiles()"
                [maxSize]="maxSize()"
                [disabled]="disabled()"
                (filesChange)="onFilesChange($event)"
                (fileAdded)="onFileAdded($event)"
                (fileRemoved)="onFileRemoved($event)"
                (fileError)="onFileError($event)"
            />
        </div>
    `,
    imports: [FileUploadComponent]
})
class FileUploadTestHostComponent {
    dir = signal<'ltr' | 'rtl'>('ltr');
    accept = signal('');
    multiple = signal(true);
    maxFiles = signal<number | null>(null);
    maxSize = signal<number | null>(null);
    disabled = signal(false);

    files: FileUploadItem[] = [];
    addedFile: FileUploadItem | null = null;
    removedFile: FileUploadItem | null = null;
    lastError: { file: File; error: string } | null = null;

    onFilesChange(files: FileUploadItem[]) {
        this.files = files;
    }
    onFileAdded(file: FileUploadItem) {
        this.addedFile = file;
    }
    onFileRemoved(file: FileUploadItem) {
        this.removedFile = file;
    }
    onFileError(error: { file: File; error: string }) {
        this.lastError = error;
    }
}

function createMockFile(name: string, size: number, type: string): File {
    const content = new Array(size).fill('a').join('');
    return new File([content], name, { type });
}

describe('FileUploadComponent', () => {
    let fixture: ComponentFixture<FileUploadTestHostComponent>;
    let component: FileUploadTestHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FileUploadTestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(FileUploadTestHostComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    afterEach(() => {
        document.documentElement.removeAttribute('dir');
    });

    describe('File Selection', () => {
        it('should emit fileAdded event', async () => {
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            const mockFile = createMockFile('test.pdf', 1024, 'application/pdf');

            uploadComponent.addFiles([mockFile]);
            fixture.detectChanges();

            expect(component.addedFile).toBeTruthy();
            expect(component.addedFile?.file.name).toBe('test.pdf');
        });
    });

    describe('Validation', () => {
        it('should reject files exceeding maxSize', async () => {
            component.maxSize.set(1024); // 1KB
            fixture.detectChanges();

            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            const largeFile = createMockFile('large.pdf', 2048, 'application/pdf');

            uploadComponent.addFiles([largeFile]);
            fixture.detectChanges();

            expect(component.files).toHaveLength(0);
            expect(component.lastError).toBeTruthy();
            expect(component.lastError?.error).toContain('maximum size');
        });

        it('should report every file dropped for exceeding maxFiles on fileError', async () => {
            component.maxFiles.set(2);
            fixture.detectChanges();

            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            const errors: { file: File; error: string }[] = [];
            uploadComponent.fileError.subscribe((e) => errors.push(e));

            uploadComponent.addFiles([
                createMockFile('file1.pdf', 100, 'application/pdf'),
                createMockFile('file2.pdf', 100, 'application/pdf'),
                createMockFile('file3.pdf', 100, 'application/pdf'),
                createMockFile('file4.pdf', 100, 'application/pdf'),
            ]);
            fixture.detectChanges();

            expect(component.files).toHaveLength(2);
            expect(errors.map((e) => e.file.name)).toEqual(['file3.pdf', 'file4.pdf']);
            expect(errors[0].error).toBe('Maximum of 2 files allowed');
        });

        it('should validate file type with accept', async () => {
            component.accept.set('image/*');
            fixture.detectChanges();

            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            const pdfFile = createMockFile('doc.pdf', 100, 'application/pdf');
            const imageFile = createMockFile('image.png', 100, 'image/png');

            uploadComponent.addFiles([pdfFile, imageFile]);
            fixture.detectChanges();

            expect(component.files).toHaveLength(1);
            expect(component.files[0].file.name).toBe('image.png');
        });

        it('should validate extension-based accept', async () => {
            component.accept.set('.pdf,.doc');
            fixture.detectChanges();

            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            const pdfFile = createMockFile('doc.pdf', 100, 'application/pdf');
            const txtFile = createMockFile('text.txt', 100, 'text/plain');

            uploadComponent.addFiles([pdfFile, txtFile]);
            fixture.detectChanges();

            expect(component.files).toHaveLength(1);
            expect(component.files[0].file.name).toBe('doc.pdf');
        });

        it('reads an accept list the way the native input does: any case, empty entries ignored', () => {
            component.accept.set('Image/PNG, application/*,');
            fixture.detectChanges();
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;

            uploadComponent.addFiles([
                createMockFile('photo.png', 10, 'image/png'),
                createMockFile('doc.pdf', 10, 'application/pdf'),
                createMockFile('unknown.xyz', 10, ''),
            ]);

            expect(component.files.map(f => f.file.name)).toEqual(['photo.png', 'doc.pdf']);

            component.accept.set('*/*');
            fixture.detectChanges();
            uploadComponent.addFiles([createMockFile('notes.txt', 10, 'text/plain')]);
            expect(component.files).toHaveLength(3);
        });

        it('names a size beyond gigabytes in terabytes', () => {
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;

            expect(uploadComponent.formatSize(5 * 1024 ** 4)).toBe('5 TB');
        });
    });

    describe('File Removal', () => {
        it('should emit fileRemoved event', async () => {
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            const mockFile = createMockFile('test.pdf', 1024, 'application/pdf');

            uploadComponent.addFiles([mockFile]);
            fixture.detectChanges();

            const fileId = component.files[0].id;
            uploadComponent.removeFile(fileId);
            fixture.detectChanges();

            expect(component.files).toHaveLength(0);
            expect(component.removedFile).toBeTruthy();
            expect(component.removedFile?.file.name).toBe('test.pdf');
        });

        it('should clear all files', async () => {
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            uploadComponent.addFiles([
                createMockFile('file1.pdf', 100, 'application/pdf'),
                createMockFile('file2.pdf', 100, 'application/pdf'),
            ]);
            fixture.detectChanges();

            uploadComponent.clearFiles();
            fixture.detectChanges();

            expect(component.files).toHaveLength(0);
        });
    });

    describe('Disabled State', () => {
        beforeEach(async () => {
            component.disabled.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
        });

        it('should have disabled input', () => {
            const input = fixture.debugElement.query(By.css('input[type="file"]'));
            expect(input.nativeElement.disabled).toBe(true);
        });

        it('should have opacity class on dropzone', () => {
            const dropzone = fixture.debugElement.query(By.css('.border-dashed'));
            expect(dropzone.nativeElement.className).toContain('opacity-50');
        });
    });

    describe('Accessibility', () => {
        it('should have aria-label on remove buttons', async () => {
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            uploadComponent.addFiles([createMockFile('test.pdf', 100, 'application/pdf')]);
            fixture.detectChanges();

            const removeBtn = fixture.debugElement.query(By.css('[aria-label="Remove file"]'));
            expect(removeBtn).toBeTruthy();
        });
    });

    describe('Security', () => {
        it('should generate unique IDs for files', async () => {
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            uploadComponent.addFiles([
                createMockFile('file1.pdf', 100, 'application/pdf'),
                createMockFile('file2.pdf', 100, 'application/pdf'),
            ]);
            fixture.detectChanges();

            const ids = component.files.map(f => f.id);
            expect(new Set(ids).size).toBe(2);
        });

        it('should sanitize file names in display', async () => {
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;
            uploadComponent.addFiles([createMockFile('<script>alert(1)</script>.pdf', 100, 'application/pdf')]);
            fixture.detectChanges();

            const nameCell = fixture.debugElement.query(By.css('.truncate')).nativeElement as HTMLElement;
            expect(nameCell.textContent).toBe('<script>alert(1)</script>.pdf');
            expect(nameCell.children).toHaveLength(0);
        });

        it('should revoke object URLs on file removal', async () => {
            const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL');
            const uploadComponent = fixture.debugElement.query(By.directive(FileUploadComponent)).componentInstance as FileUploadComponent;

            uploadComponent.addFiles([createMockFile('test.png', 100, 'image/png')]);
            fixture.detectChanges();

            const fileId = component.files[0].id;
            uploadComponent.removeFile(fileId);
            fixture.detectChanges();

            expect(revokeObjectURLSpy).toHaveBeenCalled();
            revokeObjectURLSpy.mockRestore();
        });
    });
});

describe('FileUploadComponent — i18n integration', () => {
    async function setup(locale?: string, providerLocale?: string): Promise<ComponentFixture<FileUploadComponent>> {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [FileUploadComponent],
            providers: providerLocale ? [provideUiLocale(providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(FileUploadComponent);
        if (locale) fixture.componentRef.setInput('locale', locale);
        fixture.detectChanges();
        return fixture;
    }

    it('defaults all hardcoded strings to English', async () => {
        const fixture = await setup();
        const html = fixture.nativeElement.innerHTML;
        expect(html).toContain('Drag &amp; drop files here');
        expect(html).toContain('or click to browse');
        const upload = fixture.nativeElement.querySelector('input[type="file"]');
        expect(upload.getAttribute('aria-label')).toBe('Upload files');
        const root = fixture.nativeElement.querySelector('[data-slot="file-upload"]');
        expect(root.hasAttribute('dir')).toBe(false);
    });

    it('localises hint text and aria-label when locale="he" and applies dir="rtl"', async () => {
        const fixture = await setup('he');
        const html = fixture.nativeElement.innerHTML;
        expect(html).toContain('גרור ושחרר קבצים כאן');
        expect(html).toContain('או לחץ לעיון');
        const upload = fixture.nativeElement.querySelector('input[type="file"]');
        expect(upload.getAttribute('aria-label')).toBe('העלה קבצים');
        const root = fixture.nativeElement.querySelector('[data-slot="file-upload"]');
        expect(root.getAttribute('dir')).toBe('rtl');
    });

    it('interpolates the max-size label with the formatted byte total', async () => {
        const fixture = await setup();
        fixture.componentRef.setInput('maxSize', 10 * 1024 * 1024);
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).toContain('Max size: 10 MB');

        fixture.componentRef.setInput('locale', 'de');
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).toContain('Maximale Größe: 10 MB');
    });

    it('emits localised error message when a file exceeds maxSize', async () => {
        const fixture = await setup('fr');
        fixture.componentRef.setInput('maxSize', 100);
        fixture.detectChanges();
        const errors: string[] = [];
        fixture.componentInstance.fileError.subscribe(({ error }) => errors.push(error));
        const oversized = new File(['x'.repeat(500)], 'big.txt', { type: 'text/plain' });
        fixture.componentInstance.addFiles([oversized]);
        expect(errors[0]).toBe('Le fichier dépasse la taille maximale de 100 B');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup(undefined, 'es');
        const html = fixture.nativeElement.innerHTML;
        expect(html).toContain('Arrastra y suelta los archivos aquí');
    });
});
