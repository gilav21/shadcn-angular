import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, PLATFORM_ID, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ColorPickerComponent } from './color-picker.component';
import { EYEDROPPER_LOCALES } from '../eyedropper';
import { keyboardStep, readRecents, writeRecents } from './color-picker.utils';
import { formatHex, hslToRgb } from '../../lib/color';

@Component({
    template: `
        <div [dir]="dir()">
            <ui-color-picker
                [ngModel]="color()"
                (ngModelChange)="color.set($event)"
                [presets]="presets()"
                [disabled]="disabled()"
                [alpha]="alpha()"
                [showHarmonies]="showHarmonies()"
                [showContrast]="showContrast()"
                [contrastBackground]="contrastBackground()"
                [enableImagePick]="enableImagePick()"
                [enableEyedropper]="enableEyedropper()"
                [formats]="formats()"
                [maxRecent]="maxRecent()"
                [inline]="inline()"
            />
        </div>
    `,
    imports: [ColorPickerComponent, FormsModule],
})
class ColorPickerTestHostComponent {
    dir = signal<'ltr' | 'rtl'>('ltr');
    color = signal('#3b82f6');
    presets = signal<string[]>(['#ef4444', '#22c55e', '#3b82f6']);
    disabled = signal(false);
    alpha = signal(false);
    showHarmonies = signal(false);
    showContrast = signal(false);
    contrastBackground = signal('#ffffff');
    enableImagePick = signal(false);
    enableEyedropper = signal(true);
    formats = signal<readonly ('hex' | 'rgb' | 'hsl' | 'oklch')[]>(['hex', 'rgb', 'hsl']);
    maxRecent = signal(8);
    inline = signal(false);
}

