import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  signal,
  output,
  ElementRef,
  viewChild,
  inject,
  DestroyRef,
} from '@angular/core';
import { cn, isRtl } from '../../lib/utils';
import { createLocaleBindings, interpolate, type LocaleInput } from '../../lib/i18n';
import { FILE_UPLOAD_LOCALE_EN, FILE_UPLOAD_LOCALES, type FileUploadLocale } from './file-upload.locales';
import { ButtonComponent } from '../button';
import { ProgressComponent } from '../progress';
import { onPointerDrag, isDragHeld } from '../../lib/touch';
import type { CropRect, CropResult } from './file-upload.types';
import {
  clampCropRect,
  collectDroppedFiles,
  cropKeyStep,
  cropImageFile,
  cropResultProbe,
  fitAspect,
  initialCropRect,
  isCroppableImage,
  isImageFile,
} from './file-upload.utils';

/** Where a mouse press or the finger that just landed is, or `null` for a touch that carries none. */
function pointerPosition(event: MouseEvent | TouchEvent): { x: number; y: number } | null {
  if ('touches' in event) {
    const touch = event.changedTouches?.[0] ?? event.touches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  }
  return { x: event.clientX, y: event.clientY };
}

export interface FileUploadItem {
  file: File;
  id: string;
  progress: number;
  status: 'pending' | 'uploading' | 'complete' | 'error';
  error?: string;
  preview?: string;
}

@Component({
  selector: 'ui-file-upload',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, ProgressComponent],
  templateUrl: './file-upload.component.html',
  host: { class: 'block' },
})
export class FileUploadComponent {
  /**
   * Comma-separated filter in native `accept` syntax — extensions (`.pdf`), wildcard
   * MIME (`image/*`) and exact MIME (`application/pdf`) are all honoured in any case, and it is
   * re-checked in JS on drop (where the browser cannot enforce it). Empty (default)
   * accepts everything. A rejected file is dropped silently from the list and reported
   * on {@link fileError} only.
   */
  readonly accept = input('');
  /**
   * Sets the native input's `multiple` flag — it only limits what one picker
   * *selection* can contain. Drag-and-drop is not gated by it, and repeated picks
   * append, so use {@link maxFiles} to actually cap the list at one.
   */
  readonly multiple = input(true);
  /**
   * Cap on total queued files (`null` = unlimited). Images waiting in the crop step
   * count against it too. Extra files in a batch are discarded once the cap is
   * reached, each reported on {@link fileError}, and the dropzone disables itself
   * while the list is full.
   */
  readonly maxFiles = input<number | null>(null);
  /**
   * Per-file size ceiling **in bytes** (`null` = unlimited). Oversized files are
   * rejected with a localised message on {@link fileError}; the limit is also
   * surfaced in the dropzone caption.
   */
  readonly maxSize = input<number | null>(null);
  /** Blocks picking, dropping and the dimmed dropzone. Already-queued files stay listed and removable. */
  readonly disabled = input(false);
  /** Extra classes merged onto the `w-full` wrapper (not the dropzone itself). */
  readonly class = input('');

  /**
   * Accepts dropped **folders** and enumerates them recursively, and switches
   * the picker to folder-selection mode (`webkitdirectory`). `false` (the
   * default) reads only `dataTransfer.files`, exactly as before, so a dropped
   * folder contributes nothing.
   *
   * Enumerated files are still validated one by one against {@link accept},
   * {@link maxSize} and {@link maxFiles} — dropping a folder is a shortcut for
   * selecting its files, not a way around the limits. Each file keeps its
   * `webkitRelativePath`, so the folder structure is recoverable.
   */
  readonly allowDirectories = input(false);

  /**
   * Interposes an inline crop step before an image enters the queue: the file
   * is held, the crop panel opens, and only {@link applyCrop} (or
   * {@link skipCrop}) releases it. `false` (the default) queues every file
   * straight away.
   *
   * Non-image files, SVG (a vector a canvas would flatten to pixels, and the
   * browser's bitmap decoder rejects) and an image whose cropped result could
   * never meet {@link accept} (a GIF, BMP or AVIF comes back as PNG) bypass the
   * step entirely rather than erroring, so a mixed drop still works — and a
   * batch is cropped one image at a time, in order.
   */
  readonly cropImages = input(false);
  /** Locks the crop box to this width/height ratio (`1` for an avatar). `null` (default) lets it be any shape. */
  readonly cropAspect = input<number | null>(null);

