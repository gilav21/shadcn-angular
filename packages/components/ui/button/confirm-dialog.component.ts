import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    linkedSignal,
    output,
    signal,
    effect,
    type WritableSignal,
} from '@angular/core';
import { createLocaleSelector, resolveLocale, type LocaleInput } from '../../lib/i18n';
import { COMMON_LOCALES, type CommonLocale } from '../../lib/i18n/common.locales';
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
                [locale]="contentLocale()"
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

    /** The content takes its direction from this dialog's language, not the app's. */
    protected readonly contentLocale = computed<CommonLocale>(() => {
        const { code, rtl } = this.t();
        return { ...resolveLocale(code, COMMON_LOCALES, 'en'), code, rtl };
    });

    readonly open = signal(false);
    /**
     * The four texts follow the locale. One a caller sets stays as set, unless
     * it equals the current dictionary's text: that counts as unset.
     */
    readonly title = this.localizedText('title');
    readonly description = this.localizedText('description');
    readonly confirmLabel = this.localizedText('confirm');
    readonly cancelLabel = this.localizedText('cancel');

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

    /**
     * A change of locale must not swap a caller's prompt for the generic one
     * while the dialog is open. A text equal to the dictionary's own counts as
     * unset: it says what the next dictionary says.
     */
    private localizedText(key: 'title' | 'description' | 'confirm' | 'cancel'): WritableSignal<string> {
        return linkedSignal<ConfirmDialogLocale, string>({
            source: () => this.t(),
            computation: (dictionary, previous) =>
                previous && previous.value !== previous.source[key] ? previous.value : dictionary[key],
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
