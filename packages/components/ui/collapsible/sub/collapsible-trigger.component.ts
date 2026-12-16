import {
    Component,
    ChangeDetectionStrategy,
    ElementRef,
    AfterViewInit,
    computed,
    effect,
    signal,
    inject,
    input,
    viewChild,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { followContent, startedWithin, TEXT_ENTRY_SELECTOR } from '../../../lib/a11y';
import { CollapsibleComponent } from '../collapsible.component';

/** What counts as a control the user can already reach and operate on its own. */
const INTERACTIVE =
    'button, a[href], input, select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [tabindex]';

/** The projected controls that can say the panel is open, tried in this order. A field cannot. */
const DISCLOSURE_CONTROLS = [
    'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]',
    'a[href], summary',
];

/**
 * Whether the browser already acts on this key for this element, by clicking it or by taking
 * the key as input. A link answers to Enter only; a checkbox or radio is clicked by Space only.
 */
function browserUsesKey(target: HTMLElement, key: string): boolean {
    if (target.matches('a[href]')) return key === 'Enter';
    if (target.matches('input[type="checkbox"], input[type="radio"]')) return key === ' ';
    return target.matches('button, input, select, textarea, summary, [contenteditable]:not([contenteditable="false"])');
}

/**
 * Toggles the enclosing `<ui-collapsible>`. Wrapping plain content, it is the button itself;
 * wrapping a control (a button, link, field, `<summary>` or editable text), it adds no role or
 * tab stop of its own, and tells a button or link there whether the panel is open. Keys and clicks that type into a projected field never toggle, so an
 * editable-only trigger is toggled by the pointer beside the field: give it a button too if
 * keyboard users must reach it.
 */
@Component({
    selector: 'ui-collapsible-trigger',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <span
      #trigger
      (click)="onTriggerClick($event)"
      (keydown.enter)="onKeydown($event)"
      (keydown.space)="onKeydown($event)"
      [class]="classes()"
      [attr.role]="ownsFocus() ? 'button' : null"
      [attr.tabindex]="ownsFocus() ? 0 : null"
      [attr.aria-expanded]="ownsFocus() ? isOpen() : null"
      [attr.aria-disabled]="ownsFocus() && isDisabled() ? 'true' : null"
      [attr.data-state]="isOpen() ? 'open' : 'closed'"
      [attr.data-slot]="'collapsible-trigger'"
    >
      <ng-content />
    </span>
  `,
    host: { class: 'contents' },
})
export class CollapsibleTriggerComponent implements AfterViewInit {
    readonly collapsible = inject(CollapsibleComponent, { optional: true });
    private readonly trigger = viewChild.required<ElementRef<HTMLElement>>('trigger');

    private readonly projectsOwnControl = signal(false);
    private readonly disclosureControl = signal<Element | null>(null);

    /**
     * Whether this wrapper is itself the control, rather than a shell around one
     * the consumer supplied.
     *
     * Both shapes are in use. Some triggers wrap plain content — a label and a
     * chevron — and must therefore be the button themselves. Others project a
     * real `<ui-button>`, and there the wrapper must stay out of the way: giving
     * it `role="button"` would nest one control inside another (axe's
     * `nested-interactive`, a WCAG 4.1.2 failure), and giving it `tabindex`
     * adds a second tab stop with no accessible name — which is what it did
     * before, on every such usage.
     */
    readonly ownsFocus = computed(() => !this.projectsOwnControl());

    readonly isOpen = computed(() => this.collapsible?.open() ?? false);
    readonly isDisabled = computed(() => this.collapsible?.disabled() ?? false);

    /** Extra classes merged onto the trigger wrapper, after the built-in focus and cursor styling. */
    readonly class = input('');

    readonly classes = computed(() => cn(
        this.ownsFocus() && 'cursor-pointer select-none outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 rounded-sm',
        this.class(),
    ));

    constructor() {
        followContent(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, () => this.readContent());
        effect((onCleanup) => {
            const control = this.disclosureControl();
            // One the consumer set stays theirs.
            if (!control || control.hasAttribute('aria-expanded')) return;
            control.setAttribute('aria-expanded', String(this.isOpen()));
            onCleanup(() => control.removeAttribute('aria-expanded'));
        });
    }

    /**
     * Read after the view is up, not at `ngAfterContentInit`: a projected
     * `<ui-button>` is a component, and its own view — the `<button>` this
     * query looks for — does not exist yet at content-init. Checking too early
     * reported "no control projected" for every such usage.
     */
    ngAfterViewInit(): void {
        this.readContent();
    }

    private readContent(): void {
        // Query from inside the span, never from the host: the host's only
        // element child IS this span, which carries `tabindex` itself, so a
        // host-rooted query matches its own trigger and every usage looks as
        // though it projects a control.
        const span = this.trigger().nativeElement;
        this.projectsOwnControl.set(span.querySelector(INTERACTIVE) !== null);
        const [button, other] = DISCLOSURE_CONTROLS.map((selector) => span.querySelector(selector));
        this.disclosureControl.set(button ?? other);
    }

    /** A click that places a caret in a projected field is editing, not toggling. */
    protected onTriggerClick(event: Event): void {
        if (startedWithin(event, TEXT_ENTRY_SELECTOR)) return;
        this.onClick();
    }

    /**
     * Enter and Space on the wrapper itself, or on a projected element where the browser does
     * nothing with the key. Otherwise it is left alone: a native control's click bubbles here, so
     * toggling on the keydown too would open and close in one press.
     */
    protected onKeydown(event: Event): void {
        const target = event.composedPath()[0] as HTMLElement;
        const key = (event as KeyboardEvent).key;
        if (browserUsesKey(target, key)) return;
        // Space would scroll the page; Enter elsewhere may still have to submit a form.
        if (key === ' ' || target === event.currentTarget) event.preventDefault();
        this.onClick();
    }

    /**
     * Toggles the enclosing `<ui-collapsible>`. The trigger's click (except one inside a
     * projected text field), Enter and Space already call it. Does nothing when the trigger is
     * used outside a collapsible, and respects the parent's `disabled` input, since it delegates
     * to its `toggle()`.
     */
    onClick(): void {
        this.collapsible?.toggle();
    }
}