  /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID` when not set. */
  readonly locale = input<LocaleInput<FileUploadLocale>>();
  private readonly i18n = createLocaleBindings(this.locale, FILE_UPLOAD_LOCALES);
  protected readonly t = this.i18n.t;
  protected readonly dir = this.i18n.dir;

  /**
   * The whole queue after any add, remove or clear — emitted once per batch, not per
   * file, and also when a batch added nothing. Progress and status changes made via
   * {@link updateFileProgress} / {@link setFileError} do **not** re-emit it.
   */
  readonly filesChange = output<FileUploadItem[]>();
  /**
   * Emitted per accepted file, carrying the wrapper whose `id` you need to report
   * progress back. Nothing is transferred anywhere — the component only queues files;
   * perform the actual upload here and feed results back through
   * {@link updateFileProgress} / {@link setFileError}.
   */
  readonly fileAdded = output<FileUploadItem>();
  /** Emitted with the removed item after its object-URL preview has already been revoked. */
  readonly fileRemoved = output<FileUploadItem>();
  /**
   * The only signal that a file was refused — rejected files never enter the queue and
   * nothing is rendered for them, so surface this yourself. `error` is a localised
   * message for a MIME/extension mismatch ({@link accept}), an oversized file
   * ({@link maxSize}) or a file past the {@link maxFiles} cap.
   */
  readonly fileError = output<{ file: File; error: string }>();
  /** Emitted once per image the user actually cropped, carrying both the original and the result. Never fires for a skipped image or a non-image. */
  readonly cropped = output<CropResult>();

  readonly files = signal<FileUploadItem[]>([]);
  readonly isDragging = signal(false);

  /** Images accepted but held back for cropping, in arrival order. */
  private readonly cropQueue = signal<File[]>([]);

  private readonly _cropFile = signal<File | null>(null);
  /** The image the crop panel is currently showing, or `null` when the panel is closed. */
  readonly cropFile = this._cropFile.asReadonly();

  private readonly _cropPreview = signal<string | null>(null);
  /** Object URL of {@link cropFile}, revoked when the panel closes. */
  readonly cropPreview = this._cropPreview.asReadonly();

  private readonly _cropNatural = signal<{ width: number; height: number }>({ width: 0, height: 0 });
  /** Intrinsic pixel size of {@link cropFile}, measured once the image loads. */
  readonly cropNatural = this._cropNatural.asReadonly();

  private readonly _cropRect = signal<CropRect>({ x: 0, y: 0, width: 0, height: 0 });
  /** The selected region, in the SOURCE image's pixels. */
  readonly cropRect = this._cropRect.asReadonly();

  private readonly _cropPending = signal(false);
  /** `true` from the panel opening until its image has loaded or failed; {@link applyCrop} does nothing meanwhile. */
  readonly cropPending = this._cropPending.asReadonly();

  private readonly _isCropping = signal(false);
  private readonly _cropError = signal<string | null>(null);
  /**
   * Why the last {@link applyCrop} kept the panel open: the cropped result broke
   * {@link maxSize}, with the same message a picked file gets. It clears when the
   * panel closes and is replaced by the next rejection, so it can outlive an
   * adjustment of the box.
   */
  readonly cropError = this._cropError.asReadonly();

  /** `true` while {@link applyCrop} is re-encoding — the Apply button's busy state. */
  readonly isCropping = this._isCropping.asReadonly();

  /** How many images are still waiting their turn behind the current one. */
  readonly cropRemaining = computed(() => this.cropQueue().length);

  /** `true` while the inline crop panel is open. */
  readonly isCropOpen = computed(() => this._cropFile() !== null);

  private cropDragCleanup: (() => void) | null = null;

  readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  constructor() {
    // Releases the crop preview and drag listeners, and leaves a crop still encoding with nowhere to land.
    inject(DestroyRef).onDestroy(() => this.cancelCrop());
  }

  /**
   * Slots already spoken for against {@link maxFiles}: the queued files plus every
   * image still waiting to be cropped, since each of those becomes a file.
   */
  private readonly claimedSlots = computed(
    () => this.files().length + this.cropQueue().length + (this._cropFile() === null ? 0 : 1),
  );

  readonly isDisabled = computed(() => {
    if (this.disabled()) return true;
    const max = this.maxFiles();
    return max !== null && this.claimedSlots() >= max;
  });

  readonly classes = computed(() => cn('w-full', this.class()));

  /** Localised max-size label, e.g. `"Max size: 10 MB"`. Empty when `maxSize` is null. */
  readonly maxSizeLabel = computed(() => {
    const max = this.maxSize();
    if (max === null) return '';
    return interpolate(this.t().maxSize, { size: this.formatSize(max) });
  });

  readonly dropzoneClasses = computed(() =>
    cn(
      'relative flex min-h-[100px] sm:min-h-[150px] items-center justify-center rounded-lg border-2 border-dashed p-4 sm:p-6 transition-colors',
      // The control is the visually hidden input inside, so its keyboard focus has to show here.
      'has-[>input:focus-visible]:ring-2 has-[>input:focus-visible]:ring-ring has-[>input:focus-visible]:ring-offset-2 ring-offset-background',
      // Once files are listed the zone is a drop target only: a click on a row is not a request for the picker.
      this.files().length === 0 && 'cursor-pointer hover:border-primary/50 hover:bg-accent/50',
      this.isDragging() && 'border-primary bg-accent',
      this.isDisabled() && 'cursor-not-allowed opacity-50'
    )
  );

  /**
   * Marks the dropzone as an active drop target and cancels the event so the browser
   * does not navigate to the dragged file. The highlight is suppressed while disabled,
   * but the default is still prevented.
   */
  onDragOver(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.isDisabled()) {
      this.isDragging.set(true);
    }
  }

  /**
   * Clears the drag highlight. Bound on the dropzone itself, so dragging across a
   * queued-file row inside it can flicker the highlight off and on.
   */
  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(false);
  }

  /**
   * Takes the dropped `DataTransfer` files through {@link addFiles}, where
   * {@link accept} and {@link maxSize} are enforced in JS — the browser applies neither
   * to a drop.
   *
   * With {@link allowDirectories} set, dropped **folders** are walked
   * recursively first; otherwise only `dataTransfer.files` is read and a
   * dropped folder contributes nothing, exactly as before. The walk is async,
   * so the entry list is snapshotted synchronously inside this handler — see
   * `collectDroppedFiles`.
   */
  onDrop(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(false);

    if (this.isDisabled()) return;

    if (!this.allowDirectories()) {
      const files = event.dataTransfer?.files;
      if (files) this.addFiles(Array.from(files));
      return;
    }

    void collectDroppedFiles(event.dataTransfer, true).then(files => {
      if (files.length > 0) this.addFiles(files);
    });
  }

  /** `(click)` handler for the dropzone: opens the picker while it is empty. With files listed, the "Add more" button is the way in. */
  onDropzoneClick(): void {
    if (this.files().length === 0) this.openFilePicker();
  }

  /**
   * Opens the OS file dialog by clicking the hidden `<input type="file">`. Safe to call
   * from your own trigger, but browsers only honour it inside a user-gesture handler.
   * No-op while disabled or at the {@link maxFiles} cap.
   */
  openFilePicker(): void {
    if (!this.isDisabled()) {
      this.fileInput()?.nativeElement.click();
    }
  }

  /**
   * `(change)` handler for the hidden input. Queues the picked files and then resets
   * the input's value, so re-picking the exact same file still fires a change and
   * re-adds it — the component does not de-duplicate by name or content.
   */
  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files) {
      this.addFiles(Array.from(input.files));
      input.value = '';
    }
  }

  /**
   * Validation + queueing entry point, also callable directly to seed files
   * programmatically. Each file is checked against {@link accept} then {@link maxSize}
   * (first failure wins, emitting one {@link fileError}); survivors are appended with
   * `status: 'pending'`, a fresh `crypto.randomUUID()` id and — for `image/*` — an
   * object-URL `preview` that this component revokes on remove/clear. Previews of
   * queued files outlive the component, so items you keep stay usable after it is
   * destroyed; call {@link clearFiles} first to release them when you discard the
   * queue. Once {@link maxFiles} is reached every remaining file is refused with its own
   * {@link fileError}, and {@link filesChange} is emitted once at the end.
   */
  addFiles(newFiles: File[]): void {
    const maxFiles = this.maxFiles();

    let available = maxFiles === null ? newFiles.length : maxFiles - this.claimedSlots();

    for (const file of newFiles) {
      if (available <= 0) {
        this.fileError.emit({ file, error: this.tooManyFilesMessage(maxFiles) });
        continue;
      }

      const rejection = this.limitError(file);
      if (rejection) {
        this.fileError.emit({ file, error: rejection });
        continue;
      }

      if (this.cropImages() && this.canCrop(file)) {
        this.cropQueue.update((q) => [...q, file]);
        available--;
        continue;
      }

      this.enqueue(file);
      available--;
    }

    this.filesChange.emit(this.files());
    this.openNextCrop();
  }

