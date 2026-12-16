import { Directive, DestroyRef, effect, ElementRef, inject, input, NgZone } from '@angular/core';
import {
    bindRichTextActions, type BindRichTextActionsOptions, type RichTextActionHandler,
} from './actions-runtime';
import { RICH_TEXT_ACTIONS_SANITIZER_RULES } from './rich-text-actions.serializer';
import { RichTextSanitizerService } from '../..';
import { UI_LOCALE_ID } from '../../../../lib/i18n';

/**
 * Binds {@link bindRichTextActions} to a host element and keeps it re-bound
 * across `[innerHTML]` swaps (a `MutationObserver` re-binds once per coalesced
 * mutation batch). Delivers typed action events to the handler map.
 *
 * It also registers {@link RICH_TEXT_ACTIONS_SANITIZER_RULES} for its own
 * lifetime, which is what makes actions work on a page with **no editor**:
 * without it the sanitizer strips every `data-action-*` attribute, because
 * those rules are otherwise only alive while an editor carrying `uiRteActions`
 * is. The rules are registered in the constructor, before any child renders,
 * so **placement matters** — put the directive on the rendering element or an
 * ancestor of it in the same template. A directive attached dynamically, after
 * the content has already been sanitized once, is too late.
 *
 * @example
 * ```html
 * <article [innerHTML]="trustedHtml" [uiRichTextActions]="handlers"></article>
 * <ui-rich-text-view mode="html" [value]="post" [uiRichTextActions]="handlers" />
 * ```
 */
@Directive({ selector: '[uiRichTextActions]', standalone: true })
export class RichTextActionsBindDirective {
    private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
    /** The host's locale: an editor or view on this element re-broadcasts its own `locale` input here. */
    private readonly uiLocale = inject(UI_LOCALE_ID);

    /** Map of action id → handler, plus an optional `'*'` catch-all. */
    readonly uiRichTextActions = input<Record<string, RichTextActionHandler>>({});
    /**
     * How hover actions behave on touch. `'tap-to-hover'` (default) makes the
     * first tap on a hover element open it (suppressing the synthetic click)
     * and the next tap elsewhere close it; `'off'` delivers no hover on touch,
     * leaving taps to fire click actions only.
     */
    readonly touchHoverBehavior = input<'tap-to-hover' | 'off'>('tap-to-hover');
    /**
     * Add `tabindex="0"` to every actioned element (and `role="button"` to
     * click ones) so keyboard users can reach and `Enter`/`Space` them.
     * Default true — turn it off only if the markup already provides them.
     */
    readonly a11yAffordances = input(true);
    /**
     * Class added to each actioned element as a styling hook, plus a
     * `-click`/`-hover` suffixed variant per trigger. `null` adds none.
     * Applied and reverted on every re-bind, so it must not clash with
     * classes the content itself carries.
     */
    readonly decorateClass = input<string | null>('rte-action');

    private readonly zone = inject(NgZone);
    private unbind: (() => void) | null = null;
    private observer: MutationObserver | null = null;
    private latestOptions: BindRichTextActionsOptions = { handlers: {} };

    constructor() {
        effect(() => {
            this.latestOptions = {
                handlers: this.inZone(this.uiRichTextActions()),
                touchHoverBehavior: this.touchHoverBehavior(),
                a11yAffordances: this.a11yAffordances(),
                decorateClass: this.decorateClass(),
                locale: this.uiLocale(),
            };
            this.rebind();
            this.ensureObserver();
        });

        const unregisterRules = inject(RichTextSanitizerService)
            .registerAttributeRules(RICH_TEXT_ACTIONS_SANITIZER_RULES);

        inject(DestroyRef).onDestroy(() => {
            this.unbind?.();
            this.observer?.disconnect();
            unregisterRules();
        });
    }

    /**
     * A re-bind after a mutation adds its listeners outside Angular, so each handler enters it by
     * itself: a zone.js app then renders what the handler changed.
     */
    private inZone(handlers: Record<string, RichTextActionHandler>): Record<string, RichTextActionHandler> {
        return Object.fromEntries(Object.entries(handlers).map(([id, handler]) => [
            id,
            (event: Parameters<RichTextActionHandler>[0]) => this.zone.run(() => handler(event)),
        ]));
    }

    private rebind(): void {
        this.unbind?.();
        this.unbind = bindRichTextActions(this.el.nativeElement, this.latestOptions);
    }

    private ensureObserver(): void {
        if (this.observer) return;
        // Outside Angular: content rebuilt on every pass would feed the observer and the zone each other.
        this.zone.runOutsideAngular(() => {
            this.observer = new MutationObserver(() => this.rebind());
            this.observer.observe(this.el.nativeElement, { childList: true, subtree: true });
        });
    }
}
