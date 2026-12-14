import {
    Component,
    ChangeDetectionStrategy,
    input,
    output,
    computed,
    inject,
    AfterViewInit,
    ElementRef,
    effect,
    afterRenderEffect,
    signal,
    viewChild,
    contentChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { cn } from '../../../lib/utils';
import { focusFirstTabbable, ownSlotId, trapTabKey } from '../../../lib/a11y';
import { createLocaleBindings, type LocaleInput } from '../../../lib/i18n';
import { COMMON_LOCALES, type CommonLocale } from '../../../lib/i18n/common.locales';
import { ALERT_DIALOG } from '../alert-dialog.component';
import { AlertDialogHeaderComponent } from './alert-dialog-header.component';
import { AlertDialogTitleComponent } from './alert-dialog-title.component';
import { AlertDialogDescriptionComponent } from './alert-dialog-description.component';
import { AlertDialogFooterComponent } from './alert-dialog-footer.component';
import { AlertDialogActionComponent } from './alert-dialog-action.component';
import { AlertDialogCancelComponent } from './alert-dialog-cancel.component';

@Component({
    selector: 'ui-alert-dialog-content',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        AlertDialogHeaderComponent,
        AlertDialogTitleComponent,
        AlertDialogDescriptionComponent,
        AlertDialogFooterComponent,
        AlertDialogActionComponent,
        AlertDialogCancelComponent,
    ],
    template: `
    @if (alertDialog?.open()) {
      <div
        class="fixed inset-0 z-50 flex items-center justify-center"
        [attr.dir]="dir()"
        (keydown)="onKeydown($event)"
        tabindex="-1"
      >
        <!-- Overlay - no click to close for alert dialogs -->
        <div class="fixed inset-0 bg-black/80 animate-in fade-in-0"></div>
        <!-- Content -->
        <div
          #contentEl
          [class]="classes()"
          role="alertdialog"
          aria-modal="true"
          [attr.data-slot]="'alert-dialog-content'"
          [attr.aria-labelledby]="titleId()"
          [attr.aria-describedby]="descriptionId()"
          tabindex="-1"
        >
          @if (title()) {
            <ui-alert-dialog-header>
              <ui-alert-dialog-title>{{ title() }}</ui-alert-dialog-title>
              @if (description()) {
                <ui-alert-dialog-description>{{ description() }}</ui-alert-dialog-description>
              }
            </ui-alert-dialog-header>
          }
          <ng-content />
          @if (title()) {
            <ui-alert-dialog-footer>
              <ui-alert-dialog-cancel (click)="cancelClick.emit()">{{ cancelText() ?? t().cancel }}</ui-alert-dialog-cancel>
              <ui-alert-dialog-action (click)="actionClick.emit()">{{ actionText() ?? t().continue }}</ui-alert-dialog-action>
            </ui-alert-dialog-footer>
          }
        </div>
      </div>
    }
  `,
    styleUrl: './alert-dialog-content.component.css',
    host: { class: 'contents' },
})
export class AlertDialogContentComponent implements AfterViewInit {
    readonly alertDialog = inject(ALERT_DIALOG, { optional: true });
    private readonly el = inject(ElementRef);
    private readonly document = inject(DOCUMENT);
    /**
     * Extra classes merged onto the centred panel (not the backdrop). Overrides
     * the default `max-w-[calc(100vw-2rem)] sm:max-w-lg` sizing when you pass a
     * width utility.
     */
    readonly class = input('');
    /**
     * Simple mode: renders the header **and** a footer with ready-made cancel /
     * action buttons wired to {@link cancelClick} and {@link actionClick}.
     * Leave it unset to project your own header and footer — with no title
     * neither the header nor the default buttons are rendered, and
     * {@link description}, {@link actionText} and {@link cancelText} have no
     * effect.
     */
    readonly title = input<string>();
    /** Simple-mode sub-heading. Only rendered when {@link title} is also set. */
    readonly description = input<string>();

    /**
     * `id` of the element naming the dialog. `role="alertdialog"` requires an
     * accessible name (axe `aria-dialog-name`) and it must come from the author.
     * The title is rendered either from the `title` input or projected as a
     * `<ui-alert-dialog-title>`, so it is located in the DOM after render and
     * given an id to point `aria-labelledby` at — which covers both modes.
     */
    readonly titleId = signal<string | null>(null);
    /** `id` of this panel's own description, for `aria-describedby`; null while it has none. */
    protected readonly descriptionId = signal<string | null>(null);

    /** Override for the action button text. When unset, falls back to the locale's `continue` string. */
    readonly actionText = input<string>();
    /** Override for the cancel button text. When unset, falls back to the locale's `cancel` string. */
    readonly cancelText = input<string>();

    /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID` when not set. */
    readonly locale = input<LocaleInput<CommonLocale>>();

    private readonly i18n = createLocaleBindings(this.locale, COMMON_LOCALES);
    protected readonly t = this.i18n.t;
    protected readonly dir = this.i18n.dir;

    /**
     * The confirm button was pressed. Only emitted by the simple-mode footer
     * (i.e. when {@link title} is set) — project your own
     * `ui-alert-dialog-action` and you handle its click yourself. The dialog
     * closes itself either way, so do not also call `hide()`.
     */
    readonly actionClick = output<void>();
    /** The cancel button was pressed. Same simple-mode-only rules as {@link actionClick}. */
    readonly cancelClick = output<void>();

    readonly classes = computed(() =>
        cn(
            'fixed z-50 grid w-full max-w-[calc(100vw-2rem)] sm:max-w-lg border bg-background shadow-lg duration-200 sm:rounded-lg',
            this.class()
        )
    );

    private contentEl?: HTMLElement;
    private previousActiveElement?: Element | null;

    // The two places a title or description can come from: this template, for the inputs, and the author's
    // content. Read by the naming effect so it runs again when one appears after the dialog opened.
    private readonly ownTitle = viewChild(AlertDialogTitleComponent);
    private readonly projectedTitle = contentChild(AlertDialogTitleComponent);
    private readonly ownDescription = viewChild(AlertDialogDescriptionComponent);
    private readonly projectedDescription = contentChild(AlertDialogDescriptionComponent);

    constructor() {
        effect(() => {
            if (this.alertDialog?.open()) {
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
            if (!this.alertDialog?.open()) return;
            const panel = this.el.nativeElement.querySelector('[data-slot="alert-dialog-content"]') as HTMLElement | null;
            this.titleId.set(panel ? ownSlotId(panel, 'alert-dialog-title') : null);
            this.descriptionId.set(panel ? ownSlotId(panel, 'alert-dialog-description') : null);
        });
    }

    ngAfterViewInit(): void {
        if (this.alertDialog?.open()) {
            this.focusFirstElement();
        }
    }

    private focusFirstElement(): void {
        const content = this.el.nativeElement.querySelector('[data-slot="alert-dialog-content"]');
        if (content) {
            this.contentEl = content;
            focusFirstTabbable(content);
        }
    }

    /**
     * Key handler on the modal wrapper: Tab/Shift+Tab
     * wrap focus so it stays trapped inside the panel. There is deliberately no
     * backdrop-click dismissal — an alert dialog demands an explicit choice. The
     * panel renders inline at `z-50`, not in the native top layer.
     */
    onKeydown(event: KeyboardEvent): void {
        if (this.contentEl) trapTabKey(event, this.contentEl);
    }
}
