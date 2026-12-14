import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    inject,
    effect,
    ElementRef,
    AfterViewInit,
    afterRenderEffect,
    contentChild,
    signal,
    viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { cn } from '../../../lib/utils';
import { focusFirstTabbable, ownSlotId, trapTabKey } from '../../../lib/a11y';
import { createLocaleSelector, type LocaleInput } from '../../../lib/i18n';
import { COMMON_LOCALES, type CommonLocale } from '../../../lib/i18n/common.locales';
import { DRAWER, drawerVariants } from '../drawer.component';
import { DrawerHeaderComponent } from './drawer-header.component';
import { DrawerTitleComponent } from './drawer-title.component';
import { DrawerDescriptionComponent } from './drawer-description.component';

@Component({
    selector: 'ui-drawer-content',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        DrawerHeaderComponent,
        DrawerTitleComponent,
        DrawerDescriptionComponent,
    ],
    templateUrl: './drawer-content.component.html',
    host: { class: 'contents' },
})
export class DrawerContentComponent implements AfterViewInit {
    readonly drawer = inject(DRAWER, { optional: true });
    private readonly el = inject(ElementRef);
    private readonly document = inject(DOCUMENT);
    /**
     * Extra classes merged onto the panel (not the backdrop), after the
     * direction variant — pass sizing utilities here to override the default
     * `max-h-[80vh]` / `w-3/4 sm:max-w-sm`. The slide-in edge is not settable
     * here; set `[direction]` on the parent `ui-drawer`.
     */
    class = input('');
    /**
     * Simple mode: renders a `ui-drawer-header`/`ui-drawer-title` above the
     * projected content. Leave unset and project your own header instead;
     * {@link description} is only rendered when this is set.
     */
    title = input<string>();
    /** Simple-mode sub-heading. Only rendered when {@link title} is also set. */
    description = input<string>();

    /** Locale dictionary or registry key for the backdrop's accessible name. Falls back to `UI_LOCALE_ID` when not set. */
    readonly locale = input<LocaleInput<CommonLocale>>();
    protected readonly t = createLocaleSelector(this.locale, COMMON_LOCALES);

    /** `id` of this panel's own title, for `aria-labelledby`; null while it has none. */
    protected readonly titleId = signal<string | null>(null);
    /** `id` of this panel's own description, for `aria-describedby`; null while it has none. */
    protected readonly descriptionId = signal<string | null>(null);

    private contentEl?: HTMLElement;
    private previousActiveElement?: Element | null;

    // The two places a title or description can come from: this template, for the inputs, and the author's
    // content. Read by the naming effect so it runs again when one appears after the drawer opened.
    private readonly ownTitle = viewChild(DrawerTitleComponent);
    private readonly projectedTitle = contentChild(DrawerTitleComponent);
    private readonly ownDescription = viewChild(DrawerDescriptionComponent);
    private readonly projectedDescription = contentChild(DrawerDescriptionComponent);

    constructor() {
        effect(() => {
            if (this.drawer?.open()) {
                this.previousActiveElement = this.document.activeElement;
                setTimeout(() => this.focusFirstElement(), 0);
            } else if (this.previousActiveElement instanceof HTMLElement) {
                this.previousActiveElement.focus();
            }
        });

        afterRenderEffect(() => {
            this.ownTitle();
            this.projectedTitle();
            this.ownDescription();
            this.projectedDescription();
            if (!this.drawer?.open()) return;
            const panel = this.el.nativeElement.querySelector('[data-slot="drawer-content"]') as HTMLElement | null;
            this.titleId.set(panel ? ownSlotId(panel, 'drawer-title') : null);
            this.descriptionId.set(panel ? ownSlotId(panel, 'drawer-description') : null);
        });
    }

    ngAfterViewInit(): void {
        if (this.drawer?.open()) {
            this.focusFirstElement();
        }
    }

    private focusFirstElement(): void {
        const content = this.el.nativeElement.querySelector('[data-slot="drawer-content"]');
        if (content) {
            this.contentEl = content;
            focusFirstTabbable(content);
        }
    }

    direction = computed(() => this.drawer?.direction() ?? 'bottom');

    classes = computed(() => cn(
        drawerVariants({ direction: this.direction() }),
        this.class()
    ));

    /**
     * Backdrop click handler — the drawer is dismissible by clicking outside.
     * Bound to the overlay button only, so panel clicks never reach it.
     */
    onOverlayClick(): void {
        this.drawer?.hide();
    }

    /**
     * Key handler on the modal wrapper: Tab/Shift+Tab
     * wrap focus so it stays trapped inside the panel. The panel renders inline
     * at `z-50`, not in the native top layer, so higher-z UI can cover it.
     */
    onKeydown(event: KeyboardEvent): void {
        if (this.contentEl) trapTabKey(event, this.contentEl);
    }
}
