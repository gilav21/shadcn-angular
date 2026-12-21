import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import type { ComponentFixture } from '@angular/core/testing';
import { anchorThreads, type DiffThread } from '../../lib/diff-review';
import type { DiffMessageCreateEvent } from './diff-viewer.types';
import {
    app,
    BOT,
    BROKEN_AGENT,
    BROKEN_PERSON,
    CART_NEW,
    CART_OLD,
    CLEAR,
    create,
    DANA,
    DISCOUNT,
    fallbackShown,
    GEMINI,
    GIL,
    message,
    PEOPLE,
    press,
    REVIEW,
    settled,
    threadEl,
    virtualReview,
    write,
} from './diff-viewer.review-fixtures';

/*
 * The review tests that need real layout, computed style or a virtual scroller: jsdom (the
 * portable leg, diff-viewer.review.spec.ts) has none of them.
 */
describe('DiffViewerComponent review threads', () => {
    it('sizes an inline thread to what the body shows: its client width, less a scrollbar or border', async () => {
        // Headless Chromium hides scrollbars; a border narrows the client area the same way a classic scrollbar does.
        const scrollbars = document.createElement('style');
        scrollbars.textContent = '[data-slot="diff-viewer-body"] { border-inline: 10px solid; }';
        document.head.append(scrollbars);
        onTestFinished(() => scrollbars.remove());
        const wide = `\n// ${'a long trailing comment '.repeat(30)}`;
        const fixture = create({ oldText: CART_OLD + wide, newText: CART_NEW + wide, threads: [DISCOUNT], mode: 'unified' });
        await settled(fixture);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await settled(fixture);
        const root = fixture.nativeElement as HTMLElement;
        const body = root.querySelector<HTMLElement>('[data-slot="diff-viewer-body"]');
        expect((body?.offsetWidth ?? 0) - (body?.clientWidth ?? 0)).toBe(20);
        expect(body?.scrollWidth).toBeGreaterThan(body?.clientWidth ?? 0);
        expect(root.querySelector('.diff-thread-line')?.getBoundingClientRect().width).toBe(body?.clientWidth);
    });

    /** T-8: the four D14 avatar classes, a picture that fails, and the app's own template. */
    it('draws a person round with picture or initials, and an agent square with the bot or its picture plus a badge', async () => {
        const avatars: DiffThread = {
            ...PEOPLE,
            id: 'avatars',
            messages: [
                message('a1', DANA, 'person with a picture'),
                message('a2', GIL, 'person without one'),
                message('a3', BOT, 'agent without one'),
                message('a4', GEMINI, 'agent with a picture'),
                message('a5', BROKEN_PERSON, 'person whose picture fails'),
                message('a6', BROKEN_AGENT, 'agent whose picture fails'),
            ],
        };
        const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: [avatars] });
        const root = fixture.nativeElement as HTMLElement;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root.querySelectorAll('img[data-slot="avatar-image"][style*="block"]')).toHaveLength(2);
        });
        await settled(fixture);
        const drawn = Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-avatar"]'), (avatar) => {
            const disc = avatar.querySelector<HTMLElement>('[data-slot="avatar"]');
            const img = avatar.querySelector<HTMLImageElement>('img');
            return {
                // A circle's radius is half its 24 px side or more; a rounded square's is a few pixels.
                square: disc ? Number.parseFloat(getComputedStyle(disc).borderRadius) < 12 : false,
                shows: img && getComputedStyle(img).display !== 'none' ? 'picture' : fallbackShown(avatar),
                badge: avatar.querySelector('[data-slot="diff-viewer-agent-badge"]') !== null,
            };
        });
        expect(drawn).toEqual([
            { square: false, shows: 'picture', badge: false },
            { square: false, shows: 'GA', badge: false },
            { square: true, shows: 'bot', badge: false },
            { square: true, shows: 'picture', badge: true },
            { square: false, shows: 'NP', badge: false },
            { square: true, shows: 'bot', badge: false },
        ]);
    });

    /** T-8: severity colours, as rendered, and the header's open-thread counts. */
    it('colours a thread and its line by severity, greys a resolved thread, and counts open threads by severity', () => {
        const fixture = create({ oldText: CART_OLD, newText: CART_NEW, threads: REVIEW, mode: 'unified' });
        const root = fixture.nativeElement as HTMLElement;
        const host = root.querySelector<HTMLElement>('[data-slot="diff-viewer"]');
        const colourOf = (value: string): string => {
            const probe = document.createElement('span');
            probe.style.color = value;
            host?.append(probe);
            const colour = getComputedStyle(probe).color;
            probe.remove();
            return colour;
        };
        const edge = (id: string): string => getComputedStyle(threadEl(root, id)?.querySelector('section') as Element).borderInlineStartColor;
        expect(edge('discount')).toBe(colourOf('var(--_sev-error)'));
        expect(edge('checkout')).toBe(colourOf('var(--_sev-warning)'));
        expect(edge('people')).toBe(colourOf('var(--_sev-none)'));
        expect(edge('clear')).toBe(colourOf('var(--_sev-resolved)'));
        expect(new Set([edge('discount'), edge('checkout'), edge('people'), edge('clear')]).size).toBe(4);

        const cell = (text: string): HTMLElement | undefined =>
            Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-line"]'))
                .find((line) => line.textContent?.trim() === text)
                ?.closest<HTMLElement>('[data-slot="diff-viewer-cell"]') ?? undefined;
        expect(getComputedStyle(cell('sum += line.quantity * line.unitPrice * (1 - line.discount);') as Element).boxShadow).toContain(
            colourOf('var(--_sev-error)'),
        );
        // An outdated thread points at nothing: its line is not marked.
        expect(getComputedStyle(cell('checkout(cartId: string) {') as Element).boxShadow).toBe('none');

        const counts = root.querySelector<HTMLElement>('[data-slot="diff-viewer-thread-counts"]');
        expect(counts?.querySelector('.sr-only')?.textContent).toBe('Open threads: Error 1, Warning 1, Other 1');
        expect(counts?.querySelector('[data-slot="diff-viewer-open-threads"]')?.textContent?.trim()).toBe('3 open');

        // Every thread resolved: the count still says so to a screen reader.
        fixture.componentRef.setInput('threads', [CLEAR]);
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="diff-viewer-thread-counts"] .sr-only')?.textContent).toBe('0 open');
        // A severity the viewer does not know, from an app's JSON, is none everywhere: counted, badged, coloured.
        // Beside an error thread on the same line, the error still colours the line.
        const critical: DiffThread = { ...PEOPLE, ...JSON.parse('{ "severity": "critical" }') };
        fixture.componentRef.setInput('threads', [critical, { ...PEOPLE, id: 'people-error', severity: 'error', state: 'resolved' }]);
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="diff-viewer-thread-counts"] .sr-only')?.textContent).toBe('Open threads: Other 1');
        expect([threadEl(root, 'people')?.dataset['mark'], threadEl(root, 'people')?.querySelector('[data-slot="diff-viewer-severity"]')]).toEqual(['none', null]);
        expect(edge('people')).toBe(colourOf('var(--_sev-none)'));
        fixture.componentRef.setInput('threads', [critical, { ...PEOPLE, id: 'people-error', severity: 'error' }]);
        fixture.detectChanges();
        expect(getComputedStyle(cell('sum += line.quantity * line.unitPrice;') as Element).boxShadow).toContain(colourOf('var(--_sev-error)'));
    });
});

