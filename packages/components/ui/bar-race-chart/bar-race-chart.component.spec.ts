import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BarRaceChartComponent } from './bar-race-chart.component';
import { ChartDataPoint } from '../../lib/chart.types';
import { CHART_COLORS } from '../../lib/chart.utils';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';

class ResizeObserverStub {
    observe(): void {
        /* no-op */
    }
    unobserve(): void {
        /* no-op */
    }
    disconnect(): void {
        /* no-op */
    }
}

const globalWithStubs = globalThis as unknown as {
    ResizeObserver?: unknown;
};
const savedResizeObserver = globalWithStubs.ResizeObserver;

beforeEach(() => {
    globalWithStubs.ResizeObserver = ResizeObserverStub;
});

afterEach(() => {
    globalWithStubs.ResizeObserver = savedResizeObserver;
});

describe('BarRaceChartComponent', () => {
    let component: BarRaceChartComponent;
    let fixture: ComponentFixture<BarRaceChartComponent>;

    const sampleFrames: ChartDataPoint[][] = [
        [
            { name: 'Item A', value: 10 },
            { name: 'Item B', value: 20 },
            { name: 'Item C', value: 15 },
        ],
        [
            { name: 'Item A', value: 25 },
            { name: 'Item B', value: 15 },
            { name: 'Item C', value: 30 },
        ],
        [
            { name: 'Item A', value: 40 },
            { name: 'Item B', value: 35 },
            { name: 'Item C', value: 20 },
        ],
    ];

    beforeEach(async () => {
        vi.useFakeTimers();

        await TestBed.configureTestingModule({
            imports: [BarRaceChartComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(BarRaceChartComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('frames', sampleFrames);
        fixture.detectChanges();

        vi.runAllTimers();
    });

    afterEach(() => {
        component.pause();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('renders one rect per bar, sized from displayBars, with names in rank order', () => {
        fixture.detectChanges();
        const chart = fixture.nativeElement.querySelector('svg[role="img"]') as SVGSVGElement;
        const rects = Array.from(chart.querySelectorAll('rect'));
        const bars = component.displayBars();

        expect(rects.map(r => Number(r.getAttribute('width')))).toEqual(bars.map(b => b.animatedWidth));
        const names = Array.from(chart.querySelectorAll('g > g')).map(g => g.querySelector('text')?.textContent?.trim());
        expect(names).toEqual(['Item B', 'Item C', 'Item A']);
    });

    describe('displayBars computed', () => {
        it('should sort bars by value in descending order', () => {
            const bars = component.displayBars();
            expect(bars[0].name).toBe('Item B');
            expect(bars[0].value).toBe(20);
            expect(bars[1].name).toBe('Item C');
            expect(bars[1].value).toBe(15);
            expect(bars[2].name).toBe('Item A');
            expect(bars[2].value).toBe(10);
        });

        it('should limit bars to maxBars input', () => {
            fixture.componentRef.setInput('maxBars', 2);
            fixture.detectChanges();

            const bars = component.displayBars();
            expect(bars).toHaveLength(2);
            expect(bars[0].name).toBe('Item B');
            expect(bars[1].name).toBe('Item C');
        });

        it('should assign rank based on sorted position', () => {
            const bars = component.displayBars();
            expect(bars[0].rank).toBe(0);
            expect(bars[1].rank).toBe(1);
            expect(bars[2].rank).toBe(2);
        });

        it('should assign widths proportional to values, the top bar filling 1/1.1 of the plot', () => {
            const bars = component.displayBars();
            expect(bars[0].width / bars[2].width).toBeCloseTo(20 / 10, 6);
            expect(bars[0].width).toBeCloseTo(component.chartArea().width / 1.1, 6);
        });

        it('should return empty array for an empty frame', () => {
            fixture.componentRef.setInput('frames', [[]]);
            fixture.detectChanges();

            expect(component.displayBars()).toHaveLength(0);
        });

        it('should update bars when frame changes', () => {
            component.goToFrame(1);

            const bars = component.displayBars();
            expect(bars[0].name).toBe('Item C');
            expect(bars[0].value).toBe(30);
        });
    });

    describe('play', () => {
        it('should advance to subsequent frames via timers', () => {
            component.play();
            expect(component.currentFrameIndex()).toBe(1);

            vi.advanceTimersByTime(500);
            expect(component.currentFrameIndex()).toBe(2);
        });

        it('should stop playing and emit animationComplete at the last frame without loop', () => {
            const completeEvents: void[] = [];
            component.animationComplete.subscribe(() =>
                completeEvents.push(undefined),
            );

            component.play();
            expect(component.currentFrameIndex()).toBe(1);

            vi.advanceTimersByTime(500);
            expect(component.currentFrameIndex()).toBe(2);

            vi.advanceTimersByTime(500);
            expect(component.isPlaying()).toBe(false);
            expect(completeEvents).toHaveLength(1);
        });

        it('should emit frameChange for each frame advancement', () => {
            const frameEvents: number[] = [];
            component.frameChange.subscribe(idx => frameEvents.push(idx));

            component.play();
            vi.advanceTimersByTime(500);

            expect(frameEvents).toEqual([1, 2]);
        });

        it('should not restart if already playing', () => {
            component.play();
            expect(component.isPlaying()).toBe(true);
            expect(component.currentFrameIndex()).toBe(1);

            component.play();
            expect(component.isPlaying()).toBe(true);
            expect(component.currentFrameIndex()).toBe(1);
        });
    });

    describe('play with loop', () => {
        it('should loop back to frame 0 when reaching the end', () => {
            fixture.componentRef.setInput('loop', true);
            fixture.detectChanges();

            component.play();
            expect(component.currentFrameIndex()).toBe(1);

            vi.advanceTimersByTime(500);
            expect(component.currentFrameIndex()).toBe(2);

            vi.advanceTimersByTime(500);
            expect(component.currentFrameIndex()).toBe(0);
            expect(component.isPlaying()).toBe(true);
        });
    });

    describe('pause', () => {
        it('should stop frame advancement', () => {
            component.play();
            expect(component.currentFrameIndex()).toBe(1);

            component.pause();
            expect(component.isPlaying()).toBe(false);
            vi.advanceTimersByTime(1000);
            expect(component.currentFrameIndex()).toBe(1);
        });
    });

    describe('togglePlay', () => {
        it('should start playing when not playing', () => {
            expect(component.isPlaying()).toBe(false);

            component.togglePlay();

            expect(component.isPlaying()).toBe(true);
        });

        it('should pause when currently playing', () => {
            component.play();
            expect(component.isPlaying()).toBe(true);

            component.togglePlay();

            expect(component.isPlaying()).toBe(false);
        });
    });

    describe('reset', () => {
        it('should pause and set currentFrameIndex to 0', () => {
            component.play();
            expect(component.currentFrameIndex()).toBe(1);

            component.reset();

            expect(component.isPlaying()).toBe(false);
            expect(component.currentFrameIndex()).toBe(0);
        });

        it('should emit frameChange with 0', () => {
            component.goToFrame(2);

            const frameEvents: number[] = [];
            component.frameChange.subscribe(idx => frameEvents.push(idx));

            component.reset();

            expect(frameEvents).toContain(0);
        });
    });

    describe('goToFrame', () => {
        it('should set currentFrameIndex to the specified index', () => {
            component.goToFrame(2);
            expect(component.currentFrameIndex()).toBe(2);
        });

        it('should emit frameChange with the new index', () => {
            const frameEvents: number[] = [];
            component.frameChange.subscribe(idx => frameEvents.push(idx));

            component.goToFrame(1);

            expect(frameEvents).toEqual([1]);
        });

        it('should clamp index to 0 if negative', () => {
            component.goToFrame(-5);
            expect(component.currentFrameIndex()).toBe(0);
        });

        it('should clamp index to last frame if too large', () => {
            component.goToFrame(100);
            expect(component.currentFrameIndex()).toBe(2);
        });
    });

    describe('onSliderChange', () => {
        it('should pause playback and go to the frame the slider is dragged to', () => {
            component.play();
            expect(component.isPlaying()).toBe(true);

            const slider = fixture.nativeElement.querySelector('input[type="range"]') as HTMLInputElement;
            slider.value = '2';
            slider.dispatchEvent(new Event('input'));

            expect(component.isPlaying()).toBe(false);
            expect(component.currentFrameIndex()).toBe(2);
        });
    });

    describe('currentFrameLabel', () => {
        it('should show default label when no frameLabels provided', () => {
            expect(component.currentFrameLabel()).toBe('Frame 1');
        });

        it('should show frame label from frameLabels input', () => {
            fixture.componentRef.setInput('frameLabels', [
                '2020',
                '2021',
                '2022',
            ]);
            fixture.detectChanges();

            expect(component.currentFrameLabel()).toBe('2020');

            component.goToFrame(1);
            expect(component.currentFrameLabel()).toBe('2021');
        });
    });

    describe('DOM interaction', () => {
        it('starts playback from the play button and relabels it Pause', () => {
            const playButton = fixture.nativeElement.querySelector('button[aria-label="Play"]') as HTMLButtonElement;
            playButton.click();
            fixture.detectChanges();

            expect(component.isPlaying()).toBe(true);
            expect(component.currentFrameIndex()).toBe(1);
            expect(playButton.getAttribute('aria-label')).toBe('Pause');
        });

        it('should render a range slider', () => {
            const slider = fixture.nativeElement.querySelector(
                'input[type="range"]',
            );
            expect(slider).toBeTruthy();
            expect(slider.getAttribute('min')).toBe('0');
            expect(slider.getAttribute('max')).toBe('2');
        });
    });

    describe('animationDuration', () => {
        it('should use custom animation duration for frame advancement', () => {
            fixture.componentRef.setInput('animationDuration', 1000);
            fixture.detectChanges();

            component.play();
            expect(component.currentFrameIndex()).toBe(1);

            vi.advanceTimersByTime(500);
            expect(component.currentFrameIndex()).toBe(1);

            vi.advanceTimersByTime(500);
            expect(component.currentFrameIndex()).toBe(2);
        });
    });

    describe('isRtl direction resolution', () => {
        it('resolves isRtl to true when dir="rtl"', () => {
            fixture.componentRef.setInput('dir', 'rtl');
            fixture.detectChanges();
            expect(component.isRtl()).toBe(true);

            const bars = component.displayBars();
            const area = component.chartArea();
            expect(bars[0].x + bars[0].width).toBeCloseTo(area.right, 6);
            expect(bars[2].x + bars[2].width).toBeCloseTo(area.right, 6);
        });
    });

    describe('maxValue for an empty frame', () => {
        it('returns the fallback maximum when the frame has no data', () => {
            fixture.componentRef.setInput('frames', [[]]);
            fixture.detectChanges();
            expect(component.maxValue()).toBe(100);
        });
    });

    describe('animateNextFrame guard', () => {
        it('exits early when invoked while not playing', () => {
            expect(component.isPlaying()).toBe(false);
            const internals = component as unknown as {
                animateNextFrame(): void;
            };
            internals.animateNextFrame();
            expect(component.currentFrameIndex()).toBe(0);
            expect(component.isPlaying()).toBe(false);
        });
    });
});

describe('BarRaceChartComponent — autoPlay', () => {
    const frames: ChartDataPoint[][] = [
        [{ name: 'A', value: 1 }],
        [{ name: 'A', value: 2 }],
    ];

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('starts playing automatically when autoPlay is true', async () => {
        await TestBed.configureTestingModule({
            imports: [BarRaceChartComponent],
        }).compileComponents();

        const fixture = TestBed.createComponent(BarRaceChartComponent);
        const component = fixture.componentInstance;
        fixture.componentRef.setInput('frames', frames);
        fixture.componentRef.setInput('autoPlay', true);
        fixture.detectChanges();

        // Autoplay starts after the first render, not from a constructor timer.
        expect(component.isPlaying()).toBe(true);
        expect(component.currentFrameIndex()).toBe(1);

        component.pause();
    });
});

describe('BarRaceChartComponent — i18n integration', () => {
    async function setup(opts: { locale?: string; providerLocale?: string } = {}) {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [BarRaceChartComponent],
            providers: opts.providerLocale ? [provideUiLocale(opts.providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(BarRaceChartComponent);
        fixture.componentRef.setInput('frames', [[{ name: 'A', value: 1 }]]);
        if (opts.locale) fixture.componentRef.setInput('locale', opts.locale);
        fixture.detectChanges();
        return fixture;
    }

    it('defaults Play/Reset aria-labels to English', async () => {
        const fixture = await setup();
        const buttons = fixture.nativeElement.querySelectorAll('button');
        expect(buttons[0].getAttribute('aria-label')).toBe('Play');
        expect(buttons[1].getAttribute('aria-label')).toBe('Reset');
    });

    it('localises Play/Reset and applies dir="rtl" when locale="he"', async () => {
        const fixture = await setup({ locale: 'he' });
        const root = fixture.nativeElement.querySelector('div');
        expect(root.getAttribute('dir')).toBe('rtl');
        const buttons = fixture.nativeElement.querySelectorAll('button');
        expect(buttons[0].getAttribute('aria-label')).toBe('הפעל');
        expect(buttons[1].getAttribute('aria-label')).toBe('איפוס');
        expect(fixture.nativeElement.querySelector('[aria-valuetext]').getAttribute('aria-valuetext')).toBe('מסגרת 1');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup({ providerLocale: 'fr' });
        const buttons = fixture.nativeElement.querySelectorAll('button');
        expect(buttons[0].getAttribute('aria-label')).toBe('Lecture');
        expect(buttons[1].getAttribute('aria-label')).toBe('Réinitialiser');
    });
});

describe('BarRaceChartComponent zero baseline', () => {
    const CLASSES: Record<string, number[]> = {
        'mixed sign': [30, -20, 10, 0],
        'all negative': [-50, -10, -0.5],
        'all zero': [0, 0, 0],
        'all positive': [1.97, 2.2, 2.4, 2.69],
    };

    function build(values: number[], dir: 'ltr' | 'rtl'): BarRaceChartComponent {
        const fixture = TestBed.createComponent(BarRaceChartComponent);
        fixture.componentRef.setInput('frames', [values.map((value, i) => ({ name: `N${i}`, value }))]);
        fixture.componentRef.setInput('dir', dir);
        fixture.detectChanges();
        return fixture.componentInstance;
    }

    /**
     * A value label sits 12px past the bar's free end, except that a negative bar with under 64px before
     * the name labels keeps its value inside the bar end.
     */
    function expectLabel(
        bar: { value: number; x: number; width: number; labelX: number; labelAnchor: string },
        area: { left: number; right: number },
        dir: 'ltr' | 'rtl',
    ): void {
        const growsRight = (bar.value >= 0) !== (dir === 'rtl');
        const freeEnd = growsRight ? bar.x + bar.width : bar.x;
        const startEdge = dir === 'rtl' ? area.right : area.left;
        const outside = bar.value >= 0 || Math.abs(freeEnd - startEdge) >= 64;
        const towardRight = growsRight === outside;
        expect(bar.labelAnchor).toBe(towardRight ? 'start' : 'end');
        expect(bar.labelX).toBeCloseTo(towardRight ? freeEnd + 12 : freeEnd - 12, 6);
    }

    for (const [className, values] of Object.entries(CLASSES)) {
        for (const dir of ['ltr', 'rtl'] as const) {
            it(`should grow ${className} bars from the zero baseline toward the sign side, inside the plot (${dir})`, () => {
                const component = build(values, dir);
                const area = component.chartArea();
                const baseline = component.baselineX();
                // Positive values grow away from the start edge, negative ones toward it.
                const anchorsAtLeft = (value: number): boolean => (dir === 'ltr') === (value >= 0);
                const unitLengths = component.displayBars()
                    .filter(b => b.value !== 0)
                    .map(b => b.width / Math.abs(b.value));

                for (const bar of component.displayBars()) {
                    expect(Number.isFinite(bar.x) && Number.isFinite(bar.width)).toBe(true);
                    expect(anchorsAtLeft(bar.value) ? bar.x : bar.x + bar.width).toBeCloseTo(baseline, 6);
                    expect(bar.x).toBeGreaterThanOrEqual(area.left - 0.5);
                    expect(bar.x + bar.width).toBeLessThanOrEqual(area.right + 0.5);
                }
                for (const bar of component.displayBars()) expectLabel(bar, area, dir);
                for (const length of unitLengths) {
                    expect(length).toBeCloseTo(unitLengths[0], 6);
                }
                for (const bar of component.displayBars().filter(b => b.value === 0)) {
                    expect(bar.width).toBe(0);
                }
            });
        }
    }

    it.each([['ltr', 'end'], ['rtl', 'start']] as const)('should anchor the name labels away from the bars (%s: %s)', (dir, anchor) => {
        const fixture = TestBed.createComponent(BarRaceChartComponent);
        fixture.componentRef.setInput('frames', [[{ name: 'Alpha', value: 3 }, { name: 'Beta', value: 1 }]]);
        fixture.componentRef.setInput('dir', dir);
        fixture.detectChanges();

        const names = Array.from(fixture.nativeElement.querySelectorAll('svg text') as NodeListOf<SVGTextElement>)
            .filter(t => ['Alpha', 'Beta'].includes(t.textContent?.trim() ?? ''));
        expect(names).toHaveLength(2);
        for (const name of names) expect(name.getAttribute('text-anchor')).toBe(anchor);
    });

    it('should keep one bar per name in a frame, taking the last value', () => {
        const fixture = TestBed.createComponent(BarRaceChartComponent);
        fixture.componentRef.setInput('frames', [[
            { name: 'A', value: 5 },
            { name: 'B', value: 3 },
            { name: 'A', value: 9 },
        ]]);
        fixture.detectChanges();

        expect(fixture.componentInstance.displayBars().map(b => [b.name, b.value])).toEqual([['A', 9], ['B', 3]]);
    });
});

describe('BarRaceChartComponent lifetime', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('should emit no frameChange after being destroyed before its first autoplay tick', () => {
        const fixture = TestBed.createComponent(BarRaceChartComponent);
        const emitted: number[] = [];
        fixture.componentInstance.frameChange.subscribe(i => emitted.push(i));
        fixture.componentRef.setInput('frames', [[{ name: 'A', value: 1 }], [{ name: 'A', value: 2 }], [{ name: 'A', value: 3 }]]);
        fixture.componentRef.setInput('autoPlay', true);
        fixture.componentRef.setInput('loop', true);
        fixture.componentRef.setInput('animationDuration', 100);
        fixture.destroy();

        vi.advanceTimersByTime(1000);

        expect(emitted).toEqual([]);
    });

    it('should stop a running playback when destroyed', () => {
        const fixture = TestBed.createComponent(BarRaceChartComponent);
        const emitted: number[] = [];
        fixture.componentInstance.frameChange.subscribe(i => emitted.push(i));
        fixture.componentRef.setInput('frames', [[{ name: 'A', value: 1 }], [{ name: 'A', value: 2 }], [{ name: 'A', value: 3 }]]);
        fixture.componentRef.setInput('loop', true);
        fixture.componentRef.setInput('animationDuration', 100);
        fixture.detectChanges();
        fixture.componentInstance.play();
        vi.advanceTimersByTime(250);
        const before = emitted.length;
        fixture.destroy();

        vi.advanceTimersByTime(1000);

        expect(emitted).toHaveLength(before);
    });

    it('should give a name that first appears in a later frame the next palette colour', () => {
        const fixture = TestBed.createComponent(BarRaceChartComponent);
        fixture.componentRef.setInput('frames', [
            [{ name: 'A', value: 5 }],
            [{ name: 'B', value: 9 }, { name: 'A', value: 1 }],
        ]);
        fixture.detectChanges();
        fixture.componentInstance.goToFrame(1);

        const colors = Object.fromEntries(fixture.componentInstance.displayBars().map(b => [b.name, b.color]));
        // A is first seen in frame 0, B only in frame 1: palette order follows first appearance, not rank.
        expect(colors).toEqual({ A: CHART_COLORS[0], B: CHART_COLORS[1] });
    });

    it('should colour the first-ranked name from the palette start when frames are replaced', () => {
        const fixture = TestBed.createComponent(BarRaceChartComponent);
        fixture.componentRef.setInput('frames', [[{ name: 'X', value: 10 }, { name: 'Y', value: 5 }]]);
        fixture.detectChanges();
        expect(fixture.componentInstance.displayBars()[0].color).toBe(CHART_COLORS[0]);

        fixture.componentRef.setInput('frames', [[{ name: 'P', value: 3 }, { name: 'Q', value: 9 }]]);
        fixture.detectChanges();

        const bars = fixture.componentInstance.displayBars();
        expect(bars.map(b => b.name)).toEqual(['Q', 'P']);
        expect(bars.map(b => b.color)).toEqual([CHART_COLORS[0], CHART_COLORS[1]]);
    });
});