function stubAreaRect(picker: ColorPickerComponent): HTMLDivElement {
    const area = picker.colorArea()!.nativeElement;
    (area as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () => ({
        left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
    return area;
}

async function openAndGetPicker(
    fixture: ComponentFixture<ColorPickerTestHostComponent>,
): Promise<ColorPickerComponent> {
    const trigger = fixture.debugElement.query(By.css('button'));
    trigger.nativeElement.click();
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.debugElement.query(By.directive(ColorPickerComponent)).componentInstance as ColorPickerComponent;
}

// A write to a field lands a few change-detection passes after the keystroke, so each one settles fully.
async function settle(fixture: ComponentFixture<ColorPickerTestHostComponent>): Promise<void> {
    for (let pass = 0; pass < 3; pass++) {
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
}

/** Empties a panel field, then types `text` into it one key at a time. */
async function retype(
    fixture: ComponentFixture<ColorPickerTestHostComponent>,
    field: HTMLInputElement,
    text: string,
): Promise<void> {
    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(fixture);
    for (const char of text) {
        field.value += char;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        await settle(fixture);
    }
}

async function leave(fixture: ComponentFixture<ColorPickerTestHostComponent>, field: HTMLInputElement): Promise<void> {
    field.dispatchEvent(new Event('focusout', { bubbles: true }));
    await settle(fixture);
}

function panelField(name: string): HTMLInputElement {
    return document.querySelector(name === 'hex' ? 'input[placeholder="#000000"]' : `input[aria-label="${name}"]`) as HTMLInputElement;
}

function rangeEvent(value: number, max = 360): Event {
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = String(max);
    input.value = String(value);
    const ev = new Event('input');
    Object.defineProperty(ev, 'target', { value: input });
    return ev;
}

describe('ColorPickerComponent', () => {
    let fixture: ComponentFixture<ColorPickerTestHostComponent>;
    let host: ColorPickerTestHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [ColorPickerTestHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(ColorPickerTestHostComponent);
        host = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();
    });

    afterEach(() => {
        document.documentElement.removeAttribute('dir');
    });

    describe('Basic Rendering', () => {
        it('shows the current colour on the trigger and follows a preset pick', async () => {
            const trigger = (): HTMLElement =>
                fixture.nativeElement.querySelector('[data-slot="color-picker-trigger"]');
            const swatch = (): HTMLElement => trigger().querySelector('span')!;
            fixture.detectChanges();
            await fixture.whenStable();
            expect(swatch().style.backgroundColor).toBe('rgb(59, 130, 246)');
            expect(trigger().textContent).toContain('#3b82f6');

            await openAndGetPicker(fixture);
            (document.querySelector('[aria-label="Select #ef4444"]') as HTMLButtonElement).click();
            fixture.detectChanges();
            await fixture.whenStable();

            expect(swatch().style.backgroundColor).toBe('rgb(239, 68, 68)');
            expect(trigger().textContent).toContain('#ef4444');
        });
    });

    describe('Inline mode', () => {
        it('renders the panel directly with no trigger or popover', () => {
            host.inline.set(true);
            fixture.detectChanges();

            expect(fixture.debugElement.query(By.css('ui-popover'))).toBeNull();
            expect(fixture.debugElement.query(By.css('[data-slot="color-picker-trigger"]'))).toBeNull();
            // The panel (preset swatches) renders directly, no second click needed.
            expect(fixture.debugElement.query(By.css('button[data-color-btn]'))).toBeTruthy();
        });
    });

    describe('Color selection', () => {
        it('keeps what is typed in the hex field until it loses focus, even where a prefix is a valid shorthand', async () => {
            host.inline.set(true);
            await settle(fixture);
            const field = panelField('hex');
            const picker = fixture.debugElement.query(By.directive(ColorPickerComponent)).componentInstance as ColorPickerComponent;

            await retype(fixture, field, '#aabbcc');
            expect(field.value).toBe('#aabbcc');
            expect(host.color()).toBe('#aabbcc');

            // `#f80` is already a whole colour (#ff8800): the expansion shows only once focus leaves.
            await retype(fixture, field, '#f80');
            expect(field.value).toBe('#f80');
            expect(host.color()).toBe('#ff8800');
            await leave(fixture, field);
            expect(field.value).toBe('#ff8800');

            // `#ff00` is a transparent `#rgba` on the way: the finished colour is opaque and the text untouched.
            await retype(fixture, field, '#ff0000');
            expect([field.value, host.color()]).toEqual(['#ff0000', '#ff0000']);

            // A colour moved from elsewhere (a swatch, the area) replaces the typed text, for good.
            await retype(fixture, field, '#f80');
            picker.selectPreset('#ef4444');
            await settle(fixture);
            expect(field.value).toBe('#ef4444');
            picker.selectPreset('#ff8800');
            await settle(fixture);
            expect(field.value).toBe('#ff8800');
        });

        it('leaves a number field to the user while they retype it, without losing the hue', async () => {
            host.inline.set(true);
            host.formats.set(['hsl']);
            await settle(fixture);
            const lightness = panelField('Lightness');

            await retype(fixture, lightness, '');
            expect(host.color()).toBe('#3b82f6');
            expect(lightness.value).toBe('');

            // Each digit composes from the colour as it was, not from the near-black that `4` passed through.
            await retype(fixture, lightness, '40');
            expect(host.color()).toBe(formatHex({ ...hslToRgb({ h: 217, s: 91, l: 40 }), a: 1 }));
            await leave(fixture, lightness);
            expect(lightness.value).toBe('40');

            // The arrow keys step past the range: every press, not only the first, has to come back to the limit.
            await retype(fixture, lightness, '101');
            expect(lightness.value).toBe('100');
            lightness.value = '101';
            lightness.dispatchEvent(new Event('input', { bubbles: true }));
            await settle(fixture);
            expect(lightness.value).toBe('100');
            expect(host.color()).toBe('#ffffff');
        });

        it('does not end an edit on a window switch, also inside a shadow root', async () => {
            host.inline.set(true);
            await settle(fixture);
            const wrapper = document.createElement('div');
            document.body.append(wrapper);
            const shadow = wrapper.attachShadow({ mode: 'open' });
            shadow.append(fixture.nativeElement);
            const field = shadow.querySelector('input[placeholder="#000000"]') as HTMLInputElement;

            await retype(fixture, field, '#0f0');
            field.focus();
            // A window switch reports focusout while the field keeps focus.
            await leave(fixture, field);

            expect(field.value).toBe('#0f0');
            wrapper.remove();
        });

        it.each(['rgb', 'hsl'] as const)('disables the %s number fields with the picker', async format => {
            host.inline.set(true);
            host.formats.set([format]);
            host.disabled.set(true);
            await settle(fixture);

            const fields = Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('ui-input input'));
            expect(fields.map(field => field.disabled)).toEqual([true, true, true]);
        });

        it('rounds a fractional RGB channel, and shows what a programmatic channel write applied', async () => {
            host.inline.set(true);
            host.formats.set(['rgb']);
            await settle(fixture);
            const red = panelField('Red');

            // Set whole: a number input rejects the intermediate `12.` when assigned key by key.
            red.value = '12.5';
            red.dispatchEvent(new Event('input', { bubbles: true }));
            await settle(fixture);
            await leave(fixture, red);
            expect(red.value).toBe('13');

            const picker = fixture.debugElement.query(By.directive(ColorPickerComponent)).componentInstance as ColorPickerComponent;
            picker.onRgbChange('r', 300);
            await settle(fixture);
            expect(red.value).toBe('255');
        });

        it('shows the canonical colour again after the popover is closed in the middle of an edit', async () => {
            const picker = await openAndGetPicker(fixture);
            await settle(fixture);
            await retype(fixture, panelField('hex'), '#f80');

            picker.open.set(false);
            await settle(fixture);
            picker.open.set(true);
            await settle(fixture);

            expect(panelField('hex').value).toBe('#ff8800');
        });

        it('changes no colour while disabled, yet still switches formats and copies', async () => {
            host.inline.set(true);
            host.alpha.set(true);
            host.showContrast.set(true);
            host.enableImagePick.set(true);
            await settle(fixture);
            const picker = fixture.debugElement.query(By.directive(ColorPickerComponent)).componentInstance as ColorPickerComponent;
            picker.selectPreset('#ef4444');
            picker.extractedPalette.set(['#112233']);
            // Disabling ends an edit, whether or not a focusout follows.
            await retype(fixture, panelField('hex'), '#f80');
            host.disabled.set(true);
            await settle(fixture);
            expect(panelField('hex').value).toBe('#ff8800');

            const enabled = Array.from<Element>(fixture.nativeElement.querySelectorAll('ui-color-picker :is(input, button)'))
                .filter(control => !control.matches(':disabled'))
                .map(control => control.getAttribute('aria-label') ?? control.textContent?.trim());
            expect(enabled).toEqual(['hex', 'rgb', 'hsl', 'Copy hex']);
            const area = fixture.nativeElement.querySelector('[role="slider"]') as HTMLElement;
            expect([area.getAttribute('tabindex'), area.getAttribute('aria-disabled')]).toEqual(['-1', 'true']);
        });

        it('ignores a drag move and an eyedropper pick that arrive after it is disabled', async () => {
            const picker = await openAndGetPicker(fixture);
            const area = stubAreaRect(picker);
            area.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
            await settle(fixture);
            const atPress = host.color();
            host.disabled.set(true);
            await settle(fixture);

            window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 0, buttons: 1 }));
            picker.onEyedropperPick('#112233');
            window.dispatchEvent(new MouseEvent('mouseup'));
            await settle(fixture);

            expect(host.color()).toBe(atPress);
        });

        it('writes a preset, a hex input and RGB channels to the bound model, and clamps RGB to 0..255', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.selectPreset('#ef4444');
            fixture.detectChanges();
            await fixture.whenStable();
            expect(host.color()).toBe('#ef4444');

            // Red-dominant with green below blue on the way: the hue wraps by 6 sextants.
            picker.onRgbChange('r', 255);
            picker.onRgbChange('g', 0);
            picker.onRgbChange('b', 0);
            fixture.detectChanges();
            expect(host.color()).toBe('#ff0000');

            picker.onHexInput('#00ff00');
            fixture.detectChanges();
            expect(host.color()).toBe('#00ff00');

            picker.onRgbChange('r', 500);
            fixture.detectChanges();
            expect(picker.rgb().r).toBeLessThanOrEqual(255);
            picker.onRgbChange('r', -100);
            fixture.detectChanges();
            expect(picker.rgb().r).toBeGreaterThanOrEqual(0);
        });
    });

    describe('Saturation/Value area', () => {
        it('prevents default on mousedown so a drag does not extend a page text selection', async () => {
            await openAndGetPicker(fixture);
            const area = document.querySelector('div[role="slider"]') as HTMLElement;
            const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });
            area.dispatchEvent(ev);
            expect(ev.defaultPrevented).toBe(true);
            window.dispatchEvent(new MouseEvent('mouseup')); // release the drag listeners
        });
    });

    describe('Saturation/Value area presses', () => {
        it('starts no drag from a right or middle press', async () => {
            await openAndGetPicker(fixture);
            const area = document.querySelector('div[role="slider"]') as HTMLElement;
            const before = host.color();

            for (const button of [1, 2]) {
                area.dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
                window.dispatchEvent(new MouseEvent('mousemove', { clientX: 60, clientY: 60 }));
                window.dispatchEvent(new MouseEvent('mouseup', { button }));
            }
            fixture.detectChanges();

            expect(host.color()).toBe(before);
        });
    });

    describe('Keyboard nav on SV area', () => {
        it('ArrowRight increases saturation, Shift+ArrowDown lowers value by 10, and Home/End clamp saturation to 0 and 100', async () => {
            const picker = await openAndGetPicker(fixture);
            const startS = picker.saturation();
            picker.onAreaKeyDown(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
            expect(picker.saturation()).toBe(Math.min(100, startS + 1));

            const startV = picker.hsvValue();
            picker.onAreaKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }));
            expect(picker.hsvValue()).toBe(Math.max(0, startV - 10));

            picker.saturation.set(50);
            picker.onAreaKeyDown(new KeyboardEvent('keydown', { key: 'Home' }));
            expect(picker.saturation()).toBe(0);
            picker.saturation.set(50);
            picker.onAreaKeyDown(new KeyboardEvent('keydown', { key: 'End' }));
            expect(picker.saturation()).toBe(100);
        });
    });

    describe('Disabled state', () => {
        beforeEach(async () => {
            host.disabled.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
        });

        it('disables the trigger and dims it', () => {
            const trigger = fixture.debugElement.query(By.css('button'));
            expect(trigger.nativeElement.disabled).toBe(true);
            expect(trigger.nativeElement.className).toContain('opacity-50');
        });
    });

    describe('Presets', () => {
        it('renders all preset swatches', async () => {
            await openAndGetPicker(fixture);
            const labels = Array.from(document.querySelectorAll('[aria-label^="Select #"]'))
                .map(el => el.getAttribute('aria-label'));
            expect(labels).toEqual(['Select #ef4444', 'Select #22c55e', 'Select #3b82f6']);
        });
    });

    describe('Alpha channel', () => {
        beforeEach(async () => {
            host.alpha.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
        });

        it('emits 8-char hex when alpha < 1 and 6-char hex when alpha === 1', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.setAlpha(0.5);
            fixture.detectChanges();
            await fixture.whenStable();
            expect(host.color()).toMatch(/^#[0-9a-f]{8}$/);

            picker.setAlpha(1);
            fixture.detectChanges();
            await fixture.whenStable();
            expect(host.color()).toMatch(/^#[0-9a-f]{6}$/);
        });
    });

    describe('Recent colors', () => {
        it('dedupes recent entries and caps them at maxRecent', async () => {
            host.maxRecent.set(2);
            fixture.detectChanges();
            const picker = await openAndGetPicker(fixture);
            picker.selectPreset('#ef4444');
            picker.selectPreset('#22c55e');
            picker.selectPreset('#ef4444');
            fixture.detectChanges();
            expect(picker.recents()).toEqual(['#ef4444', '#22c55e']);

            picker.selectPreset('#333333');
            fixture.detectChanges();
            expect(picker.recents()).toHaveLength(2);
            expect(picker.recents()).toContain('#333333');
            expect(picker.recents()).not.toContain('#22c55e');
        });
    });

    describe('Harmonies', () => {
        it('exposes harmony groups only when showHarmonies is true', async () => {
            const picker = await openAndGetPicker(fixture);
            expect(picker.harmonyGroups()).toHaveLength(0);
            host.showHarmonies.set(true);
            fixture.detectChanges();
            const groups = picker.harmonyGroups();
            expect(groups).toHaveLength(5);
            expect(groups.map(g => g.label)).toEqual([
                'Readable',
                'Opposite',
                'Neighbors',
                'Trio',
                'Quartet',
            ]);
        });

        it('Readable row recommends black first for a light color and white first for a dark one', async () => {
            host.showHarmonies.set(true);
            fixture.detectChanges();
            const picker = await openAndGetPicker(fixture);
            picker.selectPreset('#ffff00');
            fixture.detectChanges();
            const readable = picker.harmonyGroups()[0];
            expect(readable.label).toBe('Readable');
            expect(readable.swatches[0]).toBe('#000000');
            expect(readable.swatches[1]).toBe('#ffffff');

            picker.selectPreset('#000080');
            fixture.detectChanges();
            expect(picker.harmonyGroups()[0].swatches[0]).toBe('#ffffff');
            expect(picker.harmonyGroups()[0].swatches[1]).toBe('#000000');
        });

        it('copyHarmony writes to the clipboard and exposes the copied hex without changing the selection', async () => {
            host.showHarmonies.set(true);
            fixture.detectChanges();
            const picker = await openAndGetPicker(fixture);
            const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
            Object.defineProperty(globalThis.navigator, 'clipboard', {
                value: { writeText },
                configurable: true,
            });
            picker.selectPreset('#112233');
            fixture.detectChanges();
            const before = picker.currentColor();

            await picker.copyHarmony('#abcdef');
            fixture.detectChanges();

            expect(writeText).toHaveBeenCalledWith('#abcdef');
            expect(picker.copiedHarmony()).toBe('#abcdef');
            expect(picker.currentColor()).toBe(before);
        });
    });

    describe('Contrast', () => {
        it('computes a contrast ratio against the background', async () => {
            host.showContrast.set(true);
            host.contrastBackground.set('#000000');
            fixture.detectChanges();
            const picker = await openAndGetPicker(fixture);
            picker.selectPreset('#ffffff');
            fixture.detectChanges();
            expect(picker.contrastRatioValue()).toBeCloseTo(21, 0);
            expect(picker.contrastBadge()?.label).toBe('AAA');
        });

        it('routes picker writes to the active compare slot', async () => {
            host.showContrast.set(true);
            fixture.detectChanges();
            const picker = await openAndGetPicker(fixture);

            picker.selectPreset('#ff0000');
            fixture.detectChanges();
            expect(picker.compareAHex()).toBe('#ff0000');

            const slotA = Array.from(document.querySelectorAll('button[aria-label]')).find(b => b.textContent?.trim() === '#ff0000');
            expect(slotA?.getAttribute('aria-label')).toContain('#ff0000');

            picker.setCompareSlot('b');
            picker.selectPreset('#00ff00');
            fixture.detectChanges();
            expect(picker.compareBHex()).toBe('#00ff00');
            expect(picker.compareAHex()).toBe('#ff0000');

            picker.setCompareSlot('a');
            expect(picker.currentColor()).toBe('#ff0000');
        });

        it('compares against the second slot, not the background input', async () => {
            host.showContrast.set(true);
            host.contrastBackground.set('#777777');
            fixture.detectChanges();
            const picker = await openAndGetPicker(fixture);
            picker.selectPreset('#000000');
            fixture.detectChanges();
            picker.setCompareSlot('b');
            fixture.detectChanges();
            picker.selectPreset('#ffffff');
            fixture.detectChanges();
            picker.setCompareSlot('a');
            fixture.detectChanges();
            expect(picker.compareAHex()).toBe('#000000');
            expect(picker.compareBHex()).toBe('#ffffff');
            expect(picker.contrastRatioValue()).toBeCloseTo(21, 0);
        });
    });

    describe('Formats / OKLCH tab', () => {
        it('offers the OKLCH tab only when oklch is in formats', async () => {
            const tabs = (): string[] => Array.from(document.querySelectorAll('[role="tab"]'))
                .map(el => el.textContent!.trim());
            await openAndGetPicker(fixture);
            expect(tabs()).toEqual(['hex', 'rgb', 'hsl']);

            host.formats.set(['hex', 'rgb', 'hsl', 'oklch']);
            fixture.detectChanges();
            await fixture.whenStable();
            expect(tabs()).toEqual(['hex', 'rgb', 'hsl', 'oklch']);

            (Array.from(document.querySelectorAll('[role="tab"]'))
                .find(el => el.textContent!.trim() === 'oklch') as HTMLButtonElement).click();
            fixture.detectChanges();
            await fixture.whenStable();
            expect(document.querySelector('[role="tabpanel"]')?.textContent).toMatch(/oklch\(/);
        });
    });

    describe('Hue and alpha sliders', () => {
        it('onHueChange updates hue and recomputes the color', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.applyRgba({ r: 255, g: 0, b: 0, a: 1 });
            picker.onHueChange(rangeEvent(120));
            fixture.detectChanges();
            expect(picker.hue()).toBe(120);
            expect(picker.currentColor()).toBe('#00ff00');
        });

        it('onAlphaChange sets the alpha channel', async () => {
            host.alpha.set(true);
            fixture.detectChanges();
            const picker = await openAndGetPicker(fixture);
            picker.onAlphaChange(rangeEvent(50, 100));
            fixture.detectChanges();
            expect(picker.alphaValue()).toBeCloseTo(0.5, 1);
        });
    });

    describe('HSL channel inputs', () => {
        it('onHslChange updates saturation and lightness', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.applyRgba({ r: 128, g: 128, b: 128, a: 1 });
            picker.onHslChange('l', 100);
            fixture.detectChanges();
            expect(picker.currentColor()).toBe('#ffffff');
        });

        it('onHslHueChange rotates the hue', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.applyRgba({ r: 255, g: 0, b: 0, a: 1 });
            picker.onHslHueChange(240);
            fixture.detectChanges();
            expect(picker.currentColor()).toBe('#0000ff');
        });
    });

    describe('Hue of a grey', () => {
        it('is the one on the slider or typed, once saturation is typed', async () => {
            const grey = TestBed.createComponent(ColorPickerComponent);
            const picker = grey.componentInstance;
            picker.writeValue('#808080');
            grey.detectChanges();
            await grey.whenStable();

            picker.onHueChange(rangeEvent(200));
            picker.onHslChange('s', 50);
            expect(picker.currentColor()).toBe('#4095bf');

            picker.writeValue('#808080');
            picker.onHslHueChange(120);
            picker.onHslChange('s', 50);
            expect(picker.currentColor()).toBe('#40bf40');
        });
    });

    describe('Area pointer drag', () => {
        it('onAreaMouseDown updates color from the pointer position', async () => {
            const picker = await openAndGetPicker(fixture);
            stubAreaRect(picker);
            picker.onAreaMouseDown(new MouseEvent('mousedown', { clientX: 0, clientY: 0 }));
            fixture.detectChanges();
            expect(picker.saturation()).toBe(0);
            expect(picker.hsvValue()).toBe(100);
            expect(picker.currentColor()).toBe('#ffffff');
            // release any global drag listeners
            document.dispatchEvent(new MouseEvent('mouseup'));
        });

        it('cancels a drag in progress when the picker is destroyed, so no window listener outlives it', async () => {
            const picker = await openAndGetPicker(fixture);
            stubAreaRect(picker);
            const remove = vi.spyOn(globalThis.window, 'removeEventListener');
            picker.onAreaMouseDown(new MouseEvent('mousedown', { clientX: 0, clientY: 0 }));
            expect(remove).not.toHaveBeenCalledWith('mousemove', expect.anything());

            fixture.destroy();

            // The drag was still going (no mouseup): destroying must remove what it listened for.
            expect(remove.mock.calls.map(([type]) => type)).toContain('mousemove');
            remove.mockRestore();
        });

        it('onAreaMouseDown is ignored when disabled', async () => {
            const picker = await openAndGetPicker(fixture);
            host.disabled.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
            stubAreaRect(picker);
            const before = picker.saturation();
            picker.onAreaMouseDown(new MouseEvent('mousedown', { clientX: 200, clientY: 0 }));
            fixture.detectChanges();
            expect(picker.saturation()).toBe(before);
        });

        it('a touch drag picks under the grabbing finger, not one already resting', async () => {
            const picker = await openAndGetPicker(fixture);
            stubAreaRect(picker);
            const resting = { identifier: 1, clientX: 0, clientY: 100 };
            const finger = (clientX: number) => ({ identifier: 7, clientX, clientY: 0 });
            const touch = (type: string, touches: object[], changedTouches: object[]): TouchEvent =>
                Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches }) as unknown as TouchEvent;
            picker.hue.set(0);

            picker.onAreaTouchStart(touch('touchstart', [resting, finger(200)], [finger(200)]));
            expect(picker.currentColor()).toBe('#ff0000');

            const second = { identifier: 9, clientX: 0, clientY: 0 };
            picker.onAreaTouchStart(touch('touchstart', [resting, finger(200), second], [second]));
            expect(picker.currentColor()).toBe('#ff0000');

            globalThis.dispatchEvent(touch('touchend', [finger(200)], [resting]));
            globalThis.dispatchEvent(touch('touchmove', [finger(100)], [finger(100)]));
            expect(picker.saturation()).toBe(50);
            globalThis.dispatchEvent(touch('touchend', [], [finger(100)]));
        });
    });

    describe('Eyedropper and extracted palette', () => {
        it('onEyedropperPick applies the picked color', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.onEyedropperPick('#ff8800');
            fixture.detectChanges();
            expect(picker.currentColor()).toBe('#ff8800');
        });

        it('applyExtracted applies a swatch from the palette', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.applyExtracted('#123456');
            fixture.detectChanges();
            expect(picker.currentColor()).toBe('#123456');
        });

        it('clearExtractedPalette empties the palette', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.extractedPalette.set(['#111111', '#222222']);
            picker.clearExtractedPalette();
            expect(picker.extractedPalette()).toEqual([]);
        });

        it('the image-pick button clicks the hidden file input', async () => {
            host.enableImagePick.set(true);
            fixture.detectChanges();
            await openAndGetPicker(fixture);
            const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
            expect(fileInput).not.toBeNull();
            const spy = vi.spyOn(fileInput, 'click').mockImplementation(() => undefined);
            (document.querySelector('[data-slot="image-pick-trigger"]') as HTMLButtonElement).click();
            expect(spy).toHaveBeenCalledTimes(1);
        });

        it('onImageSelected ignores an empty file selection', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.extractedPalette.set(['#aaaaaa']);
            const input = document.createElement('input');
            input.type = 'file';
            const ev = new Event('change');
            Object.defineProperty(ev, 'target', { value: input });
            await expect(picker.onImageSelected(ev)).resolves.toBeUndefined();
            expect(picker.extractedPalette()).toEqual(['#aaaaaa']);
        });
    });

    describe('Copy format value', () => {
        it('copy writes the formatted value to the clipboard and flags the format', async () => {
            const picker = await openAndGetPicker(fixture);
            const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
            Object.defineProperty(globalThis.navigator, 'clipboard', {
                value: { writeText },
                configurable: true,
            });
            picker.applyRgba({ r: 255, g: 0, b: 0, a: 1 });
            await picker.copy('hex');
            expect(writeText).toHaveBeenCalledWith('#ff0000');
            expect(picker.copiedFormat()).toBe('hex');
        });

        it('copy swallows clipboard rejections', async () => {
            const picker = await openAndGetPicker(fixture);
            const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.reject(new Error('denied')));
            Object.defineProperty(globalThis.navigator, 'clipboard', {
                value: { writeText },
                configurable: true,
            });
            await expect(picker.copy('rgb')).resolves.toBeUndefined();
            expect(picker.copiedFormat()).toBeNull();
        });
    });

    describe('ControlValueAccessor', () => {
        it('parses any color format in writeValue, and keeps the current colour for null or an empty string', () => {
            const picker = fixture.debugElement.query(By.directive(ColorPickerComponent))
                .componentInstance as ColorPickerComponent;
            picker.writeValue(null);
            picker.writeValue('');
            fixture.detectChanges();
            expect(picker.currentColor()).toBe('#3b82f6');

            picker.writeValue('rgb(0, 255, 0)');
            fixture.detectChanges();
            expect(picker.currentColor()).toBe('#00ff00');
        });

        it('does not emit its initial colour before any interaction, shows a bound one, and emits a pick of the colour shown', async () => {
            const solo = TestBed.createComponent(ColorPickerComponent);
            solo.autoDetectChanges();
            const emitted: string[] = [];
            const changes: string[] = [];
            solo.componentInstance.colorChange.subscribe((value: string) => { emitted.push(value); });
            solo.componentInstance.registerOnChange((value: string) => { changes.push(value); });
            solo.detectChanges();
            await solo.whenStable();
            expect(emitted).toEqual([]);
            expect(changes).toEqual([]);
            // Picking the colour already shown is still the user's choice: an empty field's starting black can be chosen.
            solo.componentInstance.selectPreset('#000000');
            await solo.whenStable();
            expect([emitted, changes]).toEqual([['#000000'], ['#000000']]);

            // A colour bound at creation is the one shown, and stays the bound value: the starting black does not overwrite it.
            const bound = TestBed.createComponent(ColorPickerComponent);
            const boundEmitted: string[] = [];
            bound.componentInstance.colorChange.subscribe((value: string) => { boundEmitted.push(value); });
            bound.componentRef.setInput('value', '#ff0000');
            bound.autoDetectChanges();
            await bound.whenStable();
            expect([bound.componentInstance.currentColor(), bound.componentInstance.value(), boundEmitted]).toEqual(['#ff0000', '#ff0000', []]);
            // A parent that answers a pick with its own colour, then later writes the picked one, is applied both times.
            const snap = bound.componentInstance.value.subscribe((value: string) => {
                if (value === '#00ff00') bound.componentRef.setInput('value', '#0000ff');
            });
            bound.componentInstance.selectPreset('#00ff00');
            bound.detectChanges();
            await bound.whenStable();
            snap.unsubscribe();
            expect(bound.componentInstance.currentColor()).toBe('#0000ff');
            bound.componentRef.setInput('value', '#00ff00');
            bound.detectChanges();
            await bound.whenStable();
            expect(bound.componentInstance.currentColor()).toBe('#00ff00');
            // A later value that is no colour leaves green shown but held no more: re-picking green reaches the parent.
            bound.componentRef.setInput('value', '#00ff0g');
            bound.detectChanges();
            await bound.whenStable();
            bound.componentInstance.selectPreset('#00ff00');
            await bound.whenStable();
            expect([bound.componentInstance.currentColor(), bound.componentInstance.value(), boundEmitted]).toEqual(['#00ff00', '#00ff00', ['#00ff00', '#00ff00']]);
            // A bound black is held too: re-picking it changes nothing.
            const boundBlack = TestBed.createComponent(ColorPickerComponent);
            const blackEmitted: string[] = [];
            boundBlack.componentInstance.colorChange.subscribe((value: string) => { blackEmitted.push(value); });
            boundBlack.componentRef.setInput('value', '#000000');
            boundBlack.detectChanges();
            await boundBlack.whenStable();
            boundBlack.componentInstance.selectPreset('#000000');
            await boundBlack.whenStable();
            expect(blackEmitted).toEqual([]);
            // A bound value that is no colour holds nothing: the black shown can still be chosen. Emptied later, the
            // field lets the colour shown be chosen again.
            const boundTypo = TestBed.createComponent(ColorPickerComponent);
            const typoEmitted: string[] = [];
            boundTypo.componentInstance.colorChange.subscribe((value: string) => { typoEmitted.push(value); });
            boundTypo.componentRef.setInput('value', '#00000g');
            boundTypo.detectChanges();
            await boundTypo.whenStable();
            boundTypo.componentInstance.selectPreset('#000000');
            await boundTypo.whenStable();
            boundBlack.componentRef.setInput('value', '');
            boundBlack.detectChanges();
            await boundBlack.whenStable();
            boundBlack.componentInstance.selectPreset('#000000');
            await boundBlack.whenStable();
            // The choice reaches a two-way `value` too, not only the outputs.
            expect([typoEmitted, blackEmitted, boundBlack.componentInstance.value()]).toEqual([['#000000'], ['#000000'], '#000000']);
            // A colour written before the first change detection (a FormControl's own) stays held: re-picking it reports nothing.
            const early = TestBed.createComponent(ColorPickerComponent);
            const earlyChanges: string[] = [];
            early.componentInstance.registerOnChange((value: string) => { earlyChanges.push(value); });
            early.componentInstance.writeValue('#ff0000');
            early.detectChanges();
            await early.whenStable();
            early.componentInstance.selectPreset('#ff0000');
            await early.whenStable();
            expect(earlyChanges).toEqual([]);

            // Every kind of edit that keeps the starting black chooses it, once; a field written that colour has nothing to choose.
            const edits: ((picker: ColorPickerComponent) => void)[] = [
                picker => picker.onHexInput('#000000'),
                picker => picker.onRgbChange('r', 0),
                picker => picker.onAreaKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown' })),
                picker => { picker.writeValue('#000000'); picker.onHexInput('#000000'); },
                picker => { picker.onHueChange(rangeEvent(200)); picker.onAlphaChange(rangeEvent(100, 100)); },
                picker => { picker.onHueChange(rangeEvent(200)); picker.onHexInput('#000000'); },
                picker => { picker.writeValue('#000000'); picker.selectPreset('#000000'); },
                // An alpha move that changes the colour has chosen it: typing that colour then is no second choice.
                picker => { picker.onAlphaChange(rangeEvent(50, 100)); picker.onHexInput('#00000080'); },
                picker => { picker.setCompareSlot('b'); picker.onHexInput('#ffffff'); },
                // A form reset (null) leaves red shown and held no more: re-picking red is a choice, after each reset.
                picker => { picker.writeValue('#ff0000'); picker.writeValue(null); picker.selectPreset('#ff0000'); },
                // So does a value the form writes that is no colour.
                picker => { picker.writeValue('#ff0000'); picker.writeValue('reddish'); picker.selectPreset('#ff0000'); },
            ];
            const chosen: string[][] = [];
            for (const edit of edits) {
                const fresh = TestBed.createComponent(ColorPickerComponent);
                const seen: string[] = [];
                fresh.componentInstance.colorChange.subscribe((value: string) => { seen.push(value); });
                fresh.componentRef.setInput('alpha', true);
                fresh.autoDetectChanges();
                await fresh.whenStable();
                edit(fresh.componentInstance);
                edit(fresh.componentInstance);
                await fresh.whenStable();
                chosen.push(seen);
            }
            expect(chosen).toEqual([['#000000'], ['#000000'], ['#000000'], [], [], ['#000000'], [], ['#00000080'], ['#ffffff'], ['#ff0000', '#ff0000'], ['#ff0000', '#ff0000']]);
        });

        it('does not echo a written value back through onChange or colorChange, but still emits a later user pick', async () => {
            const picker = fixture.debugElement.query(By.directive(ColorPickerComponent))
                .componentInstance as ColorPickerComponent;
            const changes: string[] = [];
            const emitted: string[] = [];
            picker.registerOnChange((value: string) => { changes.push(value); });
            picker.colorChange.subscribe((value: string) => { emitted.push(value); });

            picker.writeValue('#00ff00');
            fixture.detectChanges();
            await fixture.whenStable();

            expect(picker.currentColor()).toBe('#00ff00');
            expect(changes).toEqual([]);
            expect(emitted).toEqual([]);

            picker.selectPreset('#ff0000');
            fixture.detectChanges();
            await fixture.whenStable();

            expect(changes).toEqual(['#ff0000']);
            // A colour set through the public applyRgba is reported once, and held: picking it again reports nothing.
            picker.applyRgba({ r: 0, g: 0, b: 255, a: 1 });
            await fixture.whenStable();
            picker.selectPreset('#0000ff');
            await fixture.whenStable();
            expect(changes).toEqual(['#ff0000', '#0000ff']);
        });
    });

    describe('Security', () => {
        it('rejects non-color strings on hex input', async () => {
            const picker = fixture.debugElement.query(By.directive(ColorPickerComponent))
                .componentInstance as ColorPickerComponent;
            picker.onHexInput('<script>alert(1)</script>');
            picker.onHexInput('javascript:alert(1)');
            picker.onHexInput('#gggggg');
            fixture.detectChanges();
            expect(host.color()).toBe('#3b82f6');
        });
    });

    describe('Area drag movement', () => {
        it('window mousemove during a drag re-maps the pointer to S/V', async () => {
            const picker = await openAndGetPicker(fixture);
            stubAreaRect(picker);
            picker.onAreaMouseDown(new MouseEvent('mousedown', { clientX: 0, clientY: 0 }));
            window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 100 }));
            fixture.detectChanges();
            expect(picker.saturation()).toBe(100);
            expect(picker.hsvValue()).toBe(0);
            expect(picker.currentColor()).toBe('#000000');
            window.dispatchEvent(new MouseEvent('mouseup'));
        });

        it('ignores a drag move that arrives after the picker was destroyed mid-drag', async () => {
            const picker = await openAndGetPicker(fixture);
            stubAreaRect(picker);
            picker.onAreaMouseDown(new MouseEvent('mousedown', { clientX: 0, clientY: 0 }));
            // The window drag listeners outlive the view, so the move lands with no area to measure.
            fixture.destroy();
            expect(picker.colorArea()).toBeUndefined();

            const errors: unknown[] = [];
            const onError = (e: ErrorEvent): void => { errors.push(e.error); };
            window.addEventListener('error', onError);
            window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 100 }));
            window.removeEventListener('error', onError);
            window.dispatchEvent(new MouseEvent('mouseup'));

            expect(errors).toEqual([]);
            expect(picker.saturation()).toBe(0);
            expect(picker.currentColor()).toBe('#ffffff');
        });
    });

    describe('Guard clauses', () => {
        it('onAreaTouchStart ignores an empty touch list', async () => {
            const picker = await openAndGetPicker(fixture);
            const before = picker.saturation();
            const ev = new Event('touchstart', { cancelable: true }) as unknown as TouchEvent;
            Object.defineProperty(ev, 'touches', { value: [] });
            picker.onAreaTouchStart(ev);
            expect(picker.saturation()).toBe(before);
        });

        it('onAreaKeyDown does nothing while disabled', async () => {
            const picker = await openAndGetPicker(fixture);
            const before = picker.saturation();
            host.disabled.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
            picker.onAreaKeyDown(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
            expect(picker.saturation()).toBe(before);
        });

        it('onAreaKeyDown ignores keys that do not move the marker', async () => {
            const picker = await openAndGetPicker(fixture);
            const before = picker.saturation();
            picker.onAreaKeyDown(new KeyboardEvent('keydown', { key: 'Enter' }));
            expect(picker.saturation()).toBe(before);
        });

        it('selectPreset ignores an unparseable color', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.selectPreset('not-a-color');
            fixture.detectChanges();
            expect(host.color()).toBe('#3b82f6');
        });
    });

    describe('Image extraction', () => {
        function fileChangeEvent(file: File): Event {
            const input = document.createElement('input');
            input.type = 'file';
            Object.defineProperty(input, 'files', { value: [file], configurable: true });
            const ev = new Event('change');
            Object.defineProperty(ev, 'target', { value: input });
            return ev;
        }

        it('extracts a palette and applies the first color on success', async () => {
            const picker = await openAndGetPicker(fixture);
            const proto = HTMLCanvasElement.prototype as unknown as {
                getContext: (id: string, o?: unknown) => unknown;
            };
            const originalGetContext = proto.getContext;
            vi.stubGlobal('createImageBitmap', () =>
                Promise.resolve({ width: 20, height: 1, close: () => undefined }),
            );
            // A 20x1 image: left half red, right half blue. Sampling takes every 10th pixel.
            const red = [220, 38, 38, 255];
            const blue = [37, 99, 235, 255];
            const pixels = [...Array.from({ length: 10 }, () => red), ...Array.from({ length: 10 }, () => blue)].flat();
            proto.getContext = () => ({
                drawImage: () => undefined,
                getImageData: () => ({ data: new Uint8ClampedArray(pixels) }),
            });
            const file = new File([new Uint8Array([1, 2, 3])], 'x.png', { type: 'image/png' });
            await picker.onImageSelected(fileChangeEvent(file));
            expect(picker.extractedPalette()).toEqual(['#2563eb', '#dc2626']);
            expect(picker.currentColor()).toBe('#2563eb');

            // A decode still running when the picker is disabled changes nothing.
            picker.selectPreset('#000000');
            picker.extractedPalette.set(['#aaaaaa']);
            const pending = picker.onImageSelected(fileChangeEvent(file));
            picker.setDisabledState(true);
            await pending;
            expect([picker.currentColor(), picker.extractedPalette()]).toEqual(['#000000', ['#aaaaaa']]);
            proto.getContext = originalGetContext;
            vi.unstubAllGlobals();
        });

        it('clears the extracted palette when extraction throws', async () => {
            const picker = await openAndGetPicker(fixture);
            picker.extractedPalette.set(['#aaaaaa']);
            vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('decode failed')));
            const file = new File([new Uint8Array([1])], 'x.png', { type: 'image/png' });
            await picker.onImageSelected(fileChangeEvent(file));
            expect(picker.extractedPalette()).toEqual([]);
            vi.unstubAllGlobals();
        });
    });

    describe('Copy timers', () => {
        it('copy clears a pending timer on re-copy and resets the flag after 1.5s', async () => {
            const picker = await openAndGetPicker(fixture);
            const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
            Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText }, configurable: true });
            vi.useFakeTimers();
            await picker.copy('hex');
            expect(picker.copiedFormat()).toBe('hex');
            await picker.copy('rgb');
            expect(picker.copiedFormat()).toBe('rgb');
            vi.advanceTimersByTime(1500);
            expect(picker.copiedFormat()).toBeNull();
            vi.useRealTimers();
        });

        it('copyHarmony clears a pending timer on re-copy and resets after 1.5s', async () => {
            const picker = await openAndGetPicker(fixture);
            const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
            Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText }, configurable: true });
            vi.useFakeTimers();
            await picker.copyHarmony('#111111');
            await picker.copyHarmony('#222222');
            expect(picker.copiedHarmony()).toBe('#222222');
            vi.advanceTimersByTime(1500);
            expect(picker.copiedHarmony()).toBeNull();
            vi.useRealTimers();
        });
    });
});