  /** The message for the first of {@link accept} then {@link maxSize} that `file` breaks, or `null` when it meets both. */
  private limitError(file: File): string | null {
    const accept = this.accept();
    if (accept && !this.isAccepted(file, accept)) return this.t().fileTypeNotAccepted;

    const maxSize = this.maxSize();
    if (maxSize !== null && file.size > maxSize) {
      return interpolate(this.t().fileTooLarge, { size: this.formatSize(maxSize) });
    }
    return null;
  }

  /** Whether the crop step can give `file` a result worth offering: one the browser can decode and {@link accept} would take. */
  private canCrop(file: File): boolean {
    const accept = this.accept();
    return isCroppableImage(file) && (!accept || this.isAccepted(cropResultProbe(file), accept));
  }

  /** Wraps an accepted file and appends it to the queue. The single place a `FileUploadItem` is minted. */
  private enqueue(file: File): FileUploadItem {
    const item: FileUploadItem = {
      file,
      id: crypto.randomUUID(),
      progress: 0,
      status: 'pending',
      preview: isImageFile(file) ? URL.createObjectURL(file) : undefined,
    };

    this.files.update((f) => [...f, item]);
    this.fileAdded.emit(item);
    return item;
  }

  /** Opens the panel on the next queued image, or closes it when the queue is empty. */
  private openNextCrop(): void {
    if (this._cropFile() !== null) return;

    const [next, ...rest] = this.cropQueue();
    if (!next) return;

    this.cropQueue.set(rest);
    this._cropFile.set(next);
    this._cropPreview.set(URL.createObjectURL(next));
    this._cropNatural.set({ width: 0, height: 0 });
    this._cropRect.set({ x: 0, y: 0, width: 0, height: 0 });
    this._cropPending.set(true);
  }