describe('DiffViewerComponent review actions (controlled)', () => {
    it('moves the reader to the message a reply answers, and shows where a nested reply landed', async () => {
        const talk = Array.from({ length: 40 }, (...[, i]) => message(`t${i}`, i % 2 ? DANA : GIL, i ? `Message ${i}` : 'LGTM', i === 39 ? { replyTo: 't0' } : {}));
        const { fixture, root, events } = app();
        fixture.componentInstance.threads.set([{ ...PEOPLE, messages: talk }]);
        await settled(fixture);
        const [first, last] = ['t0', 't39'].map((id) => root.querySelector<HTMLElement>(`[data-message="${id}"]`));
        // With room in the row, the name is whole, however short the words quoted after it.
        const label = last?.querySelector('[data-slot="diff-viewer-answers"] span');
        expect(label?.scrollWidth).toBeLessThanOrEqual(label?.clientWidth ?? 0);
        const inView = (element: HTMLElement | null): boolean => {
            const rect = element?.getBoundingClientRect();
            return !!rect && rect.top >= -1 && rect.bottom <= innerHeight + 1;
        };
        last?.scrollIntoView();
        expect(inView(first)).toBe(false);
        press(fixture, last, 'diff-viewer-answers');
        expect(inView(first)).toBe(true);
        expect(document.activeElement).toBe(first);

        fixture.componentInstance.replyLayout.set('nested');
        fixture.detectChanges();
        press(fixture, first, 'diff-viewer-reply-to-message');
        root.querySelector('[data-slot="diff-viewer-composer"]')?.scrollIntoView();
        write(fixture, root, 'Merged.');
        const posted = (events()[0][1] as DiffMessageCreateEvent).message;
        fixture.componentInstance.threads.set([{ ...PEOPLE, messages: [...talk, { ...posted, id: 'mine' }] }]);
        await settled(fixture);
        expect(inView(root.querySelector('[data-message="mine"]'))).toBe(true);
    });

    it('scrolls a virtual body to the message a reply answers in a rail thread taller than it', async () => {
        const { fixture, root, scroll } = await virtualReview();
        const talk = Array.from({ length: 40 }, (...[, i]) => message(`t${i}`, i % 2 ? DANA : GIL, `Message ${i}`, i === 39 ? { replyTo: 't0' } : {}));
        const [thread] = fixture.componentInstance.threads();
        fixture.componentRef.setInput('threadLayout', 'rail');
        fixture.componentRef.setInput('autoInlineBelow', 0);
        fixture.componentRef.setInput('threads', [{ ...thread, messages: talk }]);
        await scroll('start');
        const port = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]');
        const [first, last] = ['t0', 't39'].map((id) => root.querySelector<HTMLElement>(`[data-slot="diff-viewer-rail"] [data-message="${id}"]`));
        const top = (): number => (first?.getBoundingClientRect().top ?? NaN) - (port?.getBoundingClientRect().top ?? NaN);
        port?.scrollTo({ top: (last?.getBoundingClientRect().top ?? 0) - port.getBoundingClientRect().top });
        port?.dispatchEvent(new Event('scroll'));
        await settled(fixture);
        expect(top()).toBeLessThan(0);
        press(fixture, last, 'diff-viewer-answers');
        expect(top()).toBeGreaterThanOrEqual(-1);
    });

    it('keeps an open reply and its text when a virtualized thread scrolls away and back, without taking focus', async () => {
        const { fixture, root, scroll } = await virtualReview();
        press(fixture, threadEl(root, 'virtual'), 'diff-viewer-reply');
        const field = threadEl(root, 'virtual')?.querySelector('textarea');
        if (!field) throw new Error('no composer');
        field.value = 'Half a thought';
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await scroll('end');
        expect(threadEl(root, 'virtual')).toBeNull();
        (document.activeElement as HTMLElement | null)?.blur();
        await scroll('start');
        expect(threadEl(root, 'virtual')?.querySelector('textarea')?.value).toBe('Half a thought');
        expect(document.activeElement).toBe(document.body);

        // A draft returns only to its own thread: not to another file's thread under the same id, and
        // not once the app has removed its thread.
        const [own] = fixture.componentInstance.threads();
        const reopen = async (threads: readonly DiffThread[]): Promise<HTMLTextAreaElement | null | undefined> => {
            await scroll('end');
            fixture.componentRef.setInput('threads', threads);
            await settled(fixture);
            await scroll('start');
            return threadEl(root, 'virtual')?.querySelector('textarea');
        };
        const other = { ...own, messages: DISCOUNT.messages };
        expect(await reopen([other])).toBeNull();
        // Nor when the app gives the thread in view another's under its id: a linter's log numbers its
        // findings per file and dates them alike. The same thread, moved or with its code read anew, keeps it.
        const type = async (text: string): Promise<void> => {
            press(fixture, threadEl(root, 'virtual'), 'diff-viewer-reply');
            await settled(fixture);
            const reply = threadEl(root, 'virtual')?.querySelector('textarea');
            if (!reply) throw new Error('no composer');
            reply.value = text;
            reply.dispatchEvent(new Event('input'));
            fixture.detectChanges();
        };
        const shownAfter = async (thread: DiffThread): Promise<string | undefined> => {
            fixture.componentRef.setInput('threads', [thread]);
            await settled(fixture);
            return threadEl(root, 'virtual')?.querySelector('textarea')?.value;
        };
        const [first] = other.messages;
        await type('For this file');
        expect(await shownAfter({ ...other, messages: [{ ...first, body: 'Edited by its author.' }] })).toBe('For this file');
        const edited = { ...first, body: 'Edited by its author.' };
        const onNewCode = { ...other, anchor: { ...other.anchor, text: 'const read = "anew";' } };
        expect(await shownAfter({ ...onNewCode, messages: [edited] })).toBe('For this file');
        // A log without times is dated anew by each read; the first message can be deleted.
        const reread = { ...edited, createdAt: '2026-12-20T08:00:00Z' };
        const answer = { ...edited, id: 'answer', body: 'Agreed.' };
        expect(await shownAfter({ ...onNewCode, messages: [reread, answer] })).toBe('For this file');
        expect(await shownAfter({ ...onNewCode, messages: [answer] })).toBe('For this file');
        // A teammate's push moved the commented line and changed it.
        const pushed = { ...other, anchor: { ...other.anchor, startLine: 6, endLine: 6, text: 'const pushed = true;' } };
        expect(await shownAfter({ ...pushed, messages: [answer] })).toBe('For this file');
        const otherFile = { ...other, anchor: { ...other.anchor, text: 'of another file' } };
        expect(await shownAfter({ ...otherFile, messages: [{ ...answer, body: 'Another finding.' }] })).toBeUndefined();
        press(fixture, threadEl(root, 'virtual'), 'diff-viewer-reply');
        expect(threadEl(root, 'virtual')?.querySelector('textarea')?.value).toBe('');
        await reopen([]);
        expect(await reopen([other])).toBeNull();
    });

    it('pulls nothing back when a thread the virtual body recycled while it held focus is hidden later', async () => {
        const { fixture, root, scroll } = await virtualReview();
        threadEl(root, 'virtual')?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-resolve"] button')?.focus();
        await scroll('end');
        fixture.componentRef.setInput('threadFilter', 'resolved');
        await scroll('end');
        expect(document.activeElement).toBe(document.body);
    });
});

