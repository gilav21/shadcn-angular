import { Component, ChangeDetectionStrategy, input, linkedSignal, output, signal, effect } from '@angular/core';
import { createLocaleSelector, type LocaleInput } from '../../lib/i18n';
import { AlertDialogComponent, AlertDialogContentComponent } from '../alert-dialog';
import { CONFIRM_DIALOG_LOCALES, type ConfirmDialogLocale } from './confirm-dialog.locales';

@Component({
    selector: 'ui-confirm-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AlertDialogComponent, AlertDialogContentComponent],
    template: `
        <ui-alert-dialog [open]="open()">
            <ui-alert-dialog-content
                [class]="class()"
                [title]="title()"
                [description]="description()"
                [actionText]="confirmLabel()"
                [cancelText]="cancelLabel()"
                (actionClick)="onConfirm()"
                (cancelClick)="onCancel()"
            />
        </ui-alert-dialog>
    `,
    host: { class: 'contents', '[attr.data-slot]': '"confirm-dialog"' },
})
export class ConfirmDialogComponent {
    /** Extra classes merged onto the dialog panel, e.g. a width utility. */
    readonly class = input('');
    /** Locale for the default strings below. Falls back to `UI_LOCALE_ID`. */
    readonly locale = input<LocaleInput<ConfirmDialogLocale>>();
    private readonly t = createLocaleSelector(this.locale, CONFIRM_DIALOG_LOCALES);

    readonly open = signal(false);
    /** The four texts follow the locale until set; a change of locale resets them. */
    readonly title = linkedSignal(() => this.t().title);
    readonly description = linkedSignal(() => this.t().description);
    readonly confirmLabel = linkedSignal(() => this.t().confirm);
    readonly cancelLabel = linkedSignal(() => this.t().cancel);

    /** Emits when the user accepts. Always followed by the dialog closing. */
    readonly confirmed = output<void>();
    /**
     * Emits on every non-accepting close — the Cancel button, Escape, or a
     * backdrop dismiss — so a caller can rely on exactly one of
     * {@link confirmed} / {@link cancelled} firing per open.
     */
    readonly cancelled = output<void>();

    private wasOpen = false;

    /**
     * Bridges dismissals that bypass the buttons. Escape (and any other route
     * that calls the alert dialog's own `hide()`) flips `open` to false without
     * going through {@link onCancel}, so a true → false transition is treated as
     * a cancel. {@link onConfirm} and {@link onCancel} clear `wasOpen` first, so
     * they never double-emit through this path.
     */
    constructor() {
        effect(() => {
            const isOpen = this.open();
            if (this.wasOpen && !isOpen) {
                this.cancelled.emit();
            }
            this.wasOpen = isOpen;
        });
    }

    /** Open the dialog. */
    show(): void {
        this.open.set(true);
    }

    /** Close the dialog without emitting an outcome. */
    hide(): void {
        this.open.set(false);
    }

    /** Accept: close and emit {@link confirmed}. */
    onConfirm(): void {
        this.wasOpen = false;
        this.open.set(false);
        this.confirmed.emit();
    }

    /** Reject: close and emit {@link cancelled}. */
    onCancel(): void {
        this.wasOpen = false;
        this.open.set(false);
        this.cancelled.emit();
    }
}
