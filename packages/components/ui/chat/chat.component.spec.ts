import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ChatMessageComponent, ChatInputComponent, ChatListComponent } from './index';

type Role = 'user' | 'assistant' | 'system';

@Component({
    imports: [ChatMessageComponent],
    template: `<ui-chat-message [role]="role" [content]="content" [avatarSrc]="avatarSrc" [avatarFallback]="avatarFallback" [class]="extraClass">
        @if (projected) {
            <p class="custom-projected">Custom HTML content</p>
        }
    </ui-chat-message>`,
})
class TestHostComponent {
    role: Role = 'user';
    content: string | undefined;
    avatarSrc: string | undefined;
    avatarFallback = '?';
    projected = false;
    extraClass = '';
}

@Component({
    imports: [ChatMessageComponent],
    template: `<ui-chat-message role="assistant">plain projected text</ui-chat-message>`,
})
class TextProjectionHostComponent {}

@Component({
    imports: [ChatListComponent, ChatMessageComponent],
    template: `<ui-chat-list [autoScroll]="autoScroll" [class]="extraClass">
        @for (msg of messages; track msg) {
            <ui-chat-message [content]="msg" />
        }
    </ui-chat-list>`,
})
class ListHostComponent {
    autoScroll = false;
    extraClass = '';
    messages: string[] = ['first'];
}

/** Resize observations and scroll events are delivered with the rendering steps of a frame. */
const frames = async () => {
    for (let i = 0; i < 3; i++) await new Promise(resolve => requestAnimationFrame(resolve));
};