describe('DiffViewerComponent new threads', () => {
    const composer = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-slot="diff-viewer-new-thread"]');

    /** F2 groundwork: an app opens the composer on a range of its own. */
    it('opens a new thread on a range the app names, far down a virtualized body, and keeps its text while it scrolls away', async () => {
        const { fixture, root, scroll } = await virtualReview();
        // A range the diff does not hold opens nothing: lines past its end, columns past a line's
        // end, or a span that ends before it starts.
        fixture.componentInstance.startThread({ side: 'new', startLine: 1199, endLine: 1201 });
        fixture.componentInstance.startThread({ side: 'new', startLine: 1190, endLine: 1191, startColumn: 4, endColumn: 99 });
        fixture.componentInstance.startThread({ side: 'new', startLine: 1190, endLine: 1190, startColumn: 13, endColumn: 4 });
        await settled(fixture);
        expect(composer(root)).toBeNull();
        fixture.componentInstance.startThread({ side: 'new', startLine: 1190, endLine: 1192, startColumn: 13, endColumn: 4 });
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(document.activeElement).toBe(composer(root)?.querySelector('textarea'));
        });
        expect(composer(root)?.getAttribute('aria-label')).toBe('New comment on new lines 1190–1192');
        const field = composer(root)?.querySelector('textarea');
        if (!field) throw new Error('no composer');
        field.value = 'These three could be one table.';
        field.dispatchEvent(new Event('input'));
        await scroll('start');
        expect(composer(root)).toBeNull();
        await scroll('end');
        expect(composer(root)?.querySelector('textarea')?.value).toBe('These three could be one table.');
    });
});

