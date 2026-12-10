import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  effect,
  inject,
  input,
  model,
  OnDestroy,
  untracked,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { DialogComponent, DialogContentComponent } from '../../dialog';
import { ShortcutBindingService, ShortcutComponentHandle } from '../../../lib/shortcut-binding.service';
import { CommandComponent, CommandService } from '../command.component';
import { CommandInputComponent } from './command-input.component';

/**
 * A command palette in a dialog. Put a `<ui-command>` inside it: that is the
 * form that reaches `shouldFilter`, `source`, `recentKey` and `pushPage()`, and
 * the one the demo and recipes use. Rows projected straight into the dialog get
 * filtering with the defaults only, because the dialog does not forward those inputs.
 */
@Component({
  selector: 'ui-command-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogComponent, DialogContentComponent, CommandComponent],
  // Projected rows resolve their injector here, not at the `ui-command` in this template. Without
  // an instance of its own, every dialog used without a `ui-command` shares the root one.
  providers: [CommandService],
  template: `
    <ui-dialog [(open)]="open">
      <ui-dialog-content [class]="classes()">
        <ui-command class="**:data-[slot=command-group]:px-2 **:data-[slot=command-group]:font-medium **:data-[slot=command-group]:text-muted-foreground **:data-[slot=command-item]:px-2 **:data-[slot=command-item]:py-3 [&_[data-slot=command-item]_svg]:h-5 [&_[data-slot=command-item]_svg]:w-5">
           <ng-content />
        </ui-command>
      </ui-dialog-content>
    </ui-dialog>
  `,
  host: { class: 'contents', '[attr.data-slot]': '"command-dialog"' },
})
export class CommandDialogComponent implements OnDestroy {
  private readonly ownService = inject(CommandService);

  /** Extra classes merged onto the dialog panel, after `overflow-hidden p-0 shadow-lg` — e.g. a width utility. */
  readonly class = input('');
  readonly classes = computed(() => cn('overflow-hidden p-0 shadow-lg', this.class()));

  /**
   * Two-way open state of the underlying `ui-dialog`. Toggled by the global
   * {@link shortcut}, and each transition to open focuses the projected
   * `ui-command-input` on the next tick.
   */
  open = model(false);
  /**
   * Empties the query, leaves any nested page and clears the highlight when the
   * dialog closes, so reopening starts from the top like most palettes do. It
   * resets the palette the projected `ui-command-input` belongs to. Set `false` to
   * keep the last search and page for the next open.
   */
  readonly resetOnClose = input(true);
  /**
   * Set `false` to drop the global key binding entirely (the handle is
   * unregistered) and drive {@link open} yourself. A blank {@link shortcut} or
   * {@link shortcutActionId} has the same effect.
   */
  shortcutEnabled = input(true);
  /**
   * Global key combo that toggles {@link open}, in `ShortcutBindingService`
   * syntax — `Mod` resolves to Cmd on macOS and Ctrl elsewhere. Defaults to
   * `Mod+K`. Registered with `scope: 'global'`, so it fires regardless of focus.
   */
  shortcut = input('Mod+K');
  /**
   * Identity of the binding in `ShortcutBindingService`, which is what a
   * shortcut-settings UI persists user remappings against. Defaults to
   * `command-dialog.toggle`; give each dialog instance a distinct id when a
   * page hosts more than one, or they overwrite each other's binding.
   */
  shortcutActionId = input('command-dialog.toggle');
  /** Grouping label the binding is filed under in a shortcuts cheat-sheet or settings screen. Defaults to `Navigation`. */
  shortcutCategory = input('Navigation');

  commandInput = contentChild(CommandInputComponent);
  private readonly shortcutBindings = inject(ShortcutBindingService);
  private shortcutHandle: ShortcutComponentHandle | null = null;
  private wasOpen = false;

  constructor() {
    effect(() => {
      if (this.open()) {
        this.wasOpen = true;
        setTimeout(() => {
          this.commandInput()?.focus();
        });
      } else if (this.wasOpen && this.resetOnClose()) {
        // Only on a close: the first pass runs while still closed, and would wipe a
        // query the search field was seeded with. A nested `<ui-command>` owns its
        // own service, which only its search field is reachable through.
        this.wasOpen = false;
        untracked(() => (this.commandInput()?.cmdService ?? this.ownService).reset());
      }
    });

    effect(() => {
      const enabled = this.shortcutEnabled();
      const shortcut = this.shortcut();
      const actionId = this.shortcutActionId();
      const category = this.shortcutCategory();
      this.shortcutHandle?.unregister();
      this.shortcutHandle = null;

      if (!enabled || !shortcut.trim() || !actionId.trim()) {
        return;
      }

      this.shortcutBindings.defineShortcuts('command-dialog', [{
        actionId,
        description: 'Toggle command dialog',
        defaultShortcut: shortcut,
        category,
        scope: 'global',
      }]);

      this.shortcutHandle = this.shortcutBindings.registerComponent('command-dialog', [{
        actionId,
        description: 'Toggle command dialog',
        defaultShortcut: shortcut,
        category,
        scope: 'global',
        handler: () => this.open.update(v => !v),
      }]);
    }, { allowSignalWrites: true });
  }

  ngOnDestroy(): void {
    this.shortcutHandle?.unregister();
    this.shortcutHandle = null;
  }
}
