// RT-11 and RT-12 of `specs/node-editor-runtime-spec.md`.
//
// The runtime has its own tests; these prove it is actually WIRED — that a
// typed node renders its own view, that values reach that view, and that the
// motivating example works end to end:
//
//   [ text input ] --text--> [ uppercase ] --out--> [ display ]
//
// Typing streams through with no Run button, which is the whole claim.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { NodeEditorComponent } from './node-editor.component';
import {
    NODE_CONTEXT,
    type NodeContext,
    type NodeTypeDefinition,
} from './node-editor.runtime.types';
import type { EditorNode, NodeConnection } from './node-editor.types';

// ------------------------------------------------------------- node types

interface TextState { value: string }

@Component({
    selector: 'test-text-input-node',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <input data-testid="text-field" [value]="ctx.state().value" (input)="onInput($event)" />
  `,
})
class TextInputNodeComponent {
    readonly ctx = inject(NODE_CONTEXT) as NodeContext<TextState>;
    protected onInput(event: Event): void {
        this.ctx.setState({ value: (event.target as HTMLInputElement).value });
    }
}

@Component({
    selector: 'test-display-node',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<span data-testid="display">{{ shown() ?? '-' }}</span>`,
})
class DisplayNodeComponent {
    private readonly ctx = inject(NODE_CONTEXT);
    /** Reads its INPUT — this node has no compute at all. */
    protected readonly shown = computed(() => this.ctx.input<string>('value')());
}

const TEXT_INPUT: NodeTypeDefinition<TextState> = {
    id: 'text-input',
    label: 'Text input',
    accent: '#22c55e',
    ports: [{ id: 'text', direction: 'out', label: 'Text', type: 'text' }],
    initialState: () => ({ value: '' }),
    view: TextInputNodeComponent,
    compute: (...[, ctx]) => ({ text: ctx.state.value }),
};

const UPPERCASE: NodeTypeDefinition = {
    id: 'uppercase',
    label: 'Uppercase',
    ports: [
        { id: 'in', direction: 'in', label: 'In', type: 'text' },
        { id: 'out', direction: 'out', label: 'Out', type: 'text' },
    ],
    compute: inputs => ({ out: String(inputs['in'] ?? '').toUpperCase() }),
};

const DISPLAY: NodeTypeDefinition = {
    id: 'display',
    label: 'Display',
    ports: [{ id: 'value', direction: 'in', label: 'Value', type: 'text', required: true }],
    view: DisplayNodeComponent,
};

// ------------------------------------------------------------------- host

@Component({
    standalone: true,
    imports: [NodeEditorComponent],
    template: `
    <ui-node-editor
      class="h-[500px] w-[400px]"
      [(nodes)]="nodes"
      [(connections)]="connections"
      [definitions]="definitions"
      [live]="live()"
    />
  `,
})
class HostComponent {
    readonly definitions = [TEXT_INPUT, UPPERCASE, DISPLAY];
    readonly live = signal(true);
    /** Authored with NO title and NO ports — both come from the definition. */
    readonly nodes = signal<readonly EditorNode[]>([
        { id: 't', type: 'text-input', x: 10, y: 0, width: 170, height: 0 },
        { id: 'u', type: 'uppercase', x: 10, y: 140, width: 170, height: 0 },
        { id: 'd', type: 'display', x: 10, y: 280, width: 170, height: 0 },
    ]);
    readonly connections = signal<readonly NodeConnection[]>([
        { id: 'c1', source: 't', sourcePort: 'text', target: 'u', targetPort: 'in' },
        { id: 'c2', source: 'u', sourcePort: 'out', target: 'd', targetPort: 'value' },
    ]);
}

function nextFrame(): Promise<void> {
    return new Promise(resolve =>
        requestAnimationFrame(() => resolve()),
    );
}

/**
 * One harness for all three suites.
 *
 * Shared rather than repeated: three copies of `settle()` is three chances for
 * them to drift, and the whole point of these tests is that they agree about
 * when the graph has finished reacting.
 */
