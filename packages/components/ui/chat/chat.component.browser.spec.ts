import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, afterEach } from 'vitest';
import { ChatListComponent, ChatMessageComponent } from './index';
import { AvatarComponent } from '../avatar';
import chatTemplate from './chat.component.html?raw';

/**
 * Browser-only: row alignment per role is layout, so it is asserted on the
 * rendered rects, which jsdom cannot produce. So is what the list scrolls to.
 */
@Component({
    imports: [ChatMessageComponent],
    template: `
        <div style="width: 600px">
            <ui-chat-message data-testid="user" role="user" content="Can you summarise the report?" />
            <ui-chat-message data-testid="assistant" role="assistant" avatarFallback="AI" content="Revenue grew 12%." />
            <ui-chat-message data-testid="system" role="system" content="Conversation archived" />
        </div>
        <div dir="rtl" style="width: 600px">
            <ui-chat-message data-testid="user-rtl" role="user" content="אפשר סיכום של הדוח?" />
            <ui-chat-message data-testid="assistant-rtl" role="assistant" avatarFallback="AI" content="ההכנסות גדלו ב-12%." />
        </div>
    `,
})
class RolesHostComponent {}

const rectsOf = (root: HTMLElement, testId: string) => {
    const message = root.querySelector(`[data-testid="${testId}"]`)!;
    return {
        row: message.querySelector('[data-slot="chat-message"]')!.getBoundingClientRect(),
        bubble: message.querySelector('[data-slot="chat-bubble"]')!.getBoundingClientRect(),
        avatar: message.querySelector('[data-slot="avatar"]')?.getBoundingClientRect(),
    };
};