/** UC-14: the keyboard starts a thread on any line, through one roving tab stop in the gutter. */
describe('DiffViewerComponent gutter tab stop', () => {
    const OLD = ['import a', 'const b = 1;', 'const c = 2;', 'const d = 3;', 'const e = 4;', 'export { b };'].join('\n');
    // Line 3 modified, line 5 added, and a last line with no old side.
    const NEW = ['import a', 'const b = 1;', 'const c = 20;', 'const d = 3;', 'const x = 9;', 'const e = 4;', 'export { b };', 'export { c };'].join('\n');
    const focused = (): string | null | undefined => document.activeElement?.getAttribute('aria-label');
    const focusedSide = (): string | undefined => document.activeElement?.closest<HTMLElement>('[data-slot="diff-viewer-cell"]')?.dataset['side'];
    const stops = (root: HTMLElement): (string | null)[] =>
        Array.from(root.querySelectorAll('[data-slot="diff-viewer-add-comment"][tabindex="0"]'), (button) => button.getAttribute('aria-label'));
    const painted = (button: Element | null): boolean => {
        const box = (button as HTMLElement).getBoundingClientRect();
        return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === button;
    };
    const key = async (fixture: ComponentFixture<unknown>, keys: string, expected: () => unknown, value: unknown): Promise<void> => {
        await userEvent.keyboard(keys);
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(expected()).toBe(value);
        });
    };
    /** The small diff, in `mode`, with Next pressed once and Tab into its first change's "+". */
    async function atFirstChange(mode: 'split' | 'unified'): Promise<{ fixture: ComponentFixture<unknown>; root: HTMLElement }> {
        const fixture = create({ oldText: OLD, newText: NEW, mode, collapseUnchanged: false, commentable: true, currentUser: GIL });
        await settled(fixture);
        const root = fixture.nativeElement as HTMLElement;
        // Before any navigation the diff's first "+" is the stop, the only one, and resting it is
        // not drawn over its line. Split starts on the old side; unified's unchanged line on the new.
        expect(stops(root)).toEqual([mode === 'split' ? 'Comment on line 1 of the original' : 'Comment on line 1']);
        expect(painted(root.querySelector('[data-slot="diff-viewer-add-comment"][tabindex="0"]'))).toBe(false);
        press(fixture, root, 'diff-viewer-next');
        await settled(fixture);
        await userEvent.tab();
        expect(focused()).toBe('Comment on line 3 of the original');
        return { fixture, root };
    }

    it('moves the split stop down its column with ↑/↓/Home/End, across with ←/→ in screen order, painted once focused', async () => {
        const { fixture, root } = await atFirstChange('split');
        await key(fixture, '{ArrowRight}', focused, 'Comment on line 3');
        await key(fixture, '{ArrowLeft}', focused, 'Comment on line 3 of the original');
        // Right to left, the old side is on the right.
        fixture.componentRef.setInput('locale', 'he');
        await settled(fixture);
        await key(fixture, '{ArrowLeft}', focusedSide, 'new');
        await key(fixture, '{ArrowRight}', focusedSide, 'old');
        fixture.componentRef.setInput('locale', 'en');
        await settled(fixture);
        // The old column: an added line has no old "+" and is passed over, the last line too.
        await key(fixture, '{ArrowDown}', focused, 'Comment on line 4 of the original');
        await key(fixture, '{ArrowDown}', focused, 'Comment on line 5 of the original');
        await key(fixture, '{ArrowUp}', focused, 'Comment on line 4 of the original');
        await key(fixture, '{End}', focused, 'Comment on line 6 of the original');
        await key(fixture, '{Home}', focused, 'Comment on line 1 of the original');
        const button = document.activeElement as HTMLElement;
        expect([button.matches(':focus-visible'), painted(button)]).toEqual([true, true]);
        expect(stops(root)).toEqual(['Comment on line 1 of the original']);
    });

    it('moves the stop to the change navigation goes to, and to a "+" the pointer presses', async () => {
        const { fixture, root } = await atFirstChange('split');
        await key(fixture, '{Home}', focused, 'Comment on line 1 of the original');
        // The added line's only "+".
        press(fixture, root, 'diff-viewer-next');
        await settled(fixture);
        await userEvent.tab();
        expect(focused()).toBe('Comment on line 5');
        const pressed = root.querySelector<HTMLElement>('[data-slot="diff-viewer-cell"][data-old-line="4"] [data-slot="diff-viewer-add-comment"]');
        if (!pressed) throw new Error('no "+" on line 4');
        await userEvent.hover(pressed.closest('[data-slot="diff-viewer-row"]') as HTMLElement);
        await userEvent.click(pressed);
        await settled(fixture);
        expect(stops(root)).toEqual(['Comment on line 4 of the original']);
        // Safari focuses no pressed button: the press alone moves the stop.
        root.querySelector('[data-slot="diff-viewer-cell"][data-old-line="5"] [data-slot="diff-viewer-add-comment"]')?.dispatchEvent(
            new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }),
        );
        await settled(fixture);
        expect(stops(root)).toEqual(['Comment on line 5 of the original']);
    });

    it('moves the unified stop down its one column, whatever each line\'s side, and Enter starts the thread there', async () => {
        const { fixture, root } = await atFirstChange('unified');
        await key(fixture, '{ArrowDown}', focused, 'Comment on line 3');
        await key(fixture, '{ArrowDown}', focused, 'Comment on line 4');
        await key(fixture, '{ArrowDown}', focused, 'Comment on line 5');
        expect(stops(root)).toEqual(['Comment on line 5']);
        await userEvent.keyboard('{Enter}');
        await settled(fixture);
        expect(root.querySelector('[data-slot="diff-viewer-new-thread"]')?.getAttribute('aria-label')).toBe('New comment on new line 5');
    });

    it('scrolls a virtual body to a "+" it has not rendered, and keeps a stop on screen when scrolled away from it', async () => {
        const { fixture, root, scroll } = await virtualReview();
        // Tab onto the resting stop, then scroll two lines: the focused "+" stays the stop.
        const port = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]');
        port?.focus();
        await userEvent.tab();
        expect(focused()).toBe('Comment on line 1 of the original');
        port?.scrollTo({ top: 40 });
        port?.dispatchEvent(new Event('scroll'));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await settled(fixture);
        expect([focused(), stops(root)]).toEqual(['Comment on line 1 of the original', ['Comment on line 1 of the original']]);
        press(fixture, root, 'diff-viewer-next');
        await settled(fixture);
        await userEvent.tab();
        expect(focused()).toBe('Comment on line 3 of the original');
        await key(fixture, '{End}', focused, 'Comment on line 1200 of the original');
        await key(fixture, '{ArrowUp}', focused, 'Comment on line 1199 of the original');
        await key(fixture, '{Home}', focused, 'Comment on line 1 of the original');
        await scroll('end');
        const [resting] = stops(root);
        expect(Number(/line (\d+) of/.exec(resting ?? '')?.[1])).toBeGreaterThan(1100);
        fixture.destroy();

        // A window of threads, a run longer than the virtual body renders past the screen: the stop
        // is a "+" rendered above them, not one past the window.
        const long = Array.from({ length: 1200 }, (...[, i]) => `export const setting${i} = ${i};`);
        const changed = long.map((line, i) => (i === 599 ? 'export const setting599 = 0;' : line));
        const run = Array.from({ length: 100 }, (...[, i]): DiffThread => ({ ...PEOPLE, id: `run-${i}`, anchor: { side: 'new', startLine: 600, endLine: 600, text: changed[599] } }));
        const threads = create({ oldText: long.join('\n'), newText: changed.join('\n'), collapseUnchanged: false, threads: run, commentable: true, currentUser: GIL });
        await settled(threads);
        const threadsRoot = threads.nativeElement as HTMLElement;
        for (let step = 0; step < 3; step++) press(threads, threadsRoot, 'diff-viewer-next-thread');
        await vi.waitFor(async () => {
            await settled(threads);
            expect(document.activeElement).toBe(threadEl(threadsRoot, 'run-2')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        });
        expect(threadsRoot.querySelector('[data-slot="diff-viewer-row"][data-line] [data-slot="diff-viewer-cell"][data-new-line="601"]')).toBeNull();
        const [above] = stops(threadsRoot);
        expect(Number(/line (\d+)/.exec(above ?? '')?.[1])).toBeLessThanOrEqual(600);
    });
});