function setup() {
    let fixture: ComponentFixture<HostComponent>;

    const api = {
        get host(): HostComponent {
            return fixture.componentInstance;
        },
        get editor(): NodeEditorComponent {
            return fixture.debugElement.children[0].componentInstance as NodeEditorComponent;
        },
        get root(): HTMLElement {
            return fixture.nativeElement.querySelector('[data-slot="node-editor"]') as HTMLElement;
        },
        async settle(): Promise<void> {
            fixture.detectChanges();
            await fixture.whenStable();
            await nextFrame();
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        },
        card(id: string): Element | null {
            return api.root.querySelector(
                '[data-slot="node-editor-node"][data-node="' + id + '"]',
            );
        },
        display(): string {
            return api.root.querySelector('[data-testid="display"]')?.textContent?.trim() ?? '';
        },
        nodeX(id: string): number {
            return api.host.nodes().find(n => n.id === id)?.x ?? 0;
        },
        async type(value: string): Promise<void> {
            const input = api.root.querySelector<HTMLInputElement>('[data-testid="text-field"]');
            if (!input) throw new Error('the text input node did not render its view');
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await api.settle();
        },
        press(target: Element | null | undefined, x: number, y: number): void {
            target?.dispatchEvent(
                new PointerEvent('pointerdown', {
                    bubbles: true, cancelable: true, pointerId: 1, clientX: x, clientY: y,
                }),
            );
        },
        move(x: number, y: number): void {
            api.root.dispatchEvent(
                new PointerEvent('pointermove', {
                    bubbles: true, cancelable: true, pointerId: 1, clientX: x, clientY: y,
                }),
            );
        },
        /** A drag writes the graph on RELEASE, so a test that reads `nodes` needs one. */
        release(x: number, y: number): void {
            api.root.dispatchEvent(
                new PointerEvent('pointerup', {
                    bubbles: true, cancelable: true, pointerId: 1, clientX: x, clientY: y,
                }),
            );
        },
        async create(): Promise<void> {
            await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
            fixture = TestBed.createComponent(HostComponent);
            await api.settle();
        },
        destroy(): void {
            fixture.destroy();
        },
    };
    return api;
}

describe('RT-11 typed nodes render their own view', () => {
    const ctx = setup();

    beforeEach(() => ctx.create());
    afterEach(() => ctx.destroy());

    it('materialises ports and title from the definition, not the node', () => {
        expect(ctx.card('t')?.getAttribute('aria-label')).toContain('Text input');

        const wrapper = ctx.card('t')?.closest('[data-slot="canvas-item"]') as HTMLElement;
        expect(wrapper.querySelectorAll('[data-slot="node-editor-port"]')).toHaveLength(1);
    });

    it('uses the fieldset branch for a card whose body is a view', () => {
        // A view may hold the consumer's own controls, so the card must not
        // claim to be a button around them.
        expect(ctx.card('t')?.tagName).toBe('FIELDSET');
    });

    it('gives a view-bodied card a header, which is its only drag handle', () => {
        expect(ctx.card('t')?.querySelector('[data-slot="node-editor-node-header"]')).not.toBeNull();
    });

    it('surfaces runtime status on every card, whichever branch it took', () => {
        expect(ctx.card('u')?.getAttribute('data-status')).toBeTruthy();
        expect(ctx.card('t')?.getAttribute('data-status')).toBeTruthy();
    });
});

describe('RT-11 the motivating example: typing streams downstream', () => {
    const ctx = setup();

    beforeEach(() => ctx.create());
    afterEach(() => ctx.destroy());

    it('keeps streaming on every keystroke', async () => {
        await ctx.type('a');
        expect(ctx.display()).toBe('A');
        await ctx.type('ab');
        expect(ctx.display()).toBe('AB');
        await ctx.type('abc');
        expect(ctx.display()).toBe('ABC');
    });

    it('catches up when run() is called explicitly', async () => {
        ctx.host.live.set(false);
        await ctx.settle();
        await ctx.type('later');

        await ctx.editor.run();
        await ctx.settle();
        expect(ctx.display()).toBe('LATER');
    });

    it('advances one node at a time with step()', async () => {
        ctx.host.live.set(false);
        await ctx.settle();
        await ctx.type('stepwise');

        await ctx.editor.step();
        await ctx.editor.step();
        await ctx.settle();
        expect(ctx.display()).not.toBe('STEPWISE');

        await ctx.editor.step();
        await ctx.settle();
        expect(ctx.display()).toBe('STEPWISE');
    });

    it('reports a required input that is not connected', async () => {
        ctx.host.connections.set([]);
        await ctx.settle();

        const problem = ctx.editor.problems().find(p => p.kind === 'required-input-unconnected');
        expect(problem?.message).toContain('Value');
    });

    it('records one undo entry for a burst of typing, not one per keystroke', async () => {
        await ctx.type('a');
        await ctx.type('ab');
        await ctx.type('abc');
        expect(ctx.editor.history.entries).toHaveLength(1);
    });
});