async function renderRoles(): Promise<HTMLElement> {
    await TestBed.configureTestingModule({ imports: [RolesHostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(RolesHostComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

/** The avatar sits after the bubble in reading order: right of it in LTR, left of it in RTL. */
function expectAvatarAfterBubble(root: HTMLElement): void {
    const user = rectsOf(root, 'user');
    expect(user.avatar!.right).toBeCloseTo(user.row.right, 0);
    expect(user.avatar!.left).toBeGreaterThan(user.bubble.right);

    const userRtl = rectsOf(root, 'user-rtl');
    expect(userRtl.avatar!.left).toBeCloseTo(userRtl.row.left, 0);
    expect(userRtl.avatar!.right).toBeLessThan(userRtl.bubble.left);
}

describe('ChatMessageComponent layout (browser)', () => {
    it('aligns user messages to the end with the avatar after the bubble, assistant to the start, system centred', async () => {
        const root = await renderRoles();

        expectAvatarAfterBubble(root);

        const assistant = rectsOf(root, 'assistant');
        expect(assistant.avatar!.left).toBeCloseTo(assistant.row.left, 0);
        expect(assistant.bubble.left).toBeGreaterThan(assistant.avatar!.right);

        const assistantRtl = rectsOf(root, 'assistant-rtl');
        expect(assistantRtl.avatar!.right).toBeCloseTo(assistantRtl.row.right, 0);
        expect(assistantRtl.bubble.right).toBeLessThan(assistantRtl.avatar!.left);

        const system = rectsOf(root, 'system');
        expect(system.avatar).toBeUndefined();
        expect((system.bubble.left + system.bubble.right) / 2).toBeCloseTo((system.row.left + system.row.right) / 2, 0);
        expect(system.bubble.width).toBeLessThan(system.row.width - 100);
    });

    it('keeps the avatar after the bubble when the avatar is installed under another tag', async () => {
        // A CLI `--prefix acme` install renames the avatar's selector and its tag
        // in the chat template. Only the row's direct-child avatar matters to
        // `order-last`, so that is the one tag renamed here.
        TestBed.overrideComponent(AvatarComponent, { set: { selector: 'acme-avatar' } });
        TestBed.overrideComponent(ChatMessageComponent, {
            set: { templateUrl: undefined, template: chatTemplate.replaceAll(/(<\/?)ui-avatar(?=[\s/>])/g, '$1acme-avatar') },
        });
        const root = await renderRoles();

        expect(root.querySelector('[data-testid="user"] [data-slot="avatar"]')!.localName).toBe('acme-avatar');
        expectAvatarAfterBubble(root);
    });
});

@Component({
    imports: [ChatListComponent, ChatMessageComponent],
    template: `<ui-chat-list [autoScroll]="autoScroll"><ui-chat-message content="first" /></ui-chat-list>`,
})
class ListHostComponent {
    autoScroll = false;
}

/** Resize observations and scroll events are delivered with the rendering steps of a frame. */
const frames = async () => {
    for (let i = 0; i < 3; i++) await new Promise(resolve => requestAnimationFrame(resolve));
};

describe('ChatListComponent scrolling (browser)', () => {
    let fixture: ComponentFixture<ListHostComponent> | undefined;

    afterEach(() => {
        fixture?.destroy();
        fixture = undefined;
    });

    const scrollingList = async (autoScroll: boolean) => {
        await TestBed.configureTestingModule({ imports: [ListHostComponent] }).compileComponents();
        const f = TestBed.createComponent(ListHostComponent);
        fixture = f;
        f.componentInstance.autoScroll = autoScroll;
        document.body.appendChild(f.nativeElement);
        f.detectChanges();
        const host = f.nativeElement as HTMLElement;
        const viewport = host.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
        // The utility classes carry no CSS here: bound the viewport by hand.
        Object.assign(viewport.style, { height: '150px', overflow: 'auto' });
        const content = host.querySelector('[role="log"]') as HTMLElement;
        const grow = async (px = 100) => {
            const added = document.createElement('div');
            added.style.height = `${px}px`;
            content.appendChild(added);
            await frames();
            return added;
        };
        const fromBottom = () => viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
        const jumpButton = () => host.querySelector<HTMLButtonElement>('button[aria-label="Jump to latest message"]');
        const scrollTo = async (top: number) => {
            viewport.scrollTop = top;
            await frames();
            f.detectChanges();
        };
        await grow(400);
        return { f, viewport, grow, fromBottom, jumpButton, scrollTo };
    };

    it('leaves the scroll position alone when autoScroll is disabled', async () => {
        const { viewport, grow, jumpButton, scrollTo } = await scrollingList(false);
        await scrollTo(20);

        await grow();

        expect(viewport.scrollTop).toBe(20);
        expect(jumpButton()).toBeNull();
    });

    it('follows content that grows, including a node that only changes size later', async () => {
        const { grow, fromBottom } = await scrollingList(true);

        const image = await grow();
        expect(fromBottom()).toBeLessThanOrEqual(2);

        image.style.height = '300px';
        await frames();
        expect(fromBottom()).toBeLessThanOrEqual(2);
    });

    it('keeps following when rows above the view are removed as new ones arrive', async () => {
        const { f, grow, fromBottom, jumpButton } = await scrollingList(true);
        const above = await grow(200);
        await grow(200);

        // As much goes as arrives: no resize follows, only the scroll the browser makes by itself.
        above.remove();
        await grow(200);
        f.detectChanges();

        expect(fromBottom()).toBeLessThanOrEqual(2);
        expect(jumpButton()).toBeNull();
    });

    it('stays where a reader scrolled up to, and follows again from the jump button', async () => {
        const { f, viewport, grow, fromBottom, jumpButton, scrollTo } = await scrollingList(true);

        await scrollTo(40);
        await grow();
        expect(viewport.scrollTop).toBe(40);

        jumpButton()!.click();
        await frames();
        f.detectChanges();
        expect(jumpButton()).toBeNull();
        expect(document.activeElement).toBe(viewport);
        await grow();
        expect(fromBottom()).toBeLessThanOrEqual(2);
    });
});