  /**
   * `(load)` handler for the crop panel's `<img>`: records the intrinsic size
   * and seeds a centred selection honouring {@link cropAspect}. The rect cannot
   * be computed before this — the natural size is unknown until the image
   * decodes.
   */
  onCropImageLoad(event: Event): void {
    const img = event.target as HTMLImageElement;
    const natural = { width: img.naturalWidth, height: img.naturalHeight };
    this._cropNatural.set(natural);
    this._cropRect.set(initialCropRect(natural, this.cropAspect()));
    this._cropPending.set(false);
  }

  /** `(error)` handler for the same `<img>`: lets {@link applyCrop} report an image the browser cannot show. */
  onCropImageError(): void {
    this._cropPending.set(false);
  }

  /** Replaces the selection, clamped inside the image. Use it to drive the crop from your own UI. */
  setCropRect(rect: CropRect): void {
    this._cropRect.set(clampCropRect(rect, this._cropNatural()));
  }

  /**
   * Cuts the current selection out of the held image, queues the RESULT in
   * place of the original, emits {@link cropped}, and moves on to the next
   * image. A re-encode failure falls back to queueing the original untouched
   * and reports it on {@link fileError} — a crop that cannot run must not lose
   * the user's file.
   *
   * The limits hold for what is queued, not only for what was picked: a JPEG or
   * WebP is re-encoded at lower quality until it fits {@link maxSize}, and a
   * result that still breaks it keeps the panel open with {@link cropError}. The
   * user picks a smaller region or skips on purpose; the uncropped original is
   * never queued in place of a crop that was meant to remove part of it.
   *
   * Does nothing while the image is still loading; one the browser cannot show
   * takes the same fallback as a failed re-encode. A result arriving after
   * {@link skipCrop}, {@link cancelCrop} or the component's destruction is
   * discarded.
   */
  async applyCrop(): Promise<void> {
    const original = this._cropFile();
    // Before the image is measured the selection is empty, and would encode as a blank 1x1.
    if (!original || this._isCropping() || this._cropPending()) return;

    this._isCropping.set(true);
    const panel = this._cropPreview();
    const rect = clampCropRect(this._cropRect(), this._cropNatural());
    // `null` stands for an image that could not be shown or re-encoded, reported below.
    const file = this.cropBoxStyle() ? await cropImageFile(original, rect, this.maxSize()).catch(() => null) : null;
    this._isCropping.set(false);
    // The object URL is new for every panel, so a different one means this image was dealt with meanwhile.
    if (this._cropPreview() !== panel) return;

    // A PNG can still outgrow `maxSize` after the re-encode; `accept` was settled before the panel opened.
    const rejection = file ? this.limitError(file) : null;
    if (rejection) {
      this._cropError.set(rejection);
      return;
    }

    this.closeCropPanel();
    this.enqueue(file ?? original);
    if (file) {
      this.cropped.emit({ original, file, rect });
    } else {
      this.fileError.emit({ file: original, error: this.t().cropFailed ?? FILE_UPLOAD_LOCALE_EN.cropFailed });
    }
    this.filesChange.emit(this.files());
    this.openNextCrop();
  }