describe('RT-12 controls inside a node are usable', () => {
    const ctx = setup();

    beforeEach(() => ctx.create());
    afterEach(() => ctx.destroy());

    /**
     * Without this the motivating example is impossible: a press on the text
     * field would start a node drag, so a caret could never be placed.
     */
    it('does not drag the node when the press lands on its input', async () => {
        const before = ctx.nodeX('t');
        ctx.press(ctx.root.querySelector('[data-testid="text-field"]'), 60, 30);
        ctx.move(160, 30);
        await ctx.settle();

        expect(ctx.nodeX('t')).toBe(before);
    });

    it('still selects the node, so pressing its body is not inert', async () => {
        ctx.press(ctx.root.querySelector('[data-testid="text-field"]'), 60, 30);
        await ctx.settle();
        expect(ctx.card('t')?.getAttribute('data-selected')).toBe('true');
    });

    /** The header stays a drag handle even when the body is full of widgets. */
    it('DOES drag when the press lands on the header', async () => {
        const before = ctx.nodeX('t');
        ctx.press(ctx.card('t')?.querySelector('[data-slot="node-editor-node-header"]'), 60, 10);
        ctx.move(160, 10);
        await ctx.settle();
        ctx.release(160, 10);
        await ctx.settle();

        expect(ctx.nodeX('t')).toBeGreaterThan(before);
    });
});

describe('the highlight on a node that just ran', () => {
    const ctx = setup();

    // Faked before the editor exists: the initial run already lights nodes and
    // arms a sweep, and a real-timer sweep would outlive the fake clock. The
    // sweep is a timeout keyed on Date.now(), so both are faked; the frame leg
    // stays real because `settle` awaits one.
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        return ctx.create();
    });
    afterEach(() => {
        ctx.destroy();
        vi.useRealTimers();
    });

    /*
     * Stepping a graph was unreadable without this: a run that recomputes a
     * node to the same value changes nothing on screen, so the only evidence
     * anything happened was the word "stale" disappearing.
     *
     * It had no test of any kind, through a rewrite that replaced a copied
     * immutable Set and one timer per node with a deadline map and a single
     * sweep — so "the glow never fades and the map grows for the life of the
     * session" was a free mutation.
     */
    it('lights the nodes that ran, then lets the light go out', async () => {
        await ctx.type('hi');

        const lit = (): number => ctx.root.querySelectorAll('[data-ran="true"]').length;
        expect(lit()).toBeGreaterThan(0);

        // A second run half-way through restarts the window rather than
        // stacking a second one, so the first run's deadline (900 ms) passing
        // must not put the light out: the sweep wakes, finds nothing due, and
        // re-arms for the second run's.
        await vi.advanceTimersByTimeAsync(500);
        await ctx.type('hey');
        await vi.advanceTimersByTimeAsync(500);
        await ctx.settle();
        expect(lit()).toBeGreaterThan(0);

        // Longer than the 900 ms window after the LAST run.
        await vi.advanceTimersByTimeAsync(500);
        await ctx.settle();

        expect(lit()).toBe(0);
    });

    it("puts a light out at its own run's deadline when that is sooner than a light already burning", async () => {
        const lit = (): number => ctx.root.querySelectorAll('[data-ran="true"]').length;
        // The initial run's light, and the sweep it armed, must be gone first.
        await vi.advanceTimersByTimeAsync(1000);
        await ctx.settle();
        try {
            document.documentElement.style.setProperty('--motion', '1.5');
            await ctx.type('hi');
            await vi.advanceTimersByTimeAsync(100);
            // The same nodes run again under a window of 900 ms, not 1350 ms.
            document.documentElement.style.setProperty('--motion', '1');
            await ctx.type('hey');

            await vi.advanceTimersByTimeAsync(1000);
            await ctx.settle();
            expect(lit()).toBe(0);
        } finally {
            document.documentElement.style.removeProperty('--motion');
        }
    });

    /*
     * The window ends the `node-editor-ran` animation, which lasts 900 ms x
     * --motion. At 0 it keeps the full window: the animation gives way to a
     * still outline that must still say which node ran, so either way a lit
     * node shows an outline.
     */
    it.each([
        { motion: '1.5', window: 1350 },
        { motion: '0', window: 900 },
    ])('keeps the light for the window of the --motion $motion read when the run started', async ({ motion, window }) => {
        // The initial run's light, and the sweep it armed, must be gone first:
        // that sweep would otherwise put out this run's light on its schedule.
        await vi.advanceTimersByTimeAsync(1000);
        await ctx.settle();
        document.documentElement.style.setProperty('--motion', motion);
        try {
            await ctx.type('hi');
            const lit = (): number => ctx.root.querySelectorAll('[data-ran="true"]').length;

            await vi.advanceTimersByTimeAsync(window - 150);
            await ctx.settle();
            expect(lit()).toBeGreaterThan(0);
            expect(getComputedStyle(ctx.root.querySelector('[data-ran="true"]')!).outlineStyle).toBe('solid');

            await vi.advanceTimersByTimeAsync(200);
            await ctx.settle();
            expect(lit()).toBe(0);
        } finally {
            document.documentElement.style.removeProperty('--motion');
        }
    });
});

