import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    signal,
    forwardRef,
    ElementRef,
    viewChild,
    model,
    output,
    linkedSignal,
    effect,
    untracked,
    inject,
    OnDestroy,
    PLATFORM_ID,
} from '@angular/core';
import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import { ControlValueAccessor, NG_VALUE_ACCESSOR, FormsModule } from '@angular/forms';
import { cn } from '../../lib/utils';
import { createLocaleBindings, interpolate, localeForChild, type LocaleInput } from '../../lib/i18n';
import { COLOR_PICKER_LOCALES, type ColorPickerLocale } from './color-picker.locales';
import { onPointerDrag, pointOf, isDragHeld } from '../../lib/touch';
import {
    parseColor,
    formatHex,
    formatRgb,
    formatHsl,
    formatOklch,
    rgbToHsl,
    rgbToHsv,
    hsvToRgb,
    hslToRgb,
    rgbToOklch,
    contrastRatio,
    harmonyComplementary,
    harmonyAnalogous,
    harmonyTriadic,
    harmonyTetradic,
    type HSL,
    type RGBA,
} from '../../lib/color';
import {
    extractDominantColors,
    type ExtractAlgorithm,
} from '../../lib/color-extract';
import { PopoverComponent, PopoverTriggerComponent, PopoverContentComponent } from '../popover';
import { InputComponent } from '../input';
import { TabsComponent, TabsListComponent, TabsTriggerComponent, TabsContentComponent } from '../tabs';
import { IconComponent } from '../icon';
import { EyedropperComponent, EYEDROPPER_LOCALES } from '../eyedropper';
import { TooltipDirective } from '../tooltip';
import {
    keyboardStep,
    paletteToHex,
    readRecents,
    unshiftUniqueColor,
    wcagBadge,
    writeRecents,
    type WcagBadge,
} from './color-picker.utils';

export type ColorFormat = 'hex' | 'rgb' | 'hsl' | 'oklch';

interface HarmonyGroup {
    readonly label: string;
    readonly hint: string;
    readonly swatches: readonly string[];
}

const DEFAULT_RGBA: RGBA = { r: 0, g: 0, b: 0, a: 1 };

type Channel = 'r' | 'g' | 'b' | 'h' | 's' | 'l';
type DraftField = 'hex' | Channel;

const CHANNEL_MAX: Record<Channel, number> = { r: 255, g: 255, b: 255, h: 360, s: 100, l: 100 };

/** What the user has typed into the panel field they are editing. */
interface FieldDraft {
    readonly field: DraftField;
    readonly text: string;
    /** HSL before the first keystroke: composing from it keeps the channels not being edited from drifting through RGB rounding. */
    readonly base: HSL;
}

@Component({
    selector: 'ui-color-picker',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        FormsModule,
        PopoverComponent,
        PopoverTriggerComponent,
        PopoverContentComponent,
        InputComponent,
        TabsComponent,
        TabsListComponent,
        TabsTriggerComponent,
        TabsContentComponent,
        IconComponent,
        EyedropperComponent,
        TooltipDirective,
        NgTemplateOutlet,
    ],
    providers: [
        {
            provide: NG_VALUE_ACCESSOR,
            useExisting: forwardRef(() => ColorPickerComponent),
            multi: true,
        },
    ],
    templateUrl: './color-picker.component.html',
    styleUrl: './color-picker.component.css',
    host: { class: 'inline-block' },
})
export class ColorPickerComponent implements ControlValueAccessor, OnDestroy {
    /** Swatches shown in the preset row. Any CSS colour `parseColor` understands; unparseable entries are ignored on click. Picking one also pushes it into the recents. */
    readonly presets = input<string[]>([]);
    /** Render just the picker panel, without the built-in trigger + popover (for embedding inside another popover). */
    readonly inline = input(false);
    /** Disables every control. OR-ed with the form's own disabled state ({@link setDisabledState}), so a reactive form can disable the picker without this input. */
    readonly disabled = input(false);
    /** Extra classes merged onto the trigger button (not the popover panel). Ignored in {@link inline} mode, which renders no trigger. */
    readonly class = input('');
    /**
     * Shows the alpha slider and widens the emitted hex to 8 characters when
     * `a < 1`. A fully transparent colour keeps its alpha even with this off, so
     * a `transparent` preset never silently becomes opaque black.
     */
    readonly alpha = input(false);
    /**
     * Controlled recents. Leave `null` (default) and the picker keeps its own
     * list; pass an array and it becomes the single source of truth — the picker
     * stops mutating it and only emits {@link recentColorsChange}, so you must
     * store that back or the list never grows.
     */
    readonly recentColors = input<string[] | null>(null);
    /**
     * Show the recently-used row. Turn off where recents have nowhere to live —
     * a picker rebuilt on every open, with no `storageKey` — since the row would
     * then only ever echo the colour just picked while taking up space.
     */
    readonly showRecent = input(true);
    /** How many recents to keep. Applies to both the internal list and the array emitted through {@link recentColorsChange}, and caps what is read back from {@link storageKey}. */
    readonly maxRecent = input(8);
    /**
     * `localStorage` key under which recents survive a reload. Browser-only —
     * a no-op under SSR. Two pickers sharing a key share a list on load but do
     * not stay in sync afterwards, since each only writes its own.
     */
    readonly storageKey = input<string | null>(null);
    /** Offers the screen eyedropper. The native `EyedropperAPI` is Chromium-only; elsewhere the button falls back to sampling {@link fallbackTarget}, and is useless if that is null too. */
    readonly enableEyedropper = input(true);
    /** Element the eyedropper samples when the browser has no native `EyeDropper`. Must be same-origin, or reading its pixels taints the canvas and the pick fails. */
    readonly fallbackTarget = input<HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | null>(null);