  /** Queues the held image uncropped and moves on. Emits no {@link cropped}. */
  skipCrop(): void {
    const original = this._cropFile();
    if (!original) return;

    this.closeCropPanel();
    this.enqueue(original);
    this.filesChange.emit(this.files());
    this.openNextCrop();
  }

  /** Discards the held image and every image still queued behind it. Nothing is added. */
  cancelCrop(): void {
    this.cropQueue.set([]);
    this.closeCropPanel();
  }

  private closeCropPanel(): void {
    this.cropDragCleanup?.();
    this.cropDragCleanup = null;
    const preview = this._cropPreview();
    if (preview) URL.revokeObjectURL(preview);
    this._cropPreview.set(null);
    this._cropFile.set(null);
    this._cropPending.set(false);
    this._cropError.set(null);
  }

  /**
   * Starts a pointer drag that moves the crop box. Bound for mouse AND touch —
   * the panel is fully usable on a touch-only device.
   *
   * `frame` is the displayed image's box, which is what converts pointer travel
   * in CSS pixels into source pixels.
   */
  startCropMove(event: MouseEvent | TouchEvent, frame: HTMLElement): void {
    this.beginCropDrag(event, frame, (dx, dy, origin, scale) =>
      this.setCropRect({ ...origin, x: origin.x + dx * scale, y: origin.y + dy * scale })
    );
  }

  /**
   * Touch/mouse drag on the bottom-end handle, resizing the box and honouring
   * {@link cropAspect}. Right-to-left, that handle is on the left: dragging it
   * outwards grows the box leftwards, sliding it only once it reaches the
   * image's edge, as the left-to-right drag does at the other side.
   */
  startCropResize(event: MouseEvent | TouchEvent, frame: HTMLElement): void {
    this.beginCropDrag(event, frame, (dx, dy, origin, scale) => {
      const rtl = isRtl(frame);
      const width = origin.width + (rtl ? -dx : dx) * scale;
      const height = origin.height + dy * scale;
      const natural = this._cropNatural();
      const sized = clampCropRect(fitAspect({ ...origin, width, height }, this.cropAspect(), natural), natural);
      this.setCropRect(rtl ? { ...sized, x: origin.x + origin.width - sized.width } : sized);
    });
  }

  private beginCropDrag(
    event: MouseEvent | TouchEvent,
    frame: HTMLElement,
    update: (dx: number, dy: number, origin: CropRect, scale: number) => void,
  ): void {
    const start = pointerPosition(event);
    if (!start || ('button' in event && event.button !== 0)) return;
    event.preventDefault();
    event.stopPropagation();
    if (isDragHeld(this.cropDragCleanup, event)) return;

    const origin = this._cropRect();
    const box = frame.getBoundingClientRect();
    const scale = box.width > 0 ? this._cropNatural().width / box.width : 1;

    this.cropDragCleanup?.();
    this.cropDragCleanup = onPointerDrag(
      (clientX, clientY) => update(clientX - start.x, clientY - start.y, origin, scale),
      () => { this.cropDragCleanup = null; },
      event,
    );
  }