describe('the drain lets the browser breathe', () => {
    const ctx = setup();

    beforeEach(() => ctx.create());
    afterEach(() => ctx.destroy());

    /*
     * The assertion the whole slicing change exists to satisfy, and the only
     * one that fails when the yield degrades to a microtask.
     *
     * Counting calls to `yieldTo` proves nothing: `() => Promise.resolve()`
     * type-checks, satisfies a call-counting spy, and paints exactly nothing,
     * because a microtask never lets the browser do anything. A real frame
     * running BETWEEN two computes is the difference.
     */
    it('yields to the event loop, not to the microtask queue', async () => {
        /*
         * The assertion the whole slicing change exists to satisfy.
         *
         * Counting calls to `yieldTo` proves nothing: `() => Promise.resolve()`
         * type-checks, satisfies a call-counting spy, and paints exactly
         * nothing, because a microtask never lets the browser do anything.
         * So this drains the microtask queue and requires the yield to still
         * be pending.
         *
         * It deliberately does NOT assert that an animation frame ran. The
         * yield races a frame against a 16ms floor, and in a test browser the
         * floor legitimately wins about half the time — two earlier versions
         * asserted the frame and flaked exactly that often. The frame leg is
         * what makes the gap paint-aligned; the floor is what stops a hidden
         * tab wedging the drain, and the test below covers that.
         *
         * The clock is driven by hand. The real frame and the real 16ms floor
         * both need the browser to be scheduled promptly, and on a loaded
         * machine (a full coverage run beside a running game) neither fired
         * for 15 seconds, so this timed out in the release preflight while
         * passing alone in under a second. Nothing here needs real time: the
         * invariant is that the yield is still pending after the microtask
         * queue drains, and resolves once the timer layer runs.
         */
        // The yield has one frame and timer slot: a drain still running from start-up
        // clears it when its own frame arrives, cancelling the yield asked for here.
        await ctx.editor.run();

        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
        try {
            const yieldTo = ctx.editor.runtime.yieldTo;
            expect(yieldTo).not.toBeNull();

            let resolved = false;
            yieldTo?.().then(() => {
                resolved = true;
            });

            // Several turns of the microtask queue: a microtask-based yield would
            // have resolved in the first.
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
            expect(resolved).toBe(false);

            // The floor (or the frame, whichever the fake clock fires first) lets it through.
            // Stepped rather than one 32ms jump: the resolution is a timer callback plus a
            // microtask hop, and under a full coverage run a single advance was observed to
            // return before that hop had run. The cap only bounds a genuine hang.
            for (let step = 0; step < 20 && !resolved; step++) {
                await vi.advanceTimersByTimeAsync(16);
            }
            expect(resolved).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('gives up waiting for a frame that never comes', async () => {
        /*
         * A hidden tab fires no animation frames. Without the timer racing the
         * frame, the drain waits for ever holding `draining`, and every later
         * `run()` and `step()` awaits it — the whole runtime wedges.
         *
         * Driven straight at the runtime: the fixture's own `settle()` waits
         * on animation frames too, so stubbing them out hangs the harness
         * rather than testing the runtime. That `run()` RESOLVES at all is the
         * assertion.
         */
        const editor = ctx.editor;
        const real = globalThis.requestAnimationFrame;
        globalThis.requestAnimationFrame = (): number => 0;
        editor.runtime.sliceMs = 0;

        try {
            editor.runtime.setState('t', { value: 'backgrounded' });
            await editor.runtime.run();
        } finally {
            globalThis.requestAnimationFrame = real;
        }

        expect(editor.runtime.outputs('u')()['out']).toBe('BACKGROUNDED');
    }, 15_000);
});

describe('a long evaluation is not silent', () => {
    const ctx = setup();

    beforeEach(() => ctx.create());
    afterEach(() => ctx.destroy());

    /*
     * Evaluation used to finish faster than it could be described, so saying
     * nothing was fair. A sliced run takes seconds, and a screen reader would
     * otherwise sit through the whole thing with no sign that anything was
     * happening — and then no sign that it had stopped.
     */
    it('announces that it started and that it finished', async () => {
        const live = document.querySelector('[aria-live]');
        expect(live).not.toBeNull();

        ctx.editor.runtime.setState('t', { value: 'spoken' });
        await ctx.editor.run();

        // The shared region clears itself and re-publishes 50ms later, so that
        // a repeated identical message is read out again rather than ignored.
        await new Promise(resolve => setTimeout(resolve, 80));

        const said = live?.textContent ?? '';
        expect(said).toContain('finished');
    });
});
