import {
    Component,
    ChangeDetectionStrategy,
    input,
    output,
    computed,
    signal,
    inject,
    ElementRef,
    ViewChild,
    OnInit,
    forwardRef,
    effect,
    untracked,
    AfterViewInit,
    OnDestroy,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { DOCUMENT } from '@angular/common';
import { isDragHeld, onPointerDrag, pointOf } from '../../lib/touch';
import { cn } from '../../lib/utils';
import type { ThemeName } from '../../lib/theme-presets';
import {
    highlightCodeBlocks,
    highlightCodeElementKeepingCaret,
    languageOfCodeElement,
    stripCodeHighlighting,
} from '../../lib/code-highlight';
import { graphemeLength, truncateToGraphemes } from '../../lib/grapheme';
import { cva, type VariantProps } from 'class-variance-authority';
import { RichTextSanitizerService } from './rich-text-sanitizer.service';
import {
    labelBlockedImages,
    reportResourceDecisions,
    RichTextAllowHost,
    type ResourcePolicyDecision,
} from './rich-text-resource-policy';
import { RichTextMarkdownService } from './rich-text-markdown.service';
import { RichTextPasteNormalizerService } from './rich-text-paste-normalizer.service';
import { RichTextToolbarComponent, ToolbarItem } from './sub/rich-text-toolbar.component';
import {
    buildFindIndex,
    compileFindRegex,
    offsetToPosition,
    type FindIndex,
} from './rich-text-find.utils';
import {
    MAX_NESTING_DEPTH,
    blockquoteDepthOf,
    buildLineIndex,
    caretPosition,
    flattenIntoRowText,
    holdsNothing,
    isLineOwner,
    isNestedList,
    isPhrasing,
    type Line,
    lineAbove,
    lineBelow,
    lineIsEmpty,
    lineIsTextOnly,
    lineOf,
    lineKeepsItsElement,
    lineTagIsFixed,
    linesBetween,
    linesMayJoin,
    lineOwnNodes,
    lineText,
    placeCaretIn,
    positionAfterLine,
    rangeShowsNothing,
    rowRunsOf,
    nodeShowsNothing,
    lastOwnInlineNode,
    separateListKinds,
    structureAround,
} from './rich-text-lines';
import { ShortcutBindingService, ShortcutComponentHandle, ShortcutRegistration } from '../../lib/shortcut-binding.service';
import {
    RichTextCommandRegistry,
    RichTextSlashCommand,
} from './rich-text-command-registry.service';
import { AddonSlotRegistry } from '../../lib/addon-slots';
import {
    RichTextEditorAddonHost,
    type RichTextToolbarSlot,
    type RichTextExclusivePopover,
    type RichTextSelectionSnapshot,
    type RichTextSelectionInlineStyle,
    type RichTextInlineStyle,
    type RichTextHistoryEntrySnapshot,
} from './rich-text-editor.host';
import { RichTextLocale, RICH_TEXT_LOCALES } from './rich-text.locales';
import {
    matchBlockInputRule,
    matchInlineInputRule,
    type BlockInputRuleMatch,
} from './rich-text-input-rules';
import type { RichTextEditorApi, RichTextFormatCommand } from './rich-text-editor.api';
import { isRichTextEmpty } from './rich-text-editor.validators';
import { RICH_TEXT_PROSE_CLASSES } from './rich-text-prose';
import { createLocaleBindings, interpolate, provideComponentLocale, type LocaleInput } from '../../lib/i18n';

const editorVariants = cva(
    'relative w-full rounded-lg border bg-background text-base ring-offset-background transition-colors',
    {
        variants: {
            variant: {
                default: 'border-input focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
                ghost: 'border-transparent focus-within:border-input',
            },
            size: {
                default: '',
                sm: 'text-sm',
                lg: 'text-lg',
            },
        },
        defaultVariants: {
            variant: 'default',
            size: 'default',
        },
    }
);

/**
 * Remembers the named properties of an element's `style` and returns what puts them back: a
 * cancelled drag undoes its own writes, not what something else styled while it ran.
 */
function keepStyle(element: HTMLElement, properties: readonly string[]): () => void {
    const unstyled = !element.hasAttribute('style');
    const kept = properties.map(name => {
        const value = element.style.getPropertyValue(name);
        return [name, value, element.style.getPropertyPriority(name)] as const;
    });
    return () => {
        for (const [name, value, priority] of kept) element.style.setProperty(name, value, priority);
        if (!unstyled || element.style.length > 0) return;
        // Chromium leaves `style=""` behind when asked to remove a `style` nothing has read as an attribute yet.
        element.setAttribute('style', '');
        element.removeAttribute('style');
    };
}

/**
 * Visual style variant for the editor border and focus treatment.
 *
 * - `'default'` — Standard bordered input with focus ring.
 * - `'ghost'` — No visible border until focused, useful for inline editing.
 */
export type EditorVariant = VariantProps<typeof editorVariants>['variant'];

/**
 * Text size preset for the editor content area.
 *
 * - `'default'` — Base text size (`text-base`).
 * - `'sm'` — Compact text (`text-sm`), good for comment boxes.
 * - `'lg'` — Larger text (`text-lg`), good for article editing.
 */
export type EditorSize = VariantProps<typeof editorVariants>['size'];
/** Which counter renders below the editor. */
export type CounterMode = 'characters' | 'words' | 'both';
/** Text direction override; unset follows the locale. */
export type TextDirection = 'ltr' | 'rtl' | 'auto';

/** Undo-history tuning; every field optional, see {@link RichTextEditorComponent.history}. */
export interface RichTextHistoryOptions {
    /** Snapshots retained; oldest dropped past it. Default 100, floor 10. */
    readonly limit?: number;
    /** Quiet time after typing before a snapshot is taken. Default 450. */
    readonly debounceMs?: number;
    /** Record each form `setValue` / `patchValue` as an undoable entry. Default off. */
    readonly recordExternalWrites?: boolean;
}

const DEFAULT_HISTORY_LIMIT = 100;
const DEFAULT_HISTORY_DEBOUNCE_MS = 450;

/**
 * A toolbar button you add from data, no directive required — see
 * {@link RichTextEditorComponent.customToolbarItems}.
 */
export interface RichTextCustomToolbarItem {
    /** Stable id; the button renders with `data-addon-slot="<id>"`. */
    readonly id: string;
    /** Inline SVG markup, or a short text glyph such as an emoji. */
    readonly icon: string;
    readonly tooltip: string;
    /** Sort order among added buttons; lower first. Default 500. */
    readonly order?: number;
    /** Pressed state, judged from the formats active at the caret. */
    readonly isActive?: (formats: Set<string>) => boolean;
    /** Handle the click here; `(customToolbarAction)` fires as well. */
    readonly onClick?: (ref: RichTextEditorRef) => void;
}

/**
 * The editor as a custom toolbar button sees it. Every write goes through
 * the editor, so it lands in the model, emits the outputs and records a
 * history entry like any built-in button.
 */
export interface RichTextEditorRef {
    insertText(text: string): void;
    insertHtml(html: string): void;
    focus(): void;
    getSelectedText(): string;
    getHtmlContent(): string;
}

const CUSTOM_TOOLBAR_ITEM_ORDER = 500;
/**
 * Determines the output format and internal handling of content.
 *
 * - `'markdown'` — Editor accepts and emits Markdown. HTML is converted
 *   to/from Markdown transparently using the built-in converter.
 * - `'html'` — Editor works directly with raw HTML. No Markdown conversion.
 *
 * @default 'markdown'
 */
export type EditorMode = 'markdown' | 'html';

/**
 * Controls where (or whether) the formatting toolbar appears.
 *
 * - `'top'` — Fixed toolbar above the editor area.
 * - `'floating'` — Appears near the text selection, like Medium/Notion.
 * - `'none'` — No toolbar rendered. Use keyboard shortcuts or slash commands instead.
 *
 * @default 'top'
 */
export type ToolbarPosition = 'top' | 'floating' | 'none';

interface HistoryEntry {
    html: string;
    delta: string | null;
    keyframe: boolean;
    selection: SerializedSelection | null;
    timestamp: number;
    preview: string;
    previewLines: string[];
    lineCount: number;
}

interface SerializedSelection {
    startPath: number[];
    startOffset: number;
    endPath: number[];
    endOffset: number;
}

/**
 * Upper bound on the highlight rectangles the find overlay paints at once.
 * Every match is still counted and navigable; beyond this many, only the
 * current match's rectangles are guaranteed to be drawn, which keeps a
 * thousands-of-matches query from spending its whole budget in layout.
 */
export const FIND_MAX_PAINTED_RECTS = 500;

/**
 * Upper bound on the matches one search collects. A query matching more than
 * this in a single document is a runaway pattern rather than a search anyone is
 * reading, and the cap keeps the pass bounded.
 */
const FIND_MAX_MATCHES = 10_000;

/** Options accepted by {@link RichTextEditorComponent.setContent}. */
export interface RichTextSetContentOptions {
    /** Push one history entry so the write can be undone. Default `true`. */
    recordHistory?: boolean;
}

/** The undo-stack state carried by {@link RichTextEditorComponent.historyChange}. */
export interface RichTextHistoryState {
    canUndo: boolean;
    canRedo: boolean;
}

/**
 * The default toolbar layout used when `[toolbarItems]` is not provided.
 * Groups: formatting | block type | lists | alignment | colors/size | insert | code | clear.
 *
 * Block type is one `'textStyle'` select rather than four buttons: on a 320px
 * phone the toolbar scrolls horizontally, and those four were its biggest fixed
 * cost. A consumer who prefers the buttons can still list
 * `'paragraph', 'heading1', 'heading2', 'heading3'` explicitly.
 */
export const DEFAULT_TOOLBAR_ITEMS: ToolbarItem[] = [
    'bold', 'italic', 'underline',
    'separator',
    'textStyle',
    'separator',
    'bulletList', 'orderedList', 'taskList',
    'separator',
    'indent', 'outdent',
    'separator',
    'alignLeft', 'alignCenter', 'alignRight',
    'separator',
    'code', 'codeBlock',
    'separator',
    'horizontalRule',
    'separator',
    'clear',
];

export const RICH_TEXT_SHORTCUT_DEFINITIONS = [
    { actionId: 'rich-text.bold', description: 'Toggle bold', defaultShortcut: 'Mod+B', category: 'Formatting' },
    { actionId: 'rich-text.italic', description: 'Toggle italic', defaultShortcut: 'Mod+I', category: 'Formatting' },
    { actionId: 'rich-text.underline', description: 'Toggle underline', defaultShortcut: 'Mod+U', category: 'Formatting' },
    { actionId: 'rich-text.link', description: 'Insert link', defaultShortcut: 'Mod+K', category: 'Insert' },
    { actionId: 'rich-text.undo', description: 'Undo', defaultShortcut: 'Mod+Z', category: 'History' },
    { actionId: 'rich-text.redo', description: 'Redo', defaultShortcut: 'Mod+Shift+Z', category: 'History' },
    { actionId: 'rich-text.redo.alt', description: 'Redo (alternate)', defaultShortcut: 'Mod+Y', category: 'History' },
    { actionId: 'rich-text.history', description: 'Open revision history', defaultShortcut: 'Mod+Shift+H', category: 'History' },
    { actionId: 'rich-text.find', description: 'Find in editor', defaultShortcut: 'Mod+F', category: 'Navigation' },
    { actionId: 'rich-text.find-replace', description: 'Find and replace', defaultShortcut: 'Mod+H', category: 'Navigation' },
];

/** Structures inside a quote that own their own Enter handling. */
/** The placeholders an empty task row's text span is seeded with. */
/** A run of nothing but the padding a blank line carries to hold a caret. */
const PLACEHOLDER_ONLY = /^[\u00A0\u200B]*$/;

/** A collapsed caret inside a line's own text, with the line it belongs to. */
interface TaskRowCaret {
    /** The line the caret is in. */
    line: Line;
    /** The list row that owns the line, when the line is one. */
    row: HTMLElement;
    /** Where the line's text lives: a task row's span, else the line's element. */
    span: HTMLElement;
    range: Range;
}

/** What a block toggle starts from: the live selection and the nodes it can put the selection back on. */
interface BlockToggleContext {
    readonly selection: Selection;
    readonly editor: HTMLElement;
    readonly range: Range;
    readonly anchor: Node;
    readonly offset: number;
    readonly focus: Node;
    readonly focusOffset: number;
}

/** Elements that legitimately contain block children, so a paste inside one needs no split. */
const BLOCK_CONTAINER_TAGS = new Set(['TD', 'TH', 'LI', 'BLOCKQUOTE', 'DETAILS', 'FIGURE']);

/**
 * Blocks that a paste of block content must escape by splitting.
 *
 * Deliberately disjoint from {@link BLOCK_CONTAINER_TAGS}: blockToSplit tests
 * the container set first and returns, so LI/BLOCKQUOTE/DETAILS/FIGURE listed
 * here as well were unreachable dead weight that read as if they were handled.
 */
const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'PRE', 'TABLE', 'HR']);

/**
 * Everything that owns a line, including the container tags. `BLOCK_TAGS` above
 * is deliberately narrowed for {@link blockToSplit}, which tests
 * {@link BLOCK_CONTAINER_TAGS} first and so can never see them -- but
 * {@link bareRunAround} uses a set to decide where a bare run ENDS, and there
 * they are exactly the boundary. Sharing the narrowed set made a blockquote read
 * as bare content and swallowed it into a paragraph, reintroducing the
 * document-swallowing bug through an edit made for the other consumer.
 */
const LINE_OWNING_TAGS = new Set([...BLOCK_TAGS, ...BLOCK_CONTAINER_TAGS]);

/**
 * Inline elements that exist to wrap text. A find-and-replace may remove one of
 * these once the deletion has emptied it; nothing else -- not a block, not a
 * void element -- is ever removed by a replacement.
 */
const INLINE_WRAPPER_TAGS = new Set([
    'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'INS', 'CODE', 'SPAN', 'MARK', 'SUB', 'SUP', 'SMALL', 'A',
]);
const INLINE_WRAPPER_SELECTOR = [...INLINE_WRAPPER_TAGS].join(',').toLowerCase();

/** Elements that are content on their own with no text: a wrapper holding one is not empty. */
const VOID_CONTENT_SELECTOR = 'img, br, hr, input';

let richTextEditorInstances = 0;

@Component({
    selector: 'ui-rich-text-editor',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        RichTextToolbarComponent,
    ],
    providers: [
        {
            provide: NG_VALUE_ACCESSOR,
            useExisting: forwardRef(() => RichTextEditorComponent),
            multi: true,
        },
        {
            provide: RichTextEditorAddonHost,
            useExisting: forwardRef(() => RichTextEditorComponent),
        },
        RichTextCommandRegistry,
        // Scoped to the editor, not the app: the remote-host policy is
        // per-instance configuration, and on the root singleton two editors on
        // one page would overwrite each other's allowlist.
        //
        // The markdown service comes along because it injects the sanitizer and
        // does its own sanitizeImageSrc call. Left in root scope it would hold
        // the root sanitizer, so in markdown mode -- the DEFAULT -- every image
        // would bypass the policy entirely.
        RichTextSanitizerService,
        RichTextMarkdownService,
        provideComponentLocale(() => RichTextEditorComponent),
    ],
    templateUrl: './rich-text-editor.component.html',
    styleUrl: './rich-text-editor.component.css',
    host: {
        class: 'block',
        '[attr.data-ui-theme]': 'theme()',
    },
})
export class RichTextEditorComponent extends RichTextEditorAddonHost implements RichTextEditorApi, ControlValueAccessor, OnInit, AfterViewInit, OnDestroy {
    private readonly sanitizer = inject(RichTextSanitizerService);
    private readonly markdownService = inject(RichTextMarkdownService);
    private readonly pasteNormalizer = inject(RichTextPasteNormalizerService);
    private readonly document = inject(DOCUMENT);
    private readonly el = inject(ElementRef);
    private readonly shortcutBindings = inject(ShortcutBindingService);
    private readonly commandRegistry = inject(RichTextCommandRegistry);
    private readonly rootCommandRegistry = inject(RichTextCommandRegistry, { skipSelf: true });

    @ViewChild('editorDiv') editorDiv?: ElementRef<HTMLDivElement>;
    @ViewChild('editorContainer') editorContainer?: ElementRef<HTMLElement>;
    @ViewChild('tableContextMenuRef') tableContextMenuRef?: ElementRef<HTMLDivElement>;


    /** Output format: `'markdown'` converts to/from Markdown; `'html'` works with raw HTML. */
    readonly mode = input<EditorMode>('markdown');


    /**
     * Colour preset for this editor and its overlays — the names `change-theme`
     * accepts. Unset, the editor follows the app's global tokens.
     */
    readonly theme = input<ThemeName>();

    /** Visual border/focus style. See {@link EditorVariant}. */
    readonly variant = input<EditorVariant>('default');

    /** Text size preset for the editor content. See {@link EditorSize}. */
    readonly size = input<EditorSize>('default');


    /** Where to render the formatting toolbar. See {@link ToolbarPosition}. */
    readonly toolbar = input<ToolbarPosition>('top');

    /**
     * Which toolbar buttons to show and in what order.
     * Use `'separator'` to insert visual dividers between groups.
     * @see {@link ToolbarItem} for the full list of available items.
     * @see {@link DEFAULT_TOOLBAR_ITEMS} for the default set.
     */
    readonly toolbarItems = input<ToolbarItem[]>(DEFAULT_TOOLBAR_ITEMS);

    /**
     * Your own toolbar buttons, as data. Each renders after the built-in items
     * with the built-in styling; a click runs the item's `onClick` with a
     * {@link RichTextEditorRef} and emits {@link customToolbarAction}.
     *
     * ```html
     * <ui-rich-text-editor [customToolbarItems]="[
     *   { id: 'stamp', icon: '📅', tooltip: 'Insert date', onClick: stamp }
     * ]" />
     * ```
     */
    readonly customToolbarItems = input<readonly RichTextCustomToolbarItem[]>([]);

    /**
     * Emits when a {@link customToolbarItems} button is clicked, with the
     * item's `id` and a {@link RichTextEditorRef} for this editor. Use it when
     * you would rather handle every custom button in one place than give each
     * item an `onClick`.
     */
    readonly customToolbarAction = output<{ id: string; ref: RichTextEditorRef }>();


    /** Placeholder text shown when the editor is empty. Falls back to the locale default. */
    readonly placeholder = input<string>('');

    /** CSS `min-height` for the editable area. Accepts any CSS length value. */
    readonly minHeight = input<string>('120px');

    /** CSS `max-height` for the editable area (scrolls beyond this). Accepts any CSS length value. */
    readonly maxHeight = input<string>('400px');

    /**
     * Disables the editor entirely — no input, no toolbar, no interactions.
     * OR-ed with the form's own disabled state; see {@link isDisabled}.
     */
    readonly disabled = input<boolean>(false);

    /** Makes the editor non-editable but still selectable/copyable. Hides the toolbar. */
    readonly = input<boolean>(false);

    /**
     * Whether a completed Markdown marker typed into the editor turns into real
     * formatting: `# ` / `## ` / `### ` into headings, `- ` / `* ` and `1. `
     * into lists, `> ` into a blockquote, `[] ` / `[x] ` into a task item,
     * `---` into a horizontal rule, ``` (optionally with a language, then Space
     * or Enter) into a code block, and `**bold**`, `*italic*`, `` `code` ``
     * into their inline elements.
     *
     * Each transform is exactly one undo step, and pressing Backspace
     * immediately afterwards puts the literal characters back — so a marker can
     * still be typed as text when that is what was meant.
     *
     * Set it to `false` for an editor whose authors type Markdown markers they
     * expect to stay literal.
     */
    readonly markdownShortcuts = input<boolean>(true);

    /**
     * Which counter to show below the editor: `'characters'`, `'words'` or
     * `'both'`. Unset shows none. {@link maxLength} is reported on the
     * character counter.
     */
    readonly counter = input<CounterMode | undefined>();

    protected readonly showCount = computed(() => this.counter() === 'characters' || this.counter() === 'both');
    protected readonly showWordCount = computed(() => this.counter() === 'words' || this.counter() === 'both');

    /**
     * Maximum character limit. When set, the character counter turns red
     * and the editor emits warnings when approaching/exceeding the limit.
     * Does **not** prevent typing — it's advisory only.
     */
    readonly maxLength = input<number | undefined>(undefined);


    /**
     * Undo history tuning: `limit` caps retained snapshots (default 100),
     * `debounceMs` is the quiet time after typing before a snapshot is taken
     * (default 450), and `recordExternalWrites` makes a form's `setValue` /
     * `patchValue` undoable (off by default: a programmatic write is not an
     * edit). Set only the fields you change.
     */
    readonly history = input<RichTextHistoryOptions>({});

    /**
     * Milliseconds of quiet before a changed find query is searched, so a burst
     * of keystrokes costs one pass over the document. `0` searches synchronously
     * on every keystroke.
     */
    readonly findDebounceMs = input<number>(150);

    /**
     * Milliseconds of quiet before the caret's code block is re-highlighted, so
     * a burst of keystrokes repaints once. `0` repaints synchronously on every
     * keystroke, which is what the unit suite uses.
     *
     * Highlighting is presentational only: the spans it paints never reach the
     * value (`readContentFromEditor` unwraps them) and never reach the history,
     * so this knob changes when colour catches up with typing and nothing else.
     * Set it to a large number, or highlight nothing, by giving your fences a
     * language the highlighter does not know.
     */
    readonly codeHighlightDebounceMs = input<number>(150);


    /**
     * Hosts whose remote images and CSS backgrounds may load. Empty (the
     * default) means no policy: any `https://` source is permitted, which is how
     * every comparable editor behaves.
     *
     * Worth knowing before leaving it empty: a remote image is a silent outbound
     * request that every viewer's browser makes on render. Any host named in a
     * pasted document therefore learns who opened it and when, with nothing to
     * click and nothing visible to delete -- a 1x1 transparent pixel is the
     * standard shape. Start with the hosts you serve images from;
     * {@link imageBlocked} tells you what else your content tried to load.
     *
     * An allowlist narrows that exposure to parties you have named; it does not
     * remove it, because a trusted host can still identify the reader through
     * the URL itself (`https://cdn.example.com/logo.png?viewer=bob`).
     *
     * Entries are matched against the parsed hostname, exactly and
     * case-insensitively. A `*.` prefix matches subdomains by label
     * (`*.assets.example` covers `img.assets.example`, never
     * `img.assets.example.evil.com`); list the apex separately if you want it.
     *
     * `data:` and relative sources are always permitted -- they cannot contact
     * anyone, and `data:` is how a Word paste carries its images.
     */
    readonly allowedImageHosts = input<readonly string[]>([]);

    /**
     * Link schemes allowed in addition to the built-in list
     * (`DEFAULT_LINK_SCHEMES`: the web's own plus well-known application
     * schemes such as `slack`, `msteams`, `zoommtg`, `geo`). An intranet with
     * its own handler lists it here: `['acme-crm']`. Schemes that run script
     * or reach the machine (`javascript`, `data`, `file`, …) are refused even
     * if listed.
     */
    readonly allowedLinkSchemes = input<readonly string[]>([]);

    /** The nearest enclosing `[uiRichTextAllow]` wrapper, if any. */
    private readonly parentAllow = inject(RichTextAllowHost, { optional: true });

    /**
     * Own list when set, else the wrapper's, never merged: a strict editor
     * must not widen to a looser ancestor.
     */
    private readonly effectiveHosts = computed<readonly string[]>(() =>
        this.allowedImageHosts().length > 0 ? this.allowedImageHosts() : (this.parentAllow?.allow().imageHosts ?? []));

    private readonly effectiveLinkSchemes = computed<readonly string[]>(() =>
        this.allowedLinkSchemes().length > 0 ? this.allowedLinkSchemes() : (this.parentAllow?.allow().linkSchemes ?? []));

    /**
     * Caption shown on an image {@link allowedImageHosts} refused.
     *
     * Unset uses the translated default. Override it to say something only you
     * know -- who to ask for a host to be allowed, or why it is not. Inserted as
     * text, never as markup.
     */
    readonly blockedImageMessage = input<string>();


    /**
     * Language/locale for all editor UI strings. Pass a locale key (e.g. `'en'`)
     * to use a built-in locale, or pass a full {@link RichTextLocale} object for
     * custom translations.
     *
     * Addon directives inherit it. The component re-broadcasts this input as
     * `UI_LOCALE_ID` through `provideComponentLocale` in `providers` — element
     * level, because addon directives sit on the editor's own element — so
     * `<ui-rich-text-editor locale="he" uiRteFull>` localizes all fourteen
     * addons from this one binding. An addon's own `[uiRte<Name>Locale]` still
     * wins where it is set, and with this input unset everything falls through
     * to the app-wide `UI_LOCALE_ID` as before.
     */
    readonly locale = input<LocaleInput<RichTextLocale>>();


    /** Additional CSS classes merged onto the editor's root container. */
    readonly class = input<string>('');

    /** Custom `aria-label` for the editable content area. Falls back to the locale default. */
    readonly ariaLabel = input<string | undefined>(undefined);

    /** ID of an element that describes the editor, set as `aria-describedby`. */
    readonly ariaDescribedBy = input<string | undefined>(undefined);

    /** Id of the character/word counter, so the textbox can point at it. */
    protected readonly counterId = `rte-counter-${++richTextEditorInstances}`;

    /**
     * What the textbox is described by: whatever the consumer passed, plus the
     * counter when one is shown.
     *
     * The counter was a sibling status region with nothing pointing at it, so a
     * screen-reader user tabbing into the editor was never told a limit existed
     * -- they heard it only if a change happened to fire while they were
     * focused. The consumer's own value is kept, not replaced.
     */
    protected readonly describedBy = computed(() => {
        const own = this.ariaDescribedBy();
        const showsCounter = this.showCount() || this.showWordCount();
        return [own, showsCounter ? this.counterId : undefined].filter(Boolean).join(' ') || null;
    });

    private readonly i18n = createLocaleBindings(this.locale, RICH_TEXT_LOCALES);
    readonly resolvedLocale = this.i18n.t;
    /** Text direction of the content. Unset follows the locale. */
    readonly dir = input<TextDirection | undefined>();
    protected readonly resolvedDir = computed<TextDirection | null>(() => this.dir() ?? this.i18n.dir());
    readonly isRtl = computed(() => this.resolvedDir() === 'rtl');

    /**
     * Base-owned slash commands surfaced to the slash-commands addon through the
     * host. Now empty: every feature command (`/outline`, `/ai`, `/link`, …) is
     * registered by its own opt-in addon into {@link commands}. The seam is kept
     * (the slash-commands addon merges it) so the base can reclaim a built-in
     * command in future without a contract change.
     */
    readonly builtinCommands = computed<readonly RichTextSlashCommand[]>(() => []);


    /** Emits the current content as an HTML string after every change. */
    readonly htmlChange = output<string>();

    /**
     * Emits the current content as a Markdown string after every change.
     * Only meaningful when `mode` is `'markdown'` — in `'html'` mode,
     * the Markdown is reverse-converted from HTML and may not round-trip perfectly.
     */
    readonly markdownChange = output<string>();

    /** Emits the current word count after every content change. Pair with `counter="words"`. */
    readonly wordCountChange = output<number>();

    /**
     * Emits the undo stack's state on every change to it — a push, undo, redo,
     * history restore or trim. Drive your own undo/redo buttons from it, or read
     * {@link canUndo} / {@link canRedo} directly.
     */
    readonly historyChange = output<RichTextHistoryState>();

    /**
     * Emits once per remote image or CSS background {@link allowedImageHosts}
     * refused, with its URL, host and kind. Nothing fires without a policy.
     * In dev mode each block is also logged to the console.
     */
    readonly imageBlocked = output<ResourcePolicyDecision>();

    /** Emits when the editor gains focus. */
    readonly focused = output<void>();

    /** Emits when the editor loses focus. */
    readonly blurred = output<void>();

    /**
     * Where a colour was last applied to a collapsed caret, while it is still
     * only a pending typing style. Gates {@link pendingTypingColor}. Anchored to
     * the caret position rather than a bare flag because merely closing the
     * colour popover fires a selection change while the pending style is still
     * live — the caret has to actually move (or take a typed character) before
     * the DOM becomes the source of truth again.
     */
    private caretColorAnchor: {
        node: Node;
        offset: number;
        color?: string;
        backgroundColor?: string;
    } | null = null;
    private readonly htmlContent = signal<string>('');
    readonly activeFormats = signal<Set<string>>(new Set());
    /**
     * Whether the Text style select can change the caret's line.
     *
     * False where a heading is refused -- a list item, a table cell, a summary,
     * a code block, or a paragraph inside any of them -- so the toolbar disables
     * the select there instead of accepting a pick the editor then ignores.
     * Worked out by the same rule the command uses, so the two cannot disagree.
     */
    readonly textStyleAvailable = signal(true);
    readonly currentFontSize = signal<string>('');
    readonly currentFontFamily = signal<string>('');
    readonly currentFontColor = signal<string>('');
    readonly currentBackgroundColor = signal<string>('');
    /** Inline style at the caret, exposed to the colors/typography addons as raw browser values. */
    readonly selectionInlineStyle = computed<RichTextSelectionInlineStyle>(() => ({
        color: this.currentFontColor(),
        backgroundColor: this.currentBackgroundColor(),
        fontSize: this.currentFontSize(),
        fontFamily: this.currentFontFamily(),
    }));
    readonly showFloatingToolbar = signal<boolean>(false);
    readonly floatingToolbarPosition = signal<{ x: number; y: number }>({ x: 0, y: 0 });
    readonly emptyFormats = new Set<string>();
    private readonly selectedImageNode = signal<HTMLImageElement | null>(null);
    /**
     * The image the user has selected.
     *
     * undo(), redo(), writeValue() and setContent() all replace the editable's
     * innerHTML wholesale, which detaches every node in it. Nothing cleared this
     * signal on that path, so it kept handing out a node that was no longer in
     * the document: the resize overlay stayed up, and its align and delete
     * buttons wrote to the detached copy while the image the user could see went
     * untouched -- a control that looks live and silently does nothing.
     * {@link replaceEditorHtml} is the one seam every replacement goes through,
     * and it clears this.
     */
    readonly selectedImage = this.selectedImageNode.asReadonly();

    /**
     * Replace the editable's content, dropping references that the replacement
     * invalidates. Every wholesale innerHTML write goes through here, so no
     * detached node survives as "the selected image" or "the selected cells".
     *
     * The cell references mattered as much as the image one: with a stale
     * selection, applyCommandToSelectedCells saw a non-empty array, claimed it
     * had handled the command, selected the contents of nodes no longer in the
     * document -- which empties the selection -- and then collapseToStart()
     * threw a DOMException. The user's formatting was silently dropped and the
     * exception escaped to the console.
     */
    private replaceEditorHtml(html: string): void {
        if (!this.editorDiv) return;
        this.editorDiv.nativeElement.innerHTML = html;
        // Every block, because every block is new. This is the only path that
        // repaints the whole document; typing repaints the caret's block alone.
        highlightCodeBlocks(this.editorDiv.nativeElement);
        this.labelBlockedImages();
        this.selectedImageNode.set(null);
        this.tableCellSelected.set([]);
        this.tableCellSelectAnchor = null;
        this.tableContextMenuTarget = null;
    }


    /**
     * Caption every image the resource policy refused, through the helper the
     * read-only view shares. Runs after every wholesale replace AND after every
     * sanitized insert (paste, drop, `insertHtml`), because an image blocked on
     * paste used to sit uncaptioned until the next reload.
     */
    private labelBlockedImages(): void {
        const root = this.editorDiv?.nativeElement;
        if (!root) return;
        labelBlockedImages(root, this.blockedImageMessage() ?? this.resolvedLocale().editor.blockedImage);
    }

    /** Select `image`, or clear the selection with `null`. */
    setSelectedImage(image: HTMLImageElement | null): void {
        this.selectedImageNode.set(image);
    }
    readonly selectedText = signal<string>('');
    readonly dragOver = signal<boolean>(false);
    readonly tableContextMenuOpen = signal(false);
    readonly tableContextMenuPosition = signal<{ x: number; y: number }>({ x: 0, y: 0 });
    private tableContextMenuTarget: HTMLTableCellElement | null = null;
    private tableContextMenuCloseHandler: (() => void) | null = null;
    /**
     * A running column resize: the first-row cells sizing the columns before
     * and after the dragged border (`after` is null at the table's end edge,
     * where the table itself grows), their widths when the drag began, and
     * `direction` 1 in LTR or -1 in RTL, where the column before the border
     * is the one on the right.
     */
    private tableResizeState: {
        table: HTMLTableElement;
        before: HTMLTableCellElement;
        after: HTMLTableCellElement | null;
        startX: number;
        beforeWidth: number;
        afterWidth: number;
        tableWidth: number;
        direction: 1 | -1;
    } | null = null;
    private readonly tableResizeCursor = signal(false);
    private tableResizeCleanup: (() => void) | null = null;
    /** Stops the touch cell drag; its own handle, so that it never drops a mouse resize mid-way. */
    private tableCellDragCleanup: (() => void) | null = null;
    tableCellColors = [
        'transparent', '#ffffff', '#fef3c7', '#d9f99d', '#bbf7d0', '#a5f3fc', '#c7d2fe', '#fce7f3',
        '#fecaca', '#fed7aa', '#fde68a', '#d9ead3', '#d0e0e3', '#cfe2f3', '#d9d2e9', '#ead1dc',
    ];

    private tableCellSelecting = false;
    private tableCellSelectAnchor: HTMLTableCellElement | null = null;
    readonly tableCellSelected = signal<HTMLTableCellElement[]>([]);
    private readonly onTableCellSelectMoveBound = this.onTableCellSelectMove.bind(this);
    private readonly onTableCellSelectUpBound = this.onTableCellSelectUp.bind(this);


    private readonly _historyVersion = signal<number>(0);
    /** Bumps on every history-stack change; read by the history addon (addon host surface). */
    readonly historyVersion = this._historyVersion.asReadonly();

    /** Whether an undo step is available — mirrors {@link historyChange}'s `canUndo`. */
    readonly canUndo = computed(() => {
        this.historyVersion();
        return this.historyIndex > 0;
    });
    /** Whether a redo step is available — mirrors {@link historyChange}'s `canRedo`. */
    readonly canRedo = computed(() => {
        this.historyVersion();
        return this.historyIndex < this.snapshots.length - 1;
    });

    /**
     * The content as of the last {@link writeValue} or {@link markClean}, in the
     * shape {@link readContentFromEditor} produces — a DOM round-trip, so an
     * input event that changes nothing compares equal.
     */
    private readonly cleanHtml = signal('');
    /**
     * Whether the document differs from what was last loaded or marked clean.
     * Use it for unsaved-changes prompts; {@link markClean} resets it.
     */
    readonly isDirty = computed(() => this.htmlContent() !== this.cleanHtml());

    readonly findReplaceVisible = signal(false);
    readonly findQuery = signal('');
    readonly replaceText = signal('');
    readonly findCaseSensitive = signal(false);
    /**
     * Every match of the current query, in document order. Since the search runs
     * over the flattened document, a range may start and end in different text
     * nodes — a phrase broken by inline markup is one match, not none.
     */
    readonly findMatches = signal<Range[]>([]);
    readonly findCurrentIndex = signal(-1);
    readonly findShowReplace = signal(false);
    /** Restrict matches to whole words, Unicode-aware. UI state, like {@link findCaseSensitive}. */
    readonly findWholeWord = signal(false);
    /** Treat the query as a regular expression. UI state, like {@link findCaseSensitive}. */
    readonly findUseRegex = signal(false);
    private readonly _findRegexError = signal(false);
    /** True while the current query cannot be compiled — an invalid pattern, or one over the length cap. */
    readonly findRegexError = this._findRegexError.asReadonly();
    /** How many matches the current query has; `findMatches().length`, as a signal. */
    readonly findMatchCount = computed(() => this.findMatches().length);
    /**
     * Whether the replace row is available: it is hidden whenever the editor
     * cannot be edited, so find still works in a readonly or disabled editor but
     * replace is never offered.
     */
    readonly showReplaceRow = computed(
        () => this.findShowReplace() && !this.readonly() && !this.isDisabled(),
    );
    /**
     * The localized match counter: `{current} of {total}`, the no-results string,
     * the invalid-expression string, or empty when there is no query.
     */
    readonly findCounterText = computed(() => {
        const locale = this.resolvedLocale().findReplace;
        if (!this.findQuery()) return '';
        if (this.findRegexError()) return locale.invalidRegex;
        const total = this.findMatchCount();
        if (total === 0) return locale.noResults;
        return locale.matchCounter
            .replace('{current}', String(this.findCurrentIndex() + 1))
            .replace('{total}', String(total));
    });
    private findDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    private codeHighlightTimer: ReturnType<typeof setTimeout> | null = null;
    private findOverlay: HTMLElement | null = null;
    private findRepaintHandle: number | null = null;
    private findResizeObserver: ResizeObserver | null = null;
    private findScrollHandler: (() => void) | null = null;

    private snapshots: HistoryEntry[] = [];
    private historyIndex = -1;
    private inputModeRestoreTimer: ReturnType<typeof setTimeout> | null = null;
    private savedInputMode = '';
    private historyDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    private shortcutHandle: ShortcutComponentHandle | null = null;
    private readonly keydownInterceptors = new Set<(event: KeyboardEvent) => boolean>();
    private readonly exclusivePopovers = new Set<() => void>();
    private readonly inputObservers = new Set<(text: string, caretOffset: number) => void>();
    private readonly pasteInterceptors = new Set<(event: ClipboardEvent) => boolean>();
    private readonly dropInterceptors = new Set<(event: DragEvent) => boolean>();
    private readonly dropZonePredicates = new Set<(event: DragEvent) => boolean>();
    private readonly imageFileHandler = signal<((file: File) => void) | null>(null);
    readonly hasImageFileHandler = computed(() => this.imageFileHandler() !== null);
    private readonly shortcutActions = new Map<string, { run: () => void; when?: () => boolean }>();
    private savedRange: Range | null = null;
    private linkEditorOpen: ((caretHint?: { x: number; y: number }) => void) | null = null;
    private onChange: (value: string) => void = () => { };
    private onTouched: () => void = () => { };

    /**
     * The form's disabled state, written only by {@link setDisabledState}. Kept
     * separate from the {@link disabled} input so neither path overrides the
     * other — the effective state is {@link isDisabled}.
     */
    private readonly formDisabled = signal(false);

    /**
     * The effective disabled state: the {@link disabled} input OR the form's
     * own state. Every behavioural guard reads this, not the raw input.
     */
    readonly isDisabled = computed(() => this.disabled() || this.formDisabled());

    readonly editorContainerClasses = computed(() =>
        cn(
            editorVariants({ variant: this.variant(), size: this.size() }),
            this.isDisabled() && 'opacity-50 cursor-not-allowed',
            this.readonly() && 'bg-muted',
            this.class()
        )
    );

    readonly editableClasses = computed(() =>
        cn(
            'w-full h-full overflow-auto p-3 outline-none',
            '[&:empty]:before:content-[attr(placeholder)] [&:empty]:before:text-muted-foreground [&:empty]:before:pointer-events-none',
            '[&_*]:outline-none',
            RICH_TEXT_PROSE_CLASSES,
            '[&_img]:cursor-pointer',
            // A tint painted as an ::after overlay, not a background: a cell
            // carrying its own inline background colour paints straight over
            // `bg-*`, so a coloured cell showed no marking at all. An overlay
            // layers above whatever the author set, and unlike an inset ring it
            // reads as one continuous wash across the range rather than a boxed
            // outline around every cell.
            '[&_td.rte-cell-selected]:relative [&_th.rte-cell-selected]:relative',
            '[&_.rte-cell-selected]:after:absolute [&_.rte-cell-selected]:after:inset-0',
            '[&_.rte-cell-selected]:after:bg-primary/20 [&_.rte-cell-selected]:after:pointer-events-none',
            '[&_.rte-cell-selected]:after:content-[""]',
            '[&_summary]:outline-none',
            'disabled:cursor-not-allowed',
        )
    );

    readonly htmlOutput = computed(() => {
        return this.sanitizer.sanitize(this.htmlContent());
    });

    readonly markdownOutput = computed(() => {
        return this.markdownService.toMarkdown(this.htmlContent());
    });

    /**
     * Whether the document has reached {@link maxLength}. Drives the counter's
     * destructive styling: without it, hitting the limit was completely silent
     * -- keystrokes simply stopped working, with no announcement and no visual
     * change.
     */
    readonly atCharacterLimit = computed(() => {
        const max = this.maxLength();
        return !!max && this.characterCount() >= max;
    });

    readonly characterCount = computed(() => {
        return graphemeLength(this.sanitizer.stripTags(this.htmlContent()));
    });

    readonly wordCount = computed(() => {
        const text = this.sanitizer.stripTags(this.htmlContent()).trim();
        if (!text) return 0;
        return text.split(/\s+/).length;
    });

    /**
     * Substitute `{name}` placeholders in a locale string with `values`. Exposed
     * for the template, which uses it for the counter strings
     * (`editor.characters` / `editor.words`, both `{count}`-parameterized).
     * Unknown placeholders are left as-is by the shared `interpolate` helper.
     */
    interpolateLocale(template: string, values: Record<string, string | number>): string {
        return interpolate(template, values);
    }


    /**
     * Template-bound `click` handler on the editable area. Two jobs: it tracks
     * the clicked `<img>` as the selected image (cleared on any other click),
     * which is what {@link selection} reports as `kind: 'image'` and what the
     * images addon anchors its resizer to; and it takes over a click on a task
     * list checkbox — the browser's own toggle is prevented so the checked state
     * lives on the `<li data-checked>` attribute (the model's source of truth)
     * rather than on the DOM-only `checked` property, and the toggle records a
     * history entry.
     */
    onEditorClick(event: MouseEvent): void {
        const target = event.target as HTMLElement;
        this.selectedImageNode.set(target.tagName === 'IMG' ? target as HTMLImageElement : null);

        if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'checkbox') {
            this.handleTaskCheckboxClick(event, target as HTMLInputElement);
        }
    }

    /**
     * Toggle one task row. Rows are independent, as in Obsidian: a parent's
     * state says nothing about the rows nested under it, and theirs nothing
     * about it.
     */
    private handleTaskCheckboxClick(event: MouseEvent, cb: HTMLInputElement): void {
        const li = cb.closest<HTMLElement>('li[data-task]');
        if (!li) return;

        event.preventDefault();
        const newChecked = li.dataset['checked'] !== 'true';
        this.applyTaskChecked(li, newChecked);
        // The prevented click reverts the clicked box's own `checked` after
        // this handler returns, so it is written again once that has happened.
        setTimeout(() => { cb.checked = newChecked; });
        this.placeCaretAfterTaskCheckbox(li);
        this.syncContentFromEditor();
        this.pushHistory();
    }

    private applyTaskChecked(li: HTMLElement, checked: boolean): void {
        li.dataset['checked'] = String(checked);
        const cb = li.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]');
        if (!cb) return;
        cb.toggleAttribute('checked', checked);
        cb.checked = checked;
    }

    private placeCaretAfterTaskCheckbox(li: HTMLElement): void {
        const textSpan = li.querySelector(':scope > span');
        if (!textSpan) return;
        const sel = this.document.getSelection();
        if (!sel) return;
        const r = this.document.createRange();
        r.selectNodeContents(textSpan);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
    }

    constructor() {
        super();
        // The policy is handed over as the INPUT SIGNAL itself, not as a value
        // pushed from an effect. A reactive form writes its initial value from
        // `ngOnChanges`, before any effect has run, so a pushed copy was still
        // empty for the first sanitize of every form-bound document: the
        // tracker image got a real `src`, was rendered, and fired once per
        // load. A reader is read at the moment each pass runs and cannot be
        // stale. Inputs are bound before the hooks that write content, and the
        // input has a default, so reading it here is always safe.
        this.sanitizer.setRemoteHostPolicy(this.effectiveHosts);
        this.sanitizer.setLinkSchemePolicy(this.effectiveLinkSchemes);
        this.setupOutputEffects();
        this.setupFloatingToolbarEffect();
        this.setupFindRefreshEffect();
        this.setupCustomToolbarItems();
    }

    /**
     * Registers each {@link customToolbarItems} entry as a toolbar slot, so the
     * data-driven path and the addon path render and behave identically. The
     * previous registration is torn down first whenever the array changes.
     */
    private setupCustomToolbarItems(): void {
        effect((onCleanup) => {
            const ref = this.editorRef();
            for (const item of this.customToolbarItems()) {
                onCleanup(this.toolbarSlots.register({
                    id: item.id,
                    icon: item.icon,
                    tooltip: item.tooltip,
                    order: item.order ?? CUSTOM_TOOLBAR_ITEM_ORDER,
                    isEnabled: () => !this.readonly() && !this.isDisabled(),
                    isActive: item.isActive ? () => item.isActive?.(this.activeFormats()) ?? false : undefined,
                    onClick: () => {
                        item.onClick?.(ref);
                        this.customToolbarAction.emit({ id: item.id, ref });
                    },
                }));
            }
        });
    }

    /** The editor as a custom button sees it; every write goes through the history-recording seams. */
    private editorRef(): RichTextEditorRef {
        return {
            // The public inserts: at the caret the user left in the editor, not
            // the live selection, which the button click may have moved into
            // other text on the page -- the insert used to land there -- and
            // behind the same guards (editable, within maxLength, not empty).
            insertText: (text) => this.insertText(text),
            insertHtml: (html) => this.insertHtml(html),
            focus: () => this.focus(),
            getSelectedText: () => this.selection().text,
            getHtmlContent: () => this.htmlOutput(),
        };
    }

    /**
     * Re-run the open search whenever the document changes underneath it, so the
     * counter and highlights stay true while the user types. Driven by the model
     * signal rather than hooks in each mutation path, so no future mutation can
     * forget to refresh.
     */
    private setupFindRefreshEffect(): void {
        effect(() => {
            this.htmlContent();
            if (this.findReplaceVisible() && this.findQuery()) {
                this.scheduleFind({ preserveIndex: true });
            }
        });
    }

    private setupOutputEffects(): void {
        // A policy change after first render re-judges the document in place.
        // The sanitizer already reads the live list, so this exists only to
        // re-run it over content that was judged under the previous list: an
        // image blocked under the old policy must appear once its host is
        // allowed, and one allowed under it must become a placeholder once its
        // host is dropped -- without the consumer having to write the value
        // again. The first run is a no-op: nothing is rendered yet, and the
        // initial write is judged under the live list as it happens.
        effect(() => {
            this.effectiveHosts();
            this.effectiveLinkSchemes();
            untracked(() => this.rejudgeRenderedContent());
        });
        effect(() => {
            const html = this.htmlOutput();
            this.drainResourceDecisions();
            this.htmlChange.emit(html);
        });
        effect(() => {
            const md = this.markdownOutput();
            this.markdownChange.emit(md);
        });
        effect(() => {
            this.wordCountChange.emit(this.wordCount());
        });
    }


    /**
     * Re-run the sanitizer over the rendered document under the current policy
     * and replace the editable's content with the result. Only once something
     * is rendered; the initial write needs no second pass.
     */
    private rejudgeRenderedContent(): void {
        if (!this.editorDiv?.nativeElement) return;
        const html = this.sanitizer.sanitize(this.htmlContent());
        this.htmlContent.set(html);
        this.replaceEditorHtml(html);
        this.enableTaskCheckboxes(this.editorDiv.nativeElement);
    }

    /**
     * Report every remote resource the last sanitize pass judged.
     *
     * The sanitizer cannot emit component outputs, so it buffers its decisions
     * and the editor drains them here. Blocked resources also warn in dev mode:
     * the reader lost content they can see is missing, and the developer is the
     * only one who can allow the host.
     */
    private drainResourceDecisions(): void {
        reportResourceDecisions(
            this.sanitizer.drainResourceDecisions(),
            (decision) => this.imageBlocked.emit(decision),
            'rich-text-editor',
        );
    }

    private setupFloatingToolbarEffect(): void {
        effect(() => {
            const visible = this.showFloatingToolbar();
            this.removeFloatingScrollListener();
            if (visible) {
                setTimeout(() => {
                    const handler = (): void => { this.showFloatingToolbar.set(false); };
                    globalThis.window.addEventListener('scroll', handler, { capture: true, passive: true });
                    this.floatingScrollCleanup = (): void => { globalThis.window.removeEventListener('scroll', handler, { capture: true }); };
                }, 0);
            }
        });
    }

    private floatingScrollCleanup: (() => void) | null = null;

    private removeFloatingScrollListener(): void {
        if (this.floatingScrollCleanup) {
            this.floatingScrollCleanup();
            this.floatingScrollCleanup = null;
        }
    }

    ngOnInit(): void {
        this.shortcutHandle = this.shortcutBindings.registerComponent('rich-text-editor', this.buildShortcutBindings());
        this.pushHistory();
        // The initial value is sanitized while inputs are bound, which is before
        // any effect runs -- so those decisions are still buffered here, and this
        // is the first point at which an output has a subscriber to receive
        // them. Later passes are drained by the htmlChange effect.
        this.drainResourceDecisions();
    }

    private buildInlineEditShortcuts(canEdit: () => boolean): ShortcutRegistration[] {
        return [
            {
                actionId: 'rich-text.bold',
                description: 'Toggle bold',
                defaultShortcut: 'Mod+B',
                category: 'Formatting',
                when: canEdit,
                handler: () => this.onFormatCommand('bold'),
            },
            {
                actionId: 'rich-text.italic',
                description: 'Toggle italic',
                defaultShortcut: 'Mod+I',
                category: 'Formatting',
                when: canEdit,
                handler: () => this.onFormatCommand('italic'),
            },
            {
                actionId: 'rich-text.underline',
                description: 'Toggle underline',
                defaultShortcut: 'Mod+U',
                category: 'Formatting',
                when: canEdit,
                handler: () => this.onFormatCommand('underline'),
            },
            {
                actionId: 'rich-text.link',
                description: 'Insert link',
                defaultShortcut: 'Mod+K',
                category: 'Insert',
                when: canEdit,
                handler: () => this.showLinkDialog(),
            },
        ];
    }

    private buildHistoryShortcuts(canEdit: () => boolean): ShortcutRegistration[] {
        return [
            {
                actionId: 'rich-text.undo',
                description: 'Undo',
                defaultShortcut: 'Mod+Z',
                category: 'History',
                when: canEdit,
                handler: () => this.undo(),
            },
            {
                actionId: 'rich-text.redo',
                description: 'Redo',
                defaultShortcut: 'Mod+Shift+Z',
                category: 'History',
                when: canEdit,
                handler: () => this.redo(),
            },
            {
                actionId: 'rich-text.redo.alt',
                description: 'Redo (alternate)',
                defaultShortcut: 'Mod+Y',
                category: 'History',
                when: canEdit,
                handler: () => this.redo(),
            },
        ];
    }

    private buildFormattingShortcuts(canEdit: () => boolean): ShortcutRegistration[] {
        return [
            ...this.buildInlineEditShortcuts(canEdit),
            ...this.buildHistoryShortcuts(canEdit),
        ];
    }

    private buildNavigationShortcuts(canEdit: () => boolean): ShortcutRegistration[] {
        return [
            {
                actionId: 'rich-text.history',
                description: 'Open revision history',
                defaultShortcut: 'Mod+Shift+H',
                category: 'History',
                when: () => canEdit() && this.canRunShortcutAction('rich-text.history'),
                handler: () => this.runShortcutAction('rich-text.history'),
            },
            {
                actionId: 'rich-text.find',
                description: 'Find in editor',
                defaultShortcut: 'Mod+F',
                category: 'Navigation',
                handler: () => this.openFindReplace(false),
            },
            {
                actionId: 'rich-text.find-replace',
                description: 'Find and replace',
                defaultShortcut: 'Mod+H',
                category: 'Navigation',
                when: canEdit,
                handler: () => this.openFindReplace(true),
            },
        ];
    }

    private buildShortcutBindings(): ShortcutRegistration[] {
        const canEdit = (): boolean => !this.isDisabled() && !this.readonly();
        return [
            ...this.buildFormattingShortcuts(canEdit),
            ...this.buildNavigationShortcuts(canEdit),
        ];
    }

    ngAfterViewInit(): void {
        if (this.editorDiv?.nativeElement) {
            this.replaceEditorHtml(this.htmlContent());
            this.enableTaskCheckboxes(this.editorDiv.nativeElement);
        }
    }

    /**
     * `ControlValueAccessor` — accept a new value from the form. Interprets it
     * per {@link mode}: Markdown is converted to HTML, HTML is sanitized. Writes
     * straight through to the contenteditable DOM, so it replaces whatever the
     * user was editing; task checkboxes in the incoming value are re-enabled and
     * their `checked` state re-read from the owning `<li data-checked>`.
     *
     * It does NOT call back into the form ({@link registerOnChange}) — the form
     * already knows the value it just wrote, and echoing it would loop. It does
     * however emit {@link htmlChange} / {@link markdownChange}, which are
     * effects over the content signal this sets and therefore fire for every
     * content change whatever its origin. `null`/`undefined` are treated as the
     * empty string.
     *
     * By default it records no history entry either, so a programmatic
     * `setValue` cannot be undone and undo jumps back to the state before it.
     * Set {@link recordExternalWrites} to make each form write undoable, or use
     * {@link setContent} for an edit your own code is making.
     *
     * Either way it resets the dirty baseline: the value the form just supplied
     * is by definition the saved one, so {@link isDirty} reads false after it.
     */
    writeValue(value: string): void {
        if (this.history().recordExternalWrites) {
            this.flushPendingHistoryPush();
        }
        this.applyExternalHtml(value);
        if (this.history().recordExternalWrites) {
            this.pushHistory();
        }
        this.markClean();
    }

    /**
     * Parse `value` per {@link mode}, write it to the model and straight through
     * to the contenteditable DOM, and re-enable its task checkboxes. Shared by
     * {@link writeValue} and {@link setContent}, which differ only in what they
     * do afterwards — the form callback, history and dirty baseline.
     */
    private applyExternalHtml(value: string): void {
        value ??= '';

        if (this.mode() === 'markdown' && value) {
            this.htmlContent.set(this.markdownService.toHtml(value));
        } else {
            this.htmlContent.set(this.sanitizer.sanitize(value));
        }

        if (this.editorDiv?.nativeElement) {
            this.replaceEditorHtml(this.htmlContent());
            this.enableTaskCheckboxes(this.editorDiv.nativeElement);
        }
    }

    /**
     * Replace the editor's content programmatically, as an edit the code is
     * making — the counterpart to {@link writeValue}, which is the *form*
     * telling the editor what its value is.
     *
     * Unlike `writeValue` it calls back into the form, emits the content
     * outputs, and records one history entry so `Ctrl+Z` restores what the user
     * was looking at. Pass `{ recordHistory: false }` for a write that should
     * not be undoable — restoring a version, say. The caret is left collapsed at
     * the end of the new content. `null`/`undefined` become the empty string.
     *
     * Any in-flight typing burst is flushed as its own entry *before* the new
     * content lands, so a `setContent` arriving mid-sentence cannot swallow
     * what the user had just typed. (§D.5.12 of the spec lists the flush after
     * the write; that order loses the burst — see the spec's corrections.)
     *
     * It deliberately does NOT reset the dirty baseline: content the code
     * inserted is still an unsaved change. Use {@link markClean} after a save.
     *
     * @publicApi
     */
    setContent(value: string, options?: RichTextSetContentOptions): void {
        this.flushPendingHistoryPush();
        this.applyExternalHtml(value);
        this.placeCaretAtEnd();
        this.syncContentFromEditor();
        if (options?.recordHistory !== false) {
            this.pushHistory();
        }
    }

    /** Collapse the caret to the end of the editable's content. */
    private placeCaretAtEnd(): void {
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return;
        const range = this.document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        const selection = this.document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
    }

    /**
     * Treat the current content as saved: {@link isDirty} reads false again
     * until the next change. Call it after persisting the value.
     *
     * The baseline is read back out of the editable rather than taken from the
     * model, so content the browser normalised after the model was written
     * still compares equal. That read also refreshes the model from the DOM —
     * the two are being reconciled, which is the point of marking clean.
     *
     * @publicApi
     */
    markClean(): void {
        this.cleanHtml.set(this.readContentFromEditor() ?? this.htmlContent());
    }

    /**
     * Focus the editable and restore the caret the user last had inside it.
     *
     * `restoreSelection` alone returns early without focusing when the live
     * selection is already in the editor, so the focus call comes first and the
     * restore second — a page button that stole focus still lands the caret
     * back where the user left it.
     *
     * @publicApi
     */
    focus(): void {
        if (this.isDisabled()) return;
        this.focusEditor();
        // Deliberately the saved caret, not the live one: focusing an editable
        // makes the browser drop a default caret at its start, which would
        // otherwise be preferred and silently discard where the user was.
        this.restoreSelection({ preferLive: false });
    }

    /**
     * Insert plain text at the restored caret as one history entry, then focus
     * the editor — the method a page button next to the editor calls.
     *
     * No-op while readonly or disabled, when the text would take the document
     * past {@link maxLength}, and for the empty string (an empty insert would
     * otherwise record a history entry that undoes nothing).
     *
     * @publicApi
     */
    insertText(text: string): void {
        if (text === '') return;
        this.insertAtRestoredCaret(text, () => this.insertTextNode(text));
    }

    /**
     * Insert HTML at the restored caret as one history entry, then focus the
     * editor. The markup goes through the editor's allow-list sanitizer, so a
     * `<script>` is dropped rather than inserted.
     *
     * No-op while readonly or disabled, when nothing survives sanitization, and
     * when its text would take the document past {@link maxLength}.
     * The single sanitize pass both answers that question and supplies the
     * markup that is inserted — deciding and inserting must not disagree.
     *
     * @publicApi
     */
    insertHtml(html: string): void {
        if (!this.canEditContent()) return;
        const sanitized = this.sanitizer.sanitize(html);
        if (sanitized === '') return;
        this.insertAtRestoredCaret(this.plainTextOf(sanitized), () => this.insertSanitizedHtml(sanitized));
    }

    /**
     * Run a toolbar command exactly as a toolbar click would. The narrow
     * {@link RichTextFormatCommand} type is the whole guard — there is no
     * runtime allow-list, because the union is the contract.
     *
     * @publicApi
     */
    format(command: RichTextFormatCommand): void {
        this.onFormatCommand(command);
    }

    /**
     * Whether the content may be edited right now — the guard the public
     * inserts share with the toolbar's own command path.
     */
    private canEditContent(): boolean {
        return !this.readonly() && !this.isDisabled();
    }

    /**
     * `true` when the document has no visible text and no image, rule or table.
     * Shares one rule with `richTextRequired()`, so a form's validity and a
     * "Send" button's disabled state can never disagree.
     *
     * Parses the document on each call, like `characterCount`. Bind it through
     * a `computed` over `htmlOutput()` rather than calling it in a template.
     *
     * @publicApi
     */
    isEmpty(): boolean {
        return isRichTextEmpty(this.htmlContent());
    }

    /**
     * `ControlValueAccessor` — store the form's change callback. It is invoked
     * with the {@link mode}-appropriate string (Markdown or HTML) on every model
     * update: typing, formatting commands, addon mutations, undo/redo and history
     * restore — but never from {@link writeValue}.
     */
    registerOnChange(fn: (value: string) => void): void {
        this.onChange = fn;
    }

    /**
     * `ControlValueAccessor` — store the touched callback. Fired from
     * {@link onBlur}, i.e. on every blur of the editable area, including one
     * caused by moving focus to the toolbar or an addon overlay.
     */
    registerOnTouched(fn: () => void): void {
        this.onTouched = fn;
    }

    /**
     * `ControlValueAccessor` — adopt the form's disabled state, so a reactive
     * form's `control.disable()` / `enable()` (and `new FormControl({ value,
     * disabled: true })`) locks and unlocks the editor. Stored apart from the
     * {@link disabled} input so neither path overrides the other; the editor is
     * locked while either says so — see {@link isDisabled}.
     */
    setDisabledState(isDisabled: boolean): void {
        this.formDisabled.set(isDisabled);
    }

    /**
     * Template-bound `input` handler on the editable area — the typing path.
     * Sanitizes the DOM into the model (stripping the zero-width joiners the
     * floating toolbar leaves behind), publishes the trigger-aware text and caret
     * offset to addon input observers (see `registerInputObserver`) BEFORE the
     * model update so slash/mention triggers see the same values the base does,
     * calls the form's `onChange`, and schedules the debounced history push —
     * skipped for the one input event replaying an undo/redo, which must not
     * become a new entry.
     *
     * Swallowed while disabled or readonly: `contenteditable="false"` stops a
     * real keystroke, but a programmatic DOM mutation still raises `input`, and
     * a locked editor must never write that back into the form.
     */
    onInput(event: Event): void {
        if (this.isDisabled() || this.readonly()) return;

        const div = event.target as HTMLDivElement;
        this.lastInputRule = null;
        const transformed = this.applyInputRules(event);
        this.sweepSpentCaretAnchors(div);
        const html = this.sanitizer.sanitize(this.undecoratedMarkup(div)).replaceAll('\u200B', '');

        const triggerTextContent = this.buildTriggerAwareText(div.innerHTML);
        const selection = this.document.getSelection();
        const hasSelection = !!selection && selection.rangeCount > 0;
        const caretOffset = hasSelection
            ? this.getCaretOffset(div)
            : triggerTextContent.length;

        this.notifyInputObservers(triggerTextContent, caretOffset);

        this.htmlContent.set(html);

        const outputValue = this.mode() === 'markdown'
            ? this.markdownService.toMarkdown(html)
            : html;
        this.onChange(outputValue);

        if (transformed) {
            this.pushHistory();
        } else {
            this.scheduleDebouncedHistoryPush();
        }

        // LAST, and after the value has already been read: the repaint must
        // never be what a reader of the document sees, only what the author
        // does.
        this.scheduleCodeHighlight();
    }

    /**
     * Template-bound `keydown` handler on the editable area, in strict priority
     * order:
     *
     * 1. Addon keydown interceptors (`registerKeydownInterceptor`) — the first
     *    one to return `true` consumes the event and nothing below runs.
     * 2. The registered shortcut bindings (`Mod+B/I/U`, `Mod+K`, `Mod+Z`,
     *    `Mod+Shift+Z` / `Mod+Y`, `Mod+Shift+H`, `Mod+F`, `Mod+H`), dispatched
     *    through `ShortcutBindingService` so the user's remappings apply. A
     *    matched binding calls `preventDefault` for us; the editing ones are
     *    gated on the editor being neither disabled nor readonly.
     * 3. `Escape` — hides the floating toolbar (not prevented; other handlers
     *    still see it).
     * 4. `Tab` — always prevented: indents/outdents the list item under the
     *    caret (`Shift+Tab` outdents), or inserts a literal tab outside a list,
     *    so focus never leaves the editor.
     * 5. `Enter` without Shift — the block-exit rules: continue or leave a task
     *    list, step from a `<summary>` into its `<details>` body, break out of an
     *    empty trailing `<details>` block, and newline-vs-exit inside a code
     *    block. Plain paragraphs fall through to the browser.
     */
    onKeydown(event: KeyboardEvent): void {
        if (this.dispatchKeydownInterceptors(event)) return;
        if (this.shortcutHandle?.dispatch(event)) return;

        if (event.key === 'Backspace' && this.revertLastInputRule()) {
            event.preventDefault();
            return;
        }
        this.lastInputRule = null;
        this.confineCaretToTaskText();

        if (this.handleTaskRowJoin(event)) return;
        if (this.handleVerticalArrowInTaskRow(event)) return;

        if ((event.key === 'Delete' || event.key === 'Backspace')
            && this.handleDeleteAcrossTableBoundary(event)) return;

        if (event.key === 'Escape') {
            this.showFloatingToolbar.set(false);
        }

        if (event.key === 'Tab') {
            this.handleTabKey(event);
        }

        if (event.key === 'Enter' && !event.shiftKey) {
            this.handleEnterKey(event);
        }
    }

    private handleTabKey(event: KeyboardEvent): void {
        event.preventDefault();
        const listItem = this.getParentListItem();
        if (!listItem) {
            this.insertTextNode('\t');
            return;
        }
        if (event.shiftKey) {
            this.outdentListItem();
        } else {
            this.indentListItem();
        }
    }

    private handleEnterKey(event: KeyboardEvent): void {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) return;

        const range = selection.getRangeAt(0);

        if (this.handleEnterOnCodeFence(event)) return;
        if (this.handleEnterInTaskList(event, selection)) return;
        if (this.handleEnterInSummary(event, range, selection)) return;
        if (this.handleEnterAtDetailsEnd(event, range, selection)) return;
        if (this.handleEnterInBlockquote(event, range, selection)) return;
        if (this.handleEnterLeavingList(event, range, selection)) return;
        if (this.handleEnterInInlineCode(event, range, selection)) return;
        this.handleEnterInCodeBlock(event, range, selection);
    }

    /**
     * Break out of an inline `<code>` span on Enter, into a plain paragraph.
     *
     * The browser splits the enclosing paragraph on Enter and clones the inline
     * formatting into the new one, so pressing Enter inside inline code landed
     * the caret in a SECOND empty `<code>` — the span propagated forward and
     * there was no way to type unformatted text again. Blocks already exit on
     * Enter; inline code now matches, and `Shift+Enter` still gives a line
     * break that keeps the formatting.
     */
    private handleEnterInInlineCode(event: KeyboardEvent, range: Range, selection: Selection): boolean {
        const code = this.findAncestorByTag(range.startContainer, 'CODE');
        if (!code || this.findAncestorByTag(range.startContainer, 'PRE')) return false;

        // The fourth line walker this replaced had no TD or TH in its tag set,
        // so inside a table cell it walked past the cell to the editor and
        // returned null: Enter in inline code in a cell did nothing at all.
        const editor = this.editorDiv?.nativeElement;
        const line = editor ? lineOf(code, editor) : null;
        if (!line) return false;

        event.preventDefault();

        const p = this.document.createElement('p');
        p.innerHTML = '<br>';
        // Not simply after the line: after an `<li>` or a `<td>` that would put
        // a paragraph inside a list or a table row. When the block has to go
        // INSIDE the line, the line's own text gets a paragraph first, or it
        // would be left in an element that is now a container and belong to no
        // line at all.
        if (lineKeepsItsElement(line)) this.giveLineItsOwnBlock(line);
        const at = positionAfterLine(line);
        at.parent.insertBefore(p, at.before);
        this.setSelectionRange(selection, p, 0);

        this.syncContentFromEditor();
        this.pushHistory();
        return true;
    }

    /**
     * Opens a code block when Enter completes a ``` fence. Keydown-driven, so
     * no `input` event follows to push the history entry — this path syncs and
     * pushes for itself, the way every other command does.
     */
    private handleEnterOnCodeFence(event: KeyboardEvent): boolean {
        if (!this.markdownShortcuts() || this.isDisabled() || this.readonly()) return false;

        const context = this.inputRuleContext();
        if (!context) return false;
        if (context.blockPrefix.length > RichTextEditorComponent.MAX_BLOCK_MARKER_LENGTH) return false;

        const block = this.blockRuleTarget(context.block);
        if (!block) return false;

        const match = matchBlockInputRule(context.blockPrefix, '\n');
        if (!match) return false;

        event.preventDefault();
        this.snapshotBeforeTransform();
        this.removeLeadingCharacters(block, match.markerLength - 1);
        this.lastInputRule = { block: this.buildBlockForRule(block, match) };
        this.syncContentFromEditor();
        this.pushHistory();
        this.updateActiveFormats();
        return true;
    }

    /**
     * Backspace at the start of a task-list item removes that item, or unwraps
     * the list when it is the only one left.
     *
     * The browser cannot do this itself: an item is
     * `<li><input type="checkbox"><span>…</span></li>`, so the caret at offset 0
     * of the span has a non-editable `<input>` before it and the default
     * Backspace has nothing it is willing to delete — the key appeared dead.
     * Pressing ArrowLeft first moved the caret onto the checkbox, where the
     * default then deleted the whole row, which is the "buggy" behaviour that
     * made the key look intermittent.
     */
    /**
     * Delete a selection that starts or ends inside a table without letting the
     * browser reparent content across the table's edge.
     *
     * Left to itself, contenteditable merges the surviving tail of a following
     * paragraph INTO the last cell and drops the paragraph — so the block that
     * lets an author click below a table disappears, and unrelated text ends up
     * living in table markup. Each side of the boundary is cleared in place
     * instead, which keeps both structures and leaves the caret where the user
     * was working.
     */
    private handleDeleteAcrossTableBoundary(event: KeyboardEvent): boolean {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return false;

        const range = selection.getRangeAt(0);
        const startTable = this.tableAncestorOf(range.startContainer);
        const endTable = this.tableAncestorOf(range.endContainer);
        if (startTable === endTable) return false;

        event.preventDefault();
        this.deleteWithinEachBlock(range);
        this.applyMutation({ focus: true });
        return true;
    }

    /** The table an editor node sits in, or null when it sits outside every table. */
    private tableAncestorOf(node: Node): HTMLTableElement | null {
        const editor = this.editorDiv?.nativeElement;
        if (!editor?.contains(node)) return null;
        const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
        return element?.closest('table') ?? null;
    }

    /**
     * Clear a range block by block, so nothing is carried from one block into
     * another. Walks the text nodes the range touches and trims each in place.
     */
    private deleteWithinEachBlock(range: Range): void {
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return;

        const walker = this.document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        const touched: Text[] = [];
        let node = walker.nextNode() as Text | null;
        while (node) {
            if (range.intersectsNode(node)) touched.push(node);
            node = walker.nextNode() as Text | null;
        }

        for (const text of touched) {
            const from = text === range.startContainer ? range.startOffset : 0;
            const to = text === range.endContainer ? range.endOffset : text.data.length;
            text.deleteData(from, Math.max(0, to - from));
        }

        const collapsed = this.document.createRange();
        collapsed.setStart(range.startContainer, range.startOffset);
        collapsed.collapse(true);
        const selection = this.document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(collapsed);
    }

    /**
     * Backspace at the start of a line, or Delete at its end, joins it to the
     * line next to it, the way the browser joins two paragraphs.
     *
     * The browser cannot do this itself inside a task list: a row is
     * `<li><input type="checkbox"><span>...</span></li>`, so what its own
     * Backspace or Delete finds next is the checkbox, and deleting that merges
     * the rows with the row's struck, muted rendering baked into inline styles
     * on the surviving text.
     *
     * Which line is next to it is {@link lineAbove}/{@link lineBelow}, in
     * document order, so a sub-list, a plain item among task rows and the last
     * row of a nested list are one case instead of three rules that each
     * missed a different one.
     */
    private handleTaskRowJoin(event: KeyboardEvent): boolean {
        if (event.key !== 'Backspace' && event.key !== 'Delete') return false;
        const caret = this.taskRowCaret();
        if (!caret) return false;
        const joined = event.key === 'Backspace'
            ? this.joinLineUpwards(caret)
            : this.joinLineFromBelow(caret);
        if (!joined) return false;
        event.preventDefault();
        this.syncContentFromEditor();
        this.pushHistory();
        return true;
    }

    /** Backspace at a line's start: its text moves onto the line above it. */
    private joinLineUpwards(caret: TaskRowCaret): boolean {
        if (!this.atLineTextStart(caret)) return false;
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return false;
        const above = lineAbove(buildLineIndex(editor), caret.line);
        if (!above) return this.firstLineLeavesItsList(caret);
        // A neighbour in document order is not automatically a neighbour to
        // join with: merging a row into the cell or the code block above it
        // destroyed them both.
        if (!linesMayJoin(caret.line, above)) return false;
        this.moveLineText(caret.line, above);
        this.removeJoinedLine(caret.line);
        return true;
    }

    /** Delete at a line's end: the text of the line below moves onto it. */
    private joinLineFromBelow(caret: TaskRowCaret): boolean {
        if (!this.atLineTextEnd(caret)) return false;
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return false;
        const below = lineBelow(buildLineIndex(editor), caret.line);
        if (!below || !linesMayJoin(caret.line, below)) return false;
        this.moveLineText(below, caret.line, { keepCaret: true });
        this.removeJoinedLine(below);
        return true;
    }

    /**
     * The caret is on the document's very first line and that line is a list
     * row: it leaves the list as a paragraph carrying its text, and the rows
     * after it keep their list.
     */
    private firstLineLeavesItsList(caret: TaskRowCaret): boolean {
        const list = caret.row.parentElement;
        if (!list || !isNestedList(list)) return false;
        const paragraph = this.document.createElement('p');
        list.parentNode?.insertBefore(paragraph, list);
        this.moveLineText(
            caret.line,
            { kind: 'block', owner: paragraph, holder: paragraph },
            { placeholder: 'block' },
        );
        this.promoteNestedRows(caret.row, list);
        this.placeCaretInJoinedParagraph(paragraph);
        caret.row.remove();
        if (list.children.length === 0) list.remove();
        if (list.isConnected) this.separateListKindsKeepingCaret(list);
        return true;
    }

    /**
     * Take a line out once its text has gone, keeping the lines nested under it
     * at the level it occupied and dropping a list left with no items.
     */
    private removeJoinedLine(line: Line): void {
        const owner = line.owner;
        const list = owner.parentElement;
        this.promoteNestedRows(owner, list);
        owner.remove();
        if (list && isNestedList(list) && list.children.length === 0) list.remove();
        if (list?.isConnected && isNestedList(list)) this.separateListKindsKeepingCaret(list);
    }

    /**
     * {@link separateListKinds}, keeping the caret on the character it was on:
     * moving the items into new lists detaches the nodes the selection points at.
     */
    private separateListKindsKeepingCaret(list: Element): void {
        const editor = this.editorDiv?.nativeElement;
        const selection = this.document.getSelection();
        const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        const caret = editor && range ? caretPosition(buildLineIndex(editor), range) : null;
        if (!separateListKinds(list as HTMLElement) || !caret || !selection) return;
        selection.removeAllRanges();
        selection.addRange(placeCaretIn(caret.line, caret.offset));
    }

    /** Move the lists nested under `row` into `list`, in `row`'s place. */
    private promoteNestedRows(row: HTMLElement, list: Element | null): void {
        // Not `list?.insertBefore` inside the loop: with no list the child is
        // never removed and the loop never ends. A hang, not a no-op.
        if (!list) return;
        for (const nested of Array.from(row.children)) {
            if (!isNestedList(nested)) continue;
            while (nested.firstChild) list.insertBefore(nested.firstChild, row);
        }
    }

    /**
     * Append one line's text to another. A line left empty keeps a space so it
     * can still hold a caret; a `'block'` target is left truly empty for its
     * own caller. Unless `keepCaret`, the caret lands on the join.
     *
     * The text goes BEFORE the target's own nested list, or it would render
     * under that list instead of on the line it joined.
     */
    private moveLineText(
        from: Line,
        into: Line,
        options: { keepCaret?: boolean; placeholder?: 'line' | 'block' } = {},
    ): void {
        const target = lineOwnNodes(into);
        // The one emptiness rule, not a text test of its own: a target line
        // holding an image carries no text, so testing text alone read it as
        // padding and deleted the image before the incoming text landed.
        if (lineIsEmpty(into)) {
            for (const node of target) node.remove();
        }
        const moved = lineOwnNodes(from).filter((node) =>
            !(node.nodeType === Node.TEXT_NODE && PLACEHOLDER_ONLY.test((node as Text).data)));
        const holder = into.holder;
        const stop = Array.from(holder.childNodes).find((node) => isNestedList(node)) ?? null;
        const joinAt = stop ? Array.prototype.indexOf.call(holder.childNodes, stop) : holder.childNodes.length;
        for (const node of moved) {
            if (stop) stop.before(node);
            else holder.appendChild(node);
        }
        if (lineOwnNodes(into).length === 0 && options.placeholder !== 'block') {
            holder.appendChild(this.document.createTextNode('\u00A0'));
        }
        if (options.keepCaret) return;
        const selection = this.document.getSelection();
        if (!selection) return;
        const caret = this.document.createRange();
        caret.setStart(holder, Math.min(joinAt, holder.childNodes.length));
        caret.collapse(true);
        selection.removeAllRanges();
        selection.addRange(caret);
    }

    /**
     * Put the caret in the paragraph a joined-away first line left behind,
     * keeping an emptied one a genuinely empty block (`<p><br></p>`) rather
     * than a paragraph holding a space, which counts as a character and hides
     * the placeholder.
     */
    private placeCaretInJoinedParagraph(paragraph: HTMLElement): void {
        if (paragraph.hasChildNodes()) {
            this.placeCaretAtStartOfBlock(paragraph);
            return;
        }
        paragraph.innerHTML = '<br>';
        const selection = this.document.getSelection();
        if (selection) this.setSelectionRange(selection, paragraph, 0);
    }

    /**
     * ArrowUp / ArrowDown from a task row's text, moved by the editor.
     *
     * The browser counts the caret position beside the row's checkbox as a line
     * stop of its own, so one press went there and only a second reached the
     * row above. The move is made here and repeated once when it landed on such
     * a position. A row that WRAPS over several lines is not a reason to
     * repeat: its own lines are real stops the author is stepping through.
     */
    private handleVerticalArrowInTaskRow(event: KeyboardEvent): boolean {
        if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown')
            || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
        const caret = this.taskRowCaret();
        const selection = this.document.getSelection();
        if (!caret || typeof selection?.modify !== 'function') return false;

        event.preventDefault();
        const direction = event.key === 'ArrowUp' ? 'backward' : 'forward';
        selection.modify('move', direction, 'line');
        if (this.caretBesideLineText()) selection.modify('move', direction, 'line');
        this.confineCaretToTaskText();
        return true;
    }

    /**
     * Move text the browser left beside a row's span back into it.
     *
     * The span is the row's line, and every caret, strike and emptiness rule
     * reads it. Contenteditable does not honour that on its own: text typed at
     * the span's edge can land in the row instead, and the row then renders
     * unstruck when checked and reads as empty, so Enter left the list rather
     * than adding a row. Repaired as the caret moves, on the caret's row only.
     */
    private gatherStrayRowText(row: HTMLElement, span: HTMLElement): void {
        const stray = Array.from(row.childNodes).filter((node) =>
            node !== span && node.nodeName !== 'INPUT' && !isNestedList(node));
        if (stray.length === 0) return;
        const selection = this.document.getSelection();
        const caret = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        const anchor = caret ? { node: caret.startContainer, offset: caret.startOffset } : null;
        for (const node of stray) span.appendChild(node);
        if (selection && anchor?.node.isConnected) this.setSelectionRange(selection, anchor.node, anchor.offset);
    }

    /** Whether the caret sits in a line but outside its text — a checkbox's own stop. */
    private caretBesideLineText(): boolean {
        const selection = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (!selection?.isCollapsed || selection.rangeCount === 0 || !editor) return false;
        const line = lineOf(selection.getRangeAt(0).startContainer, editor);
        if (!line || line.holder === line.owner) return false;
        return !line.holder.contains(selection.getRangeAt(0).startContainer);
    }

    /**
     * A collapsed caret inside the text of a line that belongs to a list row.
     *
     * The join and arrow rules only run for list rows: a plain paragraph's
     * Backspace and Delete are the browser's own job and always were.
     */
    private taskRowCaret(): TaskRowCaret | null {
        const selection = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (!selection || selection.rangeCount === 0 || !editor) return null;
        const range = selection.getRangeAt(0);
        if (!range.collapsed) return null;
        const line = lineOf(range.startContainer, editor);
        if (line?.kind !== 'item') return null;
        if (!line.holder.contains(range.startContainer)) return null;
        return { line, row: line.owner, span: line.holder, range };
    }

    /** Whether the caret sits at the very start of its line's text, padding aside. */
    private atLineTextStart({ line, range }: TaskRowCaret): boolean {
        const before = this.document.createRange();
        before.setStart(line.holder, 0);
        before.setEnd(range.startContainer, range.startOffset);
        return rangeShowsNothing(before);
    }

    /** Whether the caret sits at the very end of its line's text, padding aside. */
    private atLineTextEnd({ line, range }: TaskRowCaret): boolean {
        const nodes = lineOwnNodes(line);
        const last = nodes.at(-1);
        if (!last) return true;
        const after = this.document.createRange();
        after.setStart(range.startContainer, range.startOffset);
        after.setEndAfter(last);
        return rangeShowsNothing(after);
    }

    /**
     * Confine a collapsed caret in a task item to the item's text span.
     *
     * `<li><input type="checkbox"><span>…</span></li>` has caret positions
     * before and after the checkbox that the browser happily lands on: ArrowUp
     * from the row below stops on them, and so does a click at the row's edge.
     * Text typed there ends up before the checkbox, and Backspace there hands
     * the browser the checkbox to delete, which merges the row into its
     * neighbour and bakes the row's struck, muted rendering into inline styles
     * on the surviving text. The span is the only place a caret belongs.
     */
    private confineCaretToTaskText(): void {
        const selection = this.document.getSelection();
        if (!selection?.isCollapsed || selection.rangeCount === 0) return;
        const taskLi = this.getParentTaskListItem();
        const span = taskLi?.querySelector<HTMLElement>(':scope > span');
        if (!taskLi || !span) return;
        this.gatherStrayRowText(taskLi, span);
        const range = selection.getRangeAt(0);
        const container = range.startContainer;
        const element = container.nodeType === Node.ELEMENT_NODE ? (container as Element) : container.parentElement;
        // A caret in a list nested under the row belongs to that list.
        if (span.contains(container) || element?.closest('li, ul, ol, table') !== taskLi) return;

        const spanStart = this.document.createRange();
        spanStart.setStart(span, 0);
        spanStart.collapse(true);
        if (range.compareBoundaryPoints(Range.START_TO_START, spanStart) < 0) {
            this.placeCaretAtStartOfBlock(span);
        } else {
            this.placeCaretAtEndOf(span);
        }
    }

    /**
     * Put the caret after the last character of `element`.
     *
     * It used the element's FIRST text node, so a row reading "hello <b>world</b>"
     * put a caret meant for the end of the line after "hello", and typing landed
     * in the middle.
     */
    private placeCaretAtEndOf(element: Element): void {
        const selection = this.document.getSelection();
        if (!selection) return;
        const range = this.document.createRange();
        const last = this.lastShownText(element);
        if (last) {
            range.setStart(last, last.data.length);
        } else if (holdsNothing(element)) {
            const target = this.emptyBlockCaretTarget(element as HTMLElement);
            range.setStart(target, target.data.length);
        } else {
            range.setStart(element, element.childNodes.length);
        }
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
    }

    /** The last text node in `element` that shows a character other than caret padding. */
    private lastShownText(element: Element): Text | null {
        const walker = this.document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let found: Text | null = null;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!PLACEHOLDER_ONLY.test((node as Text).data)) found = node as Text;
        }
        return found;
    }

    private handleEnterInTaskList(event: KeyboardEvent, selection: Selection): boolean {
        const taskLi = this.getParentTaskListItem();
        if (!taskLi) return false;

        event.preventDefault();
        // Its own text-only test deleted a row holding only an image: the row
        // read as blank, so Enter took the "leave the list" branch and took the
        // image with it.
        const editor = this.editorDiv?.nativeElement;
        const line = editor ? lineOf(taskLi, editor) : null;
        if (line && lineIsEmpty(line)) {
            this.exitTaskList(taskLi, selection);
        } else {
            this.insertNewTaskListItem(taskLi, selection);
        }
        this.syncContentFromEditor();
        this.pushHistory();
        return true;
    }

    /**
     * The row Enter adds below the caret's row, built by
     * {@link createTaskListItem} like every other row.
     *
     * It used to build its own, with a different placeholder and without
     * writing the checkbox's `checked` property, so a row's behaviour depended
     * on which of the two builders happened to make it.
     */
    private insertNewTaskListItem(taskLi: HTMLElement, selection: Selection): void {
        const newLi = this.createTaskListItem(false);
        taskLi.parentNode?.insertBefore(newLi, taskLi.nextSibling);
        // Inside the seeded text, not at the span's boundary: typing then lands
        // in the span whatever the browser makes of the boundary, and before
        // the seed so the row does not start with a space.
        const anchor = newLi.querySelector<HTMLElement>(':scope > span')?.firstChild;
        if (anchor) this.setSelectionRange(selection, anchor, 0);
    }

    private exitTaskList(taskLi: HTMLElement, selection: Selection): void {
        // A row in a nested list steps out one level, as a plain nested item
        // does. Leaving the list from there built a paragraph inside the parent
        // row, which the next keypress moved into that row's text.
        if (this.moveItemOutOneLevel(taskLi)) {
            // At the start of the row's text, however the row is padded: before a
            // non-breaking-space seed, after a zero-width anchor, and in a new
            // anchor when the span is empty.
            const span = taskLi.querySelector<HTMLElement>(':scope > span');
            if (span) this.placeCaretAtStartOfBlock(span);
            return;
        }
        const parentList = taskLi.parentElement;
        const p = this.document.createElement('p');
        p.innerHTML = '<br>';
        parentList?.parentNode?.insertBefore(p, parentList.nextSibling);
        taskLi.remove();
        if (parentList && !parentList.hasChildNodes()) parentList.remove();
        this.setSelectionRange(selection, p, 0);
    }

    private handleEnterInSummary(event: KeyboardEvent, range: Range, selection: Selection): boolean {
        const summaryEl = this.findAncestorByTag(range.startContainer, 'SUMMARY');
        if (!summaryEl) return false;

        event.preventDefault();
        const details = summaryEl.parentElement;
        if (!details) return true;

        let contentEl = summaryEl.nextElementSibling;
        if (!contentEl) {
            contentEl = this.document.createElement('p');
            contentEl.innerHTML = '<br>';
            details.appendChild(contentEl);
        }
        this.setSelectionRange(selection, contentEl, 0);
        return true;
    }

    /**
     * Leave a blockquote on Enter. `Shift+Enter` adds a line inside it and
     * never reaches here, so the two keys mean exactly one thing each.
     *
     * Before this there was no way out at all: every following line stayed
     * quoted and the only escape was deleting the quote. An empty-line
     * two-step was tried first and rejected — the browser's own handling
     * opened a SECOND sibling blockquote rather than a new line in the
     * existing one, which renders as two bordered quotes with a gap.
     */
    private handleEnterInBlockquote(event: KeyboardEvent, range: Range, selection: Selection): boolean {
        const quote = this.findAncestorByTag(range.startContainer, 'BLOCKQUOTE');
        if (!quote) return false;

        // A quoted list, table or code block owns its Enter; every other line
        // of the quote is left on Enter, as a code block is. Round 17 narrowed
        // this to a blank last line so a quoted paragraph could be split with
        // Enter, which silently retired the one-key exit: with Shift+Enter
        // already adding a row, Enter had no job left but leaving.
        // A quoted list, table or code block owns its own Enter: its lines are
        // not the quote's own, so the handler stands down. That used to be a
        // bespoke walk with its own tag set; it is now just "is this line the
        // quote's own child".
        const editor = this.editorDiv?.nativeElement;
        const quoted = editor ? lineOf(range.startContainer, editor) : null;
        if (!quoted || (quoted.owner.parentElement !== quote && quoted.owner !== quote)) return false;
        const line = quoted.owner;

        event.preventDefault();

        const p = this.document.createElement('p');
        p.innerHTML = '<br>';
        quote.parentNode?.insertBefore(p, quote.nextSibling);
        this.setSelectionRange(selection, p, 0);

        // A blank line has done its job; leaving it behind put an empty row at
        // the end of the quote.
        if (this.holdsNoContent(line)) line.remove();
        if (this.holdsNoContent(quote)) {
            quote.remove();
        }

        this.syncContentFromEditor();
        this.pushHistory();
        return true;
    }

    /**
     * Enter on an empty top-level list item leaves the list into a `<p>`.
     *
     * Without this the keypress fell through to the browser, whose default
     * block separator is `<div>` -- so exiting a list produced
     * `<div><br></div>` while every other block-creation path in this component
     * builds a `<p>`. The inconsistency reached the output HTML, where markdown
     * conversion and any consumer styling that targets `p` silently missed
     * those blocks.
     *
     * Nested items are left alone: there the right behaviour is to outdent one
     * level, which {@link outdentListItem} already does.
     */
    private handleEnterLeavingList(event: KeyboardEvent, range: Range, selection: Selection): boolean {
        const li = this.findAncestorByTag(range.startContainer, 'LI');
        if (!li) return false;
        if (!this.holdsNoContent(li)) return false;

        const list = li.parentElement;
        if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return false;
        if (list.parentElement?.tagName === 'LI') return false;
        if (li !== list.lastElementChild) return false;

        event.preventDefault();

        const p = this.document.createElement('p');
        p.innerHTML = '<br>';
        list.parentNode?.insertBefore(p, list.nextSibling);
        li.remove();
        if (list.children.length === 0) {
            list.remove();
        }
        this.setSelectionRange(selection, p, 0);

        this.syncContentFromEditor();
        this.pushHistory();
        return true;
    }

    private handleEnterAtDetailsEnd(event: KeyboardEvent, range: Range, selection: Selection): boolean {
        const detailsEl = this.findAncestorByTag(range.startContainer, 'DETAILS');
        if (!detailsEl) return false;

        const lastChild = detailsEl.lastElementChild;
        if (!lastChild || lastChild.tagName === 'SUMMARY') return false;

        // The block is left from its last line, and only when that line is
        // blank. The old at-end test compared the caret's offset with its own
        // container's text length, which says nothing about the end of a line
        // whose caret sits in a nested inline element — and it earned nothing
        // either, because a line with any content is refused on the next test.
        const editor = this.editorDiv?.nativeElement;
        const line = editor ? lineOf(range.startContainer, editor) : null;
        if (!line || !lastChild.contains(range.startContainer) || !lineIsEmpty(line)) return false;

        event.preventDefault();
        const p = this.document.createElement('p');
        p.innerHTML = '<br>';
        const at = positionAfterLine({ kind: 'block', owner: detailsEl, holder: detailsEl });
        at.parent.insertBefore(p, at.before);
        lastChild.remove();
        this.setSelectionRange(selection, p, 0);
        this.syncContentFromEditor();
        this.pushHistory();
        return true;
    }

    private handleEnterInCodeBlock(event: KeyboardEvent, range: Range, selection: Selection): void {
        const preElement = this.findAncestorByTag(range.startContainer, 'PRE') as HTMLPreElement | null;
        if (!preElement) return;

        event.preventDefault();
        const codeElement = preElement.querySelector('code');
        const textNode = codeElement ?? preElement;

        // Enter always leaves the block; Shift+Enter is how you add a line
        // inside it, and it never reaches here. The old two-step (Enter opens a
        // blank line, a second Enter steps out) meant the exit had to detect
        // and then unpick that blank line, which is what flattened multi-line
        // blocks. One key, one meaning.
        this.exitCodeBlock(preElement, textNode, selection, this.trailingBreakIn(textNode));
        this.syncContentFromEditor();
        this.pushHistory();
    }

    /**
     * Leave a code block on the second Enter, dropping the trailing newline the
     * first one added.
     *
     * Trims that newline from the LAST text node rather than reassigning
     * Removes whichever blank line the first Enter left — a trailing `<br>`
     * (what `Shift+Enter` actually inserts) or a trailing `"\n"` — instead of
     * reassigning `textContent` on the whole block. That assignment replaced
     * every child with one text node, so a multi-line block collapsed into a
     * single line the moment the user pressed Enter twice to get out. Arrowing
     * out never reached this path, which is why only double-Enter showed it.
     */
    private exitCodeBlock(
        preElement: HTMLPreElement,
        textNode: Element | HTMLPreElement,
        selection: Selection,
        trailingBreak: HTMLBRElement | null,
    ): void {
        // Only tidy a blank line the user left behind with Shift+Enter; never
        // reassign `textContent` on the block, which replaces every child with
        // one text node and flattens a block whose lines are <br> elements.
        const last = this.lastTextNodeIn(textNode);
        if (last?.data.endsWith('\n') && !last.data.trim()) {
            last.remove();
        } else if (trailingBreak) {
            trailingBreak.remove();
        }

        const p = this.document.createElement('p');
        p.innerHTML = '<br>';
        preElement.parentNode?.insertBefore(p, preElement.nextSibling);
        this.setSelectionRange(selection, p, 0);
    }

    /** The block's last text node, or `null` when it holds none. */
    private lastTextNodeIn(root: Node): Text | null {
        const walker = this.document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let last: Text | null = null;
        let node = walker.nextNode() as Text | null;
        while (node) {
            last = node;
            node = walker.nextNode() as Text | null;
        }
        return last;
    }

    /**
     * The `<br>` that ends the block, if the last meaningful child is one.
     *
     * `Shift+Enter` inserts a `<br>` rather than a `"\n"`, so a block built
     * that way carries no newline in `textContent` at all — the exit check
     * looked for one, never found it, and treated the second Enter as another
     * newline. Reassigning `textContent` to trim it then flattened every child
     * into a single text node, collapsing the block's lines into one.
     */
    private trailingBreakIn(root: Node): HTMLBRElement | null {
        const children = Array.from(root.childNodes);
        for (let i = children.length - 1; i >= 0; i--) {
            const node = children[i];
            if (node.nodeType === Node.TEXT_NODE && !(node as Text).data.trim()) continue;
            return node.nodeName === 'BR' ? (node as HTMLBRElement) : null;
        }
        return null;
    }

    private findAncestorByTag(startNode: Node, tagName: string): HTMLElement | null {
        let node: Node | null = startNode;
        while (node && node !== this.editorDiv?.nativeElement) {
            if (node.nodeType === Node.ELEMENT_NODE && (node as Element).tagName === tagName) {
                return node as HTMLElement;
            }
            node = node.parentNode;
        }
        return null;
    }

    private setSelectionRange(selection: Selection, node: Node | Element, offset: number): void {
        const newRange = this.document.createRange();
        newRange.setStart(node, offset);
        newRange.setEnd(node, offset);
        selection.removeAllRanges();
        selection.addRange(newRange);
    }

    /**
     * Template-bound `beforeinput` handler — the only place {@link maxLength} is
     * actually enforced on typing, by cancelling the insertion that would push
     * the plain-text length past the limit (a replaced selection counts as freed
     * budget). Inert when no `maxLength` is set, and never blocks deletions or
     * formatting commands, so an over-limit document can always be edited back
     * down. Pasting is budgeted separately inside {@link onPaste}.
     */
    onBeforeInput(event: Event): void {
        const inputEvent = event as InputEvent;
        if (!this.maxLength() || inputEvent.inputType.startsWith('delete') || inputEvent.inputType.startsWith('format')) {
            return;
        }

        // A drop or a paste carries its text in dataTransfer, not data: read
        // as empty, it got past the limit whole.
        if (this.exceedsMaxLength(inputEvent.data ?? this.transferredText(inputEvent.dataTransfer))) {
            event.preventDefault();
        }
    }

    /**
     * The text a drop or a paste would add, from the flavour that is inserted:
     * the HTML when there is some, else the plain text.
     */
    private transferredText(data: DataTransfer | null | undefined): string {
        const html = data?.getData('text/html') ?? '';
        return html ? this.plainTextOf(html) : data?.getData('text/plain') ?? '';
    }

    /**
     * Template-bound `paste` handler. The native paste is ALWAYS cancelled first
     * — nothing reaches the DOM unfiltered — and any pending debounced history
     * push is flushed so the paste lands as its own undo step. Then, in order:
     * disabled/readonly swallow the paste; addon paste interceptors
     * (`registerPasteInterceptor`, e.g. the images addon claiming image files)
     * get a chance to consume it; {@link maxLength} truncates to the remaining
     * budget (inserting the truncation as plain text) or drops the paste when
     * there is none left; otherwise the `text/html` flavour — falling back to
     * `text/plain` — goes through the paste normalizer (which strips Word/Docs
     * cruft) and the sanitizer before insertion.
     */
    onPaste(event: ClipboardEvent): void {
        event.preventDefault();
        this.lastInputRule = null;
        this.flushPendingHistoryPush();

        if (this.isDisabled() || this.readonly()) {
            return;
        }

        for (const interceptor of this.pasteInterceptors) {
            if (interceptor(event)) {
                return;
            }
        }

        const html = event.clipboardData?.getData('text/html');
        const text = event.clipboardData?.getData('text/plain') ?? '';
        const normalized = this.pasteNormalizer.normalize(html ?? null, text);

        // Budgeted on the flavour that is inserted. The plain flavour alone let
        // a paste whose HTML says more than its plain text through the limit.
        if (this.handlePasteMaxLength(this.plainTextOf(normalized))) {
            return;
        }

        this.insertHtmlFragment(normalized);
        this.pushHistory();
    }

    /**
     * Enforce `maxLength` on a paste, returning `true` when the paste was fully
     * handled here. `text` is the visible text of what the paste inserts -- the
     * normalized HTML flavour when there is one -- and the over-limit path
     * inserts it, truncated, as plain text.
     */
    /**
     * The visible text an HTML fragment contributes, for budgeting against
     * {@link maxLength}. Markup length would be the wrong unit — a small table
     * or a link carries far more markup than the characters a reader sees.
     */
    private plainTextOf(html: string): string {
        // The sanitizer's inert DOMParser, not a live element: the markup here
        // is not yet sanitized, and assigning it to a live div starts image
        // fetches and compiles inline handlers on the detached tree.
        return this.sanitizer.stripTags(html);
    }

    /**
     * The suggestion popup an addon has open, for the combobox ARIA on the
     * editable. Held here because the attributes belong to the editable, which
     * the base owns, while the popup belongs to the addon.
     */
    protected readonly activeSuggestionPopup = signal<
        { readonly controlsId: string; readonly activeOptionId: string | null } | null
    >(null);

    /** Announce or clear an addon's suggestion popup (addon host surface). */
    setActiveSuggestionPopup(
        popup: { readonly controlsId: string; readonly activeOptionId: string | null } | null,
    ): void {
        this.activeSuggestionPopup.set(popup);
    }

    /**
     * Remaining character budget for addons (addon host surface).
     *
     * Addons mutate through `mutateContent`, which cannot know what they intend
     * to write, so the budget is published for them to check rather than
     * enforced behind their backs.
     */
    remainingLength(): number {
        const max = this.maxLength();
        if (!max) return Number.POSITIVE_INFINITY;
        const currentText = this.perceivedText();
        // Signed, not clamped at zero: an addon whose text is already in the
        // document needs to know whether it is OVER, and zero cannot say.
        return max - (graphemeLength(currentText) - this.getSelectedTextLength());
    }

    /**
     * Whether inserting `text` would take the document past {@link maxLength}.
     *
     * `maxLength` used to be enforced only while typing and pasting, so every
     * programmatic insert — emoji, links, images, tables, and anything an addon
     * adds later — could push content past a limit the consumer had set. These
     * seams are the shared funnel for all of them, so the check belongs here
     * rather than in each addon. Unlike a paste, an insert is not truncated: a
     * half-inserted link or table is worse than none.
     */
    /**
     * The document's text as the user perceives it.
     *
     * Empty blocks carry a `\u200B` caret anchor, which is invisible, is
     * stripped from `getContent()`, and is not counted by `characterCount()` --
     * but the raw `textContent` still contains it. Reading that raw value made
     * `maxLength` enforcement disagree with the counter shown right next to it:
     * measured live, the counter read 11 while enforcement worked from 12, so
     * input was refused one character early for every anchor in the document,
     * with the counter still showing room.
     */
    /**
     * Drop `\u200B` caret anchors from text nodes that now hold real text.
     *
     * The anchor exists to give an empty block something to put the caret in.
     * Once the user types, it has done its job -- but nothing removed it, so it
     * stayed in the live DOM forever. It is invisible and stripped from output,
     * which is why it went unnoticed, but the caret still had to step over it:
     * with the caret at the start of `\u200Balpha`, one ArrowRight moved past
     * the anchor rather than past `a`, so the next character landed BEFORE the
     * first letter. One dead keypress per affected block, with no visible cause.
     *
     * Only anchors sharing a text node with real text are removed -- an anchor
     * alone in an empty block is still doing its job. The caret is re-anchored
     * when it sits in the node being edited, so the sweep is invisible to the
     * user typing.
     */
    private sweepSpentCaretAnchors(root: HTMLElement): void {
        const walker = this.document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const spent: Text[] = [];
        while (walker.nextNode()) {
            const node = walker.currentNode as Text;
            if (node.data.includes('​') && node.data.replaceAll('​', '').length > 0) {
                spent.push(node);
            }
        }
        if (spent.length === 0) return;

        const selection = this.document.getSelection();
        const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

        // Both boundaries are captured, not just the caret. Writing to a text
        // node's `data` collapses any selection inside it -- that is the DOM's
        // doing, not ours -- so restoring only the start would silently destroy
        // a user's selection on every keystroke that triggers a sweep.
        const anchor = range
            ? {
                  startNode: range.startContainer,
                  startOffset: range.startOffset,
                  endNode: range.endContainer,
                  endOffset: range.endOffset,
              }
            : null;

        // Offsets are translated from the PRE-sweep text, so each boundary is
        // moved back by however many anchors sat before it.
        const before = new Map<Text, string>(spent.map((node) => [node, node.data]));
        for (const node of spent) {
            node.data = node.data.replaceAll('​', '');
        }

        if (!anchor || !selection) return;

        const restored = this.document.createRange();
        restored.setStart(anchor.startNode, offsetAfterSweep(anchor.startNode, anchor.startOffset, before));
        restored.setEnd(anchor.endNode, offsetAfterSweep(anchor.endNode, anchor.endOffset, before));
        selection.removeAllRanges();
        selection.addRange(restored);
    }

    private perceivedText(): string {
        return (this.editorDiv?.nativeElement.textContent ?? '').replaceAll('​', '');
    }

    /**
     * Whether adding `text` beside the document, replacing nothing, would take
     * it past {@link maxLength}: an insert that lands after the caret's line
     * frees none of the selection, which counted as freed let a block through.
     */
    private exceedsMaxLengthBeside(text: string): boolean {
        const max = this.maxLength();
        return !!max && graphemeLength(this.perceivedText()) + graphemeLength(text) > max;
    }

    private exceedsMaxLength(text: string): boolean {
        const max = this.maxLength();
        if (!max) return false;
        // Graphemes never outnumber UTF-16 units, so when the raw lengths fit
        // the insert cannot exceed the limit and the document need not be
        // segmented at all -- which is the case on nearly every keystroke.
        const selected = this.selectedTextInEditor().length;
        if (this.perceivedText().length - selected + text.length <= max) return false;
        return graphemeLength(text) > this.remainingLength();
    }

    private handlePasteMaxLength(text: string): boolean {
        const remaining = this.remainingLength();
        if (!Number.isFinite(remaining)) {
            return false;
        }

        if (remaining <= 0) {
            return true;
        }

        if (graphemeLength(text) > remaining) {
            const truncated = truncateToGraphemes(text, remaining);
            this.insertTextNode(truncated);
            this.pushHistory();
            return true;
        }
        return false;
    }
    /**
     * Template-bound `dragover` handler. Only a file drag is considered, and only
     * when some addon claims it via a registered drop-zone predicate
     * (`registerDropZonePredicate`) — the base itself accepts nothing. Claiming
     * the drag means calling `preventDefault` (without it the browser refuses the
     * drop) and raising {@link dragOver}, which drives the drop-zone highlight.
     */
    onEditorDragOver(event: DragEvent): void {
        if (this.isDisabled() || this.readonly()) return;

        const hasFiles = event.dataTransfer?.types?.includes('Files') ?? false;
        if (!hasFiles) return;

        const canAcceptAddon = this.dispatchDropZonePredicates(event);
        if (!canAcceptAddon) return;

        event.preventDefault();
        this.dragOver.set(true);
    }

    private dispatchDropZonePredicates(event: DragEvent): boolean {
        for (const predicate of this.dropZonePredicates) {
            if (predicate(event)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Template-bound `dragleave` handler. Clears the {@link dragOver} highlight,
     * but ignores the leave events fired while the pointer crosses between
     * descendants of the editable area — only a `relatedTarget` outside it (or
     * none at all) counts as really leaving.
     */
    onEditorDragLeave(event: DragEvent): void {
        if (!event.currentTarget) {
            this.dragOver.set(false);
            return;
        }
        const current = event.currentTarget as HTMLElement;
        const related = event.relatedTarget as Node | null;
        if (!related || !current.contains(related)) {
            this.dragOver.set(false);
        }
    }

    /**
     * Template-bound `drop` handler. Drops the {@link dragOver} highlight and
     * hands the event to the addon drop interceptors
     * (`registerDropInterceptor`); the first to return `true` owns the drop,
     * including its own `preventDefault` and insertion. The base inserts nothing
     * itself, so with no interceptor registered the drop falls through to the
     * browser's default handling.
     */
    async onEditorDrop(event: DragEvent): Promise<void> {
        this.dragOver.set(false);
        if (this.isDisabled() || this.readonly()) return;

        if (this.dispatchDropInterceptors(event)) {
            return;
        }
        // The browser inserts an unclaimed drop itself, past every insert seam,
        // so the limit is held here: the drop is cancelled when it would not fit.
        if (this.maxLength() && this.exceedsMaxLength(this.transferredText(event.dataTransfer))) {
            event.preventDefault();
        }
    }

    /** Template-bound `focus` handler; emits {@link focused}. Does not touch the selection. */
    onFocus(): void {
        this.focused.emit();
    }

    /**
     * Template-bound `blur` handler, and the reason a toolbar or overlay button
     * can still act on "the selection": it saves the live range as the restore
     * point {@link restoreSelection} (and every colour/font path) falls back to.
     * Also flushes the pending debounced history push so a blur closes the undo
     * step, marks the form control touched, and emits {@link blurred}.
     *
     * Focus moving to anything inside the component (toolbar button, addon
     * popover) leaves the floating toolbar up; otherwise it is hidden after a
     * short delay, re-checking `activeElement` so a click that lands back inside
     * does not flicker it away.
     */
    onBlur(event?: FocusEvent): void {
        this.lastInputRule = null;
        const selection = this.document.getSelection();
        if (selection && selection.rangeCount > 0) {
            this.savedRange = selection.getRangeAt(0).cloneRange();
        }
        this.flushPendingHistoryPush();

        this.onTouched();
        this.blurred.emit();

        const relatedTarget = event?.relatedTarget as Node | null;
        if (relatedTarget && this.el.nativeElement.contains(relatedTarget)) {
            return;
        }

        setTimeout(() => {
            const activeElement = this.document.activeElement;
            const isInsideComponent = this.el.nativeElement.contains(activeElement);
            if (!isInsideComponent) {
                this.showFloatingToolbar.set(false);
            }
        }, 200);
    }

    /**
     * Template-bound on both `mouseup` and `keyup` of the editable area — the
     * editor's "the caret may have moved" notification, not the DOM
     * `selectionchange` event. Re-detects the active formats the toolbar
     * highlights, releases a pending caret colour once the caret has actually
     * moved off its anchor (see `releaseCaretColor`), and republishes
     * {@link selectedText}.
     *
     * With `toolbar="floating"` it also drives that toolbar: shown immediately
     * for a non-empty selection, hidden on a delay for a collapsed one — the
     * delay re-reads the selection, because a click that is about to become a
     * drag reports collapsed for an instant.
     */
    onSelectionChange(): void {
        this.confineCaretToTaskText();
        this.closeInputRuleRevertWindowIfMoved();
        this.updateActiveFormats();
        this.releaseCaretColor();
        const selection = this.document.getSelection();
        this.selectedText.set(selection?.toString() ?? '');
        if (selection && !selection.isCollapsed && this.toolbar() === 'floating') {
            this.updateFloatingToolbarPosition();
            this.showFloatingToolbar.set(true);
        } else if (this.toolbar() === 'floating') {
            setTimeout(() => {
                const sel = this.document.getSelection();
                if (!sel || sel.isCollapsed) {
                    this.showFloatingToolbar.set(false);
                }
            }, 100);
        }
    }

    /**
     * Jump to a history entry without pushing a new one (addon host surface):
     * forward entries stay available for redo. Reconstructs and applies the
     * entry's content, restores its selection, and emits a change.
     */
    restoreHistoryEntry(entryIndex: number): void {
        if (entryIndex < 0 || entryIndex >= this.snapshots.length) {
            return;
        }

        this.flushPendingHistoryPush();
        this.historyIndex = entryIndex;
        const entry = this.snapshots[this.historyIndex];
        const html = this.reconstructHtmlCached(this.historyIndex);

        this.htmlContent.set(html);
        if (this.editorDiv?.nativeElement) {
            this.replaceEditorHtml(html);
        }
        this.restoreSerializedSelection(entry.selection);

        const outputValue = this.mode() === 'markdown'
            ? this.markdownService.toMarkdown(html)
            : html;
        this.onChange(outputValue);
        this.bumpHistoryVersion();
    }

    /**
     * Apply one built-in toolbar command by id — the entry point the top toolbar
     * and the `Mod+B`/`Mod+I`/`Mod+U` shortcuts both go through, and the closest
     * thing to a programmatic formatting API.
     *
     * Accepts the inline (`bold`, `italic`, `underline`, `strikethrough`, `code`,
     * `clear`), block (`paragraph`, `heading1`–`3`, `blockquote`, `codeBlock`,
     * `horizontalRule`, `undo`, `redo`), alignment (`alignLeft`/`Center`/`Right`,
     * mirrored in RTL) and list (`bulletList`, `orderedList`, `taskList`,
     * `toggle`, `indent`, `outdent`) ids; an unknown id is silently ignored.
     *
     * No-op while disabled or readonly. Otherwise it restores the saved selection
     * first (so a click on the toolbar, which blurred the editor, still formats
     * the right text), flushes pending history so the command is its own undo
     * step, applies the matching style to any mention chips in range —
     * `execCommand` skips them — then syncs the model, refocuses the editor,
     * re-detects active formats and records one history entry. In floating-
     * toolbar mode it finally collapses the selection past the new formatting
     * node so typing continues outside it.
     */
    /**
     * Run an inline format over every selected cell's contents.
     *
     * With cells picked as cells the text selection is collapsed, so
     * `execCommand` has nothing to act on and Bold would silently do nothing.
     * Each cell's contents are selected in turn and the command applied, so
     * the visible selection is exactly what changes — no spill into the rows
     * a text-range would have swept through.
     *
     * Returns `false` for anything that is not an inline mark (block types,
     * lists, alignment) so those keep their normal caret-driven behaviour.
     */
    private applyCommandToSelectedCells(command: string): boolean {
        const cells = this.tableCellSelected();
        if (cells.length === 0) return false;
        if (!RichTextEditorComponent.CELL_APPLICABLE_COMMANDS.has(command)) return false;

        this.flushPendingHistoryPush();
        const selection = this.document.getSelection();
        if (!selection) return false;

        for (const cell of cells) {
            const range = this.document.createRange();
            range.selectNodeContents(cell);
            selection.removeAllRanges();
            selection.addRange(range);
            this.executeFormatCommand(command, this.getMentionElementsInSelection());
        }

        selection.collapseToStart();
        this.applyMutation({ updateActiveFormats: true });
        return true;
    }

    onFormatCommand(command: string): void {
        if (command === 'find') {
            this.openFindReplace(!this.readonly() && !this.isDisabled());
            return;
        }
        if (this.readonly() || this.isDisabled()) return;

        if (this.applyCommandToSelectedCells(command)) return;

        this.restoreSelection();
        this.flushPendingHistoryPush();

        const mentionTargets = this.getMentionElementsInSelection();
        this.executeFormatCommand(command, mentionTargets);

        this.applyMutation({ focus: true, updateActiveFormats: true });
        this.collapseFloatingToolbarAfterFormat();
    }

    private executeFormatCommand(command: string, mentionTargets: HTMLElement[]): void {
        if (this.executeInlineFormatCommand(command, mentionTargets)) return;
        if (this.executeBlockFormatCommand(command)) return;
        if (this.executeAlignFormatCommand(command)) return;
        this.executeListFormatCommand(command);
    }

    private executeInlineFormatCommand(command: string, mentionTargets: HTMLElement[]): boolean {
        switch (command) {
            case 'bold':
                this.toggleChipStyle(mentionTargets, 'bold', 'fontWeight', 'bold');
                return true;
            case 'italic':
                this.toggleChipStyle(mentionTargets, 'italic', 'fontStyle', 'italic');
                return true;
            case 'underline':
                this.toggleChipDecoration(mentionTargets, 'underline', 'underline');
                return true;
            case 'strikethrough':
                this.toggleChipDecoration(mentionTargets, 'strikeThrough', 'line-through');
                return true;
            case 'clear':
                this.clearFormatting(mentionTargets);
                return true;
            case 'code':
                this.wrapSelectionWithTag('code');
                return true;
            default:
                return false;
        }
    }

    private executeBlockFormatCommand(command: string): boolean {
        switch (command) {
            case 'heading1': this.retagLines('h1'); return true;
            case 'heading2': this.retagLines('h2'); return true;
            case 'heading3': this.retagLines('h3'); return true;
            case 'paragraph': this.retagLines('p'); return true;
            case 'blockquote': this.toggleBlockquote(); return true;
            case 'codeBlock': this.toggleCodeBlock(); return true;
            case 'horizontalRule': this.insertHorizontalRule(); return true;
            case 'undo': this.undo(); return true;
            case 'redo': this.redo(); return true;
            default: return false;
        }
    }

    private executeAlignFormatCommand(command: string): boolean {
        switch (command) {
            case 'alignLeft':
                this.execEditorCommand(this.isRtl() ? 'justifyRight' : 'justifyLeft');
                return true;
            case 'alignCenter':
                this.execEditorCommand('justifyCenter');
                return true;
            case 'alignRight':
                this.execEditorCommand(this.isRtl() ? 'justifyLeft' : 'justifyRight');
                return true;
            default:
                return false;
        }
    }

    private executeListFormatCommand(command: string): boolean {
        switch (command) {
            case 'bulletList': this.toggleList('ul'); return true;
            case 'orderedList': this.toggleList('ol'); return true;
            case 'indent': this.indentBlock(); return true;
            case 'outdent': this.outdentBlock(); return true;
            case 'taskList': this.toggleTaskList(); return true;
            case 'toggle': this.insertToggleBlock(); return true;
            default: return false;
        }
    }

    private collapseFloatingToolbarAfterFormat(): void {
        if (this.toolbar() !== 'floating') {
            return;
        }

        const selection = this.document.getSelection();
        if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0);
            range.collapse(false);
            this.moveCaretPastFormattingNode(selection, range);
        }
        this.showFloatingToolbar.set(false);
    }

    private moveCaretPastFormattingNode(selection: Selection, range: Range): void {
        let formattedNode = range.startContainer;
        while (formattedNode && formattedNode !== this.editorDiv?.nativeElement) {
            if (formattedNode.nodeType === Node.ELEMENT_NODE) {
                const tagName = (formattedNode as Element).tagName.toLowerCase();
                if (['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'code'].includes(tagName)) {
                    const newRange = this.document.createRange();
                    newRange.setStartAfter(formattedNode);
                    newRange.setEndAfter(formattedNode);
                    selection.removeAllRanges();
                    selection.addRange(newRange);
                    break;
                }
            }
            if (!formattedNode.parentNode) break;
            formattedNode = formattedNode.parentNode;
        }
    }

    /**
     * The floating (bubble) toolbar's command entry point — a separate path from
     * {@link onFormatCommand}, not a wrapper around it. It works on the LIVE
     * selection only (there is one by definition when the bubble is up) and never
     * restores a saved range.
     *
     * For `bold`/`italic`/`underline`/`strikethrough` over non-empty text it wraps
     * the extracted range in a `<b>`/`<i>`/`<u>`/`<s>` element directly instead of
     * calling `execCommand`, then parks the caret in a zero-width space after the
     * wrapper so continued typing is unstyled (that `U+200B` is stripped from
     * the model on the next sync). Everything else — `clear`, `heading1`–`3`,
     * `bulletList`, `orderedList` — runs the browser command and collapses to the
     * end; other ids do nothing but still close the toolbar.
     *
     * Either way the bubble hides, the model is synced and one history entry is
     * recorded.
     */
    onFloatingFormatCommand(command: string): void {
        if (this.readonly() || this.isDisabled()) return;
        this.flushPendingHistoryPush();

        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) return;

        const range = selection.getRangeAt(0);
        const selectedText = range.toString();

        const inlineTagMap: Record<string, string> = {
            bold: 'b',
            italic: 'i',
            underline: 'u',
            strikethrough: 's',
        };

        if (inlineTagMap[command] && selectedText) {
            const tag = inlineTagMap[command];
            const wrapper = this.document.createElement(tag);

            const fragment = range.extractContents();
            wrapper.appendChild(fragment);

            range.insertNode(wrapper);

            const spaceNode = this.document.createTextNode('\u200B');
            wrapper.parentNode?.insertBefore(spaceNode, wrapper.nextSibling);
            const cursorRange = this.document.createRange();
            cursorRange.setStart(spaceNode, 1);
            cursorRange.setEnd(spaceNode, 1);

            this.syncContentFromEditor();

            this.showFloatingToolbar.set(false);

            this.editorDiv?.nativeElement?.focus();
            selection.removeAllRanges();
            selection.addRange(cursorRange);

            this.pushHistory();
            return;
        }

        this.applyFloatingBlockCommand(command, selection);

        this.showFloatingToolbar.set(false);
        this.applyMutation({ focus: true });
    }

    private applyFloatingBlockCommand(command: string, selection: Selection): void {
        if (command === 'clear') {
            this.execEditorCommand('removeFormat');
            selection.collapseToEnd();
            return;
        }
        if (command === 'heading1' || command === 'heading2' || command === 'heading3') {
            this.retagLines(`h${command.replace('heading', '')}`);
            selection.collapseToEnd();
            return;
        }
        if (command === 'bulletList') {
            this.toggleList('ul');
            selection.collapseToEnd();
            return;
        }
        if (command === 'orderedList') {
            this.toggleList('ol');
            selection.collapseToEnd();
        }
    }

    /**
     * Insert plain text at the saved caret on behalf of an overlay UI — an emoji
     * or symbol picker, a menu (addon host surface). Use this rather than
     * `insertTextAtCaret` whenever the click came from UI outside the editor: it
     * restores the in-editor selection first, re-saves the caret afterwards so
     * consecutive picks append instead of stacking at the same spot, and pins
     * `inputMode = 'none'` for ~100ms while focus returns, which stops the mobile
     * software keyboard from flashing open. It flushes any pending typing burst
     * as its own entry and then records one entry of its own, so a single undo
     * removes the insert and nothing else.
     */
    insertTextFromOverlay(text: string): void {
        this.insertAtRestoredCaret(text, () => this.insertTextNode(text));
    }

    /**
     * Run `insert` at the caret the user last had inside the editor, as one
     * history entry. Shared by {@link insertTextFromOverlay} and the public
     * {@link insertText} / {@link insertHtml}, because both face the same
     * problem: the click that triggered them already moved focus out of the
     * editor.
     *
     * The sequence is load-bearing. Any pending typing burst is flushed as its
     * own entry first, so the insert never merges into it. `inputMode` is
     * pinned to `'none'` for ~100ms while focus returns, which stops the mobile
     * software keyboard from flashing open. The caret is re-saved afterwards so
     * consecutive inserts append instead of stacking at the same spot.
     *
     * The guards every such insert shares come first: nothing is inserted while
     * the editor is read-only or disabled, and `plainText` -- what the insert
     * adds -- must fit {@link maxLength}. The limit is measured once the
     * editor's caret is restored, against what the insert will replace:
     * measured before, a selection elsewhere on the page was subtracted from
     * the document as if the insert would replace it, and the limit gave way.
     */
    private insertAtRestoredCaret(plainText: string, insert: () => void): void {
        if (!this.canEditContent()) return;
        this.restoreSelection();
        if (this.exceedsMaxLength(plainText)) return;
        this.flushPendingHistoryPush();
        const editor = this.editorDiv?.nativeElement;
        if (editor) {
            // A burst keeps the value from before its first insert: a second
            // insert would otherwise capture our own temporary 'none'.
            if (this.inputModeRestoreTimer === null) {
                this.savedInputMode = editor.inputMode;
            } else {
                clearTimeout(this.inputModeRestoreTimer);
            }
            editor.inputMode = 'none';
        }
        try {
            insert();
            this.pushHistory();
            const selection = this.document.getSelection();
            if (selection && selection.rangeCount > 0) {
                this.savedRange = selection.getRangeAt(0).cloneRange();
            }
        } finally {
            // A throwing insert must still schedule the restore, or the editor
            // keeps 'none' and the next insert saves that as the original.
            if (editor) {
                this.inputModeRestoreTimer = setTimeout(() => {
                    this.inputModeRestoreTimer = null;
                    editor.inputMode = this.savedInputMode;
                }, 100);
            }
        }
    }

    /** Commit addon DOM edits to the model + flush pending history (addon host surface). */
    commitContent(): void {
        this.syncContentFromEditor();
        this.flushPendingHistoryPush();
    }

    /** Insert plain text at the live caret as one history entry (addon host surface). */
    insertTextAtCaret(text: string): void {
        if (this.exceedsMaxLength(text)) return;
        this.insertTextNode(text);
        this.pushHistory();
    }

    /** Insert sanitized HTML at the live caret as one history entry (addon host surface). */
    insertHtmlAtCaret(html: string): void {
        if (this.exceedsMaxLength(this.plainTextOf(html))) return;
        this.insertHtmlFragment(html);
        this.pushHistory();
    }

    /** Insert block markup at the caret's line (addon host surface). */
    insertBlockAtCaret(html: string): void {
        const sanitized = this.sanitizer.sanitize(html);
        if (this.exceedsMaxLengthBeside(this.plainTextOf(sanitized))) return;
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return;
        const template = this.document.createElement('template');
        template.innerHTML = sanitized;
        const fragment = template.content;
        const landing = fragment.querySelector<HTMLElement>('td, th, p, li, summary');

        const ctx = this.blockToggleContext();
        const line = ctx ? this.commandLines(ctx)[0] : null;
        if (line) {
            this.placeInsertedBlock(fragment, line);
        } else {
            editor.appendChild(fragment);
        }
        if (landing) this.placeCaretAtStartOfBlock(landing);
        this.labelBlockedImages();
        this.syncContentFromEditor();
        this.pushHistory();
    }

    /**
     * Put an inserted block at the caret's line, somewhere a save keeps it.
     *
     * Beside a line that stands on its own: in its place when the author cleared
     * it, after it otherwise. A line inside a list splits the list after its
     * top-level item and the block goes between the halves; inside a table or a
     * summary the block goes after that element, which puts it after the table
     * or at the start of the details body. Putting it inside the item or the
     * cell built a rule or a table markdown cannot carry, and in a task row the
     * next keypress moved it into the row's text.
     */
    private placeInsertedBlock(fragment: DocumentFragment, line: Line): void {
        const outer = this.structureOf(line).at(-1);
        if (!outer) {
            const empty = lineIsEmpty(line);
            line.owner.parentNode?.insertBefore(fragment, empty ? line.owner : line.owner.nextSibling);
            if (empty) line.owner.remove();
            return;
        }
        if (outer.nodeName !== 'LI') {
            outer.after(fragment);
            return;
        }
        const list = outer.parentElement;
        if (!list) return;
        const tail = this.splitListAfter(outer);
        list.after(fragment);
        // An empty item the caret sat in is the place the author cleared for it.
        if (line.owner === outer && lineIsEmpty(line) && !outer.querySelector(':scope > ul, :scope > ol')) outer.remove();
        this.settleSplitList(list, tail);
    }

    /** The list items, tables and summaries around a line, innermost first. */
    private structureOf(line: Line): HTMLElement[] {
        const editor = this.editorDiv?.nativeElement;
        return editor ? structureAround(line, editor) : [];
    }

    /**
     * Move the items after `item` into a new list of the same kind, placed
     * right after its own, so a block can go between the two halves. Returns the
     * new list, or null when `item` is the last.
     */
    private splitListAfter(item: HTMLElement): HTMLElement | null {
        const list = item.parentElement;
        if (!list || !item.nextElementSibling) return null;
        const tail = list.cloneNode(false) as HTMLElement;
        while (item.nextSibling) tail.appendChild(item.nextSibling);
        list.after(tail);
        return tail;
    }

    /**
     * Finish a split: a numbered list's second half counts on from the items
     * left in the first, and a first half left with no items goes.
     */
    private settleSplitList(head: HTMLElement, tail: HTMLElement | null): void {
        const count = head.querySelectorAll(':scope > li').length;
        if (tail?.tagName === 'OL') {
            const start = this.listStartOf(head) + count;
            if (start === 1) {
                tail.removeAttribute('start');
            } else {
                tail.setAttribute('start', String(start));
            }
        }
        if (count === 0) head.remove();
    }

    /** The number an ordered list counts from. */
    private listStartOf(list: Element): number {
        const start = Number.parseInt(list.getAttribute('start') ?? '', 10);
        return Number.isInteger(start) ? start : 1;
    }

    /**
     * How a block that takes the place of `lines` may be built, or null when it
     * may not be.
     *
     * Beside lines that stand on their own. In place of top-level list items of
     * one line each, by splitting the list around them, so the author's text
     * keeps its order. Anywhere else -- a nested item, an item holding several
     * lines, a cell, a summary -- the block has no form a save keeps without
     * reordering or burying that text, so the command stands down.
     */
    private replacementFor(lines: readonly Line[]): 'lines' | 'items' | null {
        const structures = lines.map((line) => this.structureOf(line));
        if (structures.every((found) => found.length === 0)) return 'lines';
        const topLevelItems = lines.every((line, i) =>
            line.owner.nodeName === 'LI' && structures[i].length === 1 && structures[i][0] === line.owner);
        if (!topLevelItems) return null;
        const holdsSublist = lines.some((line) => line.owner.querySelector(':scope > ul, :scope > ol'));
        return holdsSublist && lines.length > 1 ? null : 'items';
    }

    /**
     * Put `built` in place of list items, splitting their list around it. A
     * single item's sub-list follows the block as a list of its own.
     */
    private putBlockInPlaceOfItems(built: HTMLElement, lines: readonly Line[]): void {
        const first = lines[0].owner;
        const last = lines.at(-1)?.owner ?? first;
        const list = first.parentElement;
        if (!list) return;
        const tail = this.splitListAfter(last);
        const sublist = lines.length === 1 ? first.querySelector(':scope > ul, :scope > ol') : null;
        list.after(built);
        if (sublist) built.after(sublist);
        for (const line of lines) line.owner.remove();
        this.settleSplitList(list, tail);
    }

    /** Register an addon keydown interceptor (addon host surface). */
    /**
     * Join the toolbar's mutually-exclusive popover group (addon host surface).
     * Opening one member closes every other, restoring the single-open-panel
     * rule the toolbar enforced structurally before the panels moved into
     * addons.
     */
    registerExclusivePopover(close: () => void): RichTextExclusivePopover {
        this.exclusivePopovers.add(close);
        return {
            notifyOpened: () => {
                for (const other of this.exclusivePopovers) {
                    if (other !== close) other();
                }
            },
            release: () => {
                this.exclusivePopovers.delete(close);
            },
        };
    }

    registerKeydownInterceptor(interceptor: (event: KeyboardEvent) => boolean): () => void {
        this.keydownInterceptors.add(interceptor);
        return () => this.keydownInterceptors.delete(interceptor);
    }

    /** Register an addon observer of the trigger-aware input text (addon host surface). */
    registerInputObserver(observer: (text: string, caretOffset: number) => void): () => void {
        this.inputObservers.add(observer);
        return () => this.inputObservers.delete(observer);
    }

    /** Register an addon paste interceptor (addon host surface). */
    registerPasteInterceptor(interceptor: (event: ClipboardEvent) => boolean): () => void {
        this.pasteInterceptors.add(interceptor);
        return () => this.pasteInterceptors.delete(interceptor);
    }

    /** Register an addon drop interceptor (addon host surface). */
    registerDropInterceptor(interceptor: (event: DragEvent) => boolean): () => void {
        this.dropInterceptors.add(interceptor);
        return () => this.dropInterceptors.delete(interceptor);
    }

    /** Register an addon drop-zone predicate (addon host surface). */
    registerDropZonePredicate(predicate: (event: DragEvent) => boolean): () => void {
        this.dropZonePredicates.add(predicate);
        return () => this.dropZonePredicates.delete(predicate);
    }

    /** Register the addon that owns image files (addon host surface). */
    registerImageFileHandler(handler: (file: File) => void): () => void {
        this.imageFileHandler.set(handler);
        return () => {
            if (this.imageFileHandler() === handler) this.imageFileHandler.set(null);
        };
    }

    /** Route an image file through the owning addon (addon host surface). */
    insertImageFile(file: File): boolean {
        const handler = this.imageFileHandler();
        if (!handler) return false;
        handler(file);
        return true;
    }

    private dispatchKeydownInterceptors(event: KeyboardEvent): boolean {
        for (const interceptor of this.keydownInterceptors) {
            if (interceptor(event)) {
                return true;
            }
        }
        return false;
    }

    private dispatchDropInterceptors(event: DragEvent): boolean {
        for (const interceptor of this.dropInterceptors) {
            if (interceptor(event)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Publish the trigger-aware text and caret offset to registered observers.
     * Addons (slash-commands, mentions) subscribe here and run their own
     * trigger detection off the same values the base computes for its own.
     */
    private notifyInputObservers(text: string, caretOffset: number): void {
        for (const observer of this.inputObservers) {
            observer(text, caretOffset);
        }
    }

    /**
     * Apply a {@link RichTextInlineStyle} to the current (or last-saved)
     * selection — the addon host's single entry point for colour and typography
     * (addon host surface). Only the properties actually present are applied, and
     * each takes its own path: `color`/`backgroundColor` go through the caret-
     * aware colour routine (a no-op when there is no selection or caret in the
     * editor, and it deliberately does NOT refocus the editor, so an open picker
     * keeps its selection alive), while `fontSize` and `fontFamily` delegate to
     * {@link onFontSizeSelect} / {@link onFontFamilySelect}, which DO restore the
     * selection and refocus.
     *
     * Each applied property records its own history entry, so callers normally
     * send one property per call.
     */
    applyInlineStyle(style: RichTextInlineStyle): void {
        if (style.color !== undefined || style.backgroundColor !== undefined) {
            this.applySelectionColor(style.color, style.backgroundColor);
        }
        if (style.fontSize !== undefined) {
            this.onFontSizeSelect(style.fontSize);
        }
        if (style.fontFamily !== undefined) {
            this.onFontFamilySelect(style.fontFamily);
        }
    }

    /**
     * Apply a text colour and/or highlight to the current selection or caret.
     *
     * Every step below is load-bearing; the ordering is not incidental:
     *
     * - **Both channels are re-issued together.** Restoring the selection
     *   disarms any pending typing style, so a colour picked moments earlier at
     *   this same caret would be silently discarded if only one channel were
     *   sent. The prior pending style is merged into `intent` first.
     * - **`styleWithCSS` is on** so the browser emits inline
     *   `color`/`background-color`, which the sanitizer keeps. Its default
     *   `<font color>` tag is stripped, which would apply the colour in the
     *   editor but lose it from the output.
     * - **`foreColor`/`hiliteColor` are issued back to back**, with nothing in
     *   between: anything that re-sets the selection disarms whichever landed
     *   first.
     * - **`styleWithCSS` stays on while a caret style is pending** — turning it
     *   off disarms the pending *text* colour (the highlight survives, the
     *   colour does not). {@link releaseCaretColor} restores it once the caret
     *   leaves and nothing is pending.
     * - **Mention chips take only the channel actually requested**; one merely
     *   carried over was already applied to them when it was chosen.
     * - **The editor is deliberately NOT focused.** `foreColor`/`hiliteColor`
     *   work on the range without focus and keep it selected. The colour picker
     *   lives in an open popover, so stealing focus back collapses the
     *   selection and leaves the next pick (or a drag) with no target — the
     *   reported "de-selects and stops changing" bug.
     * - **Active formats are re-detected** so the reflected colour matches what
     *   the next typed character will be; otherwise the toolbar lags a step
     *   behind the caret until the next mouseup/keyup. Reading the selection is
     *   focus-safe.
     */
    private applySelectionColor(color: string | undefined, backgroundColor: string | undefined): void {
        if (!this.hasColorTarget()) {
            return;
        }
        const prior = this.caretPendingStyle();
        const intent = {
            color: color ?? prior.color,
            backgroundColor: backgroundColor ?? prior.backgroundColor,
        };

        this.flushPendingHistoryPush();
        this.restoreColorTargetSelection();

        const mentionTargets = this.getMentionElementsInSelection();

        this.execEditorCommand('styleWithCSS', 'true');
        if (intent.color !== undefined) {
            this.execEditorCommand('foreColor', intent.color);
        }
        if (intent.backgroundColor !== undefined
            && !this.execEditorCommand('hiliteColor', intent.backgroundColor)) {
            this.execEditorCommand('backColor', intent.backgroundColor);
        }

        const caret = this.collapsedCaretAnchor();
        if (!caret) {
            this.execEditorCommand('styleWithCSS', 'false');
        }

        if (color !== undefined) this.setMentionStyle(mentionTargets, 'color', color);
        if (backgroundColor !== undefined) {
            this.setMentionStyle(mentionTargets, 'backgroundColor', backgroundColor);
        }

        this.caretColorAnchor = caret ? { ...caret, ...intent } : null;
        this.applyMutation({ focus: false, updateActiveFormats: true });
    }

    /**
     * Set the selection a colour command applies to, WITHOUT focusing the editor.
     * Prefers a live non-collapsed range already in the editor (a drag/pick keeps the
     * document selection alive even while the picker popover holds focus); otherwise
     * falls back to the range saved when the editor was last blurred.
     */
    private restoreColorTargetSelection(): void {
        const editor = this.editorDiv?.nativeElement;
        const selection = this.document.getSelection();
        if (!editor || !selection) {
            return;
        }
        const live = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        if (live && !live.collapsed && editor.contains(live.startContainer)) {
            return;
        }
        if (this.savedRange && editor.contains(this.savedRange.startContainer)) {
            selection.removeAllRanges();
            selection.addRange(this.savedRange);
        }
    }

    /**
     * True when there is a real selection/caret in the editor to apply a colour to.
     * A colour command with no target is a no-op, so `applyInlineStyle` skips it: a
     * colour picker (e.g. the colours addon) can emit an initial value with no
     * selection ever placed, which must NOT force-focus the editor and push an
     * empty model value.
     */
    private hasColorTarget(): boolean {
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return false;
        if (this.savedRange && editor.contains(this.savedRange.startContainer)) return true;
        const sel = this.document.getSelection();
        return !!sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).startContainer);
    }

    /**
     * Set the font size of the current (or last-saved) selection. Accepts a bare
     * number-like string or an explicit CSS length — a value without `px` gets
     * `px` appended, so arbitrary sizes work, not just the seven `execCommand`
     * steps: it applies the throwaway `fontSize=7`, then rewrites every
     * `<font size="7">` it produced into a `<span style="font-size:…">` the
     * sanitizer keeps. Mention chips in range are styled directly, since the
     * browser command skips them.
     *
     * Restores the saved selection first (a size picker lives outside the editor)
     * and refocuses the editor afterwards, recording one history entry. Reached
     * from {@link applyInlineStyle} for typography addons.
     */
    onFontSizeSelect(size: string): void {
        this.flushPendingHistoryPush();
        this.restoreSelection();

        const mentionTargets = this.getMentionElementsInSelection();

        this.execEditorCommand('fontSize', '7');
        const styled: HTMLElement[] = [];
        if (this.editorDiv?.nativeElement) {
            const fontElements = this.editorDiv.nativeElement.querySelectorAll('font[size="7"]');

            fontElements.forEach((font: Element) => {
                const el = font as HTMLElement;
                const span = this.document.createElement('span');
                const sizeVal = size.endsWith('px') ? size : `${size}px`;
                span.style.fontSize = sizeVal;

                while (el.firstChild) {
                    span.appendChild(el.firstChild);
                }
                el.parentNode?.replaceChild(span, el);
                styled.push(span);
            });
        }

        const sizeVal = size.endsWith('px') ? size : `${size}px`;
        this.setMentionStyle(mentionTargets, 'fontSize', sizeVal);

        this.syncContentFromEditor();
        this.reSaveLiveSelection(styled);
        this.pushHistory();
    }

    /**
     * Set the font family of the current (or last-saved) selection, `family`
     * being a CSS font-family value (e.g. `Georgia`). Mirrors
     * {@link onFontSizeSelect}: runs `fontName`, then rewrites the resulting
     * `<font face="…">` elements into `<span style="font-family:…">` so the
     * sanitizer keeps them, styles the mention chips the command skipped,
     * restores the selection beforehand, refocuses after, and records one history
     * entry. Reached from {@link applyInlineStyle}.
     */
    onFontFamilySelect(family: string): void {
        this.flushPendingHistoryPush();
        this.restoreSelection();

        const mentionTargets = this.getMentionElementsInSelection();

        // Chromium rewrites the family it writes into `face` (quotes dropped), so
        // the command's own elements are told apart by what changed across the
        // exec -- a new element, or a `face` that moved -- not by the text.
        const facesBefore = new Map<Element, string | null>(
            Array.from(this.editorDiv?.nativeElement.querySelectorAll('font[face]') ?? [])
                .map((font) => [font, font.getAttribute('face')]),
        );

        this.execEditorCommand('fontName', family);

        const styled: HTMLElement[] = [];
        if (this.editorDiv?.nativeElement) {
            // Splitting a pre-existing <font> leaves clones of it on both sides
            // of the selection; those are new elements but not the command's, so
            // only fonts the selection actually covers take the new family.
            const selection = this.document.getSelection();
            const range = selection && selection.rangeCount > 0 && this.editorDiv.nativeElement.contains(selection.getRangeAt(0).commonAncestorContainer)
                ? selection.getRangeAt(0)
                : null;
            const fontElements = Array.from(this.editorDiv.nativeElement.querySelectorAll('font[face]'))
                .filter((font) => (!range || range.intersectsNode(font))
                    && (facesBefore.get(font) !== font.getAttribute('face') || this.isSameFontFamily(font.getAttribute('face'), family)));
            for (const font of fontElements) {
                const el = font as HTMLElement;
                const span = this.document.createElement('span');
                span.style.fontFamily = family;
                while (el.firstChild) {
                    span.appendChild(el.firstChild);
                }
                el.parentNode?.replaceChild(span, el);
                styled.push(span);
            }
        }

        this.setMentionStyle(mentionTargets, 'fontFamily', family);
        this.syncContentFromEditor();
        this.reSaveLiveSelection(styled);
        this.pushHistory();
    }

    /**
     * A `<font>` already carrying the requested family is left unchanged by
     * `fontName`, so "did its face move" cannot find it; the sanitizer drops
     * `<font>`, so it must still become a styled span.
     */
    private isSameFontFamily(face: string | null, family: string): boolean {
        const normalize = (value: string): string => value.replaceAll(/["']/g, '').trim().toLowerCase();
        return face !== null && normalize(face) === normalize(family);
    }

    private getCaretOffset(element: HTMLElement): number {
        const selection = this.document.getSelection();
        if (!selection?.anchorNode) return 0;
        return this.textOffsetWithin(element, selection.anchorNode, selection.anchorOffset);
    }

    /** Characters of `root`'s text before the point `(node, offset)`. */
    private textOffsetWithin(root: HTMLElement, node: Node, offset: number): number {
        const range = this.document.createRange();
        range.selectNodeContents(root);
        range.setEnd(node, offset);
        return range.toString().length;
    }

    /**
     * Wrap the selection in `tagName`, leaving the caret where the user can
     * carry on typing.
     *
     * With text selected the caret goes after the new element, so typing
     * continues outside it — wrapping is finished. With a collapsed caret the
     * element is created EMPTY, and parking the caret after it made the block
     * unreachable: clicks and arrow keys could not enter a zero-length inline
     * element, so the toolbar's inline-code button produced a box nothing could
     * be typed into. There the caret goes inside, on a zero-width anchor,
     * because a browser will not place one in a truly empty element.
     */
    private wrapSelectionWithTag(tagName: string): void {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) return;

        const range = selection.getRangeAt(0);
        const existing = this.findAncestorByTag(range.startContainer, tagName.toUpperCase());
        if (existing) {
            this.unwrapElement(existing, selection);
            return;
        }

        const wasCollapsed = range.collapsed;
        const element = this.document.createElement(tagName);
        element.appendChild(range.extractContents());
        range.insertNode(element);

        const newRange = this.document.createRange();
        if (wasCollapsed) {
            const anchor = this.document.createTextNode('​');
            element.appendChild(anchor);
            newRange.setStart(anchor, anchor.data.length);
            newRange.collapse(true);
        } else {
            // The text stays selected, as after bold or italic: the button then
            // reads as pressed and a second click unwraps. Collapsing after the
            // element left the caret outside it, so the second click wrapped an
            // empty <code> beside the first instead.
            newRange.selectNodeContents(element);
        }
        selection.removeAllRanges();
        selection.addRange(newRange);
    }

    /**
     * Replace an element with its own children, keeping the text selected.
     *
     * This is what makes {@link wrapSelectionWithTag} a toggle. The toolbar
     * already reports inline code as pressed when the caret sits inside a
     * `<code>`, so a second click has to REMOVE the formatting the way bold and
     * italic do; without this it wrapped the run again and produced nested
     * `<code><code>…`, which reads as one unremovable code span to the user.
     */
    private unwrapElement(element: HTMLElement, selection: Selection): void {
        const parent = element.parentNode;
        if (!parent) return;

        const first = element.firstChild;
        const last = element.lastChild;
        while (element.firstChild) {
            parent.insertBefore(element.firstChild, element);
        }
        element.remove();
        parent.normalize();

        if (!first || !last) return;
        const restored = this.document.createRange();
        restored.setStartBefore(first);
        restored.setEndAfter(last);
        selection.removeAllRanges();
        selection.addRange(restored);
    }

    private insertHorizontalRule(): void {
        this.insertBlockAtCaret('<hr><p><br></p>');
    }

    /**
     * Open the link editor (addon host surface). Delegates to the editor
     * registered via {@link registerLinkEditor}; a no-op when no links addon is
     * present. `caretHint` positions it when the live caret rect is degenerate —
     * e.g. an addon consumed the trigger and collapsed the caret into an empty
     * block before calling this.
     */
    showLinkDialog(caretHint?: { x: number; y: number }): void {
        this.linkEditorOpen?.(caretHint);
    }

    /** Register the link editor {@link showLinkDialog} delegates to (addon host surface). */
    registerLinkEditor(open: (caretHint?: { x: number; y: number }) => void): () => void {
        this.linkEditorOpen = open;
        return () => {
            if (this.linkEditorOpen === open) {
                this.linkEditorOpen = null;
            }
        };
    }

    private getSelectedTextLength(): number {
        // Graphemes, to match the unit the counter and the budget use — a
        // mix would let a selection of emoji free up more budget than it
        // actually occupies.
        return graphemeLength(this.selectedTextInEditor());
    }

    /**
     * The selected text when the selection lies in the editor, else nothing:
     * only that is what an insert replaces. Text selected elsewhere on the page
     * freed budget it does not occupy, so an insert got past maxLength.
     */
    private selectedTextInEditor(): string {
        const selection = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (!editor || !selection || selection.isCollapsed || selection.rangeCount === 0) return '';
        return editor.contains(selection.getRangeAt(0).commonAncestorContainer) ? selection.toString() : '';
    }

    private closeTableContextMenu(): void {
        this.tableContextMenuOpen.set(false);
        if (this.tableContextMenuCloseHandler) {
            this.document.removeEventListener('click', this.tableContextMenuCloseHandler);
            this.document.removeEventListener('contextmenu', this.tableContextMenuCloseHandler);
            this.tableContextMenuCloseHandler = null;
        }
    }

    private setupTableContextMenuCloseHandlers(): void {
        const closeHandler = (): void => {
            this.closeTableContextMenu();
        };
        this.tableContextMenuCloseHandler = closeHandler;
        setTimeout(() => {
            this.document.addEventListener('click', closeHandler);
            this.document.addEventListener('contextmenu', closeHandler);
        });
    }

    private adjustTableContextMenuPosition(): void {
        requestAnimationFrame(() => {
            const menu = this.tableContextMenuRef?.nativeElement;
            if (!menu) return;
            const rect = menu.getBoundingClientRect();
            let x = this.tableContextMenuPosition().x;
            let y = this.tableContextMenuPosition().y;
            if (rect.right > globalThis.innerWidth) {
                x = globalThis.innerWidth - rect.width - 8;
            }
            if (rect.bottom > globalThis.innerHeight) {
                y = globalThis.innerHeight - rect.height - 8;
            }
            this.tableContextMenuPosition.set({ x, y });
        });
    }

    /**
     * Right-click handler bound on the open table context menu itself, so a
     * second right-click while the menu is up re-targets instead of doing
     * nothing. The menu is the topmost element at those coordinates, so it is
     * momentarily made `pointer-events: none` to hit-test the cell underneath;
     * landing on another cell in this editor moves the menu there, anything else
     * closes it.
     */
    onContextMenuOverlayContextMenu(event: MouseEvent): void {
        event.preventDefault();
        event.stopPropagation();
        const menu = this.tableContextMenuRef?.nativeElement;
        if (menu) {
            menu.style.pointerEvents = 'none';
            const below = this.document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
            menu.style.pointerEvents = '';
            const cell = below?.closest<HTMLTableCellElement>('td, th');
            if (cell && this.editorDiv?.nativeElement.contains(cell)) {
                this.closeTableContextMenu();
                this.tableContextMenuTarget = cell;
                this.tableContextMenuPosition.set({ x: event.clientX, y: event.clientY });
                this.tableContextMenuOpen.set(true);
                this.adjustTableContextMenuPosition();
                this.setupTableContextMenuCloseHandlers();
                return;
            }
        }
        this.closeTableContextMenu();
    }

    /**
     * Template-bound `contextmenu` handler. Suppresses the browser menu only
     * inside a table in this editor and opens the table menu at the pointer,
     * remembering the cell as the target every table operation below acts on
     * ({@link mergeCells}, {@link addTableRowAbove}, …). Outside a table the
     * native menu is left alone. The menu is repositioned to stay in the viewport
     * and closes on the next click or contextmenu anywhere in the document.
     */
    onEditorContextMenu(event: MouseEvent): void {
        const target = event.target as HTMLElement;
        const table = target.closest('table');
        if (table && this.editorDiv?.nativeElement.contains(table)) {
            event.preventDefault();
        }
        const cell = target.closest<HTMLTableCellElement>('td, th');
        if (!cell || !this.editorDiv?.nativeElement.contains(cell)) {
            this.closeTableContextMenu();
            return;
        }

        this.closeTableContextMenu();

        event.stopPropagation();
        this.tableContextMenuTarget = cell;
        this.tableContextMenuPosition.set({ x: event.clientX, y: event.clientY });
        this.tableContextMenuOpen.set(true);

        this.adjustTableContextMenuPosition();
        this.setupTableContextMenuCloseHandlers();
    }

    /**
     * Template-bound `mousemove` handler; its only job is the column-resize
     * affordance. Within 4px of a column border that can be dragged (see
     * `resolveResizeBorder`: a cell's end or start edge, mirrored in RTL, never
     * the table's start edge) it switches the editable area's cursor to
     * `col-resize` and arms the flag {@link onEditorMouseDown} checks to start a
     * drag. Idle while a resize is already running, or when disabled/readonly.
     */
    onEditorMouseMove(event: MouseEvent): void {
        if (this.tableResizeState || this.readonly() || this.isDisabled()) return;
        const target = event.target as HTMLElement;
        const cell = target.closest<HTMLTableCellElement>('td, th');
        const editorEl = this.editorDiv?.nativeElement;
        if (!cell) {
            if (this.tableResizeCursor() && editorEl) {
                this.tableResizeCursor.set(false);
                editorEl.style.cursor = '';
            }
            return;
        }
        if (this.isNearResizeBorder(cell, event.clientX)) {
            this.tableResizeCursor.set(true);
            if (editorEl) editorEl.style.cursor = 'col-resize';
        } else if (this.tableResizeCursor()) {
            this.tableResizeCursor.set(false);
            if (editorEl) editorEl.style.cursor = '';
        }
    }

    /**
     * Template-bound `mousedown` handler, arbitrating the two table gestures.
     * A right-click only clears the cell selection when it lands outside it, so
     * the context menu can still act on a multi-cell selection. A left press on
     * an armed resize edge (see {@link onEditorMouseMove}) starts a column drag
     * — which pins the table to `table-layout: fixed` with explicit pixel widths
     * — and swallows the event. Otherwise it starts a cell-range selection from
     * the pressed cell, tracked on document `mousemove`/`mouseup` so the drag
     * survives leaving the table. See {@link onEditorTouchStart} for the touch
     * equivalent.
     */
    /**
     * Spreadsheet-style cell picking: `Ctrl`/`Cmd`+click toggles one cell,
     * `Shift`+click takes the rectangle from the anchor to the clicked cell.
     *
     * `Cmd` is honoured alongside `Ctrl` because on macOS `Ctrl`+click IS the
     * context-menu gesture and would collide. Both paths collapse the text
     * selection: a cell range highlighted as *text* wrapped across row ends
     * (visible as a blue band spilling over the row above) and made it unclear
     * what a following command would apply to. With the text selection gone,
     * `tableCellSelected()` is the single source of truth for the commands
     * that read it.
     */
    private handleModifiedCellClick(event: MouseEvent, cell: HTMLTableCellElement): boolean {
        const toggling = event.ctrlKey || event.metaKey;
        const ranging = event.shiftKey;
        if (!toggling && !ranging) return false;

        const table = cell.closest('table');
        if (!table) return false;

        event.preventDefault();

        if (ranging && this.tableCellSelectAnchor?.closest('table') === table) {
            this.selectCellRange(this.tableCellSelectAnchor, cell);
        } else if (toggling) {
            this.toggleCellInSelection(cell);
            this.tableCellSelectAnchor = cell;
        } else {
            this.applyCellSelection([cell]);
            this.tableCellSelectAnchor = cell;
        }

        this.collapseTextSelectionInEditor();
        return true;
    }

    /** Add `cell` to the current cell selection, or remove it if already in. */
    private toggleCellInSelection(cell: HTMLTableCellElement): void {
        const current = this.tableCellSelected();
        const next = current.includes(cell)
            ? current.filter(c => c !== cell)
            : [...current, cell];
        this.applyCellSelection(next);
    }

    /** Replace the cell selection, keeping the marker class in step. */
    private applyCellSelection(cells: readonly HTMLTableCellElement[]): void {
        for (const cell of this.tableCellSelected()) {
            cell.classList.remove('rte-cell-selected');
        }
        for (const cell of cells) {
            cell.classList.add('rte-cell-selected');
        }
        this.tableCellSelected.set([...cells]);
    }

    /**
     * Drop the browser's text selection to a caret inside the editable, so a
     * cell selection is the only thing highlighted.
     */
    private collapseTextSelectionInEditor(): void {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) return;

        // `collapseToStart()` is not enough during a drag. The browser extends
        // the selection from its ANCHOR, so collapsing to the range start
        // leaves the caret at the anchor and the very next mousemove extends
        // from there again — which is why dragging downwards kept painting a
        // text highlight while dragging upwards (anchor below, start above)
        // appeared to work. Dropping the range entirely leaves nothing to
        // extend from.
        selection.removeAllRanges();
    }

    onEditorMouseDown(event: MouseEvent): void {
        this.lastInputRule = null;
        if (this.readonly() || this.isDisabled()) return;
        const target = event.target as HTMLElement;
        const cell = target.closest<HTMLTableCellElement>('td, th');
        const isRightClick = event.button === 2;

        if (isRightClick) {
            if (!cell || !this.tableCellSelected().includes(cell)) {
                this.clearCellSelection();
            }
            return;
        }

        if (cell && this.handleModifiedCellClick(event, cell)) return;

        this.clearCellSelection();
        // A right press returned above; no other button but the primary one starts a drag either.
        if (event.button !== 0) return;

        if (this.startTableResize(event, cell, event.clientX, this.tableResizeCursor())) {
            return;
        }

        if (cell && this.editorDiv?.nativeElement.contains(cell)) {
            this.tableCellSelecting = true;
            this.tableCellSelectAnchor = cell;
            this.document.addEventListener('mousemove', this.onTableCellSelectMoveBound);
            this.document.addEventListener('mouseup', this.onTableCellSelectUpBound);
        }
    }

    private startTableResize(
        event: MouseEvent | TouchEvent,
        cell: HTMLTableCellElement | null,
        clientX: number,
        onBorder: boolean,
    ): boolean {
        if (!onBorder || !cell) {
            return false;
        }
        const border = this.resolveResizeBorder(cell, clientX);
        if (!border) {
            return false;
        }
        event.preventDefault();
        event.stopPropagation();
        // A resize still running is finished and saved first, so that cancelling this one keeps it.
        if (this.tableResizeCleanup) this.commitTableResize();

        const { table, before, after } = border;
        const firstRowCells = Array.from(table.rows[0].cells);
        const widths = firstRowCells.map(c => c.getBoundingClientRect().width);
        const tableWidth = table.getBoundingClientRect().width;
        const restores = [
            keepStyle(table, ['table-layout', 'width']),
            ...firstRowCells.map(tableCell => keepStyle(tableCell, ['width'])),
        ];
        table.style.tableLayout = 'fixed';
        table.style.width = `${tableWidth}px`;
        for (const [index, tableCell] of firstRowCells.entries()) {
            tableCell.style.width = `${widths[index]}px`;
        }

        this.tableResizeState = {
            table,
            before,
            after,
            startX: clientX,
            beforeWidth: before.getBoundingClientRect().width,
            afterWidth: after?.getBoundingClientRect().width ?? 0,
            tableWidth,
            direction: this.isRtl() ? -1 : 1,
        };
        this.tableResizeCleanup = onPointerDrag(
            (clientX, ...[, move]) => {
                // Without this a touch resize scrolls the page instead of resizing the column.
                if ('touches' in move) move.preventDefault();
                this.applyTableResizeDelta(clientX);
            },
            (end) => this.endTableResize(end, restores),
            event,
        );
        return true;
    }

    /**
     * Whether a pointer at `clientX` is within the column-resize hotspot of a
     * border {@link resolveResizeBorder} can move.
     *
     * Shared by the mouse and touch paths. The mouse path also uses it to set
     * the `col-resize` cursor on hover; touch has no hover, so the touch path
     * asks the same question at the moment of contact instead — without this
     * being shared, a column simply could not be resized on a touch device.
     */
    private isNearResizeBorder(cell: HTMLTableCellElement, clientX: number): boolean {
        return this.resolveResizeBorder(cell, clientX) !== null;
    }

    /**
     * The column border a pointer at `clientX` grabs on `cell`, as the
     * first-row cells that size the rendered columns either side of it.
     *
     * Within 4px of the cell's end edge (right, or left in RTL) it is the
     * border after the cell's last column; within 4px of its start edge, the
     * border before its first column — none before the table's first column.
     * Columns come from the cell grid, not the cell's index in its row, which a
     * rowspan from above shifts. A fixed-layout table takes its column widths
     * from the first row alone, so the border is only resizable when each
     * column beside it has a first-row cell of its own (no colspan over it);
     * `after` is null for the table's end edge, which resizes the table.
     */
    private resolveResizeBorder(
        cell: HTMLTableCellElement,
        clientX: number,
    ): { table: HTMLTableElement; before: HTMLTableCellElement; after: HTMLTableCellElement | null } | null {
        const table = cell.closest<HTMLTableElement>('table');
        const side = this.resizeEdgeAt(cell, clientX);
        if (!table || !side) return null;

        const grid = this.buildCellGrid(table);
        const bounds = this.getCellGridBounds(grid, cell);
        const column = side === 'end' ? bounds.maxCol : bounds.minCol - 1;
        const firstRow = grid[0];
        if (column < 0 || !firstRow) return null;

        const before = this.singleColumnCell(firstRow, column);
        const atTableEnd = column === firstRow.length - 1;
        const after = atTableEnd ? null : this.singleColumnCell(firstRow, column + 1);
        if (!before || (!atTableEnd && !after)) return null;
        return { table, before, after };
    }

    /** Which of the cell's inline edges `clientX` is on, if either. */
    private resizeEdgeAt(cell: HTMLTableCellElement, clientX: number): 'start' | 'end' | null {
        const rect = cell.getBoundingClientRect();
        const rtl = this.isRtl();
        const nearRight = clientX >= rect.right - 4;
        const nearLeft = clientX <= rect.left + 4;
        if (rtl ? nearLeft : nearRight) return 'end';
        if (rtl ? nearRight : nearLeft) return 'start';
        return null;
    }

    /** The cell covering `column` of a grid row, when it covers that column alone. */
    private singleColumnCell(gridRow: (HTMLTableCellElement | null)[], column: number): HTMLTableCellElement | null {
        const cell = gridRow[column];
        return cell && (cell.colSpan || 1) === 1 ? cell : null;
    }

    private applyTableResizeDelta(clientX: number): void {
        const state = this.tableResizeState;
        if (!state) return;
        // Positive delta widens the column before the border; in RTL that
        // column lies to the right, so a leftward drag widens it.
        const delta = (clientX - state.startX) * state.direction;
        state.before.style.width = `${Math.max(60, state.beforeWidth + delta)}px`;
        if (state.after) {
            state.after.style.width = `${Math.max(60, state.afterWidth - delta)}px`;
        } else {
            state.table.style.width = `${state.tableWidth + delta}px`;
        }
    }

    /** A cancelled touch puts back the sizes the resize found. */
    private endTableResize(event: MouseEvent | TouchEvent, restores: readonly (() => void)[]): void {
        if (event.type !== 'touchcancel') {
            this.commitTableResize();
            return;
        }
        this.stopTableResize();
        for (const restore of restores) restore();
    }

    /** Ends the running resize and records the widths it left. */
    private commitTableResize(): void {
        this.stopTableResize();
        this.applyMutation({ focus: false });
    }

    private stopTableResize(): void {
        this.tableResizeCleanup?.();
        this.tableResizeCleanup = null;
        this.tableResizeState = null;
        this.tableResizeCursor.set(false);
        if (this.editorDiv) {
            this.editorDiv.nativeElement.style.cursor = '';
        }
    }

    private onTableCellSelectMove(event: MouseEvent): void {
        if (!this.tableCellSelecting || !this.tableCellSelectAnchor) return;
        const target = this.document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
        if (!target) return;
        const cell = target.closest<HTMLTableCellElement>('td, th');
        if (!cell) return;
        const anchorTable = this.tableCellSelectAnchor.closest('table');
        if (!anchorTable || cell.closest('table') !== anchorTable) return;
        this.updateCellSelection(this.tableCellSelectAnchor, cell);

        // Once the drag leaves its starting cell the gesture is a CELL range,
        // so drop the browser's text selection running underneath it. Left in
        // place it painted a second, ragged highlight that wrapped across row
        // ends. Dragging inside one cell keeps its text selection, which is
        // still the right way to select part of a cell's contents.
        if (this.tableCellSelected().length > 1) {
            this.collapseTextSelectionInEditor();
        }
    }

    private onTableCellSelectUp(): void {
        this.tableCellSelecting = false;
        this.document.removeEventListener('mousemove', this.onTableCellSelectMoveBound);
        this.document.removeEventListener('mouseup', this.onTableCellSelectUpBound);
    }

    /**
     * Template-bound `touchstart` handler — the touch counterpart of
     * {@link onEditorMouseDown}: a column resize from a border, otherwise a
     * cell-range drag. The drag follows the finger that started it, and a second
     * one meanwhile is ignored. The page is kept from scrolling under a cell drag
     * only once the finger is over a cell of the same table.
     */
    onEditorTouchStart(event: TouchEvent): void {
        if (this.readonly() || this.isDisabled()) return;
        if (isDragHeld(this.tableResizeCleanup, event) || isDragHeld(this.tableCellDragCleanup, event)) return;
        const target = event.target as HTMLElement;
        const cell = target.closest<HTMLTableCellElement>('td, th');

        // Try a column resize first, as the mouse path does. There is no hover
        // on touch to have primed `tableResizeCursor`, so the border test is
        // made here from the touch's own position.
        const { x } = pointOf(event);
        if (cell && this.isNearResizeBorder(cell, x) && this.startTableResize(event, cell, x, true)) {
            return;
        }

        if (cell && this.editorDiv?.nativeElement.contains(cell)) {
            this.startTouchCellDrag(event, cell);
        }
    }

    /** A cancelled touch leaves the cell selection and its anchor as they were. */
    private startTouchCellDrag(start: TouchEvent, anchor: HTMLTableCellElement): void {
        const selectionBefore = this.tableCellSelected();
        const anchorBefore = this.tableCellSelectAnchor;
        this.clearCellSelection();
        this.tableCellSelecting = true;
        this.tableCellSelectAnchor = anchor;
        this.tableCellDragCleanup?.();
        this.tableCellDragCleanup = onPointerDrag(
            (clientX, clientY, move) => this.onTableCellTouchMove(clientX, clientY, move),
            (end) => {
                this.tableCellDragCleanup = null;
                this.tableCellSelecting = false;
                if (end.type !== 'touchcancel') return;
                this.applyCellSelection(selectionBefore.filter(cell => cell.isConnected));
                this.tableCellSelectAnchor = anchorBefore;
            },
            start,
        );
    }

    private onTableCellTouchMove(clientX: number, clientY: number, event: MouseEvent | TouchEvent): void {
        if (!this.tableCellSelecting || !this.tableCellSelectAnchor) return;
        const target = this.document.elementFromPoint(clientX, clientY) as HTMLElement | null;
        if (!target) return;
        const cell = target.closest<HTMLTableCellElement>('td, th');
        if (!cell) return;
        const anchorTable = this.tableCellSelectAnchor.closest('table');
        if (!anchorTable || cell.closest('table') !== anchorTable) return;
        event.preventDefault();
        this.updateCellSelection(this.tableCellSelectAnchor, cell);
    }

    private clearCellSelection(): void {
        for (const cell of this.tableCellSelected()) {
            cell.classList.remove('rte-cell-selected');
        }
        this.tableCellSelected.set([]);
    }

    /**
     * The table as the browser lays it out: one slot per rendered row and
     * column, each holding the cell that covers it (`null` for a hole in a
     * ragged table). A cell starts at the first column its row has free after
     * the rowspans reaching down from above, so the grid is as wide as the
     * widest row *including* those carried-over columns — a row's own colspan
     * sum undercounts it and leaves the pushed-right cells out of the grid.
     */
    private buildCellGrid(table: HTMLTableElement): (HTMLTableCellElement | null)[][] {
        const rows = Array.from(table.rows);
        const grid: (HTMLTableCellElement | null)[][] = rows.map(() => []);
        for (const [ri, row] of rows.entries()) {
            this.fillCellGridRow(grid, ri, row);
        }

        const width = grid.reduce((max, gridRow) => Math.max(max, gridRow.length), 0);
        for (const gridRow of grid) {
            for (let ci = 0; ci < width; ci++) {
                gridRow[ci] ??= null;
            }
        }
        return grid;
    }

    private fillCellGridRow(grid: (HTMLTableCellElement | null)[][], rowIndex: number, row: HTMLTableRowElement): void {
        const gridRow = grid[rowIndex];
        let colIndex = 0;
        for (const cell of Array.from(row.cells)) {
            while (gridRow[colIndex]) {
                colIndex++;
            }
            colIndex = this.placeCellInGrid(grid, cell, rowIndex, colIndex);
        }
    }

    private placeCellInGrid(
        grid: (HTMLTableCellElement | null)[][],
        cell: HTMLTableCellElement,
        rowIndex: number,
        colIndex: number,
    ): number {
        const rowSpan = cell.rowSpan || 1;
        const colSpan = cell.colSpan || 1;
        // A rowspan past the last row is clamped, as the browser clamps it.
        const lastRow = Math.min(rowIndex + rowSpan, grid.length);
        for (let ri = rowIndex; ri < lastRow; ri++) {
            for (let dc = 0; dc < colSpan; dc++) {
                grid[ri][colIndex + dc] = cell;
            }
        }
        return colIndex + colSpan;
    }

    private getCellGridBounds(grid: (HTMLTableCellElement | null)[][], cell: HTMLTableCellElement): { minRow: number; minCol: number; maxRow: number; maxCol: number } {
        for (let ri = 0; ri < grid.length; ri++) {
            const found = this.findCellInRow(grid[ri], cell, ri);
            if (found) return found;
        }
        return { minRow: 0, minCol: 0, maxRow: 0, maxCol: 0 };
    }

    private findCellInRow(
        row: (HTMLTableCellElement | null)[],
        cell: HTMLTableCellElement,
        ri: number
    ): { minRow: number; minCol: number; maxRow: number; maxCol: number } | null {
        for (let ci = 0; ci < row.length; ci++) {
            if (row[ci] === cell) {
                return {
                    minRow: ri,
                    minCol: ci,
                    maxRow: ri + (cell.rowSpan || 1) - 1,
                    maxCol: ci + (cell.colSpan || 1) - 1,
                };
            }
        }
        return null;
    }

    private updateCellSelection(anchor: HTMLTableCellElement, current: HTMLTableCellElement): void {
        const table = anchor.closest<HTMLTableElement>('table');
        if (!table) return;

        const grid = this.buildCellGrid(table);
        const aBounds = this.getCellGridBounds(grid, anchor);
        const cBounds = this.getCellGridBounds(grid, current);

        const bounds = this.expandSelectionBounds(grid, {
            minRow: Math.min(aBounds.minRow, cBounds.minRow),
            maxRow: Math.max(aBounds.maxRow, cBounds.maxRow),
            minCol: Math.min(aBounds.minCol, cBounds.minCol),
            maxCol: Math.max(aBounds.maxCol, cBounds.maxCol),
        });
        const cells = this.collectCellsInBounds(grid, bounds);

        const selected = Array.from(cells.values());
        this.applyCellSelection(selected.length > 1 ? selected : []);
    }

    /** Select the rectangle spanning `anchor` to `target` (Shift+click). */
    private selectCellRange(anchor: HTMLTableCellElement, target: HTMLTableCellElement): void {
        if (anchor === target) {
            this.applyCellSelection([anchor]);
            return;
        }
        this.updateCellSelection(anchor, target);
    }

    private expandSelectionBounds(
        grid: (HTMLTableCellElement | null)[][],
        initial: { minRow: number; maxRow: number; minCol: number; maxCol: number }
    ): { minRow: number; maxRow: number; minCol: number; maxCol: number } {
        const bounds = { ...initial };
        let expanded = true;
        while (expanded) {
            expanded = this.expandBoundsOnce(grid, bounds);
        }
        return bounds;
    }

    private expandBoundsOnce(
        grid: (HTMLTableCellElement | null)[][],
        bounds: { minRow: number; maxRow: number; minCol: number; maxCol: number }
    ): boolean {
        let changed = false;
        for (let ri = bounds.minRow; ri <= bounds.maxRow; ri++) {
            for (let ci = bounds.minCol; ci <= bounds.maxCol; ci++) {
                const cell = grid[ri]?.[ci];
                if (cell && this.tryExpandBoundsForCell(grid, cell, bounds)) {
                    changed = true;
                }
            }
        }
        return changed;
    }

    private tryExpandBoundsForCell(
        grid: (HTMLTableCellElement | null)[][],
        cell: HTMLTableCellElement,
        bounds: { minRow: number; maxRow: number; minCol: number; maxCol: number }
    ): boolean {
        const currentBounds = this.getCellGridBounds(grid, cell);
        return this.applyExpandedBounds(bounds, currentBounds);
    }

    private applyExpandedBounds(
        bounds: { minRow: number; maxRow: number; minCol: number; maxCol: number },
        currentBounds: { minRow: number; maxRow: number; minCol: number; maxCol: number }
    ): boolean {
        let changed = false;
        if (currentBounds.minRow < bounds.minRow) { bounds.minRow = currentBounds.minRow; changed = true; }
        if (currentBounds.maxRow > bounds.maxRow) { bounds.maxRow = currentBounds.maxRow; changed = true; }
        if (currentBounds.minCol < bounds.minCol) { bounds.minCol = currentBounds.minCol; changed = true; }
        if (currentBounds.maxCol > bounds.maxCol) { bounds.maxCol = currentBounds.maxCol; changed = true; }
        return changed;
    }

    private collectCellsInBounds(
        grid: (HTMLTableCellElement | null)[][],
        bounds: { minRow: number; maxRow: number; minCol: number; maxCol: number }
    ): Set<HTMLTableCellElement> {
        const cells = new Set<HTMLTableCellElement>();
        for (let ri = bounds.minRow; ri <= bounds.maxRow; ri++) {
            for (let ci = bounds.minCol; ci <= bounds.maxCol; ci++) {
                const cell = grid[ri]?.[ci];
                if (cell) {
                    cells.add(cell);
                }
            }
        }
        return cells;
    }

    /**
     * Merge the currently selected table cells into their top-left one, growing
     * its `colspan`/`rowspan` to the selection's bounding rectangle and joining
     * the non-empty cells' HTML with spaces (an all-empty merge keeps a `<br>`).
     * The other cells are removed.
     *
     * Unlike the rest of the table methods this acts on the drag-selected cells,
     * not the context-menu target, and is a no-op with fewer than two selected.
     * The selection is cleared and one history entry recorded.
     */
    mergeCells(): void {
        this.closeTableContextMenu();
        const selected = this.tableCellSelected();
        if (selected.length < 2) return;

        const table = selected[0].closest<HTMLTableElement>('table');
        if (!table) return;

        const grid = this.buildCellGrid(table);
        const bounds = this.getSelectionBounds(grid, selected);
        const topLeftCell = grid[bounds.minRow]?.[bounds.minCol];
        if (!topLeftCell) return;

        const { contentParts, processedCells } = this.getMergeContent(grid, bounds);
        topLeftCell.colSpan = bounds.maxCol - bounds.minCol + 1;
        topLeftCell.rowSpan = bounds.maxRow - bounds.minRow + 1;
        topLeftCell.innerHTML = contentParts.length > 0 ? contentParts.join(' ') : '<br>';

        for (const c of processedCells) {
            if (c !== topLeftCell) {
                c.remove();
            }
        }

        this.clearCellSelection();
        this.applyMutation({ focus: true });
    }

    private getSelectionBounds(
        grid: (HTMLTableCellElement | null)[][],
        selected: HTMLTableCellElement[]
    ): { minRow: number; maxRow: number; minCol: number; maxCol: number } {
        let minRow = Infinity;
        let maxRow = -1;
        let minCol = Infinity;
        let maxCol = -1;
        for (const cell of selected) {
            const bounds = this.getCellGridBounds(grid, cell);
            minRow = Math.min(minRow, bounds.minRow);
            maxRow = Math.max(maxRow, bounds.maxRow);
            minCol = Math.min(minCol, bounds.minCol);
            maxCol = Math.max(maxCol, bounds.maxCol);
        }
        return { minRow, maxRow, minCol, maxCol };
    }

    private getMergeContent(
        grid: (HTMLTableCellElement | null)[][],
        bounds: { minRow: number; maxRow: number; minCol: number; maxCol: number }
    ): { contentParts: string[]; processedCells: Set<HTMLTableCellElement> } {
        const contentParts: string[] = [];
        const processedCells = new Set<HTMLTableCellElement>();
        for (let ri = bounds.minRow; ri <= bounds.maxRow; ri++) {
            for (let ci = bounds.minCol; ci <= bounds.maxCol; ci++) {
                const cell = grid[ri]?.[ci];
                if (!cell || processedCells.has(cell)) {
                    continue;
                }
                processedCells.add(cell);
                const text = cell.textContent?.trim() ?? '';
                if (text) {
                    contentParts.push(cell.innerHTML);
                }
            }
        }
        return { contentParts, processedCells };
    }

    /**
     * Whether {@link splitCell} would do anything: true only while the table
     * context menu has a target cell that actually spans more than one row or
     * column. Bound in the template to disable the menu entry — read it before
     * offering split in any custom menu.
     */
    canSplitCell(): boolean {
        const target = this.tableContextMenuTarget;
        if (!this.isLiveInEditor(target)) return false;
        return (target.colSpan > 1 || target.rowSpan > 1);
    }

    /**
     * Undo a merge on the cell the table context menu targets: drop its
     * `colspan`/`rowspan` and refill the rectangle it covered with fresh empty
     * `<td>`/`<th>` cells (matching the row's section), inserted at the right
     * position in each row. The original cell keeps its content in the top-left
     * slot.
     *
     * No-op without a menu target or when {@link canSplitCell} is false. Clears
     * the cell selection and records one history entry.
     */
    splitCell(): void {
        this.closeTableContextMenu();
        const target = this.tableContextMenuTarget;
        if (!this.isLiveInEditor(target)) return;
        const rs = target.rowSpan || 1;
        const cs = target.colSpan || 1;
        if (rs <= 1 && cs <= 1) return;

        const table = target.closest<HTMLTableElement>('table');
        if (!table) return;
        const grid = this.buildCellGrid(table);
        const bounds = this.getCellGridBounds(grid, target);

        target.removeAttribute('colspan');
        target.removeAttribute('rowspan');

        const rows = Array.from(table.rows);
        for (let ri = bounds.minRow; ri <= bounds.maxRow; ri++) {
            const row = rows[ri];
            if (!row) continue;
            this.splitCellsInRow(row, ri, bounds, grid, target);
        }

        this.clearCellSelection();
        this.applyMutation({ focus: true });
    }

    private splitCellsInRow(
        row: HTMLTableRowElement,
        ri: number,
        bounds: { minRow: number; maxRow: number; minCol: number; maxCol: number },
        grid: (HTMLTableCellElement | null)[][],
        target: HTMLTableCellElement,
    ): void {
        for (let ci = bounds.minCol; ci <= bounds.maxCol; ci++) {
            if (ri === bounds.minRow && ci === bounds.minCol) continue;
            const isHeader = row.parentElement?.tagName === 'THEAD';
            const newCell = this.document.createElement(isHeader ? 'th' : 'td');
            newCell.innerHTML = '<br>';

            const refNode = this.findRefNodeInRow(grid, ri, ci + 1, target, row);
            if (refNode) {
                refNode.before(newCell);
            } else {
                row.appendChild(newCell);
            }
        }
    }

    private findRefNodeInRow(
        grid: (HTMLTableCellElement | null)[][],
        ri: number,
        startCol: number,
        excludeCell: HTMLTableCellElement,
        row: HTMLTableRowElement,
    ): HTMLTableCellElement | null {
        for (let searchCol = startCol; searchCol < grid[ri].length; searchCol++) {
            const candidate = grid[ri][searchCol];
            if (candidate && candidate !== excludeCell && candidate.parentElement === row) {
                return candidate;
            }
        }
        return null;
    }

    /**
     * Whether an element the component stored earlier is still part of the live
     * document.
     *
     * Anything that rewrites the editable's `innerHTML` — undo, redo,
     * `writeValue`, `setContent` — detaches every node inside it, and those all
     * stay reachable while a menu or overlay holds a reference (the table
     * context menu keeps the editor focused, so Ctrl+Z works with it open).
     * Acting on a detached node mutates a tree nothing renders: the change is
     * invisible and the command appears to do nothing at all. Callers therefore
     * check liveness rather than mere non-null.
     */
    private isLiveInEditor(node: Node | null | undefined): node is Node & { isConnected: true } {
        const editor = this.editorDiv?.nativeElement;
        return !!node && !!editor && editor.contains(node);
    }

    private getTableCellInfo(target: HTMLTableCellElement | null): { cell: HTMLTableCellElement; row: HTMLTableRowElement; table: HTMLTableElement; colIndex: number; rowIndex: number } | null {
        const cell = target;
        if (!this.isLiveInEditor(cell)) return null;
        const row = cell.closest<HTMLTableRowElement>('tr');
        const table = cell.closest<HTMLTableElement>('table');
        if (!row || !table) return null;
        const colIndex = Array.from(row.cells).indexOf(cell);
        const allRows = Array.from(table.rows);
        const rowIndex = allRows.indexOf(row);
        return { cell, row, table, colIndex, rowIndex };
    }

    /**
     * Insert an empty row directly above the row holding the table context
     * menu's target cell (above the whole span, for a row-spanning cell). Cells
     * that span across the insertion point are stretched by one row rather than
     * split. No-op without a menu target; closes the menu and records one history
     * entry. The new row inherits `<th>` cells only when it becomes row 0 of a
     * table that has a `<thead>`.
     */
    addTableRowAbove(): void {
        this.closeTableContextMenu();
        const info = this.getTableCellInfo(this.tableContextMenuTarget);
        if (!info) return;
        const grid = this.buildCellGrid(info.table);
        const bounds = this.getCellGridBounds(grid, info.cell);
        const insertAtRow = bounds.minRow;
        this.insertTableRowAt(info.table, grid, insertAtRow);
        this.applyMutation({ focus: true });
    }

    /**
     * Insert an empty row directly below the target cell's row — below the last
     * row it spans. Same rules as {@link addTableRowAbove}: spanning cells grow
     * instead of splitting, no-op without a context-menu target, one history
     * entry. A row appended past the end lands inside `<tbody>` when there is one.
     */
    addTableRowBelow(): void {
        this.closeTableContextMenu();
        const info = this.getTableCellInfo(this.tableContextMenuTarget);
        if (!info) return;
        const grid = this.buildCellGrid(info.table);
        const bounds = this.getCellGridBounds(grid, info.cell);
        const insertAtRow = bounds.maxRow + 1;
        this.insertTableRowAt(info.table, grid, insertAtRow);
        this.applyMutation({ focus: true });
    }

    private insertTableRowAt(table: HTMLTableElement, grid: (HTMLTableCellElement | null)[][], insertAtRow: number): void {
        const rows = Array.from(table.rows);
        const numCols = grid[0]?.length ?? 0;
        const isHeader = insertAtRow === 0 && table.tHead !== null;
        const newRow = this.document.createElement('tr');

        const processed = new Set<HTMLTableCellElement>();
        for (let ci = 0; ci < numCols; ci++) {
            if (this.expandRowSpanForInsertedRow(grid, insertAtRow, ci, processed)) continue;
            if (this.isProcessedReferenceCell(grid, insertAtRow, ci, processed)) continue;

            const newCell = this.document.createElement(isHeader ? 'th' : 'td');
            newCell.innerHTML = '<br>';
            newRow.appendChild(newCell);
        }

        if (insertAtRow >= rows.length) {
            const parent = table.tBodies.item(0) ?? table;
            parent.appendChild(newRow);
        } else {
            const refRow = rows[insertAtRow];
            refRow.parentNode?.insertBefore(newRow, refRow);
        }
    }

    private expandRowSpanForInsertedRow(
        grid: (HTMLTableCellElement | null)[][],
        insertAtRow: number,
        colIndex: number,
        processed: Set<HTMLTableCellElement>
    ): boolean {
        if (insertAtRow > 0 && insertAtRow < grid.length) {
            return this.expandMidRowSpan(grid, insertAtRow, colIndex, processed);
        }
        if (insertAtRow >= grid.length && insertAtRow > 0) {
            return this.expandTailRowSpan(grid, insertAtRow, colIndex, processed);
        }
        return false;
    }

    private expandMidRowSpan(
        grid: (HTMLTableCellElement | null)[][],
        insertAtRow: number,
        colIndex: number,
        processed: Set<HTMLTableCellElement>
    ): boolean {
        const cellAbove = grid[insertAtRow - 1]?.[colIndex];
        const cellBelow = grid[insertAtRow]?.[colIndex];
        if (cellAbove && cellAbove === cellBelow && !processed.has(cellAbove)) {
            processed.add(cellAbove);
            cellAbove.rowSpan = (cellAbove.rowSpan || 1) + 1;
            return true;
        }
        return false;
    }

    private expandTailRowSpan(
        grid: (HTMLTableCellElement | null)[][],
        insertAtRow: number,
        colIndex: number,
        processed: Set<HTMLTableCellElement>
    ): boolean {
        const cellAbove = grid[insertAtRow - 1]?.[colIndex];
        if (!cellAbove || processed.has(cellAbove)) return false;
        const aboveBounds = this.getCellGridBounds(grid, cellAbove);
        if (aboveBounds.maxRow >= grid.length - 1 && aboveBounds.minRow < grid.length - 1) {
            processed.add(cellAbove);
            cellAbove.rowSpan = (cellAbove.rowSpan || 1) + 1;
            return true;
        }
        return false;
    }

    private isProcessedReferenceCell(
        grid: (HTMLTableCellElement | null)[][],
        insertAtRow: number,
        colIndex: number,
        processed: Set<HTMLTableCellElement>
    ): boolean {
        const refRow = insertAtRow > 0 ? insertAtRow - 1 : 0;
        const refCell = grid[refRow]?.[colIndex];
        return !!refCell && processed.has(refCell);
    }

    /**
     * Insert an empty column on the visual left of the target cell's column.
     * "Left" is visual, not logical: in an RTL locale this inserts AFTER the
     * column in document order, so the menu item matches what the user sees.
     * Cells spanning the insertion point widen by one instead of splitting.
     * No-op without a context-menu target; one history entry.
     */
    addTableColumnLeft(): void {
        if (this.isRtl()) {
            this.insertTableColumn('after');
        } else {
            this.insertTableColumn('before');
        }
    }

    /**
     * Insert an empty column on the visual right of the target cell's column —
     * the RTL mirror of {@link addTableColumnLeft}, inserting BEFORE it in
     * document order when the locale is RTL. Same spanning, no-op and history
     * behaviour.
     */
    addTableColumnRight(): void {
        if (this.isRtl()) {
            this.insertTableColumn('before');
        } else {
            this.insertTableColumn('after');
        }
    }

    private insertTableColumn(position: 'before' | 'after'): void {
        this.closeTableContextMenu();
        const info = this.getTableCellInfo(this.tableContextMenuTarget);
        if (!info) return;

        const grid = this.buildCellGrid(info.table);
        const cellBounds = this.getCellGridBounds(grid, info.cell);
        const insertAtCol = position === 'before' ? cellBounds.minCol : cellBounds.maxCol + 1;
        const rows = Array.from(info.table.rows);
        const numCols = grid[0]?.length ?? 0;

        const processed = new Set<HTMLTableCellElement>();
        for (let ri = 0; ri < grid.length; ri++) {
            if (this.expandColSpanForInsertedColumn(grid, insertAtCol, numCols, ri, processed)) continue;
            if (this.isProcessedReferenceColumnCell(grid, insertAtCol, ri, processed)) continue;

            const row = rows[ri];
            if (!row) continue;
            const isHeader = row.parentElement?.tagName === 'THEAD';
            const newCell = this.document.createElement(isHeader ? 'th' : 'td');
            newCell.innerHTML = '<br>';

            const refCell = this.findColumnInsertReferenceCell(grid, row, ri, insertAtCol, numCols);
            if (refCell) {
                refCell.before(newCell);
            } else {
                row.appendChild(newCell);
            }
        }
        this.applyMutation({ focus: true });
    }

    private expandColSpanForInsertedColumn(
        grid: (HTMLTableCellElement | null)[][],
        insertAtCol: number,
        numCols: number,
        rowIndex: number,
        processed: Set<HTMLTableCellElement>
    ): boolean {
        if (insertAtCol > 0 && insertAtCol < numCols) {
            return this.expandMidColSpan(grid, insertAtCol, rowIndex, processed);
        }
        if (insertAtCol >= numCols && insertAtCol > 0) {
            return this.expandTailColSpan(grid, insertAtCol, numCols, rowIndex, processed);
        }
        return false;
    }

    private expandMidColSpan(
        grid: (HTMLTableCellElement | null)[][],
        insertAtCol: number,
        rowIndex: number,
        processed: Set<HTMLTableCellElement>
    ): boolean {
        const cellLeft = grid[rowIndex]?.[insertAtCol - 1];
        const cellRight = grid[rowIndex]?.[insertAtCol];
        if (cellLeft && cellLeft === cellRight && !processed.has(cellLeft)) {
            processed.add(cellLeft);
            cellLeft.colSpan = (cellLeft.colSpan || 1) + 1;
            return true;
        }
        return false;
    }

    private expandTailColSpan(
        grid: (HTMLTableCellElement | null)[][],
        insertAtCol: number,
        numCols: number,
        rowIndex: number,
        processed: Set<HTMLTableCellElement>
    ): boolean {
        const cellLeft = grid[rowIndex]?.[insertAtCol - 1];
        if (!cellLeft || processed.has(cellLeft)) return false;
        const leftBounds = this.getCellGridBounds(grid, cellLeft);
        if (leftBounds.maxCol >= numCols - 1 && leftBounds.minCol < numCols - 1) {
            processed.add(cellLeft);
            cellLeft.colSpan = (cellLeft.colSpan || 1) + 1;
            return true;
        }
        return false;
    }

    private isProcessedReferenceColumnCell(
        grid: (HTMLTableCellElement | null)[][],
        insertAtCol: number,
        rowIndex: number,
        processed: Set<HTMLTableCellElement>
    ): boolean {
        const refCol = insertAtCol > 0 ? insertAtCol - 1 : 0;
        const refCell = grid[rowIndex]?.[refCol];
        return !!refCell && processed.has(refCell);
    }

    private findColumnInsertReferenceCell(
        grid: (HTMLTableCellElement | null)[][],
        row: HTMLTableRowElement,
        rowIndex: number,
        insertAtCol: number,
        numCols: number
    ): HTMLTableCellElement | null {
        for (let searchCol = insertAtCol; searchCol < numCols; searchCol++) {
            const candidate = grid[rowIndex]?.[searchCol];
            if (candidate?.parentElement !== row) {
                continue;
            }
            const candidateBounds = this.getCellGridBounds(grid, candidate);
            if (candidateBounds.minCol >= insertAtCol) {
                return candidate;
            }
        }
        return null;
    }

    /**
     * Delete the row containing the table context menu's target cell. Deleting
     * the last remaining row removes the whole table instead. Cells that span
     * into the deleted row shrink by one and, when the deleted row was their
     * first, are re-homed into the following row at the right position so the
     * grid stays rectangular. Clears the menu target and records one history
     * entry; no-op without a target.
     */
    deleteTableRow(): void {
        this.closeTableContextMenu();
        const info = this.getTableCellInfo(this.tableContextMenuTarget);
        if (!info) return;
        const allRows = Array.from(info.table.rows);
        if (allRows.length <= 1) {
            info.table.remove();
        } else {
            this.removeTableRow(info.table, info.cell, allRows);
        }
        this.tableContextMenuTarget = null;
        this.applyMutation({ focus: true });
    }

    private removeTableRow(table: HTMLTableElement, cell: HTMLTableCellElement, allRows: HTMLTableRowElement[]): void {
        const grid = this.buildCellGrid(table);
        const bounds = this.getCellGridBounds(grid, cell);
        const rowToDelete = bounds.minRow;
        const numCols = grid[0]?.length ?? 0;
        const processed = new Set<HTMLTableCellElement>();

        for (let ci = 0; ci < numCols; ci++) {
            const currentCell = grid[rowToDelete]?.[ci];
            if (!currentCell || processed.has(currentCell)) {
                continue;
            }
            processed.add(currentCell);
            this.adjustCellForDeletedRow(grid, allRows, rowToDelete, ci, numCols, currentCell);
        }
        allRows[rowToDelete].remove();
    }

    private adjustCellForDeletedRow(
        grid: (HTMLTableCellElement | null)[][],
        allRows: HTMLTableRowElement[],
        rowToDelete: number,
        colIndex: number,
        numCols: number,
        cell: HTMLTableCellElement
    ): void {
        const cellBounds = this.getCellGridBounds(grid, cell);
        if (cellBounds.minRow >= rowToDelete && cellBounds.maxRow <= rowToDelete) {
            return;
        }
        cell.rowSpan = Math.max(1, (cell.rowSpan || 1) - 1);
        if (cellBounds.minRow === rowToDelete && rowToDelete + 1 < allRows.length) {
            const nextRow = allRows[rowToDelete + 1];
            const inserted = this.insertCellBeforeNextNeighbor(grid, rowToDelete, colIndex, numCols, cell, nextRow);
            if (!inserted) {
                nextRow.appendChild(cell);
            }
        }
    }

    private insertCellBeforeNextNeighbor(
        grid: (HTMLTableCellElement | null)[][],
        rowToDelete: number,
        colIndex: number,
        numCols: number,
        cell: HTMLTableCellElement,
        nextRow: HTMLTableRowElement
    ): boolean {
        for (let searchCol = colIndex + (cell.colSpan || 1); searchCol < numCols; searchCol++) {
            const neighbor = grid[rowToDelete + 1]?.[searchCol];
            if (!neighbor || neighbor === cell || neighbor.parentElement !== nextRow) {
                continue;
            }
            const neighborBounds = this.getCellGridBounds(grid, neighbor);
            if (neighborBounds.minRow === rowToDelete + 1) {
                neighbor.before(cell);
                return true;
            }
        }
        return false;
    }

    /**
     * Delete the column containing the table context menu's target cell —
     * removing the whole table when it was the only column. A cell straddling
     * the column loses one from its `colspan` instead of being removed. Clears
     * the menu target and records one history entry; no-op without a target.
     */
    deleteTableColumn(): void {
        this.closeTableContextMenu();
        const info = this.getTableCellInfo(this.tableContextMenuTarget);
        if (!info) return;

        const grid = this.buildCellGrid(info.table);
        const numCols = grid[0]?.length ?? 0;
        if (numCols <= 1) {
            info.table.remove();
        } else {
            const bounds = this.getCellGridBounds(grid, info.cell);
            const colToDelete = bounds.minCol;

            const processed = new Set<HTMLTableCellElement>();
            for (const gridRow of grid) {
                const cell = gridRow?.[colToDelete];
                if (!cell || processed.has(cell)) continue;
                processed.add(cell);
                const cellBounds = this.getCellGridBounds(grid, cell);
                if (cellBounds.minCol < colToDelete || cellBounds.maxCol > colToDelete) {
                    cell.colSpan = Math.max(1, (cell.colSpan || 1) - 1);
                } else {
                    cell.remove();
                }
            }
        }
        this.tableContextMenuTarget = null;
        this.applyMutation({ focus: true });
    }

    /**
     * Remove the entire table the context menu's target cell belongs to. Not
     * confirmed — a single history entry is the only way back. No-op without a
     * menu target.
     */
    deleteTable(): void {
        this.closeTableContextMenu();
        const info = this.getTableCellInfo(this.tableContextMenuTarget);
        if (!info) return;
        info.table.remove();
        this.tableContextMenuTarget = null;
        this.applyMutation({ focus: true });
    }

    /**
     * Toggle the target cell's table between having a header row and not.
     * Promoting retags the first row's cells as `<th>` and moves the row into a
     * new `<thead>`; demoting retags them as `<td>` and moves the row back to the
     * top of `<tbody>` (creating one if the table had none), dropping the now
     * empty `<thead>`. Cell content is preserved, cell attributes are not — the
     * cells are replaced, not renamed. No-op without a context-menu target or on
     * an empty table; one history entry.
     */
    /**
     * Turn the table's first row into a `<thead>` of `<th>`, or back again.
     *
     * Each cell is REPLACED rather than mutated, which detaches the element
     * {@link tableContextMenuTarget} points at. Without re-pointing it, the
     * next call found a cell with no `closest('table')`, bailed out, and the
     * toggle appeared to work once and then stick — header on, never off.
     */
    toggleTableHeaderRow(): void {
        this.closeTableContextMenu();
        const info = this.getTableCellInfo(this.tableContextMenuTarget);
        if (!info) return;
        const firstRow = info.table.rows.item(0);
        if (!firstRow) return;
        const thead = info.table.tHead;
        if (thead) this.demoteHeaderRow(info.table, firstRow, thead);
        else this.promoteHeaderRow(info.table, firstRow);
        this.applyMutation({ focus: true });
    }

    /** Move the header row back into the body, its `<th>` becoming `<td>`. */
    private demoteHeaderRow(table: HTMLTableElement, firstRow: HTMLTableRowElement, thead: Element): void {
        const existingTbody = table.tBodies.item(0);
        const tbody = existingTbody ?? this.document.createElement('tbody');
        if (!existingTbody) table.appendChild(tbody);

        this.retagRowCells(firstRow, 'td');
        tbody.insertBefore(firstRow, tbody.firstChild);
        if (thead.children.length === 0) thead.remove();
    }

    /** Lift the first row into a new `<thead>`, its `<td>` becoming `<th>`. */
    private promoteHeaderRow(table: HTMLTableElement, firstRow: HTMLTableRowElement): void {
        const newThead = this.document.createElement('thead');
        this.retagRowCells(firstRow, 'th');
        newThead.appendChild(firstRow);
        table.insertBefore(newThead, table.firstChild);
    }

    /**
     * Rebuild every cell in `row` as `tagName`, carrying its markup over.
     *
     * Each cell is REPLACED, which detaches whatever
     * {@link tableContextMenuTarget} pointed at — so the target is re-pointed
     * at the new cell. Without that the next toggle found a cell with no
     * `closest('table')` and silently did nothing.
     */
    private retagRowCells(row: HTMLTableRowElement, tagName: 'td' | 'th'): void {
        const nextSelection = [...this.tableCellSelected()];
        let selectionChanged = false;
        for (const cell of Array.from(row.cells)) {
            const replacement = this.document.createElement(tagName);
            replacement.innerHTML = cell.innerHTML;
            const wasTarget = cell === this.tableContextMenuTarget;
            const selectedIndex = nextSelection.indexOf(cell);
            if (selectedIndex !== -1) {
                nextSelection[selectedIndex] = replacement;
                selectionChanged = true;
            }
            cell.replaceWith(replacement);
            if (wasTarget) this.tableContextMenuTarget = replacement;
        }
        if (selectionChanged) this.applyCellSelection(nextSelection);
    }

    /**
     * Set the border style of the target cell's whole table (not just the cell):
     *
     * - `'all'` — clear every inline border override and fall back to the
     *   editor's default grid styling.
     * - `'none'` — `border: none` on every cell.
     * - `'outer'` — border only around the table's outer edge.
     * - `'horizontal'` — row separators only, no vertical rules.
     *
     * Written as inline styles (so they survive in the exported HTML), sampled
     * from the first cell's computed border colour to match the theme. No-op
     * without a context-menu target; one history entry.
     */
    setTableBorders(style: 'all' | 'none' | 'outer' | 'horizontal'): void {
        this.closeTableContextMenu();
        const info = this.getTableCellInfo(this.tableContextMenuTarget);
        if (!info) return;

        const table = info.table;
        const allCells = this.ownTableCells(table);

        // With cells picked, 'all' and 'none' act on just those; the geometric
        // styles ('outer', 'horizontal') are defined by the table's shape and
        // stay table-wide, since an outer edge of a partial selection is not a
        // meaningful thing to draw.
        const selected = this.tableCellSelected().filter(c => c.closest('table') === table);
        const scoped = selected.length > 0 && (style === 'all' || style === 'none');
        const cells = scoped ? selected : allCells;

        const borderColor = cells.length > 0
            ? getComputedStyle(cells[0]).borderTopColor
            : 'currentColor';
        const borderVal = `1px solid ${borderColor}`;

        this.clearTableBorders(scoped ? null : table, cells);

        switch (style) {
            case 'all':
                break;
            case 'none':
                this.setBorderStyleNone(cells);
                break;
            case 'outer':
                this.applyOuterTableBorders(table, borderVal);
                break;
            case 'horizontal':
                this.applyHorizontalTableBorders(table, borderVal);
                break;
        }

        this.applyMutation({ focus: true });
    }

    /** `table` is null when only some cells are being restyled, so the table's
     *  own outer border must be left alone. */
    private clearTableBorders(table: HTMLTableElement | null, cells: HTMLElement[]): void {
        if (table) table.style.border = '';
        for (const cell of cells) {
            cell.style.border = '';
            cell.style.borderTop = '';
            cell.style.borderBottom = '';
            cell.style.borderLeft = '';
            cell.style.borderRight = '';
        }
    }

    private setBorderStyleNone(cells: HTMLElement[]): void {
        for (const cell of cells) {
            cell.style.border = 'none';
        }
    }

    /**
     * The cells of `table` itself — not those of a table nested in one of
     * them, which `querySelectorAll('td, th')` would also return.
     */
    private ownTableCells(table: HTMLTableElement): HTMLTableCellElement[] {
        return Array.from(table.rows, row => Array.from(row.cells)).flat();
    }

    /**
     * Frame the table: a cell gets a border on each side that lies on the
     * table's edge as rendered — from its grid position, so a cell pushed
     * right by a rowspan is not taken for the first column, and with the
     * first column on the right in RTL.
     */
    private applyOuterTableBorders(table: HTMLTableElement, borderVal: string): void {
        const grid = this.buildCellGrid(table);
        const lastRow = grid.length - 1;
        const lastCol = (grid[0]?.length ?? 0) - 1;
        const [startSide, endSide] = this.isRtl()
            ? (['borderRight', 'borderLeft'] as const)
            : (['borderLeft', 'borderRight'] as const);
        const edge = (onEdge: boolean): string => (onEdge ? borderVal : 'none');
        for (const cell of this.ownTableCells(table)) {
            const bounds = this.getCellGridBounds(grid, cell);
            cell.style.borderTop = edge(bounds.minRow === 0);
            cell.style.borderBottom = edge(bounds.maxRow === lastRow);
            cell.style[startSide] = edge(bounds.minCol === 0);
            cell.style[endSide] = edge(bounds.maxCol === lastCol);
        }
    }

    /** Rules over the top and between rows; a cell reaching the last row gets none below. */
    private applyHorizontalTableBorders(table: HTMLTableElement, borderVal: string): void {
        const grid = this.buildCellGrid(table);
        const lastRow = grid.length - 1;
        for (const cell of this.ownTableCells(table)) {
            const bounds = this.getCellGridBounds(grid, cell);
            cell.style.borderLeft = 'none';
            cell.style.borderRight = 'none';
            cell.style.borderTop = bounds.minRow === 0 ? borderVal : 'none';
            cell.style.borderBottom = bounds.maxRow < lastRow ? borderVal : 'none';
        }
    }

    /**
     * Set `text-align` on the single cell the table context menu targets — not
     * the row, column, or a multi-cell drag selection. The value is written
     * literally, so `'left'`/`'right'` are physical directions and do not mirror
     * in RTL. No-op without a menu target; one history entry.
     */
    setCellAlignment(align: 'left' | 'center' | 'right'): void {
        this.closeTableContextMenu();
        if (this.tableContextMenuTarget) {
            this.tableContextMenuTarget.style.textAlign = align;
            this.syncContentFromEditor();
            this.pushHistory();
        }
    }

    /**
     * Set the background colour of the single cell the table context menu
     * targets. `'transparent'` is special-cased to clear the inline style
     * altogether, restoring the theme's own cell background (a `<th>` keeps its
     * muted fill) rather than punching a transparent hole. Any CSS colour is
     * accepted; {@link tableCellColors} is only the swatch list the menu offers.
     * No-op without a menu target; one history entry.
     */
    setCellColor(color: string): void {
        const targets = this.cellColorTargets();
        this.closeTableContextMenu();
        if (targets.length === 0) return;

        for (const cell of targets) {
            cell.style.backgroundColor = color === 'transparent' ? '' : color;
        }
        this.syncContentFromEditor();
        this.pushHistory();
    }

    /**
     * The cells a colour applies to: every cell in an active multi-cell
     * selection, or the single right-clicked cell when there is none.
     *
     * Colouring only {@link tableContextMenuTarget} meant that selecting a
     * range and picking a colour filled just the one cell the menu opened on,
     * silently discarding the rest of the selection.
     */
    private cellColorTargets(): HTMLTableCellElement[] {
        const selected = this.tableCellSelected();
        if (selected.length > 0) return [...selected];
        return this.tableContextMenuTarget ? [this.tableContextMenuTarget] : [];
    }

    private getParentListItem(): HTMLElement | null {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) return null;
        let node: Node | null = selection.getRangeAt(0).startContainer;
        while (node && node !== this.editorDiv?.nativeElement) {
            if (node.nodeType === Node.ELEMENT_NODE && (node as Element).tagName === 'LI') {
                return node as HTMLElement;
            }
            node = node.parentNode;
        }
        return null;
    }

    private getParentTaskListItem(): HTMLElement | null {
        const li = this.getParentListItem();
        if (li?.dataset['task'] !== undefined) return li;
        return null;
    }

    private enableTaskCheckboxes(container: HTMLElement): void {
        container.querySelectorAll<HTMLInputElement>('li[data-task] input[type="checkbox"]').forEach(cb => {
            cb.removeAttribute('disabled');
            const li = cb.closest<HTMLElement>('li[data-task]');
            if (li) {
                cb.checked = li.dataset['checked'] === 'true';
            }
        });
    }

    /**
     * Indent the caret's block: nest a list item, or step a plain block right.
     *
     * The toolbar's Increase/Decrease Indent buttons used to call the list-only
     * path, so pressing them anywhere outside a list did nothing at all — no
     * markup change and no visible movement. Blocks now shift by a margin the
     * sanitizer already allows, capped so a document cannot be indented off the
     * edge of the page.
     */
    private indentBlock(): void {
        if (this.getParentListItem()) {
            this.indentListItem();
            return;
        }
        this.stepBlockIndent(RichTextEditorComponent.BLOCK_INDENT_STEP);
    }

    /** Outdent the caret's block — the inverse of {@link indentBlock}. */
    private outdentBlock(): void {
        if (this.getParentListItem()) {
            this.outdentListItem();
            return;
        }
        this.stepBlockIndent(-RichTextEditorComponent.BLOCK_INDENT_STEP);
    }

    /** Shift the caret's block by `deltaRem`, clamped to 0…MAX_BLOCK_INDENT_REM. */
    private stepBlockIndent(deltaRem: number): void {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) return;
        const editor = this.editorDiv?.nativeElement;
        const block = editor ? lineOf(selection.getRangeAt(0).startContainer, editor)?.owner : null;
        if (!block) return;

        const current = Number.parseFloat(block.style.marginLeft) || 0;
        const next = Math.min(
            RichTextEditorComponent.MAX_BLOCK_INDENT_REM,
            Math.max(0, current + deltaRem),
        );
        if (next === current) return;

        // `margin-left`, not the logical `margin-inline-start`: the sanitizer's
        // allow-list carries the physical property, so the logical one would be
        // stripped on the next sync and the indent would vanish.
        if (next === 0) block.style.removeProperty('margin-left');
        else block.style.marginLeft = `${next}rem`;

        this.applyMutation({ focus: true, updateActiveFormats: true });
    }

    private indentListItem(): void {
        const li = this.getParentListItem();
        if (!li) return;

        if (this.getListDepth(li) >= 6) return;

        const prevLi = li.previousElementSibling;
        if (prevLi?.tagName !== 'LI') return;

        const parentList = li.parentElement;
        const listType = parentList?.tagName === 'OL' ? 'ol' : 'ul';
        const nestedList = this.listToAppendUnder(prevLi, listType, parentList?.dataset['taskList'] !== undefined);
        const caret = this.caretInLine(li);
        nestedList.appendChild(li);
        separateListKinds(nestedList);
        if (caret) this.restoreCaretInLine(caret.owner, caret.offset);

        this.applyMutation({ focus: true, updateActiveFormats: true });
    }

    /**
     * The caret's line inside `li`, as the element that owns the line and the
     * character offset within the line's own text; null when the caret is
     * elsewhere.
     *
     * Moving a list item re-parents the node the selection points at, which
     * silently drops the caret onto the editor container. Capturing the caret
     * before the move and reapplying it after keeps it where the user left it, so
     * a second `Tab` still finds a list item to indent instead of falling through
     * and inserting a literal tab. The line is kept as its owner rather than
     * looked up from the item again: an item holding a paragraph, a code block or
     * a table is no line, so the lookup climbed to an ancestor's line and the
     * caret landed in another item, or nowhere.
     */
    private caretInLine(li: HTMLElement): { owner: HTMLElement; offset: number } | null {
        const editor = this.editorDiv?.nativeElement;
        const selection = this.document.getSelection();
        if (!editor || !selection || selection.rangeCount === 0) return null;
        const range = selection.getRangeAt(0);
        if (!li.contains(range.startContainer)) return null;
        const position = caretPosition(buildLineIndex(editor), range);
        return position ? { owner: position.line.owner, offset: position.offset } : null;
    }

    /** Put the caret back at a character offset into the text of the line `owner` owns. */
    private restoreCaretInLine(owner: HTMLElement, offset: number): void {
        const editor = this.editorDiv?.nativeElement;
        const selection = this.document.getSelection();
        if (!editor || !selection) return;
        const line = lineOf(owner, editor);
        if (!line) return;
        const range = lineOwnNodes(line).length > 0
            ? placeCaretIn(line, offset)
            : this.emptyLineCaretRange(line.holder);
        selection.removeAllRanges();
        selection.addRange(range);
    }

    /** A caret range in a line with no text of its own, seeding an anchor to hold it. */
    private emptyLineCaretRange(holder: HTMLElement): Range {
        const target = this.emptyBlockCaretTarget(holder);
        const range = this.document.createRange();
        range.setStart(target, target.data.length);
        range.collapse(true);
        return range;
    }

    private getListDepth(li: HTMLElement): number {
        let depth = 0;
        let parent: Node | null = li;
        while (parent && parent !== this.editorDiv?.nativeElement) {
            if (parent.nodeType === Node.ELEMENT_NODE &&
                ((parent as Element).tagName === 'UL' || (parent as Element).tagName === 'OL')) {
                depth++;
            }
            parent = parent.parentNode;
        }
        return depth;
    }

    private outdentListItem(): void {
        const li = this.getParentListItem();
        if (!li) return;
        const caret = this.caretInLine(li);
        const line = this.moveItemOutOneLevel(li);
        if (!line) return;
        // The item's own line may now be a paragraph, when a block came along
        // with it (see carryTrailingContent).
        if (caret) this.restoreCaretInLine(caret.owner === li ? line : caret.owner, caret.offset);

        this.applyMutation({ focus: true, updateActiveFormats: true });
    }

    /**
     * Move a nested item up one level, to just after its parent item, taking the
     * items that followed it along as its own sub-list. Returns the element that
     * holds the item's own line afterwards, or null when the item is not nested
     * and nothing moves.
     */
    private moveItemOutOneLevel(li: HTMLElement): HTMLElement | null {
        const parentList = li.parentElement;
        if (!parentList || !isNestedList(parentList)) return null;

        const grandparentLi = parentList.parentElement;
        if (grandparentLi?.tagName !== 'LI') return null;

        const grandparentList = grandparentLi.parentElement;
        if (!grandparentList) return null;

        this.reparentFollowingSiblings(li, parentList);
        const trailing: ChildNode[] = [];
        for (let node = parentList.nextSibling; node; node = node.nextSibling) trailing.push(node);
        grandparentList.insertBefore(li, grandparentLi.nextSibling);
        if (parentList.children.length === 0) parentList.remove();
        const line = this.carryTrailingContent(li, trailing);
        // A task row stepping into a plain list, or a plain item into a task
        // list, keeps its own kind in a list of its own.
        separateListKinds(grandparentList);
        return line;
    }

    /**
     * Put what the parent item held after the moved item's list -- more text, a
     * block, another sub-list -- at the end of the moved item: it shows below
     * that item, and left in the parent it moved above it. Returns the element
     * holding the moved item's own line.
     */
    private carryTrailingContent(li: HTMLElement, trailing: readonly ChildNode[]): HTMLElement {
        if (trailing.every((node) => nodeShowsNothing(node))) return li;
        if (li.dataset['task'] !== undefined) {
            this.carryAfterTaskRow(li, trailing);
            return li;
        }
        li.append(...trailing);
        return this.giveLooseTextLines(li) ?? li;
    }

    /**
     * What a task row carries: the nested lists leading it stay under the row, as
     * a row's sub-lists do, and the rest, from the first content that shows
     * something, becomes an item after the row, which is one line. Sent there
     * whole, a leading list gave the new item no line of its own, an empty bullet
     * nobody typed. An element before that content that shows nothing stays
     * where it was.
     */
    private carryAfterTaskRow(row: HTMLElement, trailing: readonly ChildNode[]): void {
        const at = trailing.findIndex((node) => !isNestedList(node) && !nodeShowsNothing(node));
        const leading = at < 0 ? trailing : trailing.slice(0, at);
        row.append(...leading.filter((node) => isNestedList(node)));
        if (at < 0) return;
        const item = this.document.createElement('li');
        item.append(...trailing.slice(at));
        row.after(item);
        this.giveLooseTextLines(item);
    }

    /**
     * When `item` holds a block, give each run of its loose text a paragraph: text
     * beside a block belongs to no line. Checked on the item as it now is, not on
     * what was added: text carried in beside blocks the item already held stayed
     * loose. Returns the paragraph for the text before the first block, if the
     * item got one.
     */
    private giveLooseTextLines(item: HTMLElement): HTMLElement | null {
        if (Array.from(item.childNodes).every((node) => isPhrasing(node) || isNestedList(node))) return null;
        return this.wrapLooseRuns(item);
    }

    /**
     * Wrap each run of loose inline content in `el` in a paragraph of its own;
     * returns the paragraph for the content before the first block, if there is any.
     */
    private wrapLooseRuns(el: HTMLElement): HTMLElement | null {
        const runs: ChildNode[][] = [[]];
        for (const node of Array.from(el.childNodes)) {
            if (isPhrasing(node) && node.nodeName !== 'INPUT') runs.at(-1)?.push(node);
            else runs.push([]);
        }
        const paragraphs = runs.map((run) => this.paragraphAround(run));
        return paragraphs[0];
    }

    /** A paragraph put where `run` was, holding it; null when the run shows nothing. */
    private paragraphAround(run: readonly ChildNode[]): HTMLElement | null {
        if (run.every((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() === '')) return null;
        const paragraph = this.document.createElement('p');
        run[0].before(paragraph);
        paragraph.append(...run);
        return paragraph;
    }

    /**
     * Move the items after `li` into a nested list beneath it, so outdenting
     * `li` carries them along instead of stranding them.
     *
     * Outdenting the FIRST of several siblings used to leave the rest in the
     * old list. That list then sat under the promoted item's former parent, so
     * on screen the *second* item appeared to be the one that moved — the row
     * the user had not put the caret on. Every list editor treats the items
     * below as children of the item being promoted; this does the same.
     */
    private reparentFollowingSiblings(li: HTMLElement, parentList: HTMLElement): void {
        const following: HTMLElement[] = [];
        let sibling = li.nextElementSibling;
        while (sibling) {
            const next = sibling.nextElementSibling;
            if (sibling.tagName === 'LI') following.push(sibling as HTMLElement);
            sibling = next;
        }
        if (following.length === 0) return;

        const listType = parentList.tagName === 'OL' ? 'ol' : 'ul';
        const nested = this.listToAppendUnder(li, listType, parentList.dataset['taskList'] !== undefined);
        for (const item of following) nested.appendChild(item);
        // The carried items keep their own kind, in the live document too.
        separateListKinds(nested);
    }

    /**
     * The list a line moved under `item` goes into: the list that ends the item
     * when it has `tag`, or a new one appended after everything the item holds.
     *
     * The first matching sub-list was taken. Once a list had split by kind an
     * item could hold a plain and a task sub-list, and a row indented or carried
     * under it went into the earlier one, ahead of rows already after it.
     */
    private listToAppendUnder(item: Element, tag: 'ul' | 'ol', taskList: boolean): HTMLElement {
        let last: ChildNode | null = item.lastChild;
        while (last?.nodeType === Node.TEXT_NODE && (last.textContent ?? '').trim() === '') last = last.previousSibling;
        if (last?.nodeName === tag.toUpperCase()) return last as HTMLElement;
        const made = this.document.createElement(tag);
        if (taskList) made.dataset['taskList'] = '';
        // Past a list of another kind, a numbered list keeps counting from the
        // item's last one, as a list split by kind does; it restarted at 1.
        const previous = tag === 'ol' ? lastChildTagged(item, 'OL') : null;
        if (previous) {
            const start = this.listStartOf(previous) + previous.querySelectorAll(':scope > li').length;
            if (start !== 1) made.setAttribute('start', String(start));
        }
        item.appendChild(made);
        return made;
    }

    private insertToggleBlock(): void {
        const html = '<details open><summary>Toggle title</summary><p>Content here...</p></details>';
        this.insertHtmlFragment(html);
        this.pushHistory();

        const editor = this.editorDiv?.nativeElement;
        if (editor) {
            const summaries = Array.from(editor.querySelectorAll('summary'));
            const lastSummary = summaries.at(-1);
            if (lastSummary) {
                const selection = this.document.getSelection();
                if (selection) {
                    const range = this.document.createRange();
                    range.selectNodeContents(lastSummary);
                    selection.removeAllRanges();
                    selection.addRange(range);
                }
            }
        }
    }

    /**
     * Open the find panel and focus its query field, with the replace row
     * requested when `showReplace` is true — it is still hidden unless the editor
     * is editable ({@link showReplaceRow}). Bound to `Mod+F` (find) and `Mod+H`
     * (find and replace) — `Mod+H` is gated on the editor being editable,
     * `Mod+F` is not, so find works in a readonly editor.
     *
     * A non-empty, single-line selection seeds the query and is searched
     * immediately, ignoring {@link findDebounceMs} for that one run; a collapsed
     * selection leaves the previous query alone.
     */
    openFindReplace(showReplace: boolean): void {
        this.findShowReplace.set(showReplace);
        this.findReplaceVisible.set(true);
        const seed = this.selectedText().trim();
        if (seed && !seed.includes('\n')) {
            this.findQuery.set(seed);
            this.performFind({ preserveIndex: false });
        }
        requestAnimationFrame(() => {
            const el = (this.el.nativeElement as HTMLElement)
                .querySelector<HTMLInputElement>('[data-slot="rich-text-find-query"]');
            if (el) el.focus();
        });
    }

    /**
     * Close the find panel, selecting the match the user was on so the caret
     * lands where they were looking, then clearing the query, replacement text,
     * matches and highlights and returning focus to the editable area. Bound to
     * the panel's Escape key and its close button. The three search toggles are
     * deliberately NOT reset.
     */
    closeFindReplace(): void {
        const current = this.findMatches()[this.findCurrentIndex()]?.cloneRange();
        this.cancelPendingFind();
        this.cancelPendingCodeHighlight();
        this.teardownFindOverlay();
        this.findReplaceVisible.set(false);
        this.findQuery.set('');
        this.replaceText.set('');
        this.findMatches.set([]);
        this.findCurrentIndex.set(-1);
        this._findRegexError.set(false);
        this.editorDiv?.nativeElement?.focus();
        this.selectRange(current);
    }

    /**
     * Put the editor's selection on `range`, if there is one. Called after
     * focusing the editable, never before: focusing a contenteditable collapses
     * the selection to its start, which would discard the range.
     */
    private selectRange(range: Range | undefined): void {
        if (!range) return;
        const selection = this.document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
    }

    /**
     * Update the search query and schedule the search. Runs after
     * {@link findDebounceMs} of quiet so a burst of keystrokes searches once;
     * with `findDebounceMs` at 0 it searches synchronously. Resets the current
     * match to the first hit; an empty query just clears the highlights.
     */
    onFindQueryChange(query: string): void {
        this.findQuery.set(query);
        this.scheduleFind({ preserveIndex: false });
    }

    /**
     * Flip case sensitivity (default off) and re-run the search against the
     * current query, resetting to the first match. The setting persists across
     * {@link closeFindReplace} for the lifetime of the component.
     */
    toggleFindCaseSensitive(): void {
        this.findCaseSensitive.update(v => !v);
        this.performFind({ preserveIndex: false });
    }

    /**
     * Flip whole-word matching (default off) and re-run the search. Word
     * boundaries are Unicode-aware, so it works for any script — `שלום` is a
     * whole word inside `שלום עולם`. Persists like {@link toggleFindCaseSensitive}.
     */
    toggleFindWholeWord(): void {
        this.findWholeWord.update(v => !v);
        this.performFind({ preserveIndex: false });
    }

    /**
     * Flip regular-expression mode (default off) and re-run the search. In regex
     * mode the query is a pattern rather than literal text, and `$1`-style group
     * references in the replacement are expanded. An uncompilable pattern sets
     * {@link findRegexError} instead of throwing. Persists like
     * {@link toggleFindCaseSensitive}.
     */
    toggleFindUseRegex(): void {
        this.findUseRegex.update(v => !v);
        this.performFind({ preserveIndex: false });
    }

    /** Drop any queued debounced search. */
    private cancelPendingFind(): void {
        if (this.findDebounceTimer !== null) {
            clearTimeout(this.findDebounceTimer);
            this.findDebounceTimer = null;
        }
    }

    /**
     * Queue a search, coalescing bursts within {@link findDebounceMs}. A debounce
     * of 0 runs it inline, which is what the unit suite and `findDebounceMs="0"`
     * consumers rely on for a synchronous search.
     */
    private scheduleFind(options: { preserveIndex: boolean }): void {
        this.cancelPendingFind();
        const delay = this.findDebounceMs();
        if (delay <= 0) {
            this.performFind(options);
            return;
        }
        this.findDebounceTimer = setTimeout(() => {
            this.findDebounceTimer = null;
            this.performFind(options);
        }, delay);
    }

    /**
     * Run the search: flatten the document, match the compiled query against it,
     * turn every match into a DOM range, then repaint the overlay. Splitting the
     * work across `buildFindIndex` / `collectMatches` / `updateFindState` keeps
     * each piece independently testable and under the complexity budget.
     */
    private performFind(options: { preserveIndex: boolean }): void {
        const editor = this.editorDiv?.nativeElement;
        const query = this.findQuery();
        if (!editor || !query) {
            this._findRegexError.set(false);
            this.updateFindState([], options);
            return;
        }

        const regex = compileFindRegex(query, {
            caseSensitive: this.findCaseSensitive(),
            wholeWord: this.findWholeWord(),
            useRegex: this.findUseRegex(),
        });
        if (!regex) {
            this._findRegexError.set(true);
            this.updateFindState([], options);
            return;
        }

        this._findRegexError.set(false);
        this.updateFindState(this.collectMatches(buildFindIndex(editor), regex), options);
    }

    /**
     * Walk `regex` over the flattened text, resolving each match to a live DOM
     * range. Zero-length matches are skipped — and the cursor advanced by a whole
     * code point — so a pattern like `a*` terminates instead of spinning.
     */
    private collectMatches(index: FindIndex, regex: RegExp): Range[] {
        const matches: Range[] = [];
        regex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(index.text)) !== null) {
            if (match[0].length === 0) {
                const codePoint = index.text.codePointAt(regex.lastIndex);
                regex.lastIndex += codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
                continue;
            }
            const range = this.rangeForMatch(index, match.index, match.index + match[0].length);
            if (range) matches.push(range);
            if (matches.length >= FIND_MAX_MATCHES) break;
        }
        return matches;
    }

    /** Build the DOM range covering `[start, end)` of the flattened text, if both ends resolve. */
    private rangeForMatch(index: FindIndex, start: number, end: number): Range | null {
        const from = offsetToPosition(index.segments, start);
        const to = offsetToPosition(index.segments, end, true);
        if (!from || !to) return null;
        const range = this.document.createRange();
        range.setStart(from.node, from.offset);
        range.setEnd(to.node, to.offset);
        return range;
    }

    /** Publish the new match list, clamp or reset the current index, and repaint. */
    private updateFindState(matches: Range[], options: { preserveIndex: boolean }): void {
        this.findMatches.set(matches);
        if (matches.length === 0) {
            this.findCurrentIndex.set(-1);
        } else if (options.preserveIndex) {
            this.findCurrentIndex.set(Math.min(Math.max(this.findCurrentIndex(), 0), matches.length - 1));
        } else {
            this.findCurrentIndex.set(0);
        }
        this.paintMatches();
        if (matches.length > 0) this.scrollToCurrentMatch();
    }

    /** The overlay layer, created on first paint as a sibling of the editable. */
    private ensureFindOverlay(): HTMLElement | null {
        if (this.findOverlay?.isConnected) return this.findOverlay;
        const container = this.editorContainer?.nativeElement;
        if (!container) return null;
        const overlay = this.document.createElement('div');
        overlay.dataset['slot'] = 'rich-text-find-overlay';
        overlay.setAttribute('aria-hidden', 'true');
        overlay.className = 'absolute inset-0 pointer-events-none overflow-hidden z-40';
        container.appendChild(overlay);
        this.findOverlay = overlay;
        this.attachFindRepositionListeners();
        return overlay;
    }

    /**
     * Keep the overlay pinned to the text as the editable scrolls or resizes.
     * The rectangles are viewport-derived, so any layout shift invalidates them.
     */
    private attachFindRepositionListeners(): void {
        const editor = this.editorDiv?.nativeElement;
        if (!editor || this.findScrollHandler) return;
        const handler = (): void => this.requestFindRepaint();
        editor.addEventListener('scroll', handler, { passive: true });
        this.findScrollHandler = () => editor.removeEventListener('scroll', handler);
        if (typeof ResizeObserver !== 'undefined') {
            this.findResizeObserver = new ResizeObserver(handler);
            this.findResizeObserver.observe(editor);
        }
    }

    /**
     * Drop the overlay and everything that repainted it. Called when the panel
     * closes, not only on destroy: left attached, the scroll listener and the
     * ResizeObserver kept scheduling a repaint of an empty overlay on every
     * scroll and resize for the rest of the editor's life.
     */
    private teardownFindOverlay(): void {
        if (this.findRepaintHandle !== null) {
            cancelAnimationFrame(this.findRepaintHandle);
            this.findRepaintHandle = null;
        }
        this.findResizeObserver?.disconnect();
        this.findResizeObserver = null;
        this.findScrollHandler?.();
        this.findScrollHandler = null;
        this.findOverlay?.remove();
        this.findOverlay = null;
    }

    /** Coalesce repaint requests onto one animation frame. */
    private requestFindRepaint(): void {
        if (this.findRepaintHandle !== null) return;
        this.findRepaintHandle = requestAnimationFrame(() => {
            this.findRepaintHandle = null;
            this.paintMatches();
        });
    }

    /**
     * Draw one absolutely-positioned rectangle per client rect of every match.
     * The overlay is a sibling of the editable, never a child of the content, so
     * nothing here can reach `htmlContent`, the form value or the history — the
     * defect that injected `<mark>` elements used to cause.
     *
     * Geometry is requested only for rectangles that will actually be drawn:
     * `getClientRects()` forces layout, so asking for every match of a
     * thousands-of-matches query is precisely the cost
     * {@link FIND_MAX_PAINTED_RECTS} exists to avoid.
     */
    private paintMatches(): void {
        const matches = this.findMatches();
        if (matches.length === 0) {
            this.clearFindHighlights();
            return;
        }
        const overlay = this.ensureFindOverlay();
        const container = this.editorContainer?.nativeElement;
        if (!overlay || !container) return;

        const base = container.getBoundingClientRect();
        const currentIdx = this.findCurrentIndex();
        const painted: { rect: DOMRect; current: boolean }[] = [];
        for (const [i, range] of matches.entries()) {
            const isCurrent = i === currentIdx;
            if (!isCurrent && painted.length >= FIND_MAX_PAINTED_RECTS) continue;
            for (const rect of Array.from(range.getClientRects())) {
                painted.push({ rect, current: isCurrent });
            }
        }

        this.renderFindRects(overlay, painted, base, container);
    }

    /** Reconcile the overlay's rectangle elements against `painted`, reusing nodes. */
    private renderFindRects(
        overlay: HTMLElement,
        painted: readonly { rect: DOMRect; current: boolean }[],
        base: DOMRect,
        container: HTMLElement,
    ): void {
        const existing = Array.from(overlay.children) as HTMLElement[];
        for (let i = existing.length; i < painted.length; i++) {
            const el = this.document.createElement('div');
            el.dataset['findRect'] = '';
            el.className = 'absolute rounded-[2px]';
            overlay.appendChild(el);
        }
        const children = Array.from(overlay.children) as HTMLElement[];
        for (const [i, child] of children.entries()) {
            const entry = painted[i];
            if (!entry) {
                child.hidden = true;
                continue;
            }
            child.hidden = false;
            if (entry.current) {
                child.dataset['findCurrent'] = '';
            } else {
                delete child.dataset['findCurrent'];
            }
            child.style.backgroundColor = entry.current
                ? 'rgba(250, 204, 21, 0.7)'
                : 'rgba(250, 204, 21, 0.35)';
            child.style.left = `${entry.rect.left - base.left + container.scrollLeft}px`;
            child.style.top = `${entry.rect.top - base.top + container.scrollTop}px`;
            child.style.width = `${entry.rect.width}px`;
            child.style.height = `${entry.rect.height}px`;
        }
    }

    /** Remove every painted rectangle, leaving the (empty) overlay in place. */
    private clearFindHighlights(): void {
        if (this.findOverlay) this.findOverlay.replaceChildren();
    }

    /**
     * Bring the current match into the editable's visible area. Scrolls the
     * editable itself rather than calling `scrollIntoView`, so a match below the
     * fold never scrolls the whole page.
     */
    private scrollToCurrentMatch(): void {
        const editor = this.editorDiv?.nativeElement;
        const range = this.findMatches()[this.findCurrentIndex()];
        if (!editor || !range) return;
        const rect = range.getBoundingClientRect();
        const view = editor.getBoundingClientRect();
        if (rect.height === 0 && rect.width === 0) return;
        if (rect.top < view.top) {
            editor.scrollTop += rect.top - view.top;
        } else if (rect.bottom > view.bottom) {
            editor.scrollTop += rect.bottom - view.bottom;
        }
    }

    /**
     * Advance to the next match, wrapping around at the end, and scroll it into
     * view. No-op with no matches.
     */
    findNext(): void {
        const matches = this.findMatches();
        if (matches.length === 0) return;
        this.findCurrentIndex.set((this.findCurrentIndex() + 1) % matches.length);
        this.paintMatches();
        this.scrollToCurrentMatch();
    }

    /**
     * Step back to the previous match, wrapping around to the last one at the
     * start. Otherwise identical to {@link findNext}; reached from the panel's up
     * arrow and from `Shift+Enter` in the query field.
     */
    findPrevious(): void {
        const matches = this.findMatches();
        if (matches.length === 0) return;
        const idx = this.findCurrentIndex() - 1;
        this.findCurrentIndex.set(idx < 0 ? matches.length - 1 : idx);
        this.paintMatches();
        this.scrollToCurrentMatch();
    }

    /**
     * The text that replaces `matched`. In regex mode the pattern is re-applied
     * to the matched text so `$1`-style group references expand; otherwise the
     * replacement is inserted literally.
     */
    /**
     * The function that turns one matched string into its replacement, built
     * once per sweep: in regex mode the pattern is compiled a single time and
     * capture groups expand through `String.replace`, in literal mode the
     * replacement text is returned as is.
     */
    private replacerForQuery(): (matched: string) => string {
        const replacement = this.replaceText();
        if (!this.findUseRegex()) return () => replacement;
        const regex = compileFindRegex(this.findQuery(), {
            caseSensitive: this.findCaseSensitive(),
            wholeWord: this.findWholeWord(),
            useRegex: true,
        });
        if (!regex) return () => replacement;
        const single = new RegExp(regex.source, regex.flags.replace('g', ''));
        return (matched) => matched.replace(single, replacement);
    }

    /**
     * Swap one range's contents for `text`, keeping the formatting around it.
     * The replacement lands at the range's start, so a match spanning a markup
     * boundary reappears where it began; inline ancestors the deletion emptied
     * are then removed rather than left as invisible stubs.
     */
    private replaceRange(range: Range, text: string): void {
        // Only INLINE WRAPPERS the range touches are candidates for removal, and
        // only when the deletion itself emptied them. The previous version took
        // every element under the nearest ancestor plus every ancestor up to
        // the root and removed whatever had empty text -- which is every <img>,
        // <br>, <hr> and <input> beside the match (empty text, no descendants),
        // and, for an empty replacement, the <td>, <tr>, <table>, <li> or <h1>
        // the match sat in. "Replace cat with dog" deleted the picture next to
        // the word; "replace TBD with nothing" deleted the table cell.
        const candidates = this.inlineWrappersTouchedBy(range);

        range.deleteContents();
        if (text) range.insertNode(this.document.createTextNode(text));

        for (const el of candidates) {
            if (el.isConnected && el.textContent === '' && !el.querySelector(VOID_CONTENT_SELECTOR)) {
                el.remove();
            }
        }
    }

    /**
     * The inline wrapper elements a range starts in, ends in, or overlaps --
     * walked from each boundary up to the first block, never past it.
     */
    private inlineWrappersTouchedBy(range: Range): Set<Element> {
        const editor = this.editorDiv?.nativeElement;
        const candidates = new Set<Element>();
        // A task item's text lives in a <span> the editor itself created as the
        // caret target; emptying it must leave it in place, or the item loses
        // the one node a caret can sit in.
        const isStructural = (el: Element): boolean =>
            el.tagName === 'SPAN' && el.parentElement?.matches('li[data-task]') === true;
        const climb = (from: Node): void => {
            for (let node: Node | null = from; node && node !== editor; node = node.parentNode) {
                if (node.nodeType !== Node.ELEMENT_NODE) continue;
                const el = node as Element;
                if (!INLINE_WRAPPER_TAGS.has(el.tagName)) break;
                if (!isStructural(el)) candidates.add(el);
            }
        };
        climb(range.startContainer);
        climb(range.endContainer);

        const ancestor = range.commonAncestorContainer;
        if (ancestor.nodeType === Node.ELEMENT_NODE) {
            for (const el of Array.from((ancestor as Element).querySelectorAll(INLINE_WRAPPER_SELECTOR))) {
                if (range.intersectsNode(el) && !isStructural(el)) candidates.add(el);
            }
        }
        return candidates;
    }

    /**
     * Replace the currently highlighted match, then re-run the search so the
     * counter and highlights reflect the new content, keeping the index so the
     * next call moves forward through the remaining matches. Records exactly one
     * history entry, flushing any pending typing burst as its own entry first.
     * No-op with no current match, or when the editor is not editable.
     */
    replaceSingle(): void {
        if (this.readonly() || this.isDisabled()) return;
        const range = this.findMatches()[this.findCurrentIndex()];
        if (!range) return;

        this.flushPendingHistoryPush();
        this.replaceRange(range, this.replacerForQuery()(range.toString()));
        this.syncContentFromEditor();
        this.pushHistory();
        this.performFind({ preserveIndex: true });
    }

    /**
     * Replace every match of the current query in one pass, walking the matches
     * back to front so earlier replacements cannot invalidate later positions.
     * The whole sweep is a single history entry — one undo restores the document
     * — and any pending typing burst is flushed as its own entry first. No-op
     * when the editor is not editable.
     */
    replaceAll(): void {
        if (this.readonly() || this.isDisabled()) return;
        const matches = this.findMatches();
        if (matches.length === 0) return;

        this.flushPendingHistoryPush();
        const replacer = this.replacerForQuery();
        for (const range of [...matches].reverse()) {
            this.replaceRange(range, replacer(range.toString()));
        }
        this.syncContentFromEditor();
        this.pushHistory();
        this.performFind({ preserveIndex: true });
    }

    /**
     * Keydown handler bound on the find panel container. `Mod+Alt+Enter` replaces
     * all; `Enter` in the replace input replaces the current match; `Enter`
     * elsewhere is {@link findNext} and `Shift+Enter` {@link findPrevious}. The
     * default is prevented so Enter in either text field never submits a
     * surrounding form. Escape is closed separately by the template's
     * `keydown.escape` binding.
     */
    onFindReplaceKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter') return;
        event.preventDefault();

        if (event.altKey && (event.ctrlKey || event.metaKey)) {
            this.replaceAll();
            return;
        }
        const target = event.target as HTMLElement | null;
        if (target?.dataset?.['slot'] === 'rich-text-find-replace') {
            this.replaceSingle();
            return;
        }
        if (event.shiftKey) {
            this.findPrevious();
        } else {
            this.findNext();
        }
    }

    private insertTextNode(text: string): void {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0 || !this.editorDiv?.nativeElement) {
            this.editorDiv?.nativeElement?.appendChild(this.document.createTextNode(text));
            this.syncContentFromEditor();
            return;
        }
        const range = selection.getRangeAt(0);
        range.deleteContents();
        const textNode = this.document.createTextNode(text);
        range.insertNode(textNode);

        const newRange = this.document.createRange();
        newRange.setStartAfter(textNode);
        newRange.collapse(true);
        selection.removeAllRanges();
        selection.addRange(newRange);
        this.syncContentFromEditor();
    }

    private insertHtmlFragment(html: string): void {
        this.insertSanitizedHtml(this.sanitizer.sanitize(html));
    }

    /**
     * Insert already-sanitized markup at the live caret. Split out so a caller
     * that had to sanitize anyway — {@link insertHtml}, which sanitizes to
     * decide whether anything survives — can insert the result it already has
     * instead of paying for a second identical pass.
     */
    private insertSanitizedHtml(sanitized: string): void {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0 || !this.editorDiv?.nativeElement) {
            this.editorDiv?.nativeElement?.insertAdjacentHTML('beforeend', sanitized);
            this.labelBlockedImages();
            this.syncContentFromEditor();
            return;
        }
        const range = selection.getRangeAt(0);
        range.deleteContents();

        const template = this.document.createElement('template');
        template.innerHTML = sanitized;
        const fragment = template.content.cloneNode(true) as DocumentFragment;
        const lastInserted = fragment.lastChild;
        this.escapeEnclosingBlock(range, fragment);
        range.insertNode(fragment);

        const newRange = this.document.createRange();
        if (lastInserted) {
            newRange.setStartAfter(lastInserted);
        } else {
            newRange.setStart(range.endContainer, range.endOffset);
        }
        newRange.collapse(true);
        selection.removeAllRanges();
        selection.addRange(newRange);
        this.labelBlockedImages();
        this.syncContentFromEditor();
    }

    /**
     * Move `range` out of the block the caret sits in when `fragment` carries
     * blocks of its own.
     *
     * `insertNode` drops the fragment wherever the caret is, so pasting
     * "&lt;p&gt;one&lt;/p&gt;&lt;p&gt;two&lt;/p&gt;" at the end of a paragraph
     * nested both inside it. That is invalid markup, and the sanitized model
     * built from it did not match the live DOM -- what the user saw and what got
     * saved had different structure. Splitting at the caret gives the incoming
     * blocks the top level they need; an inline-only fragment is left alone, so
     * pasting a word mid-sentence still lands mid-sentence.
     */
    /**
     * The block that must be split to give an incoming block the top level, or
     * null when nothing needs splitting.
     *
     * A cell or list item already HOLDS blocks, so a paste inside one belongs
     * where it is. Walking past a cell found the whole `<table>` and split that
     * instead: one table became two with a ragged row left behind, and a `<p>`
     * could land as a direct child of `<ul>`.
     */
    private blockToSplit(start: Node, editor: HTMLElement): HTMLElement | null {
        let node: Node | null = start;
        while (node && node !== editor) {
            if (node.nodeType === Node.ELEMENT_NODE) {
                const tag = (node as Element).tagName;
                if (BLOCK_CONTAINER_TAGS.has(tag)) return null;
                if (BLOCK_TAGS.has(tag)) return node as HTMLElement;
            }
            node = node.parentNode;
        }
        return null;
    }

    private escapeEnclosingBlock(range: Range, fragment: DocumentFragment): void {
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return;

        const carriesBlocks = Array.from(fragment.childNodes).some(
            (node) => node.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((node as Element).tagName),
        );
        if (!carriesBlocks) return;

        const block = this.blockToSplit(range.startContainer, editor);
        if (!block?.parentNode) return;

        const tail = range.cloneRange();
        tail.setEndAfter(block);
        const remainder = tail.extractContents();
        block.parentNode.insertBefore(remainder, block.nextSibling);

        // An empty shell is left behind when the caret sat at the very start or
        // end of the block; dropping it avoids a blank paragraph either side.
        // Where to put the caret is decided BEFORE the shells are removed. Reading
        // the node's position afterwards gave -1 when the block itself had just
        // been removed, so setStart landed at the START of the parent -- the
        // caret jumping to the top instead of following the pasted content.
        const parent = block.parentNode;
        const insertAt = Array.from(parent.childNodes).indexOf(block) + 1;

        let removedBefore = 0;
        for (const shell of [block, block.nextElementSibling]) {
            if (shell instanceof HTMLElement && !shell.textContent?.trim() && !shell.querySelector('img, br, input')) {
                if (shell === block) removedBefore++;
                shell.remove();
            }
        }
        range.setStart(parent, Math.max(0, insertAt - removedBefore));
        range.collapse(true);
    }

    private getEditorElement(): HTMLDivElement | null {
        if (this.editorDiv?.nativeElement) {
            return this.editorDiv.nativeElement;
        }
        return (this.el.nativeElement as HTMLElement).querySelector<HTMLDivElement>('[data-slot="rich-text-editor"]');
    }

    private syncContentFromEditor(): void {
        const html = this.readContentFromEditor();
        if (html === null) return;

        const outputValue = this.mode() === 'markdown'
            ? this.markdownService.toMarkdown(html)
            : html;
        this.onChange(outputValue);
    }

    /**
     * Re-reads the editable DOM into {@link htmlContent} and returns the
     * sanitized html, WITHOUT notifying the form. Used where the model has to
     * be current for a history snapshot but the value is about to change again
     * \u2014 a Markdown input rule captures its pre-transform markers this way, and
     * telling the form about that intermediate state would emit twice for one
     * edit. Returns `null` when the editor element is not available.
     */
    private readContentFromEditor(): string | null {
        const editorElement = this.getEditorElement();
        if (!editorElement) return null;

        const html = this.sanitizer.sanitize(this.undecoratedMarkup(editorElement)).replaceAll('\u200B', '');
        this.htmlContent.set(html);
        return html;
    }

    /**
     * The editable's markup with the highlighter's spans unwrapped.
     *
     * Syntax colour is DECORATION: the author typed the code, not the spans
     * around it, so they must not reach the value, the history or the markdown.
     * Left in, every keystroke inside a fence emitted a different HTML string
     * for the same code, and each undo step carried a repaint of its own.
     *
     * Read from a copy, so the live DOM \u2014 and with it the caret and the colour
     * the author is looking at \u2014 is never touched. The copy is skipped entirely
     * when the document carries no token span, which is every document with no
     * code in it.
     */
    private undecoratedMarkup(editorElement: HTMLElement): string {
        if (!editorElement.querySelector('pre > code span.token')) return editorElement.innerHTML;
        const copy = editorElement.cloneNode(true) as HTMLElement;
        stripCodeHighlighting(copy);
        return copy.innerHTML;
    }

    private getMentionElementsInSelection(): HTMLElement[] {
        const editor = this.getEditorElement();
        const selection = this.document.getSelection();
        if (!editor || !selection || selection.rangeCount === 0) return [];

        const range = selection.getRangeAt(0);
        if (!editor.contains(range.startContainer)) return [];

        const mentionElements = editor.querySelectorAll<HTMLElement>('[data-mention], [data-tag]');
        const result: HTMLElement[] = [];

        mentionElements.forEach(el => {
            if (selection.containsNode(el, true)) {
                result.push(el);
            }
        });

        return result;
    }

    /**
     * Run a toggling `execCommand` and leave every chip in the selection in the
     * state the command gave the surrounding text: after a toggle a chip has the
     * same effective state as the text around it.
     *
     * That state is read BEFORE the exec, from the command, not from the chip's
     * own inline style: a chip can be bold only through a `<b>` ancestor (no
     * inline style), or carry an inline bold inside a partly-bold selection, and
     * Chromium also strips a chip's matching inline style when the command turns
     * the format off, so anything read afterwards reports "off". When the
     * selection holds nothing but chips (non-editable, so the command has no
     * text to act on and reports "off") or there is no `queryCommandState`, the
     * chip's own style is the only state there is.
     */
    private toggleChipsWithCommand(
        commandId: string,
        chips: HTMLElement[],
        chipHasFormat: (chip: HTMLElement) => boolean,
        setChipFormat: (chip: HTMLElement, on: boolean) => void,
    ): void {
        const textHadFormat = this.selectionHoldsTextOutsideChips() ? this.queryEditorCommandState(commandId) : undefined;
        const turnOn = chips.map((chip) => !(textHadFormat ?? chipHasFormat(chip)));
        this.execEditorCommand(commandId);
        chips.forEach((chip, i) => setChipFormat(chip, turnOn[i]));
    }

    /**
     * Decided on the range, not on `Selection.toString()`: that string follows
     * rendered text (`text-transform`, a partly selected chip), so comparing it
     * with a chip's `textContent` misreads a chips-only selection as having text.
     */
    private selectionHoldsTextOutsideChips(): boolean {
        const editor = this.getEditorElement();
        const selection = this.document.getSelection();
        if (!editor || !selection || selection.rangeCount === 0) return false;
        const range = selection.getRangeAt(0);
        const walker = this.document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            if (!range.intersectsNode(node) || node.parentElement?.closest('[data-mention], [data-tag]')) continue;
            const from = node === range.startContainer ? range.startOffset : 0;
            const to = node === range.endContainer ? range.endOffset : node.data.length;
            if (node.data.slice(from, to).trim() !== '') return true;
        }
        return false;
    }

    private toggleChipStyle(chips: HTMLElement[], commandId: string, prop: 'fontWeight' | 'fontStyle', onValue: string): void {
        this.toggleChipsWithCommand(
            commandId,
            chips,
            (chip) => chip.style[prop] === onValue,
            (chip, on) => { chip.style[prop] = on ? onValue : 'normal'; },
        );
    }

    private toggleChipDecoration(chips: HTMLElement[], commandId: string, decoration: string): void {
        this.toggleChipsWithCommand(
            commandId,
            chips,
            (chip) => chip.style.textDecoration.includes(decoration),
            (chip, on) => { chip.style.textDecoration = this.withTextDecoration(chip.style.textDecoration, decoration, on); },
        );
    }

    private withTextDecoration(current: string, decoration: string, on: boolean): string {
        const present = current.includes(decoration);
        if (on === present) return current;
        return on ? `${current} ${decoration}`.trim() : current.replace(decoration, '').trim();
    }

    private setMentionStyle(elements: HTMLElement[], prop: 'color' | 'backgroundColor' | 'fontSize' | 'fontFamily', value: string): void {
        for (const el of elements) {
            el.style[prop] = value;
        }
    }

    /**
     * Clear formatting acts on the selection, or, with a collapsed caret, on
     * the formatted run around it. `removeFormat` with nothing selected is a
     * no-op, so from inside bold text the button did nothing however often it
     * was clicked and the text typed next stayed bold. The caret goes back to
     * the same character afterwards.
     */
    private clearFormatting(mentionTargets: HTMLElement[]): void {
        const selection = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (!selection || selection.rangeCount === 0 || !editor) return;
        const range = selection.getRangeAt(0);
        if (!range.collapsed) {
            this.execEditorCommand('removeFormat');
            this.clearMentionStyles(mentionTargets);
            return;
        }
        const caret = this.caretTextPosition(range, editor);
        const run = this.formattedRunAround(range.startContainer, editor);
        if (!caret || !run) return;
        // Unwrapped by hand rather than through removeFormat over a widened
        // range: Chrome's command is unreliable at element boundaries -- it
        // stripped only the outer wrapper, or nothing, depending on how the
        // range was expressed.
        this.unwrapInlineFormatting(run);
        this.clearMentionStyles(mentionTargets);
        this.placeCaretAtTextPosition(selection, caret);
    }

    /** Lifts the text out of every formatting wrapper in the run; links and mention chips stay, minus their styles. */
    private unwrapInlineFormatting(run: HTMLElement): void {
        const wrappers = [run, ...Array.from(run.querySelectorAll<HTMLElement>(`${INLINE_WRAPPER_SELECTOR}, font`))];
        wrappers.reverse();
        for (const wrapper of wrappers) {
            if (wrapper.tagName === 'A' || wrapper.dataset['mention'] !== undefined) {
                wrapper.removeAttribute('style');
                continue;
            }
            const parent = wrapper.parentNode;
            if (!parent) continue;
            while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper);
            wrapper.remove();
        }
    }

    /** The outermost inline wrapper between `node` and its line block, or null in plain text. */
    private formattedRunAround(node: Node, editor: HTMLElement): HTMLElement | null {
        let run: HTMLElement | null = null;
        let current = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
        // A task row's span holds the row's text: it is the line, not formatting,
        // and clearing it as a wrapper left the text bare beside the checkbox.
        const holder = lineOf(node, editor)?.holder ?? null;
        while (current && current !== editor && current !== holder && !LINE_OWNING_TAGS.has(current.tagName)) {
            if (INLINE_WRAPPER_TAGS.has(current.tagName) || current.tagName === 'FONT') run = current;
            current = current.parentElement;
        }
        return run;
    }

    /** The caret as a character offset inside its line block, which survives the block's inline nodes being rebuilt. */
    private caretTextPosition(range: Range, editor: HTMLElement): { block: HTMLElement; offset: number } | null {
        let block = range.startContainer.nodeType === Node.ELEMENT_NODE
            ? (range.startContainer as HTMLElement)
            : range.startContainer.parentElement;
        while (block && block !== editor && !LINE_OWNING_TAGS.has(block.tagName)) block = block.parentElement;
        if (!block || block === editor) return null;
        const before = this.document.createRange();
        before.setStart(block, 0);
        before.setEnd(range.startContainer, range.startOffset);
        return { block, offset: before.toString().length };
    }

    private placeCaretAtTextPosition(selection: Selection, caret: { block: HTMLElement; offset: number }): void {
        const walker = this.document.createTreeWalker(caret.block, NodeFilter.SHOW_TEXT);
        let remaining = caret.offset;
        let text = walker.nextNode() as Text | null;
        while (text && remaining > text.data.length) {
            remaining -= text.data.length;
            text = walker.nextNode() as Text | null;
        }
        if (text) {
            this.setSelectionRange(selection, text, remaining);
        } else {
            this.setSelectionRange(selection, caret.block, caret.block.childNodes.length);
        }
    }

    private clearMentionStyles(elements: HTMLElement[]): void {
        for (const el of elements) {
            el.style.fontWeight = '';
            el.style.fontStyle = '';
            el.style.textDecoration = '';
            el.style.color = '';
            el.style.backgroundColor = '';
            el.style.fontSize = '';
            el.style.fontFamily = '';
        }
    }

    private applyMutation(options?: { focus?: boolean; updateActiveFormats?: boolean; pushHistory?: boolean }): void {
        this.flushPendingHistoryPush();
        this.syncContentFromEditor();
        if (options?.updateActiveFormats) {
            this.updateActiveFormats();
        }
        if (options?.focus) {
            this.focusEditor();
        }
        if (options?.pushHistory !== false) {
            this.pushHistory();
        }
    }

    private execEditorCommand(commandId: string, value?: string): boolean {
        const doc = this.document as unknown as {
            execCommand?: (id: string, showUI?: boolean, commandValue?: string) => boolean;
        };
        return doc.execCommand?.(commandId, false, value) ?? false;
    }

    /** `undefined` when the environment has no `queryCommandState`. */
    private queryEditorCommandState(commandId: string): boolean | undefined {
        const doc = this.document as unknown as { queryCommandState?: (id: string) => boolean };
        return doc.queryCommandState?.(commandId);
    }


    private focusEditor(): void {
        this.editorDiv?.nativeElement?.focus();
    }

    /**
     * Re-capture the (still selected) range after a picker-driven mutation, so
     * a second choice from the same open picker applies to the same text.
     *
     * The font handlers used to end with {@link focusEditor}, which collapses
     * the selection: the first choice worked, then every later one in the same
     * open picker silently did nothing because there was no longer anything
     * selected to style. Colour picking already behaved correctly, which is why
     * only the font controls showed the bug.
     */
    private reSaveLiveSelection(spans?: readonly HTMLElement[]): void {
        const editor = this.editorDiv?.nativeElement;
        const selection = this.document.getSelection();
        if (!editor || !selection) return;

        // `execCommand` replaces the styled run with NEW nodes, so the range
        // that was live a moment ago points at detached ones. Re-select across
        // the spans the command just produced, keeping the same visible text
        // selected so a second pick from the still-open picker restyles it
        // instead of silently doing nothing.
        const lastSpan = spans?.at(-1);
        if (spans && lastSpan) {
            const range = this.document.createRange();
            range.setStartBefore(spans[0]);
            range.setEndAfter(lastSpan);
            selection.removeAllRanges();
            selection.addRange(range);
            this.savedRange = range.cloneRange();
            return;
        }

        if (selection.rangeCount === 0) return;
        const range = selection.getRangeAt(0);
        if (!editor.contains(range.startContainer)) return;
        this.savedRange = range.cloneRange();
    }

    /** Registry of addon-contributed toolbar buttons (addon host surface). */
    readonly toolbarSlots = new AddonSlotRegistry<RichTextToolbarSlot>();

    /** This editor instance's slash-command registry (addon host surface). */
    get commands(): RichTextCommandRegistry {
        return this.commandRegistry;
    }

    /** The app-wide slash-command registry shared by every editor (addon host surface). */
    get globalCommands(): RichTextCommandRegistry {
        return this.rootCommandRegistry;
    }

    /** The contenteditable content root (addon host surface). */
    get contentRoot(): HTMLElement {
        return this.editorDiv?.nativeElement as HTMLElement;
    }

    /** The editor's positioned (relative) container element (addon host surface). */
    get overlayAnchor(): HTMLElement {
        return this.editorContainer?.nativeElement ?? this.contentRoot;
    }

    /**
     * Bind an action to a known shortcut definition (addon host surface). The
     * base ships no handler for these; the shortcut stays inert until an addon
     * registers the action here.
     */
    registerShortcutAction(actionId: string, run: () => void, when?: () => boolean): () => void {
        const entry = { run, when };
        this.shortcutActions.set(actionId, entry);
        return () => {
            if (this.shortcutActions.get(actionId) === entry) {
                this.shortcutActions.delete(actionId);
            }
        };
    }

    private canRunShortcutAction(actionId: string): boolean {
        const entry = this.shortcutActions.get(actionId);
        return !!entry && (!entry.when || entry.when());
    }

    private runShortcutAction(actionId: string): void {
        this.shortcutActions.get(actionId)?.run();
    }

    /** Snapshot the current selection / caret target for an addon. */
    selection(): RichTextSelectionSnapshot {
        const editor = this.editorDiv?.nativeElement;
        const sel = this.document.getSelection();
        const empty: RichTextSelectionSnapshot = {
            kind: 'none', text: '', range: null, imageElement: null, closestWithAttrs: () => null,
        };
        if (!editor || !sel || sel.rangeCount === 0) return empty;
        const range = sel.getRangeAt(0);
        if (!editor.contains(range.startContainer)) return empty;
        const focusedImage = this.selectedImage();
        if (focusedImage) {
            return {
                kind: 'image', text: '', range: range.cloneRange(), imageElement: focusedImage,
                closestWithAttrs: (attrs) => this.closestElementWithAttrs(focusedImage, attrs, editor),
            };
        }
        const text = range.toString();
        return {
            kind: text.length > 0 ? 'text' : 'none',
            text, range: range.cloneRange(), imageElement: null,
            closestWithAttrs: (attrs) => this.closestElementWithAttrs(range.startContainer, attrs, editor),
        };
    }

    private closestElementWithAttrs(node: Node | null, attrs: readonly string[], boundary: HTMLElement): HTMLElement | null {
        let el = node instanceof HTMLElement ? node : node?.parentElement ?? null;
        while (el && boundary.contains(el)) {
            if (attrs.some((a) => el?.hasAttribute(a))) return el;
            el = el.parentElement;
        }
        return null;
    }

    /** Persist the current in-editor selection (addon host surface). */
    saveSelection(): void {
        const sel = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (sel && editor && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).startContainer)) {
            this.savedRange = sel.getRangeAt(0).cloneRange();
        }
    }

    /** Run an addon mutation inside the editor transaction (history + emit). */
    mutateContent(mutate: (root: HTMLElement) => void): void {
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return;
        mutate(editor);
        this.applyMutation({ pushHistory: true });
    }

    /** Wrap the saved text selection in the built element (addon host surface). */
    wrapSelection(build: () => HTMLElement): HTMLElement[] {
        this.restoreSelection();
        const sel = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (!sel || sel.rangeCount === 0 || !editor) return [];
        const range = sel.getRangeAt(0);
        const wrapper = build();
        try {
            range.surroundContents(wrapper);
        } catch {
            wrapper.appendChild(range.extractContents());
            range.insertNode(wrapper);
        }
        this.applyMutation({ pushHistory: true });
        return [wrapper];
    }

    /** Handle a click on an addon-contributed toolbar slot. */
    onAddonSlotClick(payload: { slot: RichTextToolbarSlot; event: Event }): void {
        payload.slot.onClick?.(payload.event);
    }

    /**
     * Restore the in-editor selection, trying three sources in order:
     *
     * 1. The live selection, if it is already inside the editor.
     * 2. An explicitly saved range, if it still lives in the editor.
     * 3. Otherwise the end of the editor content — covering an editor that was
     *    never focused, or a caret sitting in the toolbar or overlay UI (an
     *    addon picker's search field, say), so insertions always land in the
     *    text rather than nowhere.
     *
     * The live selection wins because `savedRange` is captured on blur, so it
     * holds a *collapsed* caret from the last time focus left. A keyboard
     * shortcut (`Mod+B`) runs while the editor still has focus and a real
     * selection: preferring the stale range there replaced the user's
     * selection with an empty one, `execCommand` became a no-op, and the
     * caret jumped to wherever they had last clicked away from — while the
     * toolbar toggle, computed separately, still flipped to "on". Toolbar
     * clicks are unaffected: the button blurs the editor first, so the live
     * selection is no longer inside it and step 2 applies as before.
     */
    restoreSelection(options?: { preferLive?: boolean }): void {
        const editor = this.editorDiv?.nativeElement;
        if (!editor) return;
        const selection = this.document.getSelection();
        if (!selection) return;
        if (
            options?.preferLive !== false &&
            selection.rangeCount > 0 &&
            editor.contains(selection.getRangeAt(0).startContainer)
        ) {
            return;
        }
        if (this.savedRange && editor.contains(this.savedRange.startContainer)) {
            this.focusEditor();
            selection.removeAllRanges();
            selection.addRange(this.savedRange);
            return;
        }
        this.focusEditor();
        const range = this.document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
    }

    private updateActiveFormats(): void {
        const formats = new Set<string>();

        if (this.queryEditorCommandState('bold') && !this.boldOnlyFromHeading()) formats.add('bold');
        if (this.queryEditorCommandState('italic')) formats.add('italic');
        if (this.queryEditorCommandState('underline')) formats.add('underline');
        if (this.queryEditorCommandState('strikeThrough')) formats.add('strikethrough');
        if (this.queryEditorCommandState('insertUnorderedList')) formats.add('bulletList');
        if (this.queryEditorCommandState('insertOrderedList')) formats.add('orderedList');

        this.detectBlockFormats(formats);
        // A task list is a <ul> to the browser; only its own button reads pressed.
        if (formats.has('taskList')) formats.delete('bulletList');
        this.activeFormats.set(formats);
        this.textStyleAvailable.set(this.caretTakesTextStyle());
        this.detectCurrentFontSize();
        this.detectCurrentFontFamily();
        this.detectCurrentColors();
    }

    /**
     * Whether the browser reports bold only because the caret sits in a
     * heading. `queryCommandState('bold')` reads the computed weight, so every
     * heading lit the Bold button although no bold formatting was applied and
     * the button could not "turn it off".
     */
    private boldOnlyFromHeading(): boolean {
        const editor = this.editorDiv?.nativeElement;
        const selection = this.document.getSelection();
        if (!editor || !selection || selection.rangeCount === 0) return false;
        let current: Node | null = selection.getRangeAt(0).startContainer;
        while (current && current !== editor) {
            if (current.nodeType === Node.ELEMENT_NODE) {
                const el = current as HTMLElement;
                if (el.tagName === 'B' || el.tagName === 'STRONG' || /^(bold|[6-9]\d\d)$/.test(el.style.fontWeight)) return false;
                if (/^H[1-6]$/.test(el.tagName)) return true;
            }
            current = current.parentNode;
        }
        return false;
    }

    /**
     * The tags that decide the caret's block type, and what each contributes.
     * A `CODE` only counts as inline code when no `PRE` was seen on the way up,
     * which is why the walk records what it has passed rather than matching the
     * first interesting ancestor and stopping.
     */
    private static readonly BLOCK_FORMAT_TAGS: Record<string, string> = {
        H1: 'heading1',
        H2: 'heading2',
        H3: 'heading3',
        BLOCKQUOTE: 'blockquote',
        PRE: 'codeBlock',
    };

    /**
     * Blocks whose presence means the caret is not in a plain paragraph, even
     * when a `P` or `DIV` wraps it — a paragraph inside a list item or a table
     * cell belongs to that structure, and the `paragraph` button must not claim
     * it.
     */
    private static readonly NON_PARAGRAPH_TAGS = new Set([
        'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'LI', 'TD', 'TH', 'SUMMARY',
    ]);

    /**
     * Adds every block-level format at the caret in ONE walk from the selection
     * to the editor root — block type, inline code, task list, alignment and
     * list nesting. It replaces the old task-list-only walk, so the detection is
     * strictly cheaper than before despite reporting far more.
     */
    private detectBlockFormats(formats: Set<string>): void {
        const editor = this.getEditorElement();
        const selection = this.document.getSelection();
        if (!editor || !selection || selection.rangeCount === 0) return;

        const start = selection.getRangeAt(0).startContainer;
        if (!editor.contains(start)) return;

        const seen = this.walkBlockAncestors(start, editor, formats);

        if (seen.code && !seen.pre) formats.add('code');
        if (!seen.nonParagraph) formats.add('paragraph');
        this.addAlignmentFormat(seen.block, formats);
    }

    /**
     * Walks the caret's ancestors up to the editor root, adding each element's
     * own formats and reporting what the chain contained — the nearest block
     * (for alignment) and whether a `CODE`, a `PRE` or any non-paragraph
     * structure was passed, all of which take the whole chain to decide.
     */
    private walkBlockAncestors(
        start: Node,
        editor: HTMLElement,
        formats: Set<string>
    ): { block: HTMLElement | null; code: boolean; pre: boolean; nonParagraph: boolean } {
        let node: Node | null = start.nodeType === Node.TEXT_NODE ? start.parentNode : start;
        const seen = { block: null as HTMLElement | null, code: false, pre: false, nonParagraph: false };

        while (node && node !== editor) {
            if (node.nodeType === Node.ELEMENT_NODE) {
                const element = node as HTMLElement;
                seen.block ??= this.blockForAlignment(element);
                seen.code ||= element.tagName === 'CODE';
                seen.pre ||= element.tagName === 'PRE';
                seen.nonParagraph ||= RichTextEditorComponent.NON_PARAGRAPH_TAGS.has(element.tagName);
                this.addTagFormats(element, formats);
            }
            node = node.parentNode;
        }
        return seen;
    }

    /** The formats one ancestor element contributes on the way to the root. */
    private addTagFormats(element: HTMLElement, formats: Set<string>): void {
        const tagFormat = RichTextEditorComponent.BLOCK_FORMAT_TAGS[element.tagName];
        if (tagFormat) formats.add(tagFormat);

        if (element.tagName === 'UL' && element.dataset['taskList'] !== undefined) {
            formats.add('taskList');
        }
        if (element.tagName === 'LI' && this.getListDepth(element) >= 2) {
            formats.add('indent');
        }
    }

    /** The nearest ancestor whose alignment applies to the caret, if any. */
    private blockForAlignment(element: HTMLElement): HTMLElement | null {
        const isBlock = RichTextEditorComponent.NON_PARAGRAPH_TAGS.has(element.tagName)
            || element.tagName === 'P'
            || element.tagName === 'DIV';
        return isBlock ? element : null;
    }

    /** Adds the caret block's alignment, mapped through the locale direction. */
    private addAlignmentFormat(block: HTMLElement | null, formats: Set<string>): void {
        if (!block) return;
        const textAlign = block.style.textAlign
            || block.getAttribute('align')
            || '';
        const format = this.alignmentFormat(textAlign, this.isRtl());
        if (format) formats.add(format);
    }

    /**
     * The toolbar item a physical or logical `text-align` value presses.
     *
     * `left`/`right` name physical sides of the page, so under an RTL locale
     * they press the opposite item — the one whose glyph and command the
     * toolbar has already mirrored, which is what makes a right-aligned Hebrew
     * paragraph light up the button that visually points right.
     * `start`/`end` are already direction-relative and so map straight through.
     * `justify` and an absent value press nothing.
     */
    private alignmentFormat(textAlign: string, rtl: boolean): string | null {
        switch (textAlign) {
            case 'center': return 'alignCenter';
            case 'left': return rtl ? 'alignRight' : 'alignLeft';
            case 'right': return rtl ? 'alignLeft' : 'alignRight';
            case 'start': return 'alignLeft';
            case 'end': return 'alignRight';
            default: return null;
        }
    }

    /**
     * The element the current selection sits in, or `null` when the selection is
     * outside this editor. Clicking inside an overlay the editor owns — the
     * colour picker's own labels, say — collapses the document selection into
     * that overlay; without the containment check the format detectors would
     * read the overlay's computed style and report the popover's colours as the
     * editor's. Returning `null` makes them keep the last in-editor state.
     */
    private selectedElement(): HTMLElement | null {
        const sel = this.document.getSelection();
        if (!sel || sel.rangeCount === 0) {
            return null;
        }
        let node: Node = sel.getRangeAt(0).commonAncestorContainer;
        if (node.nodeType === Node.TEXT_NODE) {
            node = node.parentElement ?? node;
        }
        if (!this.editorDiv?.nativeElement?.contains(node)) {
            return null;
        }
        return node instanceof HTMLElement ? node : null;
    }

    private detectCurrentFontSize(): void {
        const element = this.selectedElement();
        if (!element) {
            return;
        }
        const computedStyle = this.document.defaultView?.getComputedStyle(element);
        if (!computedStyle) {
            return;
        }
        const fontSize = computedStyle.fontSize;
        const numericSize = Number.parseInt(fontSize, 10);
        if (!Number.isNaN(numericSize)) {
            this.currentFontSize.set(numericSize.toString());
        }
    }

    private detectCurrentFontFamily(): void {
        const element = this.selectedElement();
        if (!element) {
            return;
        }
        const computedStyle = this.document.defaultView?.getComputedStyle(element);
        if (!computedStyle) {
            return;
        }
        const fontFamily = computedStyle.fontFamily;
        if (fontFamily) {
            const cleaned = fontFamily.split(',')[0].trim().replaceAll(/^["']|["']$/g, '');
            this.currentFontFamily.set(cleaned);
        }
    }

    private detectCurrentColors(): void {
        const element = this.selectedElement();
        const view = this.document.defaultView;
        if (!element || !view) {
            return;
        }
        const computedStyle = view.getComputedStyle(element);
        this.currentFontColor.set(this.pendingTypingColor('foreColor') || computedStyle.color);
        this.currentBackgroundColor.set(
            this.pendingTypingColor('backColor') || computedStyle.backgroundColor,
        );
    }

    /**
     * The colour the next typed character will take at a collapsed caret, or
     * `''` when there is none. A colour command applied to a caret records a
     * *pending* typing style that the browser holds internally rather than in
     * the DOM, so computed style cannot see it and the toolbar would otherwise
     * reflect the old colour until the caret next moves.
     *
     * Only consulted while the caret still sits where a colour was applied to it
     * ({@link caretColorAnchor}): with nothing pending, `queryCommandValue`
     * reports the element's own colour — and for `backColor` that is the
     * editor's opaque background, which would otherwise read as a white
     * highlight on any theme whose background serializes as `rgb(...)`.
     */
    private pendingTypingColor(commandId: string): string {
        const pending = this.caretPendingStyle();
        return (commandId === 'foreColor' ? pending.color : pending.backgroundColor) ?? '';
    }

    /**
     * The colours the next typed character will take, or empty once the caret has
     * moved away from where they were chosen.
     *
     * Tracked here rather than read back with `queryCommandValue`, which reports
     * the last value handed to `execCommand` whether or not it is still armed —
     * it claimed a text colour was pending when the character typed immediately
     * after came out uncoloured. The editor knows what it applied.
     *
     * `anchor` is tested before the caret comparison so that "no colour applied
     * yet" stays a miss even when there is also no caret — comparing two
     * `undefined`s would otherwise read as a match.
     */
    private caretPendingStyle(): { color?: string; backgroundColor?: string } {
        const anchor = this.caretColorAnchor;
        const caret = this.collapsedCaretAnchor();
        if (!anchor || caret?.node !== anchor.node || caret?.offset !== anchor.offset) {
            return {};
        }
        return { color: anchor.color, backgroundColor: anchor.backgroundColor };
    }

    /**
     * Drop a pending colour once the caret has left it, and restore the default
     * `styleWithCSS` that `applySelectionColor` deliberately left on.
     */
    private releaseCaretColor(): void {
        if (!this.caretColorAnchor) return;
        const caret = this.collapsedCaretAnchor();
        if (caret?.node === this.caretColorAnchor.node
            && caret?.offset === this.caretColorAnchor.offset) {
            return;
        }
        this.caretColorAnchor = null;
        this.execEditorCommand('styleWithCSS', 'false');
    }

    /**
     * The current collapsed caret position, or `null` when the selection spans
     * content or sits outside the editor (a click in the colour popover collapses
     * it into the popover's own markup).
     */
    private collapsedCaretAnchor(): { node: Node; offset: number } | null {
        const selection = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (!selection?.isCollapsed || !selection.anchorNode || !editor?.contains(selection.anchorNode)) {
            return null;
        }
        return { node: selection.anchorNode, offset: selection.anchorOffset };
    }

    private updateFloatingToolbarPosition(): void {
        const selection = this.document.getSelection();
        if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0);
            const rect = range.getBoundingClientRect();
            const width = 220;
            const viewportWidth = this.document.defaultView?.innerWidth ?? 1024;
            const x = Math.max(8, Math.min(rect.left + rect.width / 2 - 100, viewportWidth - width - 8));
            const y = Math.max(8, rect.top - 45);

            this.floatingToolbarPosition.set({
                x,
                y,
            });
        }
    }

    private placeCaretAtEndOfBlock(block: HTMLElement): void {
        const selection = this.document.getSelection();
        if (!selection) {
            return;
        }

        if (this.isEmptyBlock(block)) {
            const target = this.ensureZeroWidthTextNode(block);
            this.setSelectionAtTextEnd(selection, target);
            return;
        }

        // Its own line, not a sub-list, table or code block nested at its end.
        const target = lastOwnInlineNode(block) ?? this.getDeepestLastNode(block);
        this.setSelectionAtNodeEnd(selection, target);
    }

    private ensureZeroWidthTextNode(block: HTMLElement): Text {
        let target: Text | null = null;
        const walker = this.document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const textNode = walker.currentNode as Text;
            if (textNode.data.includes('\u200B')) {
                target = textNode;
            }
        }
        if (target) {
            return target;
        }
        target = this.document.createTextNode('\u200B');
        if (block.firstChild) {
            block.insertBefore(target, block.firstChild);
        } else {
            block.appendChild(target);
        }
        return target;
    }

    private getDeepestLastNode(block: HTMLElement): Node {
        let target: Node = block;
        while (target.lastChild) {
            target = target.lastChild;
        }
        return target;
    }

    private setSelectionAtTextEnd(selection: Selection, textNode: Text): void {
        const range = this.document.createRange();
        range.setStart(textNode, textNode.length);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
    }

    private setSelectionAtNodeEnd(selection: Selection, target: Node): void {
        const range = this.document.createRange();
        if (target.nodeType === Node.TEXT_NODE) {
            const text = target as Text;
            range.setStart(text, text.length);
        } else {
            range.setStartAfter(target);
        }
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
    }

    /**
     * Apply a built-in toolbar command to a specific block (addon host surface):
     * the block-transform engine used by the slash-commands addon. With `null`
     * the command runs at the current selection. A block that is no longer
     * inside the editor — one an addon captured before an undo or `writeValue`
     * rewrote the content — is ignored and nothing changes.
     */
    executeToolbarCommandOnBlock(command: string, anchorBlock: HTMLElement | null): void {
        // A caret placed in a detached block is outside the editor, and the
        // format path then falls back to the editor's own last block.
        if (anchorBlock && !this.isLiveInEditor(anchorBlock)) return;
        if (command === 'code') {
            this.insertInlineCodeFromSlash(anchorBlock);
            return;
        }

        // The toolbar's own command, run at the anchor. The slash menu rebuilt
        // blocks itself and diverged from the toolbar: bullets on a bullet item
        // did nothing, and a numbered list over task rows kept their checkboxes
        // inside an <ol>, where a save dropped them.
        if (anchorBlock) {
            this.placeCaretAtEndOfBlock(anchorBlock);
        }
        this.onFormatCommand(command);
    }

    private insertInlineCodeFromSlash(anchorBlock: HTMLElement | null): void {
        if (anchorBlock) {
            this.placeCaretAtEndOfBlock(anchorBlock);
        }
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) {
            return;
        }

        const range = selection.getRangeAt(0);
        const code = this.document.createElement('code');
        const textNode = this.document.createTextNode('\u200B');
        const trailingNode = this.document.createTextNode('\u200B');
        code.appendChild(textNode);
        range.deleteContents();
        range.insertNode(trailingNode);
        range.insertNode(code);

        const newRange = this.document.createRange();
        newRange.setStart(textNode, 1);
        newRange.collapse(true);
        selection.removeAllRanges();
        selection.addRange(newRange);
        this.syncContentFromEditor();
        this.updateActiveFormats();
        this.pushHistory();
    }

    /** Quote one block, for the input rule, which hands over exactly one. */
    private quoteBlock(block: HTMLElement): HTMLElement {
        const editor = this.editorDiv?.nativeElement;
        const line = editor ? lineOf(block, editor) : null;
        const quoted = line ? this.quoteLines([line]) : [];
        return quoted[0] ?? block;
    }

    /**
     * Quote one block `levels` deep, or as deep as the markdown reader's
     * ceiling still allows.
     *
     * The ceiling is the READER's ({@link MAX_NESTING_DEPTH}), not one this rule
     * invents: a quote nested past it is unwrapped when the document is read
     * back, so building one here types a structure the next load throws away.
     * Quotes the block ALREADY sits in count towards it, which is also what
     * makes typing ">" inside a quote nest one level deeper instead of doing
     * nothing.
     *
     * Every level is built inside the one snapshot `tryBlockRule` took, so the
     * whole transform is a single undo step and Backspace restores all of the
     * markers the author typed, not just the last one.
     */
    private quoteBlockToDepth(block: HTMLElement, levels: number): HTMLElement {
        const editor = this.editorDiv?.nativeElement;
        const room = MAX_NESTING_DEPTH - (editor ? blockquoteDepthOf(block, editor) : 0);
        let quoted = block;
        for (let level = 0; level < Math.min(levels, room); level++) quoted = this.quoteBlock(quoted);
        return quoted;
    }

    /**
     * Wrap lines in one `<blockquote>` and return them as its lines.
     *
     * The invariant every quote path shares: a blockquote's direct children
     * are line blocks, never bare text. `handleEnterInBlockquote` only exits
     * from a blank LINE, so a quote built as `<blockquote>text</blockquote>`
     * had no line for it to find and Enter fell to the browser, which opened a
     * sibling blockquote on every keypress -- the quote could not be left at
     * all. A `<div>` becomes a `<p>` on the way in. Top-level list items are
     * taken out of their list, and anywhere {@link replacementFor} refuses the
     * command does nothing.
     */
    private quoteLines(lines: readonly Line[]): HTMLElement[] {
        const replacement = this.replacementFor(lines);
        if (replacement === null) return [];
        const quote = this.document.createElement('blockquote');
        if (replacement === 'items') {
            // Each item's text becomes a line of the quote, and the list is
            // split around it. Building the quote inside the item put a block
            // before a task row's checkbox, and the quote was gone on reload.
            const paragraphs = lines.map((line) => {
                const paragraph = this.document.createElement('p');
                for (const node of lineOwnNodes(line)) paragraph.appendChild(node);
                if (holdsNothing(paragraph)) paragraph.innerHTML = '<br>';
                quote.appendChild(paragraph);
                return paragraph;
            });
            this.putBlockInPlaceOfItems(quote, lines);
            return paragraphs;
        }
        const first = lines[0];
        first.owner.parentNode?.insertBefore(quote, first.owner);
        return lines.map(({ owner }) => {
            const line = owner.tagName === 'DIV' ? this.replaceBlockTag(owner, 'p') : owner;
            quote.appendChild(line);
            return line;
        });
    }

    /** Moves a quote's lines out in its place, so the caret's own nodes survive untouched. */
    private unquoteBlocks(quote: HTMLElement): void {
        const parent = quote.parentNode;
        if (!parent) return;
        while (quote.firstChild) parent.insertBefore(quote.firstChild, quote);
        quote.remove();
    }

    /**
     * Toolbar blockquote is a toggle: quote the selected top-level blocks, or
     * lift the selection's quote back out.
     *
     * `execCommand('formatBlock', '<blockquote>')` was used before. Chrome
     * re-tags the paragraph itself into the blockquote (bare text, no line
     * block), so the Enter exit rule could not see a line to leave from, and
     * a second click did nothing rather than unquoting.
     */
    private toggleBlockquote(): void {
        const selection = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (!selection || selection.rangeCount === 0 || !editor) return;
        const range = selection.getRangeAt(0);
        const restore = { node: range.startContainer, offset: range.startOffset };

        const quote = this.findAncestorByTag(range.startContainer, 'BLOCKQUOTE');
        if (quote) {
            this.unquoteBlocks(quote);
        } else {
            const ctx = this.blockToggleContext();
            const lines = ctx ? this.commandLines(ctx) : [];
            if (lines.length === 0) return;
            this.quoteLines(lines);
        }

        // Re-anchoring after the moves: Chrome drops a selection whose
        // container was re-parented, and the container itself is intact.
        // Content sync, history and the active-format refresh are the
        // caller's applyMutation, as for every other block command.
        this.setSelectionRange(selection, restore.node, restore.offset);
    }

    /**
     * The selection, editor and a caret anchor every block toggle needs, or
     * null when there is nothing to act on. The anchor is a node that the
     * toggles move but never destroy, so the caret can be put back on it after
     * the DOM around it has been rebuilt.
     */
    private blockToggleContext(): BlockToggleContext | null {
        const selection = this.document.getSelection();
        const editor = this.editorDiv?.nativeElement;
        if (!selection || selection.rangeCount === 0 || !editor) return null;
        const range = selection.getRangeAt(0);
        if (!editor.contains(range.startContainer)) return null;
        return {
            selection,
            editor,
            range,
            anchor: range.startContainer,
            offset: range.startOffset,
            focus: range.endContainer,
            focusOffset: range.endOffset,
        };
    }

    /** The selection back on its anchors when they survived, else a caret at the start of `fallback`. */
    private restoreToggleCaret(ctx: BlockToggleContext, fallback: HTMLElement | null): void {
        const alive = (node: Node): boolean => node.isConnected && ctx.editor.contains(node);
        if (!alive(ctx.anchor)) {
            if (fallback) this.placeCaretAtStartOfBlock(fallback);
            return;
        }
        const clamp = (node: Node, offset: number): number =>
            Math.min(offset, node.nodeType === Node.TEXT_NODE ? (node as Text).length : node.childNodes.length);
        const restored = this.document.createRange();
        restored.setStart(ctx.anchor, clamp(ctx.anchor, ctx.offset));
        if (alive(ctx.focus)) {
            restored.setEnd(ctx.focus, clamp(ctx.focus, ctx.focusOffset));
        } else {
            restored.collapse(true);
        }
        ctx.selection.removeAllRanges();
        ctx.selection.addRange(restored);
    }

    /**
     * Headings and paragraphs re-tag the caret's own lines.
     *
     * `execCommand('formatBlock')` was used before, and Chrome applies it to
     * whatever ancestor it likes: with the caret in a list item it wrapped the
     * whole `<ul>` in the heading, which is neither valid nor what was asked.
     * A line inside a list item, a table cell or a summary keeps its tag.
     */
    private retagLines(tag: string): void {
        const ctx = this.blockToggleContext();
        const lines = ctx ? this.commandLines(ctx) : [];
        if (!ctx || lines.length === 0) return;
        let last: HTMLElement | null = null;
        for (const line of lines) {
            if (!this.lineTakesTextStyle(line)) continue;
            last = this.replaceBlockTag(line.owner, tag);
        }
        this.restoreToggleCaret(ctx, last);
    }

    /**
     * Whether a heading or Normal text may re-tag a line.
     *
     * A code block is not prose, and a line inside an item, a cell or a summary
     * -- even a paragraph within one -- has no heading form in markdown: a save
     * turned it into a literal "# ". Asking the line's own tag missed the
     * paragraph inside an item. The toolbar's enabled state reads this same rule.
     */
    private lineTakesTextStyle(line: Line): boolean {
        return !lineTagIsFixed(line) && this.structureOf(line).length === 0;
    }

    /**
     * Whether a text style command would change anything at the caret, worked
     * out without touching the document.
     *
     * `commandLines` wraps loose text in a paragraph while it resolves a range,
     * which is right for a command and wrong for a check that runs on every
     * caret move, so the lines are read here instead. Loose text has no line
     * yet, and a command would give it one it can re-tag, so it counts as
     * available. A selection counts the lines a command would act on: those in
     * the first line's container, of which one taking a text style is enough.
     */
    private caretTakesTextStyle(): boolean {
        const editor = this.editorDiv?.nativeElement;
        const selection = this.document.getSelection();
        if (!editor || !selection || selection.rangeCount === 0) return true;
        const range = selection.getRangeAt(0);
        if (!editor.contains(range.startContainer)) return true;
        const from = this.boundaryNodeOf(range.startContainer, range.startOffset, editor);
        const to = this.boundaryNodeOf(range.endContainer, range.endOffset, editor);
        if (!from || !to) return true;
        if (range.collapsed) {
            const line = lineOf(from, editor);
            return line ? this.lineTakesTextStyle(line) : true;
        }
        const touched = linesBetween(buildLineIndex(editor), from, to);
        if (touched.length === 0) return true;
        const container = touched[0].owner.parentNode;
        return touched.some((line) => line.owner.parentNode === container && this.lineTakesTextStyle(line));
    }

    /**
     * Bullet and numbered lists are block toggles built by the editor itself.
     *
     * `execCommand('insertUnorderedList')` was used before, and Chrome builds
     * the list INSIDE the paragraph (`<p><ul><li>…</li></ul></p>`), which is not
     * valid HTML and which the sanitizer then has to take apart on every save.
     * The list is now placed at the paragraph's level, one item per selected
     * line block; the same kind of list toggles back to paragraphs, the other
     * kind re-tags it, and a task list is stripped of its checkboxes on the way.
     */
    private toggleList(tag: 'ul' | 'ol'): void {
        const ctx = this.blockToggleContext();
        const target = ctx ? this.listToggleTarget(ctx) : null;
        if (!ctx || !target) return;
        const { list, lines } = target;
        let fallback: HTMLElement | null = null;
        if (list?.tagName === tag.toUpperCase() && list.dataset['taskList'] === undefined) {
            fallback = this.unwrapList(list);
        } else if (list) {
            this.stripTaskMarkers(list);
            this.replaceBlockTag(list, tag);
        } else {
            // Its first item, never the list: placing a caret at the start of a
            // list holding one empty item cleared the item along with its padding.
            fallback = this.wrapLinesInList(lines, tag)?.querySelector('li') ?? null;
        }
        this.restoreToggleCaret(ctx, fallback);
    }

    /**
     * What a list toggle acts on: the list of the innermost item holding the
     * caret's line, or no list. Null inside a table cell or a summary, where a
     * list has no form a save keeps.
     *
     * The list used to be the nearest list ancestor of any kind, so a caret in
     * a table inside a list item toggled the whole outer list.
     */
    private listToggleTarget(ctx: BlockToggleContext): { list: HTMLElement | null; lines: Line[] } | null {
        const lines = this.commandLines(ctx);
        // A code block's line breaks have no place in a list item: moved into
        // one they became inline code, which a save wrote as literal markup.
        if (lines.some((line) => line.kind === 'code')) return null;
        const inner = lines[0] ? this.structureOf(lines[0])[0] : undefined;
        if (inner && inner.nodeName !== 'LI') return null;
        return { list: inner?.parentElement ?? null, lines };
    }

    /**
     * Task list toggle: the selected line blocks become task items keeping
     * their text, a plain list gains checkboxes, and a task list goes back to
     * paragraphs. The old command inserted an empty item at the caret, which
     * REPLACED the selected text and, on the way out, left the bare checkbox
     * sitting in the paragraph.
     */
    private toggleTaskList(): void {
        const ctx = this.blockToggleContext();
        const target = ctx ? this.listToggleTarget(ctx) : null;
        if (!ctx || !target) return;
        const { list, lines } = target;
        let fallback: HTMLElement | null = null;
        if (list?.dataset['taskList'] !== undefined) {
            fallback = this.unwrapList(list);
        } else if (list) {
            // A row is one line of text, so flattening an item that holds a rule
            // would delete the rule. The command stands down rather than lose it.
            if (this.itemsHoldARule(list)) return;
            this.addTaskMarkers(list);
        } else {
            const created = this.wrapLinesInList(lines, 'ul');
            if (!created) return;
            this.addTaskMarkers(created);
            fallback = created.querySelector('span');
        }
        this.restoreToggleCaret(ctx, fallback);
    }

    /**
     * Turn lines that stand on their own into a list, one item per line, in
     * place; returns the list, or null with nothing to wrap. A line in a cell
     * or a summary never reaches here: the toggle stands down there.
     */
    private wrapLinesInList(lines: readonly Line[], tag: 'ul' | 'ol'): HTMLElement | null {
        if (lines.length === 0) return null;
        const list = this.document.createElement(tag);
        lines[0].owner.before(list);
        for (const line of lines) {
            const item = this.document.createElement('li');
            for (const node of lineOwnNodes(line)) item.appendChild(node);
            if (holdsNothing(item)) item.innerHTML = '<br>';
            list.appendChild(item);
            line.owner.remove();
        }
        return list;
    }

    /** Every item back to a paragraph in the list's place; nested lists stay lists beside it. Returns the first paragraph. */
    private unwrapList(list: HTMLElement): HTMLElement | null {
        if (!list.parentNode) return null;
        const parentItem = list.parentElement?.nodeName === 'LI' ? list.parentElement : null;
        // A sub-list's items cannot become paragraphs inside its item: a task
        // row cannot hold a block, and a plain item would hold a line and blocks
        // at once. They go after the top-level item instead, which keeps the
        // text in order only when the sub-list ends a top-level item.
        if (parentItem && (this.outermostItemAround(list) !== parentItem || parentItem.lastElementChild !== list)) return null;
        this.stripTaskMarkers(list);
        const pieces = Array.from(list.children).flatMap((item) => this.itemAsBlocks(item));
        if (parentItem?.parentElement) {
            const head = parentItem.parentElement;
            list.remove();
            const tail = this.splitListAfter(parentItem);
            let at: ChildNode = head;
            for (const piece of pieces) {
                at.after(piece);
                at = piece as ChildNode;
            }
            this.settleSplitList(head, tail);
        } else {
            for (const piece of pieces) list.before(piece);
            list.remove();
        }
        return (pieces.find((piece) => piece.nodeName === 'P') as HTMLElement | undefined) ?? null;
    }

    /** The top-level item a list sits in, below the nearest quote, details block or cell; null at top level. */
    private outermostItemAround(list: HTMLElement): HTMLElement | null {
        const editor = this.editorDiv?.nativeElement;
        let item: HTMLElement | null = null;
        for (let el = list.parentElement; el && el !== editor; el = el.parentElement) {
            if (['BLOCKQUOTE', 'DETAILS', 'TD', 'TH', 'SUMMARY'].includes(el.nodeName)) break;
            if (el.nodeName === 'LI') item = el;
        }
        return item;
    }

    /**
     * An item's content as blocks, in its own order: each run of inline content
     * becomes a paragraph, and a block -- a code block, a quote, a sub-list --
     * moves out as it is.
     *
     * Putting every child into one paragraph built `<p><pre>…</pre></p>`, which
     * the parser takes apart, and moving sub-lists out as they were met put them
     * above the paragraph of their own item.
     */
    private itemAsBlocks(item: Element): Node[] {
        const pieces: Node[] = [];
        let run: HTMLElement | null = null;
        for (const child of Array.from(item.childNodes)) {
            if (isPhrasing(child)) {
                run ??= this.document.createElement('p');
                run.appendChild(child);
                continue;
            }
            if (run) pieces.push(run);
            run = null;
            pieces.push(child);
        }
        if (run) pieces.push(run);
        const kept = pieces.filter((piece) => piece.nodeName !== 'P' || !holdsNothing(piece as Element));
        if (kept.every((piece) => isNestedList(piece))) {
            const empty = this.document.createElement('p');
            empty.innerHTML = '<br>';
            kept.unshift(empty);
        }
        return kept;
    }

    /**
     * Whether any item of `list` holds a rule that flattening it into a row would
     * drop: anywhere in the item but its own sub-lists, which stay lists. Asking
     * the rule's nearest item missed a rule in a list inside a quote in the item,
     * which is flattened along with the quote.
     */
    private itemsHoldARule(list: HTMLElement): boolean {
        return Array.from(list.children).some((item) =>
            Array.from(item.querySelectorAll('hr')).some((rule) =>
                !Array.from(item.children).some((child) => isNestedList(child) && child.contains(rule))));
    }

    private addTaskMarkers(list: HTMLElement): void {
        const target = list.tagName === 'OL' ? this.replaceBlockTag(list, 'ul') : list;
        target.dataset['taskList'] = '';
        for (const item of Array.from(target.children) as HTMLElement[]) {
            if (item.dataset['task'] !== undefined) continue;
            // Content after a nested list starts the next row (see rowRunsOf).
            const rows = rowRunsOf(item).map((run) => {
                const built = this.createTaskListItem(false);
                const span = built.querySelector('span') as HTMLElement;
                span.textContent = '';
                // A row is one line of text, so a block among the item's content is
                // flattened into it: the rule the sanitizer applies to a pasted row.
                // Appending a quote or a table whole put a block inside the span.
                flattenIntoRowText(run.content, span);
                if (this.holdsNoContent(span)) span.textContent = '​';
                built.append(...run.lists);
                return built;
            });
            item.replaceWith(...rows);
        }
        this.enableTaskCheckboxes(target);
    }

    private stripTaskMarkers(list: HTMLElement): void {
        if (list.dataset['taskList'] === undefined) return;
        delete list.dataset['taskList'];
        for (const item of Array.from(list.children) as HTMLElement[]) {
            delete item.dataset['task'];
            delete item.dataset['checked'];
            item.querySelector(':scope > input[type="checkbox"]')?.remove();
            const span = item.querySelector(':scope > span');
            if (span) {
                while (span.firstChild) item.insertBefore(span.firstChild, span);
                span.remove();
            }
        }
    }

    /**
     * Code block toggle on the caret's line blocks: their text becomes one
     * `<pre><code>` in their place, and a code block goes back to one
     * paragraph per line. It used to wrap only the selected characters in a
     * `<pre>` inside the paragraph and, clicked again, nest another one.
     */
    private toggleCodeBlock(): void {
        const ctx = this.blockToggleContext();
        if (!ctx) return;
        const pre = this.findAncestorByTag(ctx.range.startContainer, 'PRE');
        if (pre) {
            const first = this.unwrapCodeBlock(pre);
            if (first) this.placeCaretAtStartOfBlock(first);
            return;
        }
        const lines = this.commandLines(ctx);
        if (lines.length === 0) return;
        // A code block holds text. Building one from a line that also holds an
        // image dropped the image, and toggling back could not restore it, so
        // the command stands down instead of destroying content.
        if (!lines.every((line) => lineIsTextOnly(line))) return;
        const replacement = this.replacementFor(lines);
        if (replacement === null) return;
        const text = lines.map((line) => lineText(line).replaceAll('​', '')).join('\n');
        const built = this.document.createElement('pre');
        const code = this.document.createElement('code');
        // An empty block keeps the seeded newline the Enter-to-exit rule looks for.
        code.textContent = text.trim() === '' ? '\n' : text;
        built.appendChild(code);
        if (replacement === 'items') {
            this.putBlockInPlaceOfItems(built, lines);
        } else {
            this.putBlockInPlaceOfLines(built, lines);
        }
        this.setSelectionRange(ctx.selection, code.firstChild ?? code, 0);
    }

    /**
     * The lines a block command acts on: the line the range starts in, the line
     * it ends in, and the lines between them that share the first one's
     * container, so a command never reaches across a list or a table boundary.
     *
     * The range's own boundaries need resolving first. A selection made with
     * Select All has the editor itself as its container, and bare text directly
     * under the editor is not a line at all until something wraps it — both
     * shapes the old walkers normalised, and both of which would otherwise
     * leave a command with no lines and nothing to do.
     */
    private commandLines(ctx: BlockToggleContext): Line[] {
        // Both boundaries are resolved to NODES first: wrapping a stray run
        // re-parents nodes, which moves a live range's other boundary onto the
        // old parent, and the second lookup then wrapped a whole container.
        const startNode = this.boundaryNodeOf(ctx.range.startContainer, ctx.range.startOffset, ctx.editor);
        const endNode = this.boundaryNodeOf(ctx.range.endContainer, ctx.range.endOffset, ctx.editor);
        if (!startNode || !endNode) return [];
        const from = this.lineHostFor(startNode, ctx.editor);
        const to = this.lineHostFor(endNode, ctx.editor);
        if (!from || !to) return [];

        const index = buildLineIndex(ctx.editor);
        const touched = linesBetween(index, from, to);
        if (touched.length === 0) return [];
        const container = touched[0].owner.parentNode;
        return touched.filter((line) => line.owner.parentNode === container);
    }

    /** The node a range boundary points at, resolving one anchored on the editor. */
    private boundaryNodeOf(container: Node, offset: number, editor: HTMLElement): Node | null {
        if (container !== editor) return container;
        const children = Array.from(editor.childNodes);
        if (children.length === 0) return null;
        return children[Math.min(offset, children.length - 1)];
    }

    /**
     * The element that holds the line at a range boundary, wrapping a stray run
     * in a paragraph when it has none.
     *
     * Nodes are resolved and wrapped here rather than by normalising the range,
     * because re-parenting a text node moves a live range's boundary onto the
     * old parent instead of following it.
     */
    private lineHostFor(node: Node, editor: HTMLElement): Node | null {
        if (lineOf(node, editor)) return node;
        return this.wrapStrayRunAround(node, editor);
    }

    /**
     * Give a run of inline content with no line of its own one, in place.
     *
     * Text can sit in an element that is a CONTAINER rather than a line — an
     * `<li>` that also holds a block, which is the shape Enter inside inline
     * code produces. Walking out to the editor's own child and wrapping THAT
     * moved the whole list inside the new block, so a code-block toggle on such
     * an item destroyed every line in it. Only the stray run is wrapped, and it
     * is wrapped where it already lives.
     */
    private wrapStrayRunAround(node: Node, editor: HTMLElement): Node | null {
        let stray: Node = node;
        while (stray.parentNode && stray.parentNode !== editor && !lineOf(stray.parentNode, editor)
            && !isLineOwner(stray.parentNode as Element, editor)) {
            if (stray.parentNode.nodeType !== Node.ELEMENT_NODE) break;
            if (this.holdsALine(stray.parentNode as Element, editor)) break;
            stray = stray.parentNode;
        }
        const host = stray.parentNode;
        if (!host) return null;
        const siblings = Array.from(host.childNodes);
        const at = siblings.indexOf(stray as ChildNode);
        const run: ChildNode[] = [];
        for (let i = at; i >= 0; i--) {
            if (this.startsItsOwnLine(siblings[i], editor)) break;
            run.unshift(siblings[i]);
        }
        for (let i = at + 1; i < siblings.length; i++) {
            if (this.startsItsOwnLine(siblings[i], editor)) break;
            run.push(siblings[i]);
        }
        if (run.length === 0) return null;
        const paragraph = this.document.createElement('p');
        run[0].before(paragraph);
        for (const part of run) paragraph.appendChild(part);
        return paragraph;
    }

    /**
     * Wrap a line's own text in a paragraph, so its element can hold blocks
     * without orphaning that text.
     */
    private giveLineItsOwnBlock(line: Line): void {
        const own = lineOwnNodes(line);
        if (own.length === 0) return;
        const paragraph = this.document.createElement('p');
        own[0].before(paragraph);
        for (const node of own) paragraph.appendChild(node);
    }

    /** Whether an element has a line of its own among its children. */
    private holdsALine(el: Element, editor: HTMLElement): boolean {
        return Array.from(el.children).some((child) => isLineOwner(child, editor));
    }

    /** Whether a node is a line of its own, so a stray run stops at it. */
    private startsItsOwnLine(node: Node, editor: HTMLElement): boolean {
        return node.nodeType === Node.ELEMENT_NODE
            && (isLineOwner(node as Element, editor) || isNestedList(node) || node.nodeName === 'TABLE');
    }

    /**
     * Put `built` where lines that stand on their own were; their text is
     * already in it. Lines in a list go through {@link putBlockInPlaceOfItems},
     * and lines in a cell or a summary never get here.
     */
    private putBlockInPlaceOfLines(built: HTMLElement, lines: readonly Line[]): void {
        lines[0].owner.before(built);
        for (const line of lines) line.owner.remove();
    }

    private unwrapCodeBlock(pre: HTMLElement): HTMLElement | null {
        if (!pre.parentNode) return null;
        const lines = (pre.textContent ?? '').replace(/\n$/, '').split('\n');
        let first: HTMLElement | null = null;
        for (const line of lines) {
            const p = this.document.createElement('p');
            if (line === '') {
                p.innerHTML = '<br>';
            } else {
                p.textContent = line;
            }
            pre.before(p);
            first ??= p;
        }
        pre.remove();
        return first;
    }

    private replaceBlockTag(block: HTMLElement, targetTagName: string): HTMLElement {
        const normalized = targetTagName.toUpperCase();
        if (block.tagName === normalized) {
            return block;
        }

        const replacement = this.document.createElement(targetTagName);
        while (block.firstChild) {
            replacement.appendChild(block.firstChild);
        }
        block.parentNode?.replaceChild(replacement, block);
        return replacement;
    }

    private wrapBlockInList(block: HTMLElement, listTagName: 'ul' | 'ol'): HTMLElement {
        if (block.tagName === 'LI') {
            const parentList = block.parentElement;
            if (parentList && (parentList.tagName === 'UL' || parentList.tagName === 'OL') && parentList.tagName.toLowerCase() !== listTagName) {
                const replacementList = this.document.createElement(listTagName);
                while (parentList.firstChild) {
                    replacementList.appendChild(parentList.firstChild);
                }
                parentList.parentNode?.replaceChild(replacementList, parentList);
            }
            return block;
        }

        const list = this.document.createElement(listTagName);
        const item = this.document.createElement('li');
        while (block.firstChild) {
            item.appendChild(block.firstChild);
        }
        if (this.isEmptyBlock(item)) {
            item.innerHTML = '<br>';
        }
        list.appendChild(item);
        block.parentNode?.replaceChild(list, block);
        return item;
    }

    /**
     * The tag names a block rule may transform. Anything else — a list item, a
     * table cell, a `<pre>`, a `<summary>`, an existing heading — is a block the
     * author already chose, so a marker typed into it stays literal text.
     */
    private static readonly INPUT_RULE_BLOCK_TAGS = new Set(['P', 'DIV']);

    /**
     * Ancestors that veto a block rule even when the caret's own block is a
     * plain paragraph, because the paragraph is nested inside a structure the
     * rule would otherwise tear apart.
     */
    private static readonly INPUT_RULE_FORBIDDEN_ANCESTORS = 'pre, li, td, th, summary';

    /**
     * Inline ancestors that veto an inline rule: the marker either already sits
     * in code (where Markdown is literal) or inside a chip another feature owns.
     */
    private static readonly INLINE_RULE_FORBIDDEN_ANCESTORS =
        'code, pre, a, [data-mention], [data-tag], [data-action-click], [data-action-hover]';

    /**
     * The longest block marker plus its terminator (```` ``` ```` + a 16-char
     * language + a space). A caret prefix longer than this cannot complete a
     * block rule, which is what keeps the check off the block's full text on
     * every keystroke of a long paragraph.
     */
    private static readonly MAX_BLOCK_MARKER_LENGTH = 24;

    /**
     * Commands that make sense applied to each selected table cell in turn.
     * Inline marks only — block types, lists and alignment stay caret-driven.
     */
    private static readonly CELL_APPLICABLE_COMMANDS = new Set([
        'bold', 'italic', 'underline', 'strikethrough', 'code', 'clear',
    ]);

    /** One press of Increase/Decrease Indent, in rem. */
    private static readonly BLOCK_INDENT_STEP = 2;

    /** Ceiling for block indentation, so a document cannot be pushed off-page. */
    private static readonly MAX_BLOCK_INDENT_REM = 12;

    /**
     * `inputType` prefixes and values that never complete a Markdown marker:
     * deletions and history replays are not authoring, formatting commands have
     * already decided the block, and a composition is still open (the committed
     * `insertText` that follows is the one that counts).
     */
    private static readonly INPUT_RULE_IGNORED_TYPES = ['delete', 'history', 'format'];

    /**
     * Where the caret has to still be for the last transform to be revertable.
     * A block rule records the block it produced; an inline rule records that
     * element's PARENT, because the caret parks in a zero-width node beside the
     * new element rather than inside it. Backspace consults this to offer the
     * one-keystroke revert; any other key, input, click or blur clears it, so
     * the window is exactly the keystroke after the transform.
     */
    private lastInputRule: { block: HTMLElement } | null = null;

    /**
     * Applies a Markdown input rule to the caret's block or text, if the
     * characters that just landed completed one. Called at the top of
     * {@link onInput}, before the DOM is read for the model or handed to input
     * observers, so a slash or mention addon sees the post-transform text.
     *
     * Returns whether a transform happened — the caller turns that into a single
     * history entry instead of the usual debounced push.
     */
    private applyInputRules(event: Event): boolean {
        if (!this.markdownShortcuts()) return false;
        if (this.isDisabled() || this.readonly()) return false;

        const inputType = (event as InputEvent).inputType ?? 'insertText';
        if (this.isIgnoredInputType(inputType)) return false;

        const context = this.inputRuleContext();
        if (!context) return false;

        const terminator = this.blockRuleTerminator(context.blockPrefix, event);
        return this.tryBlockRule(context, terminator) || this.tryInlineRule(context);
    }

    /** Whether an `inputType` is one Markdown rules deliberately sit out. */
    private isIgnoredInputType(inputType: string): boolean {
        if (inputType === 'insertCompositionText') return true;
        return RichTextEditorComponent.INPUT_RULE_IGNORED_TYPES.some((prefix) =>
            inputType.startsWith(prefix)
        );
    }

    /**
     * The caret's position expressed the way the rules need it: the block it
     * sits in, its text node and offset, and the block's text before it.
     *
     * `null` whenever there is no collapsed caret inside this editor — a
     * selection replacement or a caret in another editor is never a rule.
     */
    private inputRuleContext(): {
        block: HTMLElement;
        textNode: Text | null;
        offset: number;
        blockPrefix: string;
    } | null {
        const editor = this.getEditorElement();
        const selection = this.document.getSelection();
        if (!editor || !selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;

        const range = selection.getRangeAt(0);
        if (!editor.contains(range.startContainer)) return null;

        const startNode = range.startContainer;
        const textNode = startNode.nodeType === Node.TEXT_NODE ? (startNode as Text) : null;
        const block = this.closestInputRuleBlock(startNode, editor);
        if (!block) return null;

        const prefixRange = this.document.createRange();
        prefixRange.setStart(block, 0);
        prefixRange.setEnd(range.startContainer, range.startOffset);
        const blockPrefix = prefixRange.toString().replaceAll('\u200B', '');

        return { block, textNode, offset: range.startOffset, blockPrefix };
    }

    /**
     * The element a rule would transform: the caret's nearest block-level
     * ancestor, or the editor root itself when the caret sits in a bare
     * top-level text node that no block wraps yet.
     */
    private closestInputRuleBlock(startNode: Node, editor: HTMLElement): HTMLElement | null {
        const start = startNode.nodeType === Node.TEXT_NODE ? startNode.parentElement : (startNode as HTMLElement);
        if (!start) return null;
        const block = start.closest<HTMLElement>('p, div, h1, h2, h3, h4, h5, h6, li, td, th, pre, blockquote, summary');
        if (block && editor.contains(block) && block !== editor) return block;
        return editor;
    }

    /**
     * Applies a block rule when the caret's prefix is a complete marker and the
     * block is one a rule may claim. The marker is removed before the block is
     * rebuilt, so the transform leaves only the author's own text behind.
     */
    private tryBlockRule(
        context: { block: HTMLElement; blockPrefix: string },
        terminator: ' ' | ''
    ): boolean {
        if (context.blockPrefix.length > RichTextEditorComponent.MAX_BLOCK_MARKER_LENGTH) return false;

        const block = this.blockRuleTarget(context.block);
        if (!block) return false;

        const markerText = terminator === '' ? context.blockPrefix : context.blockPrefix.slice(0, -1);
        const match = matchBlockInputRule(markerText, terminator);
        if (!match) return false;

        this.snapshotBeforeTransform();
        this.removeLeadingCharacters(block, match.markerLength);
        const produced = this.buildBlockForRule(block, match);
        this.lastInputRule = { block: produced };
        return true;
    }

    /**
     * The element a block rule may rewrite, or `null` when the caret's block is
     * one the author already chose. A bare text node directly under the editor
     * is wrapped in a paragraph first, so the rules behave the same whether or
     * not the browser has created a block yet.
     */
    private blockRuleTarget(block: HTMLElement): HTMLElement | null {
        const editor = this.getEditorElement();
        if (editor && block === editor) return this.wrapBareTextInParagraph(editor);
        if (!RichTextEditorComponent.INPUT_RULE_BLOCK_TAGS.has(block.tagName)) return null;
        if (block.closest(RichTextEditorComponent.INPUT_RULE_FORBIDDEN_ANCESTORS)) return null;
        return block;
    }

    /**
     * Moves the editor's bare top-level nodes into a paragraph and restores the
     * caret inside it, returning that paragraph. Only reached when the browser
     * left typed characters unwrapped.
     */
    /**
     * The unbroken run of non-block children that contains (or sits next to) the
     * caret. Blocks bound the run on both sides, so a wrap can never move a node
     * across one.
     */
    private bareRunAround(editor: HTMLElement, caretNode: Node, caretOffset: number): ChildNode[] {
        const children = Array.from(editor.childNodes);
        const isBlock = (node: ChildNode): boolean =>
            node instanceof HTMLElement && LINE_OWNING_TAGS.has(node.tagName);

        let anchorIndex = children.findIndex(
            (node) => node === caretNode || node.contains(caretNode),
        );
        if (anchorIndex === -1 && caretNode === editor) {
            // A container-offset range ON the editor -- the "caret between two
            // blocks" case. The OFFSET says where it is; searching for the first
            // bare node in the document instead wrapped text at the far end and
            // handed its new <p> back as the caret's block, so an input rule
            // rewrote a paragraph the user was nowhere near.
            anchorIndex = caretOffset < children.length ? caretOffset : children.length - 1;
        }
        if (anchorIndex === -1 || anchorIndex < 0) return [];
        if (isBlock(children[anchorIndex])) return [];

        let start = anchorIndex;
        while (start > 0 && !isBlock(children[start - 1])) start--;
        let end = anchorIndex;
        while (end + 1 < children.length && !isBlock(children[end + 1])) end++;

        return children.slice(start, end + 1);
    }

    private wrapBareTextInParagraph(editor: HTMLElement): HTMLElement | null {
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) return null;
        const { startContainer, startOffset } = selection.getRangeAt(0);

        // Only BARE nodes are wrapped, as the name says. This used to move every
        // top-level child unconditionally, guarded only by "the caret is on the
        // editor" -- which holds whenever the caret sits between blocks. A
        // document with real blocks in it got nested inside a new <p>: invalid
        // markup, a list losing top level, and a DOM/model desync that compounded
        // a nesting level and two empty paragraphs on every keystroke.
        // Only the CONTIGUOUS run holding the caret. Collecting every bare node
        // in the document fused separated runs and teleported them: given
        // "alpha<p>BLOCK</p>beta" it produced "<p>alphabeta</p><p>BLOCK</p>",
        // moving text from after a block to before it and merging it with
        // unrelated text.
        const bare = this.bareRunAround(editor, startContainer, startOffset);
        if (bare.length === 0) return null;
        const runStart = Array.from(editor.childNodes).indexOf(bare[0]);

        const paragraph = this.document.createElement('p');
        bare[0].before(paragraph);
        for (const node of bare) {
            paragraph.appendChild(node);
        }

        // A caret held as a CHILD INDEX into the editor cannot be restored
        // verbatim: the wrap removed N children and inserted 1, so the saved
        // offset is out of range and setStart throws IndexSizeError -- escaping
        // the listener and leaving the transform half-applied with no history
        // entry. The wrapped run is where the caret was, so it is re-pointed
        // into the new paragraph instead.
        const restored = this.document.createRange();
        if (startContainer === editor) {
            // Rebased, not merely clamped. startOffset indexes the EDITOR's
            // children; the run begins at `runStart`, so inside the paragraph the
            // same position is startOffset - runStart. Reusing the raw value put
            // the caret runStart positions too far right -- at the end of the
            // paragraph rather than where the user was typing -- and the clamp
            // only turned an out-of-range index into a silently wrong one.
            const rebased = startOffset - runStart;
            restored.setStart(paragraph, Math.max(0, Math.min(rebased, paragraph.childNodes.length)));
        } else {
            restored.setStart(startContainer, startOffset);
        }
        restored.collapse(true);
        selection.removeAllRanges();
        selection.addRange(restored);
        return paragraph;
    }

    /**
     * Which character completed the marker: a space when the author just typed
     * one, and otherwise nothing — the empty terminator only `---` accepts.
     *
     * The space must have been *typed*, not merely end the prefix, so that
     * dropping or pasting `"- "` into a paragraph leaves it as literal text. An
     * event carrying no `data` is the synthetic one the tests raise, and counts
     * as a typed space when the prefix already ends in one.
     */
    private blockRuleTerminator(blockPrefix: string, event: Event): ' ' | '' {
        if (!/[ \u00A0]$/.test(blockPrefix)) return '';

        const input = event as InputEvent;
        if (input.inputType && input.inputType !== 'insertText') return '';
        return input.data == null || input.data === ' ' ? ' ' : '';
    }

    /** Deletes the first `count` characters of a block's text, marker included. */
    private removeLeadingCharacters(block: HTMLElement, count: number): void {
        let remaining = count;
        const walker = this.document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        while (remaining > 0 && walker.nextNode()) {
            const textNode = walker.currentNode as Text;
            const take = Math.min(remaining, textNode.data.length);
            textNode.deleteData(0, take);
            remaining -= take;
        }
    }

    /**
     * Rebuilds the block as the matched rule asks and leaves the caret where the
     * author would continue typing, returning the element the rule produced.
     */
    private buildBlockForRule(block: HTMLElement, match: BlockInputRuleMatch): HTMLElement {
        switch (match.kind) {
            case 'heading1':
            case 'heading2':
            case 'heading3':
                return this.finishBlockRule(this.replaceBlockTag(block, `h${match.kind.at(-1)}`));
            case 'bulletList':
                return this.finishBlockRule(this.wrapBlockInList(block, 'ul'));
            case 'orderedList':
                return this.finishBlockRule(this.wrapBlockInList(block, 'ol'));
            case 'blockquote':
                return this.finishBlockRule(this.quoteBlockToDepth(block, match.depth ?? 1));
            case 'taskUnchecked':
                return this.buildTaskBlock(block, false);
            case 'taskChecked':
                return this.buildTaskBlock(block, true);
            case 'horizontalRule':
                return this.buildHorizontalRuleBlock(block);
            default:
                return this.buildCodeBlockForRule(block, match.language ?? '');
        }
    }

    /** Places the caret at the start of a rule's new block and returns it. */
    private finishBlockRule(block: HTMLElement): HTMLElement {
        this.placeCaretAtStartOfBlock(block);
        return block;
    }

    /**
     * The text node at the start of a block for the caret to sit in: the
     * block's own first one when it has content — a code block's seeded newline
     * counts, and must survive so the Enter-to-exit rule can see it — otherwise
     * a zero-width anchor, because a real browser will not put a caret in a
     * zero-length text node or in a block holding only a `<br>`.
     */
    private emptyBlockCaretTarget(block: HTMLElement): Text {
        const walker = this.document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        const existing = walker.nextNode() as Text | null;
        if (existing?.data) return existing;

        if (existing) {
            existing.data = '\u200B';
            return existing;
        }

        // Only a block that shows nothing is cleared for the anchor. A block
        // holding just an image or a rule has no text node either, and
        // clearing it to seed the anchor deleted the image whenever a command
        // put the caret there.
        if (holdsNothing(block)) block.replaceChildren();
        return block.insertBefore(this.document.createTextNode('\u200B'), block.firstChild);
    }

    /**
     * Collapses the caret to where the author continues typing in a block a
     * rule just built — before the block's own text, or after the zero-width
     * anchor when the block has none, since a real browser will not type into
     * a zero-length text node.
     */
    private placeCaretAtStartOfBlock(block: HTMLElement): void {
        const selection = this.document.getSelection();
        if (!selection) return;

        const target = this.emptyBlockCaretTarget(block);
        // After an invisible zero-width anchor, which a browser will not type
        // into from its start; before a row's non-breaking-space seed, which
        // shows. After the seed, everything the author typed followed a space.
        const afterAnchor = this.isEmptyBlock(block) && !target.data.includes('\u00A0');
        const offset = afterAnchor ? target.data.length : 0;

        const range = this.document.createRange();
        range.setStart(target, offset);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
    }

    /**
     * Replaces the block with a task-list item carrying its remaining text,
     * built the same way {@link toggleTaskList} builds one so both paths produce
     * the structure the sanitizer and the Enter rules already understand.
     */
    private buildTaskBlock(block: HTMLElement, checked: boolean): HTMLElement {
        const list = this.document.createElement('ul');
        list.dataset['taskList'] = '';
        const item = this.createTaskListItem(checked);
        const textSpan = item.querySelector('span') as HTMLElement;

        if (this.isEmptyBlock(block)) {
            textSpan.textContent = '\u200B';
        } else {
            textSpan.textContent = '';
            while (block.firstChild) {
                textSpan.appendChild(block.firstChild);
            }
        }

        list.appendChild(item);
        block.parentNode?.replaceChild(list, block);
        this.placeCaretAtStartOfBlock(textSpan);
        return item;
    }

    /**
     * One task-list item: the checkbox the reader toggles plus the span holding
     * its text, seeded with a non-breaking space so an empty item still has a
     * caret position.
     */
    private createTaskListItem(checked: boolean): HTMLElement {
        const item = this.document.createElement('li');
        item.dataset['task'] = '';
        item.dataset['checked'] = String(checked);
        const checkbox = this.document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = checked;
        const textSpan = this.document.createElement('span');
        // A non-breaking space. Not a plain one: that is collapsible
        // whitespace, so Chrome normalises a caret at the span's boundary to
        // the position BEFORE the span, the first thing typed lands beside the
        // span, and the row then reads as empty. Not a zero-width one either:
        // the span gets no width, so the browser has nothing to draw the caret
        // against and a new row looks like it has no cursor at all.
        textSpan.appendChild(this.document.createTextNode('\u00A0'));
        item.appendChild(checkbox);
        item.appendChild(textSpan);
        return item;
    }

    /**
     * Replaces the block with a rule followed by the empty paragraph the author
     * carries on typing in. Built here rather than through
     * {@link insertHorizontalRule}, which inserts at the caret and pushes its
     * own history entry.
     */
    private buildHorizontalRuleBlock(block: HTMLElement): HTMLElement {
        const rule = this.document.createElement('hr');
        const paragraph = this.document.createElement('p');
        paragraph.innerHTML = '<br>';
        block.parentNode?.replaceChild(paragraph, block);
        paragraph.parentNode?.insertBefore(rule, paragraph);
        this.placeCaretAtStartOfBlock(paragraph);
        return paragraph;
    }

    /**
     * Replaces the block with a fenced code block holding whatever text
     * followed the fence, or a newline when it was empty — the same shape
     * {@link toggleCodeBlock} produces, so the Enter-to-exit rule works in it.
     */
    private buildCodeBlockForRule(block: HTMLElement, language: string): HTMLElement {
        const pre = this.document.createElement('pre');
        const code = this.document.createElement('code');
        if (language) {
            code.dataset['language'] = language;
            code.className = `language-${language}`;
            pre.dataset['language'] = language;
        }
        code.textContent = block.textContent?.replaceAll('\u200B', '') || '\n';
        pre.appendChild(code);
        block.parentNode?.replaceChild(pre, block);
        this.placeCaretAtStartOfBlock(code);
        return code;
    }

    /**
     * Captures the pre-transform DOM — markers and all — as its own history
     * entry, so a single undo restores the literal characters the author typed
     * and the transform costs exactly one step.
     */
    private snapshotBeforeTransform(): void {
        this.flushPendingHistoryPush();
        this.readContentFromEditor();
        this.pushHistory();
    }

    /**
     * Applies an inline rule when the text before the caret ends in a completed
     * wrapper. The wrapper's markers are dropped, its body moves into the new
     * element, and the caret is parked in a zero-width text node after it so the
     * browser does not keep typing inside the new `<strong>`.
     */
    private tryInlineRule(context: { block: HTMLElement; textNode: Text | null; offset: number }): boolean {
        const { textNode, offset, block } = context;
        if (!textNode) return false;
        if (textNode.parentElement?.closest(RichTextEditorComponent.INLINE_RULE_FORBIDDEN_ANCESTORS)) {
            return false;
        }

        const match = matchInlineInputRule(textNode.data.slice(0, offset));
        if (!match) return false;

        this.snapshotBeforeTransform();

        const tail = textNode.splitText(match.start);
        tail.deleteData(0, match.end - match.start);

        const element = this.document.createElement(
            this.inlineRuleTagName(match.kind)
        );
        element.textContent = match.text;
        tail.parentNode?.insertBefore(element, tail);

        const caretNode = this.document.createTextNode('\u200B');
        tail.parentNode?.insertBefore(caretNode, tail);
        const selection = this.document.getSelection();
        if (selection) {
            const range = this.document.createRange();
            range.setStart(caretNode, 1);
            range.collapse(true);
            selection.removeAllRanges();
            selection.addRange(range);
        }

        this.lastInputRule = { block: element.parentElement ?? block };
        return true;
    }

    /** The element an inline rule builds for a matched wrapper. */
    private inlineRuleTagName(kind: 'strong' | 'em' | 'code'): string {
        if (kind === 'strong') return 'strong';
        return kind === 'em' ? 'em' : 'code';
    }

    /**
     * Restores the literal characters of the transform that just ran, when
     * Backspace is the very next keystroke and the caret has not left the block
     * the rule produced. Reuses {@link undo}, so the revert lands the caret
     * where the author was and redo re-applies the transform.
     */
    private revertLastInputRule(): boolean {
        if (!this.caretIsInLastInputRuleBlock()) return false;

        this.undo();
        this.lastInputRule = null;
        return true;
    }

    /**
     * Whether the caret is still collapsed inside the element the last rule
     * produced — the condition that keeps the Backspace revert offered.
     */
    private caretIsInLastInputRuleBlock(): boolean {
        const recorded = this.lastInputRule;
        if (!recorded) return false;

        const selection = this.document.getSelection();
        return (
            !!selection &&
            selection.rangeCount > 0 &&
            selection.isCollapsed &&
            recorded.block.contains(selection.getRangeAt(0).startContainer)
        );
    }

    /**
     * Ends the Backspace-revert window once the caret has left the block the
     * rule produced — clicking elsewhere or selecting a range means the author
     * has moved on, and Backspace there must delete rather than undo.
     */
    private closeInputRuleRevertWindowIfMoved(): void {
        if (this.lastInputRule && !this.caretIsInLastInputRuleBlock()) {
            this.lastInputRule = null;
        }
    }

    /**
     * Whether a block is blank for the purpose of "Enter leaves the structure":
     * no visible text AND nothing that is content on its own. A list item or
     * quoted line holding only an image has empty textContent, and the exit
     * rules used to remove it -- deleting the image on Enter.
     */
    /**
     * Whether a block shows the author nothing.
     *
     * Both of the editor's own predicates are gone: one counted any child
     * element as content, so a blank line holding an empty `<span>` looked
     * full; the other searched descendants only, so an empty table, not being
     * its own descendant, read as blank and was replaced. {@link holdsNothing}
     * is the single rule, and it asks about the element itself as well.
     */
    private holdsNoContent(block: Element): boolean {
        return holdsNothing(block);
    }

    /** Whether a block shows nothing. The same rule as {@link holdsNoContent}. */
    private isEmptyBlock(block: HTMLElement): boolean {
        return holdsNothing(block);
    }

    private buildTriggerAwareText(html: string): string {
        const blockAware = html
            .replaceAll(/<br\s*\/?>/gi, '\n')
            .replaceAll(/<\/(p|div|li|h[1-6]|blockquote|pre|tr)>/gi, '\n');
        return this.sanitizer.stripTags(blockAware);
    }

    private computeDelta(prev: string, current: string): string {
        const prevLines = prev.split('\n');
        const curLines = current.split('\n');
        const ops: string[] = [];
        let pi = 0;
        let ci = 0;
        while (pi < prevLines.length && ci < curLines.length) {
            if (prevLines[pi] === curLines[ci]) {
                ops.push('=' + pi);
                pi++;
                ci++;
                continue;
            }
            const { foundPrev, foundCur } = this.findDeltaLookahead(prevLines, curLines, pi, ci);
            if (foundCur !== -1 && (foundPrev === -1 || (foundCur - ci) <= (foundPrev - pi))) {
                this.pushAddedOps(ops, curLines, ci, foundCur);
                ops.push('=' + pi);
                pi++;
                ci = foundCur + 1;
                continue;
            }
            if (foundPrev === -1) {
                ops.push('+' + curLines[ci]);
                pi++;
                ci++;
                continue;
            }
            ops.push('=' + foundPrev);
            pi = foundPrev + 1;
            ci++;
        }
        while (ci < curLines.length) {
            ops.push('+' + curLines[ci]);
            ci++;
        }
        return ops.join('\x01');
    }

    private findDeltaLookahead(
        prevLines: string[],
        curLines: string[],
        prevIndex: number,
        currentIndex: number
    ): { foundPrev: number; foundCur: number } {
        let foundPrev = -1;
        let foundCur = -1;
        for (let look = 1; look <= 5; look++) {
            if (foundCur === -1 && currentIndex + look < curLines.length && prevLines[prevIndex] === curLines[currentIndex + look]) {
                foundCur = currentIndex + look;
            }
            if (foundPrev === -1 && prevIndex + look < prevLines.length && prevLines[prevIndex + look] === curLines[currentIndex]) {
                foundPrev = prevIndex + look;
            }
            if (foundCur !== -1 || foundPrev !== -1) {
                break;
            }
        }
        return { foundPrev, foundCur };
    }

    private pushAddedOps(ops: string[], curLines: string[], start: number, end: number): void {
        for (let i = start; i < end; i++) {
            ops.push('+' + curLines[i]);
        }
    }

    private applyDelta(base: string, delta: string): string {
        if (!delta) return base;
        const baseLines = base.split('\n');
        const ops = delta.split('\x01');
        const result: string[] = [];
        for (const op of ops) {
            if (!op) continue;
            const type = op[0];
            const value = op.substring(1);
            if (type === '=') {
                const idx = Number.parseInt(value, 10);
                if (idx >= 0 && idx < baseLines.length) {
                    result.push(baseLines[idx]);
                }
            } else if (type === '+') {
                result.push(value);
            }
        }
        return result.join('\n');
    }

    private reconstructHtml(index: number): string {
        const entry = this.snapshots[index];
        if (entry.keyframe) {
            return entry.html;
        }
        // The head is always a keyframe (see trimHistoryToLimit), so the walk
        // back ends there at the latest.
        let keyframeIdx = index;
        while (keyframeIdx > 0 && !this.snapshots[keyframeIdx].keyframe) {
            keyframeIdx--;
        }
        let html = this.snapshots[keyframeIdx].html;
        for (let i = keyframeIdx + 1; i <= index; i++) {
            const e = this.snapshots[i];
            if (e.keyframe) {
                html = e.html;
            } else if (e.delta) {
                html = this.applyDelta(html, e.delta);
            } else {
                html = e.html;
            }
        }
        return html;
    }

    private lastReconstructedIndex = -1;
    private lastReconstructedHtml = '';

    private reconstructHtmlCached(index: number): string {
        if (this.lastReconstructedIndex === index && this.lastReconstructedHtml) {
            return this.lastReconstructedHtml;
        }
        const html = this.reconstructHtml(index);
        this.lastReconstructedIndex = index;
        this.lastReconstructedHtml = html;
        return html;
    }

    /**
     * Append the current content as a history entry. An entry's delta is
     * computed against the entry it is appended to (the one at `historyIndex`),
     * and the redo tail is dropped before that base is trusted: read from the
     * tail, the base would be a discarded future entry and the delta would
     * reconstruct on top of the wrong one.
     */
    private pushHistory(): void {
        const currentHtml = this.htmlContent();
        const lastEntry = this.snapshots[this.historyIndex];
        const lastHtml = lastEntry ? this.reconstructHtmlCached(this.historyIndex) : '';
        if (lastEntry && lastHtml === currentHtml) {
            return;
        }
        const previewData = this.buildHistoryPreview(currentHtml);

        if (this.historyIndex < this.snapshots.length - 1) {
            this.snapshots = this.snapshots.slice(0, this.historyIndex + 1);
        }

        const isKeyframe = !lastEntry || this.snapshots.length % 10 === 0;
        const delta = (!isKeyframe && lastEntry)
            ? this.computeDelta(lastHtml, currentHtml)
            : null;

        const entry: HistoryEntry = {
            html: isKeyframe ? currentHtml : '',
            delta,
            keyframe: isKeyframe,
            selection: this.captureSelection(),
            timestamp: Date.now(),
            preview: previewData.preview,
            previewLines: previewData.previewLines,
            lineCount: previewData.lineCount,
        };

        this.snapshots.push(entry);
        this.historyIndex = this.snapshots.length - 1;
        this.lastReconstructedIndex = this.historyIndex;
        this.lastReconstructedHtml = currentHtml;

        this.trimHistoryToLimit();
        this.bumpHistoryVersion();
    }

    /**
     * Drop the oldest entries past the history limit. Every entry must still
     * reconstruct the HTML it was pushed with, so the head is always a
     * keyframe: a delta about to become the head is rebuilt into a full
     * snapshot while the base it depends on is still in the stack.
     */
    private trimHistoryToLimit(): void {
        const maxEntries = Math.max(10, this.history().limit ?? DEFAULT_HISTORY_LIMIT);
        while (this.snapshots.length > maxEntries) {
            const nextHead = this.snapshots[1];
            if (!nextHead.keyframe) {
                nextHead.html = this.reconstructHtml(1);
                nextHead.keyframe = true;
                nextHead.delta = null;
            }
            this.snapshots.shift();
            this.historyIndex--;
            this.lastReconstructedIndex--;
        }
    }

    /**
     * Undo one step — mirrors `Ctrl`/`Cmd`+`Z`. Flushes a pending typing burst
     * first, so one call takes back the whole burst rather than half of it.
     * No-op at the start of the stack.
     *
     * @publicApi
     */
    undo(): void {
        this.flushPendingHistoryPush();
        if (this.historyIndex > 0) this.applyHistoryEntry(this.historyIndex - 1);
    }

    /**
     * Make `index` the current history entry: reconstruct it, write it to the
     * editable, restore its selection and tell the form. Shared by undo and
     * redo, which differ only in the direction they step.
     *
     * Rewriting innerHTML fires no `input` event, so no flag is needed to keep
     * the replay from being recorded as typing; an earlier guard flag for that
     * was set and cleared within this same synchronous call and could never be
     * observed.
     */
    private applyHistoryEntry(index: number): void {
        this.historyIndex = index;
        const entry = this.snapshots[index];
        const html = this.reconstructHtmlCached(index);
        this.htmlContent.set(html);

        if (this.editorDiv?.nativeElement) {
            this.replaceEditorHtml(html);
            this.enableTaskCheckboxes(this.editorDiv.nativeElement);
        }
        this.restoreSerializedSelection(entry.selection);

        const outputValue = this.mode() === 'markdown'
            ? this.markdownService.toMarkdown(html)
            : html;
        this.onChange(outputValue);
        this.bumpHistoryVersion();
    }

    /**
     * Redo one step — mirrors `Ctrl`+`Y` / `Ctrl`+`Shift`+`Z`. No-op at the end
     * of the stack.
     *
     * @publicApi
     */
    redo(): void {
        this.flushPendingHistoryPush();
        if (this.historyIndex < this.snapshots.length - 1) this.applyHistoryEntry(this.historyIndex + 1);
    }

    private scheduleDebouncedHistoryPush(): void {
        const delay = Math.max(0, this.history().debounceMs ?? DEFAULT_HISTORY_DEBOUNCE_MS);
        if (this.historyDebounceTimer) {
            clearTimeout(this.historyDebounceTimer);
        }
        this.historyDebounceTimer = setTimeout(() => {
            this.historyDebounceTimer = null;
            this.pushHistory();
        }, delay);
    }

    /** Flush any pending debounced history push as one entry (addon host surface). */
    flushPendingHistoryPush(): void {
        if (!this.historyDebounceTimer) {
            return;
        }
        clearTimeout(this.historyDebounceTimer);
        this.historyDebounceTimer = null;
        this.pushHistory();
    }

    /** Read-only projection of the history stack, oldest first (addon host surface). */
    historyEntries(): readonly RichTextHistoryEntrySnapshot[] {
        this.historyVersion();
        return this.snapshots.map((entry, index) => ({
            index,
            timestamp: entry.timestamp,
            preview: entry.preview,
            previewLines: entry.previewLines,
            lineCount: entry.lineCount,
        }));
    }

    /** Index of the entry the editor currently reflects (addon host surface). */
    currentHistoryIndex(): number {
        this.historyVersion();
        return this.historyIndex;
    }

    /** Reconstruct a history entry's HTML + Markdown (addon host surface). */
    reconstructHistoryEntry(index: number): { html: string; markdown: string } | null {
        if (index < 0 || index >= this.snapshots.length) {
            return null;
        }
        const html = this.reconstructHtmlCached(index);
        return { html, markdown: this.markdownService.toMarkdown(html) };
    }

    /**
     * The single choke point every history-stack change already passes through,
     * so {@link historyChange} rides along with the version bump rather than
     * needing its own call at each mutation site.
     */
    private bumpHistoryVersion(): void {
        this._historyVersion.update(v => v + 1);
        this.historyChange.emit({
            canUndo: this.historyIndex > 0,
            canRedo: this.historyIndex < this.snapshots.length - 1,
        });
    }

    private buildHistoryPreview(html: string): { preview: string; previewLines: string[]; lineCount: number } {
        const blockAware = html
            .replaceAll(/<br\s*\/?>/gi, '\n')
            .replaceAll(/<\/(p|div|li|h[1-6]|blockquote|pre|tr)>/gi, '\n')
            .replaceAll(/<li[^>]*>/gi, '• ');
        const plain = this.sanitizer.stripTags(blockAware);
        const lines = plain
            .split('\n')
            .map(line => line.replaceAll(/<\/?[^>]{1,4096}>/g, '').replaceAll(/\s{1,4096}/g, ' ').trim())
            .filter(Boolean);
        const safeLines = lines.length ? lines : ['(empty)'];
        return {
            preview: safeLines.join(' ').slice(0, 120),
            previewLines: safeLines.slice(0, 3),
            lineCount: safeLines.length,
        };
    }

    private captureSelection(): SerializedSelection | null {
        const editor = this.getEditorElement();
        const selection = this.document.getSelection();
        if (!editor || !selection || selection.rangeCount === 0) {
            return null;
        }

        const range = selection.getRangeAt(0);
        if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) {
            return null;
        }

        return {
            startPath: this.getNodePath(editor, range.startContainer),
            startOffset: range.startOffset,
            endPath: this.getNodePath(editor, range.endContainer),
            endOffset: range.endOffset,
        };
    }

    private restoreSerializedSelection(serialized: SerializedSelection | null): void {
        if (!serialized) {
            return;
        }
        const editor = this.getEditorElement();
        const selection = this.document.getSelection();
        if (!editor || !selection) {
            return;
        }

        const startNode = this.resolveNodePath(editor, serialized.startPath);
        const endNode = this.resolveNodePath(editor, serialized.endPath);
        if (!startNode || !endNode) {
            return;
        }

        const startOffset = this.clampNodeOffset(startNode, serialized.startOffset);
        const endOffset = this.clampNodeOffset(endNode, serialized.endOffset);
        const range = this.document.createRange();
        range.setStart(startNode, startOffset);
        range.setEnd(endNode, endOffset);
        selection.removeAllRanges();
        selection.addRange(range);
    }

    private getNodePath(root: Node, node: Node): number[] {
        const path: number[] = [];
        let current: Node | null = node;
        while (current && current !== root) {
            const parentNode: Node | null = current.parentNode;
            if (!parentNode) {
                return [];
            }
            path.unshift(Array.prototype.indexOf.call(parentNode.childNodes, current));
            current = parentNode;
        }
        return path;
    }

    private resolveNodePath(root: Node, path: number[]): Node | null {
        let current: Node = root;
        for (const index of path) {
            const next = current.childNodes.item(index);
            if (!next) {
                return null;
            }
            current = next;
        }
        return current;
    }

    private clampNodeOffset(node: Node, desiredOffset: number): number {
        if (node.nodeType === Node.TEXT_NODE) {
            return Math.max(0, Math.min(desiredOffset, node.textContent?.length ?? 0));
        }
        return Math.max(0, Math.min(desiredOffset, node.childNodes.length));
    }

    /**
     * Release every `document` listener a table drag can arm.
     *
     * A drag left mid-flight — the editor torn down by a nav click, a closing
     * dialog, a tab switch, before the pointer is released — otherwise leaves a
     * listener behind pinning the whole component alive. A touch resize left like
     * that is worse than a leak: it cancels `touchmove`, so the page would stop
     * scrolling under that finger.
     *
     * The mouse cell-select pair is removed by the SAME bound reference it was
     * added with.
     */
    private releaseTableDragListeners(): void {
        this.tableResizeCleanup?.();
        this.tableResizeCleanup = null;
        this.tableCellDragCleanup?.();
        this.tableCellDragCleanup = null;
        this.document.removeEventListener('mousemove', this.onTableCellSelectMoveBound);
        this.document.removeEventListener('mouseup', this.onTableCellSelectUpBound);

        // Cleared so a handler that fires between removal and teardown cannot
        // act on a half-destroyed component.
        this.tableResizeState = null;
        this.tableCellSelecting = false;
        this.tableCellSelectAnchor = null;
    }

    /**
     * Repaint the caret's code block after {@link codeHighlightDebounceMs} of
     * quiet. A debounce of 0 repaints inline.
     */
    private scheduleCodeHighlight(): void {
        this.cancelPendingCodeHighlight();
        const delay = this.codeHighlightDebounceMs();
        if (delay <= 0) {
            this.highlightCaretCodeBlock();
            return;
        }
        this.codeHighlightTimer = setTimeout(() => {
            this.codeHighlightTimer = null;
            this.highlightCaretCodeBlock();
        }, delay);
    }

    private cancelPendingCodeHighlight(): void {
        if (this.codeHighlightTimer !== null) {
            clearTimeout(this.codeHighlightTimer);
            this.codeHighlightTimer = null;
        }
    }

    /**
     * Repaint the one code block the caret is in.
     *
     * The caret's block alone, not the document: a repaint replaces every node
     * in the block, and doing that to a block the author is not in would detach
     * whatever else held a reference to it for no visible gain. A wholesale
     * load repaints everything, through {@link replaceEditorHtml}.
     *
     * Nothing here touches the history or the value. The spans are decoration:
     * `readContentFromEditor` unwraps them before anything reads the document,
     * so typing in a code block produces the same value it always did, and an
     * undo step never has a repaint of its own to step through.
     */
    private highlightCaretCodeBlock(): void {
        const editor = this.editorDiv?.nativeElement;
        if (!editor || this.isDisabled() || this.readonly()) return;
        const selection = this.document.getSelection();
        if (!selection || selection.rangeCount === 0) return;

        const start = selection.getRangeAt(0).startContainer;
        const node = start.nodeType === Node.TEXT_NODE ? start.parentElement : (start as HTMLElement);
        const code = node?.closest<HTMLElement>('pre > code');
        if (!code || !editor.contains(code)) return;

        highlightCodeElementKeepingCaret(code, languageOfCodeElement(code), selection);
    }

    ngOnDestroy(): void {
        this.shortcutHandle?.unregister();
        this.shortcutHandle = null;
        if (this.historyDebounceTimer) {
            clearTimeout(this.historyDebounceTimer);
            this.historyDebounceTimer = null;
        }
        if (this.inputModeRestoreTimer !== null) {
            clearTimeout(this.inputModeRestoreTimer);
            this.inputModeRestoreTimer = null;
        }
        this.releaseTableDragListeners();
        this.cancelPendingFind();
        this.teardownFindOverlay();
        this.closeTableContextMenu();
        this.removeFloatingScrollListener();
    }
}

/** The last child element of `parent` whose tag is `tagName`, or null. */
function lastChildTagged(parent: Element, tagName: string): Element | null {
    for (let child = parent.lastElementChild; child; child = child.previousElementSibling) {
        if (child.nodeName === tagName) return child;
    }
    return null;
}

/** How many zero-width anchors sit before `offset` in `text`. */
function countZeroWidthBefore(text: string, offset: number): number {
    let count = 0;
    for (let i = 0; i < offset && i < text.length; i++) {
        if (text[i] === '​') count++;
    }
    return count;
}

/** Where `offset` in `node` lands once that node's zero-width anchors are gone. */
function offsetAfterSweep(node: Node, offset: number, before: ReadonlyMap<Text, string>): number {
    const original = before.get(node as Text);
    if (original === undefined) return offset;
    const removed = countZeroWidthBefore(original, offset);
    return Math.max(0, offset - removed);
}