describe('DiffViewerComponent suggestions', () => {
    /** UC-19, D13 */
    it('draws Accept as an outline button with a green accent, not the primary button, and Decline as plain outline', () => {
        const { root } = app();
        const thread = threadEl(root, 'discount');
        const style = (slot: string): CSSStyleDeclaration => getComputedStyle(thread?.querySelector(`[data-slot="${slot}"] button, button[data-slot="${slot}"]`) as Element);
        const colourOf = (value: string): string => {
            const probe = document.createElement('span');
            probe.style.color = value;
            thread?.append(probe);
            const colour = getComputedStyle(probe).color;
            probe.remove();
            return colour;
        };
        const accept = style('diff-viewer-accept');
        expect(accept.color).toBe(colourOf('color-mix(in oklab, var(--_sev-resolved) 70%, var(--foreground))'));
        expect(accept.borderTopColor).toBe(colourOf('color-mix(in oklab, var(--_sev-resolved) 55%, var(--border))'));
        expect(accept.backgroundColor).not.toBe(colourOf('var(--primary)'));
        const decline = style('diff-viewer-decline');
        expect(decline.borderTopColor).toBe(colourOf('var(--input)'));
        expect(decline.color).toBe(colourOf('var(--foreground)'));
    });
});

describe('DiffViewerComponent thread navigation and filter', () => {
    it('lands on a thread far down a virtualized body', async () => {
        const long = Array.from({ length: 1500 }, (...[, i]) => `export const setting${i} = ${i};`);
        const changed = long.map((line, i) => (i === 1399 ? 'export const setting1399 = 0;' : line));
        // An app's thread id may be anything, even one the viewer uses for a thread being started.
        const far: DiffThread = { ...PEOPLE, id: 'new-thread', anchor: { side: 'new', startLine: 1400, endLine: 1400, text: changed[1399] } };
        const fixture = create({ oldText: long.join('\n'), newText: changed.join('\n'), collapseUnchanged: false, threads: [far], commentable: true, currentUser: GIL });
        await settled(fixture);
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('[data-slot="diff-viewer-body"]')?.hasAttribute('data-virtual')).toBe(true);
        expect(threadEl(root, 'new-thread')).toBeNull();
        fixture.componentInstance.startThread({ side: 'new', startLine: 2, endLine: 2 });
        await settled(fixture);
        press(fixture, root, 'diff-viewer-next-thread');
        await vi.waitFor(async () => {
            await settled(fixture);
            expect(document.activeElement).toBe(threadEl(root, 'new-thread')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        });
    });
});