describe('ColorPickerComponent — i18n integration', () => {
    async function setup(opts: { locale?: string; providerLocale?: string } = {}) {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [ColorPickerComponent],
            providers: opts.providerLocale ? [provideUiLocale(opts.providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(ColorPickerComponent);
        if (opts.locale) fixture.componentRef.setInput('locale', opts.locale);
        fixture.componentRef.setInput('enableEyedropper', true);
        (fixture.componentInstance as unknown as { open: { set: (v: boolean) => void } }).open.set(true);
        fixture.detectChanges();
        return fixture;
    }

    it('defaults aria-labels and section text to English', async () => {
        const fixture = await setup();
        // Saturation/value handle aria-label
        const satValue = document.querySelector('[aria-label="Saturation and value"]');
        expect(satValue).toBeTruthy();
        function readT(f: typeof fixture) {
            return (f.componentInstance as unknown as { t: () => Record<string, string> }).t();
        }
        expect(readT(fixture)['recent']).toBe('Recent');
    });

    it('localises the resolved locale when locale="he"', async () => {
        const fixture = await setup({ locale: 'he' });
        const t = (fixture.componentInstance as unknown as { t: () => Record<string, string> }).t();
        expect(t['code']).toBe('he');
        expect(t['saturationValue']).toBe('רוויה וערך');
        expect(t['hue']).toBe('גוון');
        expect(t['copyHex']).toBe('העתק hex');
        // The embedded eyedropper is named in the picker's locale, not the app's.
        expect(document.querySelector('[data-slot="eyedropper-trigger"]')?.getAttribute('aria-label')).toBe(
            EYEDROPPER_LOCALES['he'].pickColor,
        );
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup({ providerLocale: 'de' });
        const t = (fixture.componentInstance as unknown as { t: () => Record<string, string> }).t();
        expect(t['code']).toBe('de');
        expect(t['pickColorFromImage']).toBe('Farbe aus Bild wählen');
    });
});

describe('ColorPickerComponent — server platform', () => {
    it('copy and copyHarmony are inert when not running in a browser', async () => {
        await TestBed.configureTestingModule({
            imports: [ColorPickerComponent],
            providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
        }).compileComponents();
        const fixture = TestBed.createComponent(ColorPickerComponent);
        fixture.detectChanges();
        const picker = fixture.componentInstance;
        await picker.copyHarmony('#abcdef');
        await picker.copy('hex');
        expect(picker.copiedHarmony()).toBeNull();
        expect(picker.copiedFormat()).toBeNull();
    });
});

describe('ColorPickerComponent — controlled recents', () => {
    it('emits recentColorsChange instead of mutating internal state', async () => {
        await TestBed.configureTestingModule({ imports: [ColorPickerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ColorPickerComponent);
        fixture.componentRef.setInput('recentColors', []);
        fixture.componentRef.setInput('presets', ['#ff0000']);
        let emitted: string[] | null = null;
        fixture.componentInstance.recentColorsChange.subscribe((v: string[]) => { emitted = v; });
        fixture.detectChanges();
        fixture.componentInstance.selectPreset('#ff0000');
        expect(emitted).toEqual(['#ff0000']);
    });
});

describe('ColorPickerComponent — persisted recents', () => {
    afterEach(() => {
        globalThis.localStorage.clear();
    });

    it('hydrates recents from localStorage and persists later changes', async () => {
        globalThis.localStorage.setItem('ui-color-picker:swatches', JSON.stringify(['#111111', '#222222']));
        await TestBed.configureTestingModule({ imports: [ColorPickerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ColorPickerComponent);
        fixture.componentRef.setInput('storageKey', 'swatches');
        fixture.componentRef.setInput('presets', ['#333333']);
        fixture.detectChanges();
        const picker = fixture.componentInstance;
        expect(picker.recents()).toContain('#111111');
        picker.selectPreset('#333333');
        fixture.detectChanges();
        expect(globalThis.localStorage.getItem('ui-color-picker:swatches')).toContain('#333333');
    });

    it('starts with no recents when nothing is stored under its key, and stores the first pick', async () => {
        await TestBed.configureTestingModule({ imports: [ColorPickerComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ColorPickerComponent);
        fixture.componentRef.setInput('storageKey', 'fresh');
        fixture.componentRef.setInput('presets', ['#333333']);
        fixture.detectChanges();
        const picker = fixture.componentInstance;
        expect(picker.recents()).toEqual([]);
        picker.selectPreset('#333333');
        fixture.detectChanges();
        expect(picker.recents()).toEqual(['#333333']);
        expect(globalThis.localStorage.getItem('ui-color-picker:fresh')).toContain('#333333');
    });
});

describe('color-picker.utils', () => {
    afterEach(() => {
        globalThis.localStorage.clear();
        vi.restoreAllMocks();
    });

    describe('keyboardStep', () => {
        it('maps every navigation key to a step and returns null otherwise', () => {
            expect(keyboardStep(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))).toEqual({ dSaturation: -1, dValue: 0 });
            expect(keyboardStep(new KeyboardEvent('keydown', { key: 'ArrowUp' }))).toEqual({ dSaturation: 0, dValue: 1 });
            expect(keyboardStep(new KeyboardEvent('keydown', { key: 'End' }))).toEqual({ dSaturation: 100, dValue: 0 });
            expect(keyboardStep(new KeyboardEvent('keydown', { key: 'PageUp' }))).toEqual({ dSaturation: 0, dValue: 10 });
            expect(keyboardStep(new KeyboardEvent('keydown', { key: 'PageDown' }))).toEqual({ dSaturation: 0, dValue: -10 });
            expect(keyboardStep(new KeyboardEvent('keydown', { key: 'Tab' }))).toBeNull();
        });
    });

    describe('readRecents', () => {
        it('returns an empty list for a null key', () => {
            expect(readRecents(null, 8)).toEqual([]);
        });

        it('returns an empty list when nothing is stored', () => {
            expect(readRecents('missing', 8)).toEqual([]);
        });

        it('filters non-strings and caps the result at max', () => {
            globalThis.localStorage.setItem('ui-color-picker:mixed', JSON.stringify(['#111', '#222', 5, '#333']));
            expect(readRecents('mixed', 2)).toEqual(['#111', '#222']);
        });

        it('returns an empty list when the stored value is not an array', () => {
            globalThis.localStorage.setItem('ui-color-picker:scalar', JSON.stringify(123));
            expect(readRecents('scalar', 8)).toEqual([]);
        });

        it('swallows malformed JSON and returns an empty list', () => {
            globalThis.localStorage.setItem('ui-color-picker:broken', '{not valid json');
            expect(readRecents('broken', 8)).toEqual([]);
        });
    });

    describe('writeRecents', () => {
        it('does nothing for a null key', () => {
            // setItem lives on Storage.prototype; spy there so it is a real mock
            // under both runners (the localStorage instance isn't spyable in jest).
            const spy = vi.spyOn(Storage.prototype, 'setItem');
            writeRecents(null, ['#fff']);
            expect(spy).not.toHaveBeenCalled();
            spy.mockRestore();
        });

        it('persists the list under the prefixed key', () => {
            writeRecents('persist', ['#ffffff', '#000000']);
            expect(globalThis.localStorage.getItem('ui-color-picker:persist')).toBe(JSON.stringify(['#ffffff', '#000000']));
        });

        it('swallows storage errors', () => {
            const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                throw new Error('quota exceeded');
            });
            expect(() => writeRecents('boom', ['#fff'])).not.toThrow();
            spy.mockRestore();
        });
    });
});

@Component({
    template: `<ui-color-picker [(value)]="colour" (valueChange)="valueEmissions.push($event)" (colorChange)="colorEmissions.push($event)" />`,
    imports: [ColorPickerComponent],
})
class TwoWayColorHost {
    readonly colour = signal('');
    readonly valueEmissions: string[] = [];
    readonly colorEmissions: string[] = [];
}

/**
 * The reference harness from the signal-forms readiness spec, applied to the
 * component the spec singled out as the risk (R-3): its `writeValue` used to
 * echo `colorChange` straight back out, and making the colour a `model()` could
 * have widened that loop rather than closing it. T-10 is written first here on
 * purpose, and it covers both outputs.
 */
describe('ColorPickerComponent — signal-forms readiness', () => {
    const componentOf = (fixture: ComponentFixture<unknown>): ColorPickerComponent =>
        fixture.debugElement.query(By.directive(ColorPickerComponent)).componentInstance;

    const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };

    it('T-10: form and model writes never echo colorChange or valueChange, and keep the value model in step', async () => {
        const fixture = TestBed.createComponent(TwoWayColorHost);
        await settle(fixture);
        const picker = componentOf(fixture);
        const host = fixture.componentInstance;

        picker.writeValue('#ff0000');
        await settle(fixture);
        host.valueEmissions.length = 0;
        host.colorEmissions.length = 0;

        // Re-writing the current colour re-emits on neither output.
        picker.writeValue('#ff0000');
        await settle(fixture);
        expect(host.valueEmissions).toEqual([]);
        expect(host.colorEmissions).toEqual([]);

        picker.writeValue('#123456');
        await settle(fixture);
        expect(picker.value()).toBe('#123456');
        expect(host.colorEmissions).toEqual([]);

        picker.value.set('#abcdef');
        await settle(fixture);
        expect(picker.currentColor()).toBe('#abcdef');
        expect(host.colorEmissions).toEqual([]);
    });

    it('T-1 / T-9: a user pick updates the two-way model and emits valueChange exactly once', async () => {
        const fixture = TestBed.createComponent(TwoWayColorHost);
        await settle(fixture);
        fixture.componentInstance.valueEmissions.length = 0;

        componentOf(fixture).selectPreset('#0000ff');
        await settle(fixture);

        expect(fixture.componentInstance.colour()).toBe('#0000ff');
        expect(fixture.componentInstance.valueEmissions).toEqual(['#0000ff']);
    });

    it('T-2: two-way [(value)] updates the rendered colour when the model changes', async () => {
        const fixture = TestBed.createComponent(TwoWayColorHost);
        await settle(fixture);

        fixture.componentInstance.colour.set('#00ff00');
        await settle(fixture);

        expect(componentOf(fixture).currentColor()).toBe('#00ff00');
    });
});
