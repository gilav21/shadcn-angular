import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  output,
  signal,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { isImeKey } from '../../../lib/ime';
import { createLocaleSelector, type LocaleInput } from '../../../lib/i18n';
import { CHAT_LOCALES, type ChatLocale } from '../chat.locales';
import { ButtonComponent } from '../../button';
import { TextareaComponent } from '../../textarea';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'ui-chat-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, TextareaComponent, FormsModule],
  host: { class: 'contents' },
  template: `
    <div [class]="classes()" [attr.data-slot]="'chat-input'">
      <ui-textarea
        [class]="textareaClasses()"
        [placeholder]="placeholder() ?? t().typeMessage"
        [(ngModel)]="inputValue"
        (keydown.enter)="onEnter($event)"
        [rows]="1"
      />
      <ui-button
        size="icon"
        [ariaLabel]="t().sendMessage"
        [disabled]="!inputValue() || disabled()"
        (click)="onSubmit()"
        class="absolute end-2 bottom-2 h-8 w-8"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4">
            <path d="m5 12 7-7 7 7"/>
            <path d="M12 19V5"/>
        </svg>
      </ui-button>
    </div>
  `,
})
export class ChatInputComponent {
  /** Extra classes merged onto the composer wrapper. It is `relative` because the send button is absolutely positioned in its bottom-end corner. */
  class = input('');
  /** Placeholder text in the textarea, and its accessible name. Defaults to the active {@link locale}'s "Type a message...". */
  placeholder = input<string>();
  /** Blocks sending: the button is disabled and both Enter and {@link onSubmit} become no-ops. The textarea itself stays editable, so a half-typed message survives. */
  disabled = input(false);
  /** Locale dictionary or registry key for the send button's label and the default placeholder. Falls back to `UI_LOCALE_ID` when not set. */
  readonly locale = input<LocaleInput<ChatLocale>>();
  protected readonly t = createLocaleSelector(this.locale, CHAT_LOCALES);

  /** Emitted with the message text when the user sends. The textarea is cleared immediately, optimistically — nothing waits for the consumer, so failed sends must be restored by the consumer. */
  send = output<string>();

  inputValue = signal('');

  classes = computed(() => cn('relative flex items-center', this.class()));
  textareaClasses = computed(() => cn('min-h-[44px] w-full resize-none bg-background pe-12 py-3 rounded-lg border focus-visible:ring-offset-0 focus-visible:ring-1'));

  /** Enter sends; Shift+Enter falls through to insert a newline. The default is prevented only in the sending case, so multi-line composing still works. */
  onEnter(event: Event): void {
    const kEvent = event as KeyboardEvent;
    // Enter during IME composition confirms the candidate; it must not send.
    if (isImeKey(kEvent)) return;
    if (!kEvent.shiftKey) {
      event.preventDefault();
      this.onSubmit();
    }
  }

  /** Sends the current text, ignoring whitespace-only input and any send while {@link disabled}. Note the emitted string is the raw value — it is checked for blankness but not trimmed. */
  onSubmit(): void {
    if (this.inputValue().trim() && !this.disabled()) {
      this.send.emit(this.inputValue());
      this.inputValue.set('');
    }
  }
}