describe('Chat Components', () => {
    describe('ChatMessageComponent', () => {
        let fixture: ComponentFixture<TestHostComponent>;
        let host: TestHostComponent;

        beforeEach(async () => {
            await TestBed.configureTestingModule({
                imports: [TestHostComponent],
            }).compileComponents();

            fixture = TestBed.createComponent(TestHostComponent);
            host = fixture.componentInstance;
        });

        it('should render content from input when no projected content', () => {
            host.content = 'Hello from input';
            fixture.detectChanges();

            const bubble = fixture.debugElement.query(By.css('[data-slot="chat-bubble"]'));
            expect(bubble.nativeElement.textContent).toContain('Hello from input');
        });

        // Row alignment per role is asserted on geometry in chat.component.browser.spec.ts.
        it('should apply user role bubble styles', () => {
            host.role = 'user';
            host.content = 'User message';
            fixture.detectChanges();

            const bubble = fixture.debugElement.query(By.css('[data-slot="chat-bubble"]'));
            expect(bubble.nativeElement.className).toContain('bg-primary');
        });

        it('should apply assistant role bubble styles', () => {
            host.role = 'assistant';
            host.content = 'Assistant message';
            fixture.detectChanges();

            const bubble = fixture.debugElement.query(By.css('[data-slot="chat-bubble"]'));
            expect(bubble.nativeElement.className).toContain('bg-muted');
        });

        it('should apply system role styles and hide avatar', () => {
            host.role = 'system';
            host.content = 'System message';
            fixture.detectChanges();

            const avatar = fixture.debugElement.query(By.css('ui-avatar'));
            expect(avatar).toBeFalsy();
            const bubble = fixture.debugElement.query(By.css('[data-slot="chat-bubble"]'));
            expect(bubble.nativeElement.className).toContain('italic');
        });

        it('should show avatar with fallback text for non-system roles', () => {
            host.role = 'assistant';
            host.avatarFallback = 'AI';
            host.content = 'Hello';
            fixture.detectChanges();

            const avatar = fixture.debugElement.query(By.css('ui-avatar'));
            expect(avatar).toBeTruthy();
            const fallback = fixture.debugElement.query(By.css('ui-avatar-fallback'));
            expect(fallback.nativeElement.textContent).toContain('AI');
        });

        it('should render avatar image when avatarSrc is provided', () => {
            host.role = 'user';
            host.avatarSrc = 'https://example.com/a.png';
            host.content = 'With avatar image';
            fixture.detectChanges();

            const image = fixture.debugElement.query(By.css('ui-avatar-image'));
            expect(image).toBeTruthy();
        });

        it('should apply the custom class input on the root', () => {
            host.content = 'Styled';
            host.extraClass = 'my-extra-class';
            fixture.detectChanges();

            const root = fixture.debugElement.query(By.css('[data-slot="chat-message"]'));
            expect(root.nativeElement.className).toContain('my-extra-class');
        });

        it('should render projected element content and mark hasProjectedContent true', () => {
            host.content = 'Input content';
            host.projected = true;
            fixture.detectChanges();

            const bubble = fixture.debugElement.query(By.css('[data-slot="chat-bubble"]'));
            expect(bubble.nativeElement.textContent).toContain('Custom HTML content');
            expect(bubble.nativeElement.textContent).not.toContain('Input content');
            const custom = fixture.debugElement.query(By.css('.custom-projected'));
            expect(custom).toBeTruthy();
        });
    });

    describe('ChatMessageComponent projected text node', () => {
        it('should detect a plain text node as projected content', async () => {
            await TestBed.configureTestingModule({
                imports: [TextProjectionHostComponent],
            }).compileComponents();

            const fixture = TestBed.createComponent(TextProjectionHostComponent);
            fixture.detectChanges();

            const message = fixture.debugElement.query(By.directive(ChatMessageComponent));
            expect((message.componentInstance as ChatMessageComponent).hasProjectedContent()).toBe(true);
            const bubble = fixture.debugElement.query(By.css('[data-slot="chat-bubble"]'));
            expect(bubble.nativeElement.textContent).toContain('plain projected text');
        });
    });

    describe('ChatInputComponent', () => {
        let component: ChatInputComponent;
        let fixture: ComponentFixture<ChatInputComponent>;

        beforeEach(async () => {
            await TestBed.configureTestingModule({
                imports: [ChatInputComponent],
            }).compileComponents();

            fixture = TestBed.createComponent(ChatInputComponent);
            component = fixture.componentInstance;
            fixture.detectChanges();
        });

        it('should have data-slot attribute and default placeholder', () => {
            const el = fixture.debugElement.query(By.css('[data-slot="chat-input"]'));
            expect(el).toBeTruthy();
            const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
            expect(textarea.getAttribute('placeholder')).toBe('Type a message...');
        });

        it('should send when the send button is clicked', () => {
            let emittedMessage = '';
            component.send.subscribe((msg: string) => (emittedMessage = msg));

            component.inputValue.set('Clicked message');
            fixture.detectChanges();

            const button = fixture.nativeElement.querySelector('ui-button button') as HTMLButtonElement;
            button.dispatchEvent(new MouseEvent('click', { bubbles: true }));

            expect(emittedMessage).toBe('Clicked message');
            expect(component.inputValue()).toBe('');
        });

        it('should submit on Enter without shift and prevent the default newline', () => {
            let emittedMessage = '';
            component.send.subscribe((msg: string) => (emittedMessage = msg));

            component.inputValue.set('Enter message');
            fixture.detectChanges();

            const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
            const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
            textarea.dispatchEvent(event);

            expect(emittedMessage).toBe('Enter message');
            expect(event.defaultPrevented).toBe(true);
            expect(component.inputValue()).toBe('');
        });

        it('should NOT submit on the Enter that confirms an IME composition', () => {
            let emitted = false;
            component.send.subscribe(() => (emitted = true));

            component.inputValue.set('にほん');
            // Mid-composition, and Safari's keydown after compositionend.
            for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
                const event = new KeyboardEvent('keydown', { key: 'Enter', ...ime, cancelable: true });
                component.onEnter(event);

                expect(emitted).toBe(false);
                expect(event.defaultPrevented).toBe(false);
            }
            expect(component.inputValue()).toBe('にほん');
        });

        it('should NOT submit on Shift+Enter', () => {
            let emitted = false;
            component.send.subscribe(() => (emitted = true));

            component.inputValue.set('Multi line');
            component.onEnter(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));

            expect(emitted).toBe(false);
            expect(component.inputValue()).toBe('Multi line');
        });

        it('should not emit when input is only whitespace', () => {
            let emitted = false;
            component.send.subscribe(() => (emitted = true));

            component.inputValue.set('   ');
            component.onSubmit();

            expect(emitted).toBe(false);
        });

        it('should not emit when disabled', () => {
            let emitted = false;
            component.send.subscribe(() => (emitted = true));

            component.inputValue.set('Hello');
            fixture.componentRef.setInput('disabled', true);
            fixture.detectChanges();
            component.onSubmit();

            expect(emitted).toBe(false);
            expect(component.inputValue()).toBe('Hello');
        });

        it('should apply a custom class input', () => {
            fixture.componentRef.setInput('class', 'input-extra');
            fixture.detectChanges();

            const el = fixture.debugElement.query(By.css('[data-slot="chat-input"]'));
            expect(el.nativeElement.className).toContain('input-extra');
        });
    });

    describe('ChatListComponent', () => {
        class ResizeObserverStub {
            observe(): void {
                /* jsdom has no ResizeObserver; no-op is enough for these specs */
            }
            unobserve(): void {
                /* no-op */
            }
            disconnect(): void {
                /* no-op */
            }
        }

        let scrollIntoViewDescriptor: PropertyDescriptor | undefined;
        let hadResizeObserver = false;
        let fixture: ComponentFixture<ListHostComponent> | undefined;

        beforeEach(() => {
            scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(
                Element.prototype,
                'scrollIntoView',
            );
            Object.defineProperty(Element.prototype, 'scrollIntoView', {
                configurable: true,
                writable: true,
                value: () => undefined,
            });

            const globalRef = globalThis as unknown as { ResizeObserver?: unknown };
            hadResizeObserver = 'ResizeObserver' in globalRef;
            if (!hadResizeObserver) {
                globalRef.ResizeObserver = ResizeObserverStub;
            }
        });

        afterEach(() => {
            fixture?.destroy();
            fixture = undefined;
            if (scrollIntoViewDescriptor) {
                Object.defineProperty(Element.prototype, 'scrollIntoView', scrollIntoViewDescriptor);
            } else {
                delete (Element.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
            }
            if (!hadResizeObserver) {
                delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
            }
        });

        const createList = async () => {
            await TestBed.configureTestingModule({
                imports: [ListHostComponent],
            }).compileComponents();
            fixture = TestBed.createComponent(ListHostComponent);
            return fixture;
        };

        it('should render projected messages and apply custom class', async () => {
            const f = await createList();
            f.componentInstance.extraClass = 'list-extra';
            f.detectChanges();

            const list = f.debugElement.query(By.directive(ChatListComponent))
                .componentInstance as ChatListComponent;
            expect(list.classes()).toContain('list-extra');
            expect(f.nativeElement.querySelectorAll('[data-slot="chat-message"]')).toHaveLength(1);
        });

        const scrollingList = async (autoScroll: boolean) => {
            const f = await createList();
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
});