    /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID` when not set. */
    readonly locale = input<LocaleInput<ColorPickerLocale>>();
    private readonly i18n = createLocaleBindings(this.locale, COLOR_PICKER_LOCALES);
    protected readonly t = this.i18n.t;
    protected readonly eyedropperLocale = localeForChild(this.t, EYEDROPPER_LOCALES);
    protected readonly dir = this.i18n.dir;

    /** Fills a swatch label template from the active locale with the swatch's colour. */
    protected colorLabel(template: string, color: string): string {
        return interpolate(template, { color });
    }
    /** `aria-valuetext` of the saturation/value area, from the active locale. */
    protected readonly areaValueText = computed(() =>
        interpolate(this.t().areaValueText, { saturation: this.saturation(), value: this.hsvValue() }),
    );
    /** Adds the "pick from image" control. The chosen file is decoded locally — nothing is uploaded — and its dominant colours land in the extracted-palette row, with the first one selected immediately. */
    readonly enableImagePick = input(false);
    /** Quantisation strategy used by {@link enableImagePick}. `'median-cut'` gives evenly spread colours; the alternatives trade fidelity for speed on large images. */
    readonly imageExtractAlgorithm = input<ExtractAlgorithm>('median-cut');
    /** How many colours to pull out of a picked image. Higher counts cost more CPU and start returning near-duplicates. */
    readonly imageExtractCount = input(6);
    /** Adds the harmony panel (readable / opposite / neighbours / trio / quartet) derived from the current colour. Off by default because it makes the popover noticeably taller. */
    readonly showHarmonies = input(false);
    /** Adds the WCAG contrast panel comparing the current colour against {@link contrastBackground}. */
    readonly showContrast = input(false);
    /** The colour the contrast panel compares against, i.e. slot B. Changing it while slot B is the active slot is overwritten by the next colour pick — see {@link setCompareSlot}. */
    readonly contrastBackground = input<string>('#ffffff');
    /** Which format tabs the panel offers. Order is respected; the first entry is the tab shown initially. Only affects the editors — the emitted value is always hex. */
    readonly formats = input<readonly ColorFormat[]>(['hex', 'rgb', 'hsl']);

    /**
     * The current colour as hex, emitted on every **user-driven** change of the
     * canonical colour. Programmatic writes stay silent: neither the initial
     * colour nor a value pushed in through {@link writeValue} is echoed back, so
     * binding this output into the same state the picker is written from does
     * not loop and does not mark a form control dirty.
     */
    readonly colorChange = output<string>();

    /**
     * The colour as hex, as a two-way `model()` — the control's actual value,
     * and what makes this component a valid Signal Forms `FormValueControl`.
     *
     * It tracks the canonical colour on every change, programmatic ones
     * included, so `[(value)]` and a bound `FieldTree` cannot drift from what
     * the picker is showing. That is deliberately *not* how {@link colorChange}
     * behaves: that output stays silent for the initial colour and for
     * {@link writeValue}, as it always has, so binding it back into the same
     * state does not loop and does not dirty a form control.
     */
    readonly value = model<string>('');
    /** The next recents list, emitted only while {@link recentColors} is controlled (non-null). Uncontrolled pickers keep recents internally and stay silent here. */
    readonly recentColorsChange = output<string[]>();

    readonly open = signal(false);

    /** Canonical color state — preserved exactly across external set/get. */
    private readonly rgba = signal<RGBA>(DEFAULT_RGBA);

    /**
     * HSV view-state. Settable for the SV-area UI; written by the
     * component itself whenever the canonical color changes. The
     * `hue` signal preserves hue across grayscale states where HSV's
     * hue is undefined.
     */
    readonly hue = signal(0);
    readonly saturation = signal(0);
    /**
     * HSV brightness channel, 0–100, driving the vertical axis of the SV area.
     * Named `hsvValue` and not `value` because the Signal Forms contract
     * reserves `value` for the control's actual value — which for a colour
     * picker is the colour, not one channel of its HSV projection.
     */
    readonly hsvValue = signal(0);
    readonly alphaValue = signal(1);

    private readonly internalRecents = signal<string[]>([]);
    readonly extractedPalette = signal<string[]>([]);
    readonly copiedFormat = signal<ColorFormat | null>(null);
    readonly copiedHarmony = signal<string | null>(null);
    private copiedHarmonyTimer: ReturnType<typeof setTimeout> | null = null;

    readonly hasTrigger = signal(false);

    readonly colorArea = viewChild<ElementRef<HTMLDivElement>>('colorArea');
    private readonly imageFile = viewChild<ElementRef<HTMLInputElement>>('imageFile');

    private readonly platformId = inject(PLATFORM_ID);
    private readonly isBrowser = isPlatformBrowser(this.platformId);

    private onChange: (value: string) => void = () => { };
    private onTouched: () => void = () => { };
    private readonly formDisabled = signal(false);
    private isDragging = false;
    private dragCleanup: (() => void) | null = null;
    private copyTimer: ReturnType<typeof setTimeout> | null = null;
    private suppressedColor: string | null = null;
    private hasEmittedInitialColor = false;
    /**
     * The colour the field's value holds as far as the picker knows: written or bound by the parent, or reported to it.
     * `null` while it holds none (nothing bound yet, or cleared), though a colour is still shown: choosing that colour
     * then is a change of the value.
     */
    private heldColor: string | null = null;
    /** The colour the picker last wrote into `value` itself, until the value effect sees it come back: not a parent's write. */
    private echoedColor: string | null = null;
    private valueEffectRan = false;

    readonly isDisabled = computed(() => this.disabled() || this.formDisabled());

    /** Current color as RGBA. */
    readonly currentRgba = this.rgba.asReadonly();
    /** Current color as hex (6-char by default; 8-char when alpha mode is on AND a < 1). */
    /**
     * A fully transparent colour keeps its alpha channel even when the alpha
     * control is hidden: "transparent" means no colour at all, not an opacity
     * level. Without this, a `transparent` preset collapses to opaque black as
     * soon as a consumer turns alpha off — silently turning "clear this" into
     * "paint it black".
     */
    readonly currentColor = computed(() => {
        const rgba = this.rgba();
        return formatHex(rgba, this.alpha() || rgba.a === 0);
    });
    /** RGB triple (no alpha) for the RGB tab. */
    readonly rgb = computed(() => {
        const { r, g, b } = this.rgba();
        return { r, g, b };
    });
    readonly hsl = computed(() => rgbToHsl(this.rgb()));
    readonly oklch = computed(() => rgbToOklch(this.rgb()));

    readonly recents = computed<string[]>(() => this.recentColors() ?? this.internalRecents());

    readonly areaBackground = computed(() => {
        const h = this.hue();
        return `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h}, 100%, 50%))`;
    });

    readonly hueGradient =
        'linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)';

    readonly alphaGradient = computed(() => {
        const { r, g, b } = this.rgb();
        return `linear-gradient(to right, rgba(${r},${g},${b},0), rgba(${r},${g},${b},1))`;
    });

    /** The field being edited. Discarded as soon as the colour changes from elsewhere, the popover opens or closes, or the picker is disabled. */
    private readonly draft = linkedSignal<{ readonly color: string; readonly open: boolean; readonly disabled: boolean }, FieldDraft | null>({
        source: () => ({ color: this.currentColor(), open: this.open(), disabled: this.isDisabled() }),
        computation: () => null,
    });
    /** The text of each panel field: the colour's canonical value, except in the field being edited, whose text is the user's. */
    protected readonly fieldText = computed(() => {
        const canonical = { hex: this.currentColor(), ...this.rgb(), ...this.hsl() };
        const draft = this.draft();
        return draft === null ? canonical : { ...canonical, [draft.field]: draft.text };
    });

    readonly formatValues = computed(() => ({
        hex: this.currentColor(),
        rgb: formatRgb(this.rgba()),
        hsl: formatHsl(this.rgba()),
        oklch: formatOklch(this.rgba()),
    }));

    readonly compareA = signal<RGBA>(DEFAULT_RGBA);
    readonly compareB = signal<RGBA>({ r: 255, g: 255, b: 255, a: 1 });
    readonly compareActive = signal<'a' | 'b'>('a');

    readonly compareAHex = computed(() => formatHex(this.compareA(), this.alpha()));
    readonly compareBHex = computed(() => formatHex(this.compareB(), this.alpha()));

    readonly contrastRatioValue = computed(() => {
        const a = this.compareA();
        const b = this.compareB();
        return contrastRatio({ r: a.r, g: a.g, b: a.b }, { r: b.r, g: b.g, b: b.b });
    });

    /**
     * Chooses which side of the contrast pair the picker now edits, and loads
     * that slot's colour as the current colour. From then on every pick writes
     * into that slot — so selecting `'b'` lets the user tune the background,
     * overriding {@link contrastBackground} until the slot is switched back.
     */
    setCompareSlot(slot: 'a' | 'b'): void {
        if (this.compareActive() === slot) return;
        this.compareActive.set(slot);
        const next = slot === 'a' ? this.compareA() : this.compareB();
        const before = this.currentColor();
        this.applyRgba(next);
        this.moved(before);
    }

    readonly contrastRatioDisplay = computed(() => this.contrastRatioValue().toFixed(2));

    readonly contrastBadge = computed<WcagBadge | null>(() => wcagBadge(this.contrastRatioValue()));

    /** The badge's text: the level names `AA` and `AAA` as they are, the two worded grades from the locale. */
    protected contrastLabel({ label }: WcagBadge): string {
        if (label === 'AA Large') return this.t().contrastAaLarge;
        return label === 'Fail' ? this.t().contrastFail : label;
    }

    readonly harmonyGroups = computed<readonly HarmonyGroup[]>(() => {
        if (!this.showHarmonies()) return [];
        const c = this.rgba();
        const inAlpha = this.alpha();
        return [
            {
                label: this.t().harmonyReadable,
                hint: this.t().harmonyReadableHint,
                swatches: this.readableSwatches(c),
            },
            {
                label: this.t().harmonyOpposite,
                hint: this.t().harmonyOppositeHint,
                swatches: paletteToHex(harmonyComplementary(c), inAlpha),
            },
            {
                label: this.t().harmonyNeighbors,
                hint: this.t().harmonyNeighborsHint,
                swatches: paletteToHex(harmonyAnalogous(c), inAlpha),
            },
            {
                label: this.t().harmonyTrio,
                hint: this.t().harmonyTrioHint,
                swatches: paletteToHex(harmonyTriadic(c), inAlpha),
            },
            {
                label: this.t().harmonyQuartet,
                hint: this.t().harmonyQuartetHint,
                swatches: paletteToHex(harmonyTetradic(c), inAlpha),
            },
        ];
    });

    readonly triggerClasses = computed(() =>
        cn(
            'flex w-full items-center rounded-md border border-input bg-background text-sm ring-offset-background',
            'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
            this.isDisabled() && 'cursor-not-allowed opacity-50',
            this.class(),
        ),
    );

    constructor() {
        // Created first, so it runs first: a colour bound at creation is applied before the colour
        // effect below writes the starting black back into `value` and loses it.
        effect(() => {
            const written = this.value();
            untracked(() => this.onValueWritten(written));
        });

        effect(() => {
            const color = this.currentColor();
            untracked(() => this.writeModel(color));
            if (this.isProgrammatic(color)) return;
            this.heldColor = color;
            this.onChange(color);
            this.colorChange.emit(color);
        });

        effect(() => {
            const parsed = parseColor(this.contrastBackground());
            if (parsed) this.compareB.set(parsed);
        });

        effect(() => {
            const next = this.rgba();
            untracked(() => {
                if (this.compareActive() === 'a') this.compareA.set(next);
                else this.compareB.set(next);
            });
        });

        effect(() => {
            const key = this.storageKey();
            if (!key || !this.isBrowser) return;
            const loaded = readRecents(key, this.maxRecent());
            if (loaded.length > 0) this.internalRecents.set(loaded);
        });

        effect(() => {
            const key = this.storageKey();
            const recents = this.recents();
            if (key && this.isBrowser) writeRecents(key, recents);
        });
    }

    /**
     * Starts a saturation/value drag in the SV area from the pointer position.
     * Suppresses the default to stop the browser extending an existing text
     * selection while dragging — without that, a picker opened over an editor
     * grows the selection its caller then applies the colour to.
     * See {@link onAreaTouchStart} for the touch path.
     */
    onAreaMouseDown(event: MouseEvent): void {
        if (this.isDisabled() || event.button !== 0) return;
        // Prevent the browser from starting/extending a native text selection while the
        // user drags in the saturation area — otherwise dragging over a page that already
        // has a selection (e.g. an editor) grows it and the picker's caller applies to it.
        event.preventDefault();
        this.startAreaDrag(event);
    }

    /** Touch counterpart of {@link onAreaMouseDown}; tracks the grabbing finger and cancels the default so the page does not scroll under the drag. */
    onAreaTouchStart(event: TouchEvent): void {
        if (this.isDisabled() || event.touches.length === 0) return;
        event.preventDefault();
        if (isDragHeld(this.dragCleanup, event)) return;
        this.startAreaDrag(event);
    }

    /**
     * Keyboard access to the SV area: arrows nudge saturation/value by 1 (10 with
     * Shift), Home/End jump saturation to the extremes and PageUp/PageDown move
     * value by 10; everything stays clamped to 0..100. Marks the control touched.
     * Other keys pass through so the popover's own shortcuts (Escape, Tab) still work.
     */
    onAreaKeyDown(event: KeyboardEvent): void {
        if (this.isDisabled()) return;
        const step = keyboardStep(event);
        if (!step) return;
        event.preventDefault();
        const nextS = Math.max(0, Math.min(100, this.saturation() + step.dSaturation));
        const nextV = Math.max(0, Math.min(100, this.hsvValue() + step.dValue));
        this.saturation.set(nextS);
        this.hsvValue.set(nextV);
        this.commitHsv();
        this.onTouched();
    }

    ngOnDestroy(): void {
        // A drag still going when the picker is destroyed would keep listening on the window (and
        // calling into a destroyed picker) until the next pointer-up; the copy badge timer likewise.
        this.dragCleanup?.();
        this.dragCleanup = null;
        if (this.copyTimer) clearTimeout(this.copyTimer);
    }

    private startAreaDrag(event: MouseEvent | TouchEvent): void {
        const { x, y } = pointOf(event);
        this.isDragging = true;
        this.updateFromAreaPosition(x, y);
        this.dragCleanup?.();
        this.dragCleanup = onPointerDrag(
            (moveX, moveY) => {
                if (this.isDragging && !this.isDisabled()) this.updateFromAreaPosition(moveX, moveY);
            },
            () => {
                this.isDragging = false;
                this.dragCleanup = null;
            },
            event,
        );
    }

    private updateFromAreaPosition(clientX: number, clientY: number): void {
        const area = this.colorArea()?.nativeElement;
        if (!area) return;
        const rect = area.getBoundingClientRect();
        const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
        this.saturation.set(Math.round(x * 100));
        this.hsvValue.set(Math.round((1 - y) * 100));
        this.commitHsv();
    }

    /** Handler for the hue slider's `input` event. Hue is held separately from the colour so it survives greys, where HSV hue is undefined and would otherwise reset to 0. */
    onHueChange(event: Event): void {
        const v = +(event.target as HTMLInputElement).value;
        const before = this.currentColor();
        this.hue.set(v);
        this.rgba.set({ ...hsvToRgb({ h: v, s: this.saturation(), v: this.hsvValue() }), a: this.alphaValue() });
        this.moved(before);
    }

    /** Handler for the alpha slider's `input` event; the 0..100 slider value is rescaled to the 0..1 channel via {@link setAlpha}. */
    onAlphaChange(event: Event): void {
        const v = +(event.target as HTMLInputElement).value;
        this.setAlpha(v / 100);
    }

    /** Set the alpha channel (0..1) and sync the canonical color. */
    setAlpha(a: number): void {
        const clamped = Math.max(0, Math.min(1, a));
        const before = this.currentColor();
        this.alphaValue.set(clamped);
        this.rgba.update(prev => ({ ...prev, a: clamped }));
        this.moved(before);
    }

    /** Applies a colour written as text. Anything `parseColor` rejects is ignored silently, leaving the previous colour. Accepts any CSS colour, not just hex. */
    onHexInput(value: string): void {
        const parsed = parseColor(value);
        if (!parsed) return;
        const before = this.currentColor();
        this.applyRgba(parsed);
        this.chosen(before);
    }

    /** Typing in the hex field: applies like {@link onHexInput}, and the text stays as typed until the edit ends. */
    protected onHexTyped(value: string): void {
        this.onHexInput(value);
        this.draft.set({ field: 'hex', text: value, base: this.editBase() });
    }

    /** Focus left a panel field, so it shows the canonical value again. Switching window also reports that, with the field still focused: the edit is not over then. */
    protected onFieldFocusOut(event: FocusEvent): void {
        const field = event.target as HTMLElement;
        // The field's own root: inside a shadow tree the document only reports the shadow host.
        const focused = (field.getRootNode() as Document | ShadowRoot).activeElement;
        if (focused !== field) this.draft.set(null);
    }

    /**
     * Holds a typed number to 0..max: the native `min`/`max` bound the arrow keys, not typing, and a clamped value
     * equal to the one already bound is never written back.
     */
    protected keepInRange(event: Event, max: number): void {
        const field = event.target as HTMLInputElement;
        const value = Number(field.value);
        const held = Math.max(0, Math.min(max, value));
        if (field.value !== '' && held !== value) field.value = String(held);
    }

    /**
     * Typing in a number field. A field that holds no number (emptied, or part-way through `-5`) changes nothing:
     * read as 0 it would turn the colour black under the caret.
     */
    protected onChannelTyped(field: Channel, input: number | string): void {
        const previous = this.draft();
        // The HSL from before the first keystroke: the channels not being edited must not drift through RGB rounding.
        const base = previous?.field === field ? previous.base : this.editBase();
        const text = String(input);
        if (text !== '') this.applyChannel(field, Number(text), base);
        this.draft.set({ field, text, base });
    }

    /** Sets one RGB channel from the RGB tab, clamped to 0..255 and keeping the current alpha. Does not push to recents — only explicit swatch picks do. */
    onRgbChange(channel: 'r' | 'g' | 'b', value: number): void {
        this.applyChannel(channel, value, this.editBase());
    }

    /** Sets HSL saturation or lightness, clamped to 0..100 and round-tripped through RGB. Hue is handled by {@link onHslHueChange} because it wraps at 360 instead. */
    onHslChange(channel: 's' | 'l', input: number): void {
        this.applyChannel(channel, input, this.editBase());
    }

    /** Sets HSL hue, clamped to 0..360. A grey stays the same colour and keeps the hue for when it gains saturation. */
    onHslHueChange(value: number): void {
        this.applyChannel('h', value, this.editBase());
    }

    /** The HSL a channel edit starts from. A grey has no hue of its own, so it takes the one the picker holds. */
    private editBase(): HSL {
        const hsl = this.hsl();
        return hsl.s === 0 ? { ...hsl, h: this.hue() } : hsl;
    }

    private applyChannel(channel: Channel, value: number, base: HSL): void {
        const held = Math.max(0, Math.min(CHANNEL_MAX[channel], value));
        // A grey's RGB carries no hue, so a typed one is kept here; any other colour sets it again below.
        if (channel === 'h') this.hue.set(held);
        const rgb = channel === 'r' || channel === 'g' || channel === 'b'
            ? { ...this.rgb(), [channel]: Math.round(held) }
            : hslToRgb({ ...base, [channel]: held });
        const before = this.currentColor();
        this.applyRgba({ ...rgb, a: this.alphaValue() });
        this.chosen(before);
    }

    /**
     * Applies a swatch and records it in the recents — the one entry point that
     * does, unlike the slider/field handlers. Ignores unparseable values. The
     * recorded string is the picker's own normalised hex, not the argument, so a
     * `rgb(…)` preset lands in recents as hex.
     */
    selectPreset(color: string): void {
        const parsed = parseColor(color);
        if (!parsed) return;
        const before = this.currentColor();
        this.applyRgba(parsed);
        const picked = this.currentColor();
        this.chosen(before);
        this.pushRecent(picked);
        this.onTouched();
    }

    /** Selects a swatch from the image-extracted palette; behaves exactly like {@link selectPreset}, including the push to recents. The extracted row itself stays until {@link clearExtractedPalette}. */
    applyExtracted(hex: string): void {
        this.selectPreset(hex);
    }

    /** Applies a colour sampled by the eyedropper, recording it in recents like a preset pick. Cancelling the eyedropper never reaches here, so the previous colour stands. */
    onEyedropperPick(hex: string): void {
        // The eyedropper session can outlive the click that opened it.
        if (!this.isDisabled()) this.selectPreset(hex);
    }

    /** Opens the OS file dialog for image extraction by clicking the hidden file input. Must be called from a user gesture or the browser blocks it. */
    openImagePicker(): void {
        this.imageFile()?.nativeElement.click();
    }

    /**
     * Extracts the dominant colours from the chosen file and selects the first
     * one straight away. Decoding is local — the file never leaves the browser.
     * On failure the palette is emptied and no error surfaces to the user. The
     * input is always reset afterwards so re-picking the same file re-triggers.
     */
    async onImageSelected(event: Event): Promise<void> {
        const target = event.target as HTMLInputElement;
        const file = target.files?.[0];
        if (!file) return;
        try {
            const palette = await extractDominantColors(file, {
                count: this.imageExtractCount(),
                algorithm: this.imageExtractAlgorithm(),
            });
            // A decode that finishes after the picker was disabled changes nothing.
            if (this.isDisabled()) return;
            const hexPalette = paletteToHex(palette, this.alpha());
            this.extractedPalette.set(hexPalette);
            if (hexPalette.length > 0) {
                this.selectPreset(hexPalette[0]);
            }
        } catch {
            this.extractedPalette.set([]);
        } finally {
            target.value = '';
        }
    }

    /** Hides the image-extracted palette row. The colour already applied from it is kept, as is anything it added to recents. */
    clearExtractedPalette(): void {
        this.extractedPalette.set([]);
    }

    private readableSwatches(c: RGBA): readonly string[] {
        const rgb = { r: c.r, g: c.g, b: c.b };
        const vsBlack = contrastRatio(rgb, { r: 0, g: 0, b: 0 });
        const vsWhite = contrastRatio(rgb, { r: 255, g: 255, b: 255 });
        return vsBlack >= vsWhite ? ['#000000', '#ffffff'] : ['#ffffff', '#000000'];
    }

    /** Whether a harmony group already contains this exact hex, used to mark the current colour inside its own harmony row. String comparison — case and 6-vs-8-char form must match. */
    groupContains(group: HarmonyGroup, hex: string): boolean {
        return group.swatches.includes(hex);
    }

    /**
     * Copies a harmony swatch to the clipboard and flags it as copied for 1.5s.
     * Copying only — it does **not** select the colour. Silently does nothing
     * without clipboard permission or under SSR, so the "copied" flag is the
     * only success signal.
     */
    async copyHarmony(hex: string): Promise<void> {
        if (!this.isBrowser) return;
        try {
            await globalThis.navigator?.clipboard?.writeText(hex);
            this.copiedHarmony.set(hex);
            if (this.copiedHarmonyTimer) clearTimeout(this.copiedHarmonyTimer);
            this.copiedHarmonyTimer = setTimeout(() => this.copiedHarmony.set(null), 1500);
        } catch {
            /* clipboard unavailable; silently no-op */
        }
    }

    /**
     * Copies the current colour rendered in the given format (`hex`, `rgb`,
     * `hsl`, `oklch`) and flags that tab as copied for 1.5s. Works for any
     * format, including ones not listed in {@link formats}. No-op when the
     * clipboard is unavailable or under SSR.
     */
    async copy(format: ColorFormat): Promise<void> {
        if (!this.isBrowser) return;
        const text = this.formatValues()[format];
        try {
            await globalThis.navigator?.clipboard?.writeText(text);
            this.copiedFormat.set(format);
            if (this.copyTimer) clearTimeout(this.copyTimer);
            this.copyTimer = setTimeout(() => this.copiedFormat.set(null), 1500);
        } catch {
            /* clipboard unavailable; silently no-op */
        }
    }

    /**
     * Public API: set the picker's color from any parseable RGBA.
     * Syncs HSV view-state without mutating the canonical hex
     * representation.
     */
    applyRgba(rgba: RGBA): void {
        this.rgba.set(rgba);
        const hsv = rgbToHsv(rgba);
        if (hsv.s > 0) this.hue.set(hsv.h);
        this.saturation.set(hsv.s);
        this.hsvValue.set(hsv.v);
        this.alphaValue.set(rgba.a);
    }

    /**
     * True while `color` is the result of a programmatic write rather than a
     * user pick — the initial colour, or the value {@link writeValue} just
     * applied. Consuming the marker here (rather than clearing a flag around the
     * write) is what makes it correct: the colour effect is asynchronous, so it
     * runs long after `writeValue` has returned.
     */
    private isProgrammatic(color: string): boolean {
        const isInitial = !this.hasEmittedInitialColor;
        this.hasEmittedInitialColor = true;
        const suppressed = this.suppressedColor;
        this.suppressedColor = null;
        return isInitial || suppressed === color;
    }

    private commitHsv(): void {
        const before = this.currentColor();
        const rgb = hsvToRgb({ h: this.hue(), s: this.saturation(), v: this.hsvValue() });
        this.rgba.set({ ...rgb, a: this.alphaValue() });
        this.chosen(before);
    }

    /** After a hue or alpha move, or a switch of contrast slot: one that changed the colour is reported by the colour effect; one over black chose nothing. */
    private moved(before: string): void {
        if (this.currentColor() !== before) this.heldColor = this.currentColor();
    }

    /**
     * After a user choice of a colour (a swatch, text, a channel, the SV area). One that changes the colour is reported
     * by the colour effect. One that leaves the colour shown in place changes nothing the effect can see, yet the user
     * chose that colour: when the value does not hold it (the starting black of an empty field, or a colour left on screen
     * by a reset), it is reported here, or a required colour field stays empty under the swatch. The hue and alpha
     * sliders do not come here: moving one over black chooses nothing.
     */
    private chosen(before: string): void {
        const color = this.currentColor();
        const unreported = color === before && this.heldColor !== color;
        this.heldColor = color;
        if (!unreported) return;
        this.writeModel(color);
        this.onChange(color);
        this.colorChange.emit(color);
    }

    /** Writes `color` into `value`, noting it so the value effect does not take it for a parent's write. */
    private writeModel(color: string): void {
        if (this.value() !== color) this.echoedColor = color;
        this.value.set(color);
    }

    /**
     * A write to `value`: the picker's own coming back, or a parent's. A parent's colour is applied, without an echo,
     * and held; an empty one clears the hold, except on the first run, where '' is the model's default and a colour
     * written through {@link writeValue} before it must stay held.
     */
    private onValueWritten(written: string): void {
        const first = !this.valueEffectRan;
        this.valueEffectRan = true;
        // Consumed whatever was written: a parent's write in the same tick replaces the echo, and a stale echo would
        // later swallow that parent writing the same colour.
        const echo = this.echoedColor;
        this.echoedColor = null;
        if (written !== '' && written === echo) return;
        if (!written) {
            if (!first) this.heldColor = null;
            return;
        }
        const parsed = parseColor(written);
        if (!parsed) {
            this.heldColor = null;
            return;
        }
        if (written !== this.currentColor()) {
            this.applyRgba(parsed);
            this.suppressedColor = this.currentColor();
        }
        this.heldColor = this.currentColor();
    }

    private pushRecent(color: string): void {
        if (!this.showRecent()) return;
        const controlled = this.recentColors();
        if (controlled !== null) {
            this.recentColorsChange.emit(unshiftUniqueColor(controlled, color, this.maxRecent()));
            return;
        }
        this.internalRecents.update(prev => unshiftUniqueColor(prev, color, this.maxRecent()));
    }

    /**
     * `ControlValueAccessor` hook — accepts any CSS colour string. The picker
     * has no blank state, so `null` and an empty string (a form reset) leave the
     * colour shown, but the field holds it no more: choosing it again emits it.
     * An unparseable value is not applied, and releases the colour shown the same way.
     *
     * The applied value is **not** echoed: it is marked programmatic, so the
     * colour effect skips {@link colorChange} and the registered `onChange` for
     * it and the control is not marked dirty by a write.
     */
    writeValue(value: string | null): void {
        // A reset (null) leaves the colour shown but holds it no more: choosing it again is a change of the form's value.
        if (!value) {
            this.heldColor = null;
            return;
        }
        const parsed = parseColor(value);
        if (!parsed) {
            this.heldColor = null;
            return;
        }
        const previous = this.currentColor();
        this.applyRgba(parsed);
        this.heldColor = this.currentColor();
        const next = this.currentColor();
        if (next !== previous) this.suppressedColor = next;
    }

    /** `ControlValueAccessor` hook. The registered callback receives the same hex string as {@link colorChange}, and on the same terms — user picks only, never the initial colour or a {@link writeValue}. */
    registerOnChange(fn: (value: string) => void): void {
        this.onChange = fn;
    }

    /** `ControlValueAccessor` hook. Touched is raised on preset/eyedropper picks and SV-area keyboard input, not on slider or numeric-field edits. */
    registerOnTouched(fn: () => void): void {
        this.onTouched = fn;
    }

    /** `ControlValueAccessor` hook. Held separately from the {@link disabled} input and OR-ed with it, so `disabled` cannot be cleared by the form re-enabling the control. */
    setDisabledState(isDisabled: boolean): void {
        this.formDisabled.set(isDisabled);
    }
}