describe('DiffViewerComponent review performance', () => {
    /** 20,000 lines, a change every 100, and 500 threads down the new side: on changed and unchanged lines, every severity, some resolved. */
    function bigReview(): { oldText: string; newText: string; threads: DiffThread[] } {
        const before = Array.from({ length: 20_000 }, (...[, i]) => `    const value${i} = compute(${i}, options.scale * ${i % 97});`);
        const after = before.map((line, i) => (i % 100 === 37 ? line.replace('compute', 'computeFast') : line));
        const threads = Array.from({ length: 500 }, (...[, n]): DiffThread => {
            const line = n * 40 + (n % 2 === 0 ? 38 : 5);
            return {
                id: `t${n}`,
                anchor: { side: 'new', startLine: line, endLine: line, text: after[line - 1] },
                severity: (['error', 'warning', 'info', undefined] as const)[n % 4],
                state: n % 5 === 0 ? 'resolved' : 'open',
                messages: [message(`t${n}-1`, BOT, `Note ${n}: **check** this.`), message(`t${n}-2`, GIL, 'Will do.')],
            };
        });
        return { oldText: before.join('\n'), newText: after.join('\n'), threads };
    }
    const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const elapsed = async (run: () => unknown): Promise<number> => {
        const started = performance.now();
        await run();
        return performance.now() - started;
    };
    const best = async (times: number, run: () => unknown): Promise<number> => {
        let fastest = Infinity;
        for (let i = 0; i < times; i++) fastest = Math.min(fastest, await elapsed(run));
        return fastest;
    };

    /**
     * T-13, UC-16, §3.2. Measured 2026-12-14 (Chromium, this machine): anchoring 2.5–9 ms, first
     * render 75–380 ms (the 20k-line diff included), a one-thread update 4–5 ms of work, a scroll
     * 20–65 ms with two frames, the rail's measure under 1 ms. Bounds leave headroom for a loaded
     * machine; a scan of the text per thread, or rendering every thread, breaks them by far.
     */
    it('keeps a 20k-line diff with 500 threads inside the budget, inline and in the rail', async () => {
        const { oldText, newText, threads } = bigReview();
        expect(await best(5, () => anchorThreads(threads, { oldText, newText })), 'anchoring 500 threads').toBeLessThan(20);

        for (const layout of ['inline', 'rail'] as const) {
            let fixture!: ReturnType<typeof create>;
            const first = await elapsed(async () => {
                fixture = create({ oldText, newText, threads, commentable: true, currentUser: GIL, threadLayout: layout, autoInlineBelow: 0 });
                await settled(fixture);
            });
            expect(first, `${layout}: first render`).toBeLessThan(2_000);
            const root = fixture.nativeElement as HTMLElement;
            const port = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]');
            expect(port, `${layout}: virtualized`).not.toBeNull();
            const rendered = (): [number, number] => [
                root.querySelectorAll('[data-slot="diff-viewer-row"]').length,
                root.querySelectorAll('[data-slot="diff-viewer-thread"]').length,
            ];
            expect(rendered()[0]).toBeLessThanOrEqual(300);
            expect(rendered()[1]).toBeGreaterThan(0);
            expect(rendered()[1], `${layout}: only visible threads render`).toBeLessThanOrEqual(50);

            // An agent streams into one thread: the update costs that thread, not the 500.
            let chunk = 0;
            const update = await best(10, () => {
                chunk++;
                fixture.componentRef.setInput(
                    'threads',
                    threads.map((thread, n) => (n === 1 ? { ...thread, messages: [...thread.messages, message('s', BOT, 'Looking '.repeat(chunk), { status: 'streaming' })] } : thread)),
                );
                fixture.detectChanges();
            });
            expect(update, `${layout}: one thread updated`).toBeLessThan(50);
            expect(threadEl(root, 't1')?.textContent).toContain('Looking '.repeat(chunk).trim());

            for (const at of [0.5, 0.9]) {
                const scrolled = await elapsed(async () => {
                    if (port) port.scrollTop = port.scrollHeight * at;
                    port?.dispatchEvent(new Event('scroll'));
                    await settled(fixture);
                    await nextFrame();
                });
                expect(scrolled, `${layout}: scroll to ${at}`).toBeLessThan(500);
                expect(rendered()[0]).toBeLessThanOrEqual(300);
                expect(rendered()[1], `${layout}: threads at ${at}`).toBeLessThanOrEqual(50);
            }
            fixture.destroy();
        }
    }, 60_000);
});