  /**
   * Keyboard driver for the crop box, so the step is not pointer-only: arrows
   * move it, `+`/`-` resize it, and Shift multiplies the step by ten. Every
   * handled key is `preventDefault`ed so the arrows do not scroll the page.
   */
  onCropKeydown(event: KeyboardEvent): void {
    const step = event.shiftKey ? 10 : 1;
    const rect = this._cropRect();
    const next = cropKeyStep(event.key, rect, step, this.cropAspect());
    if (!next) return;

    event.preventDefault();
    // Only a resize is refitted: a move keeps whatever shape the box was given.
    this.setCropRect(next.width === rect.width ? next : fitAspect(next, this.cropAspect(), this._cropNatural()));
  }

  /** The crop box in percentages of the displayed image, for absolute positioning. */
  readonly cropBoxStyle = computed(() => {
    const natural = this._cropNatural();
    if (natural.width <= 0 || natural.height <= 0) return null;
    const rect = this._cropRect();
    return {
      left: `${(rect.x / natural.width) * 100}%`,
      top: `${(rect.y / natural.height) * 100}%`,
      width: `${(rect.width / natural.width) * 100}%`,
      height: `${(rect.height / natural.height) * 100}%`,
    };
  });

  private tooManyFilesMessage(maxFiles: number | null): string {
    const template = this.t().tooManyFiles ?? FILE_UPLOAD_LOCALE_EN.tooManyFiles;
    return interpolate(template, { count: maxFiles ?? 0 });
  }

  /**
   * Drops one queued file by `id`, revoking its preview URL and emitting
   * {@link fileRemoved} then {@link filesChange}. Pass the DOM `event` when calling from
   * a control inside the dropzone so the click does not bubble up and reopen the file
   * picker. Unknown ids are ignored. Removal only forgets the file — an upload already
   * in flight is yours to abort.
   */
  removeFile(id: string, event?: Event): void {
    event?.stopPropagation();
    const file = this.files().find((f) => f.id === id);
    if (file) {
      if (file.preview) {
        URL.revokeObjectURL(file.preview);
      }
      this.files.update((f) => f.filter((item) => item.id !== id));
      this.fileRemoved.emit(file);
      this.filesChange.emit(this.files());
    }
  }

  /**
   * Reports upload progress for one queued file from your transfer code: `0…99` shows
   * the progress bar and sets `status: 'uploading'`, `>= 100` flips it to `'complete'`
   * and hides the bar. Does not re-emit {@link filesChange}, and will resurrect a file
   * previously marked via {@link setFileError}.
   */
  updateFileProgress(id: string, progress: number): void {
    const newStatus: FileUploadItem['status'] = progress >= 100 ? 'complete' : 'uploading';
    this.files.update((files) =>
      files.map((f) =>
        f.id === id ? { ...f, progress, status: newStatus } : f
      )
    );
  }

  /**
   * Marks a queued file as failed and renders `error` under its name — for *your*
   * upload failures. Pass an already-localised string; unlike the validation path it
   * does not emit {@link fileError}, and the file stays in the queue until removed.
   */
  setFileError(id: string, error: string): void {
    this.files.update((files) =>
      files.map((f) => (f.id === id ? { ...f, status: 'error', error } : f))
    );
  }

  /**
   * Empties the queue, revoking every preview URL and emitting a single
   * {@link filesChange} with `[]`. No per-file {@link fileRemoved} is emitted.
   */
  clearFiles(): void {
    this.files().forEach((f) => {
      if (f.preview) URL.revokeObjectURL(f.preview);
    });
    this.files.set([]);
    this.filesChange.emit([]);
  }

  private isAccepted(file: File, accept: string): boolean {
    // An empty entry would match every file the browser gives no MIME type.
    const acceptedTypes = accept.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
    const name = file.name.toLowerCase();
    const mime = file.type.toLowerCase();
    return acceptedTypes.length === 0 || acceptedTypes.some((type) => {
      if (type === '*/*') return true;
      if (type.startsWith('.')) {
        return name.endsWith(type);
      }
      if (type.endsWith('/*')) {
        return mime.startsWith(type.slice(0, -1));
      }
      return mime === type;
    });
  }

  /**
   * Human-readable byte count using binary (1024) steps up to `TB`, one decimal place
   * with trailing zeros trimmed (`1.5 MB`, `10 KB`). `null` → `''`, `0` → `'0 B'`.
   * Units are not localised.
   */
  formatSize(bytes: number | null): string {
    if (bytes === null) return '';
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
    return `${Number.parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  }
}