describe('DiffViewerComponent review at 320 px', () => {
    afterEach(async () => {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
        await page.viewport(1024, 768);
    });

    /**
     * Painted elements in `scope` that reach past the viewport, or whose content does not fit them
     * (an ellipsis says so; a scroller lets the reader reach it, and what it holds is its own business).
     */
    function outside(scope: Element): string[] {
        const found: string[] = [];
        const name = (element: Element): string => `${element.tagName.toLowerCase()}[${(element as HTMLElement).dataset['slot'] ?? element.className}]`;
        const visit = (element: Element, top: boolean): void => {
            const rect = element.getBoundingClientRect();
            if (rect.width > 0 && (rect.left < -0.5 || rect.right > innerWidth + 0.5)) {
                found.push(`${name(element)} ${Math.round(rect.left)}..${Math.round(rect.right)}`);
            }
            const style = getComputedStyle(element);
            // Content wider than its box either spills past it or is cut off; a scroller lets the reader
            // reach it only if a keyboard can focus it (axe's scrollable-region-focusable), an ellipsis
            // says so (never on a flex or grid box, which cuts its text without one). A screen-reader-only
            // text is a 1 px box by design, an inline box has no width of
            // its own, and an agent avatar badge overhangs its corner on purpose (D14).
            const scroller = style.overflowX === 'auto' || style.overflowX === 'scroll';
            const reachable = (scroller && (element as HTMLElement).tabIndex >= 0) || (style.textOverflow === 'ellipsis' && !/flex|grid/.test(style.display));
            const overhangs = element.matches('[data-slot="diff-viewer-avatar"]');
            if (!reachable && !overhangs && element.clientWidth > 1 && element.scrollWidth > element.clientWidth + 1) {
                found.push(`${name(element)} holds ${element.scrollWidth} in ${element.clientWidth}`);
            }
            // What a scroller holds is its own business; a box that only clips can hold a scroller.
            if (!top && scroller) return;
            for (const child of Array.from(element.children)) visit(child, false);
        };
        visit(scope, true);
        return found;
    }
    /** Buttons a finger cannot hit: shown, but under 44 px either way. */
    const small = (scope: Element): string[] =>
        Array.from(scope.querySelectorAll('button'))
            .filter((button) => {
                const rect = button.getBoundingClientRect();
                return rect.width > 0 && Math.min(rect.width, rect.height) < 44;
            })
            .map((button) => button.getAttribute('aria-label') ?? button.textContent?.trim() ?? '');

    /** T-11, UC-15 */
    it('keeps threads, the rail fallback, find and the copy bar on a 320 px phone, in scroll and wrap modes, at a finger\'s size', async () => {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await page.viewport(320, 700);
        // Long text where a phone has no room: an agent's product and model, a link it wrote, a selection quoted
        // from a whole line, the code an outdated thread was written against, and a suggested line.
        const longAgent = { ...BOT, agent: { product: 'Claude Code Enterprise Review', model: 'Opus 5.5 extended thinking' } };
        const longWord = `See ${'https://example.com/a-very-long-path-without-breaks/'.repeat(3)}`;
        const longCode = '  async checkout(cartId: string, options = { retries: 3, timeoutMs: 30_000, idempotencyKey: crypto.randomUUID() }) {';
        const longSuggestion = { text: '* (1 - Math.min(line.discount, MAX_STACKED_COUPON_DISCOUNT_PER_LINE))', state: 'open' as const };
        const threads = REVIEW.map((thread): DiffThread => {
            if (thread.id === 'discount') {
                const [first, ...rest] = thread.messages;
                return { ...thread, messages: [{ ...first, suggestion: longSuggestion }, ...rest, message('d5', longAgent, longWord, { replyTo: 'd1' })] };
            }
            return thread.id === 'checkout' ? { ...thread, anchor: { ...thread.anchor, text: longCode, startColumn: 2, endColumn: longCode.length } } : thread;
        });
        const fixture = create({
            oldText: CART_OLD,
            newText: CART_NEW,
            threads,
            commentable: true,
            currentUser: GIL,
            agents: [BOT, GEMINI],
            threadLayout: 'rail',
            autoUnifiedBelow: 640,
            wrap: false,
        });
        await settled(fixture);
        const root = fixture.nativeElement as HTMLElement;
        // The rail falls back inline on a phone.
        expect(root.querySelector('[data-slot="diff-viewer-rail"]')).toBeNull();
        expect(root.querySelectorAll('[data-slot="diff-viewer-thread-line"] [data-slot="diff-viewer-thread"]')).toHaveLength(4);

        press(fixture, threadEl(root, 'clear'), 'diff-viewer-thread-toggle');
        press(fixture, threadEl(root, 'discount'), 'diff-viewer-reply');
        press(fixture, root, 'diff-viewer-find-toggle');
        press(fixture, root, 'diff-viewer-next');
        await settled(fixture);
        await new Promise((resolve) => requestAnimationFrame(resolve));

        for (const [wrap, replyLayout] of [[false, 'quote'], [true, 'nested']] as const) {
            fixture.componentRef.setInput('wrap', wrap);
            fixture.componentRef.setInput('replyLayout', replyLayout);
            await settled(fixture);
            const scopes = [
                root.querySelector('ui-diff-viewer-header') ?? root,
                root.querySelector('[data-slot="diff-viewer-find"]'),
                // A copy bar spans the rows it sits between, which scroll sideways; its buttons stay on screen.
                ...Array.from(root.querySelectorAll('[data-slot="diff-viewer-change-actions"] > div')),
                ...Array.from(root.querySelectorAll('[data-slot="diff-viewer-thread"]')),
            ].filter((scope): scope is Element => scope !== null);
            expect(scopes.length, 'header, find, a copy bar per change, four threads').toBeGreaterThanOrEqual(7);
            expect(scopes.flatMap(outside), `wrap ${wrap}`).toEqual([]);
            expect(scopes.flatMap(small), `wrap ${wrap}`).toEqual([]);
            const kind = threadEl(root, 'discount')?.querySelector('[data-slot="diff-viewer-author-kind"] [data-slot="badge"]');
            expect(kind?.scrollWidth, 'an agent, its product and model fit the row').toBeLessThanOrEqual(kind?.clientWidth ?? 0);
            expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
        }
    });
});
