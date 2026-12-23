import { Routes } from '@angular/router';

export const DEMO_ROUTES: Routes = [
  // Default / Introduction
  { path: '', loadComponent: () => import('./demos/introduction.component').then(m => m.IntroductionComponent) },

  // Feedback
  { path: 'alert', loadComponent: () => import('./demos/feedback/alert-demo.component').then(m => m.AlertDemoComponent) },
  { path: 'banner', loadComponent: () => import('./demos/feedback/banner-demo.component').then(m => m.BannerDemoComponent) },
  { path: 'result', loadComponent: () => import('./demos/feedback/result-demo.component').then(m => m.ResultDemoComponent) },
  { path: 'error-page', loadComponent: () => import('./demos/feedback/error-page-demo.component').then(m => m.ErrorPageDemoComponent) },
  { path: 'progress', loadComponent: () => import('./demos/feedback/progress-demo.component').then(m => m.ProgressDemoComponent) },
  { path: 'result', loadComponent: () => import('./demos/feedback/result-demo.component').then(m => m.ResultDemoComponent) },
  { path: 'error-page', loadComponent: () => import('./demos/feedback/error-page-demo.component').then(m => m.ErrorPageDemoComponent) },
  { path: 'skeleton', loadComponent: () => import('./demos/feedback/skeleton-demo.component').then(m => m.SkeletonDemoComponent) },
  { path: 'spinner', loadComponent: () => import('./demos/feedback/spinner-demo.component').then(m => m.SpinnerDemoComponent) },
  { path: 'toast', loadComponent: () => import('./demos/feedback/toast-demo.component').then(m => m.ToastDemoComponent) },

  // Inputs
  { path: 'buttons', loadComponent: () => import('./demos/inputs/button-demo.component').then(m => m.ButtonDemoComponent) },
  { path: 'input', loadComponent: () => import('./demos/inputs/input-demo.component').then(m => m.InputDemoComponent) },
  { path: 'checkbox', loadComponent: () => import('./demos/inputs/checkbox-demo.component').then(m => m.CheckboxDemoComponent) },
  { path: 'radio-group', loadComponent: () => import('./demos/inputs/radio-group-demo.component').then(m => m.RadioGroupDemoComponent) },
  { path: 'textarea', loadComponent: () => import('./demos/inputs/textarea-demo.component').then(m => m.TextareaDemoComponent) },
  { path: 'toggle', loadComponent: () => import('./demos/inputs/toggle-demo.component').then(m => m.ToggleDemoComponent) },
  { path: 'switch', loadComponent: () => import('./demos/inputs/switch-demo.component').then(m => m.SwitchDemoComponent) },
  { path: 'toggle-group', loadComponent: () => import('./demos/inputs/toggle-group-demo.component').then(m => m.ToggleGroupDemoComponent) },
  { path: 'slider', loadComponent: () => import('./demos/inputs/slider-demo.component').then(m => m.SliderDemoComponent) },
  { path: 'select', loadComponent: () => import('./demos/inputs/select-demo.component').then(m => m.SelectDemoComponent) },
  { path: 'input-otp', loadComponent: () => import('./demos/inputs/input-otp-demo.component').then(m => m.InputOtpDemoComponent) },
  { path: 'calendar', loadComponent: () => import('./demos/inputs/calendar-demo.component').then(m => m.CalendarDemoComponent) },
  { path: 'date-picker', loadComponent: () => import('./demos/inputs/date-picker-demo.component').then(m => m.DatePickerDemoComponent) },
  { path: 'input-mask', loadComponent: () => import('./demos/inputs/input-mask-demo.component').then(m => m.InputMaskDemoComponent) },
  { path: 'split-button', loadComponent: () => import('./demos/inputs/split-button-demo.component').then(m => m.SplitButtonDemoComponent) },
  { path: 'chip-list', loadComponent: () => import('./demos/inputs/chip-list-demo.component').then(m => m.ChipListDemoComponent) },
  { path: 'rating', loadComponent: () => import('./demos/inputs/rating-demo.component').then(m => m.RatingDemoComponent) },
  { path: 'button-group', loadComponent: () => import('./demos/inputs/button-group-demo.component').then(m => m.ButtonGroupDemoComponent) },
  { path: 'input-group', loadComponent: () => import('./demos/inputs/input-group-demo.component').then(m => m.InputGroupDemoComponent) },
  { path: 'field', loadComponent: () => import('./demos/inputs/field-demo.component').then(m => m.FieldDemoComponent) },
  { path: 'native-select', loadComponent: () => import('./demos/inputs/native-select-demo.component').then(m => m.NativeSelectDemoComponent) },
  { path: 'label', loadComponent: () => import('./demos/inputs/label-demo.component').then(m => m.LabelDemoComponent) },
  { path: 'autocomplete', loadComponent: () => import('./demos/inputs/autocomplete-demo.component').then(m => m.AutocompleteDemoComponent) },
  { path: 'tree-select', loadComponent: () => import('./demos/inputs/tree-select-demo.component').then(m => m.TreeSelectDemoComponent) },
  { path: 'query-builder', loadComponent: () => import('./demos/inputs/query-builder-demo.component').then(m => m.QueryBuilderDemoComponent) },
  { path: 'duration-input', loadComponent: () => import('./demos/inputs/duration-input-demo.component').then(m => m.DurationInputDemoComponent) },
  { path: 'currency-input', loadComponent: () => import('./demos/inputs/currency-input-demo.component').then(m => m.CurrencyInputDemoComponent) },
  { path: 'time-picker', loadComponent: () => import('./demos/inputs/time-picker-demo.component').then(m => m.TimePickerDemoComponent) },
  { path: 'signature-pad', loadComponent: () => import('./demos/inputs/signature-pad-demo.component').then(m => m.SignaturePadDemoComponent) },
  { path: 'number-input', loadComponent: () => import('./demos/inputs/number-input-demo.component').then(m => m.NumberInputDemoComponent) },
  { path: 'phone-input', loadComponent: () => import('./demos/inputs/phone-input-demo.component').then(m => m.PhoneInputDemoComponent) },
  { path: 'form', loadComponent: () => import('./demos/inputs/form-demo.component').then(m => m.FormDemoComponent) },
  { path: 'sortable', loadComponent: () => import('./demos/inputs/sortable-demo.component').then(m => m.SortableDemoComponent) },
  { path: 'color-picker', loadComponent: () => import('./demos/inputs/color-picker-demo.component').then(m => m.ColorPickerDemoComponent) },
  { path: 'eyedropper', loadComponent: () => import('./demos/inputs/eyedropper-demo.component').then(m => m.EyedropperDemoComponent) },
  { path: 'image-extract', loadComponent: () => import('./demos/inputs/image-extract-demo.component').then(m => m.ImageExtractDemoComponent) },
  { path: 'emoji-picker', loadComponent: () => import('./demos/inputs/emoji-picker-demo.component').then(m => m.EmojiPickerDemoComponent) },
  { path: 'file-upload', loadComponent: () => import('./demos/inputs/file-upload-demo.component').then(m => m.FileUploadDemoComponent) },
  { path: 'rich-text-editor', loadComponent: () => import('./demos/inputs/rich-text-editor-demo.component').then(m => m.RichTextEditorDemoComponent) },
  { path: 'rich-text-editor-addons', loadComponent: () => import('./demos/inputs/rich-text-editor-addons-demo.component').then(m => m.RichTextEditorAddonsDemoComponent) },
  { path: 'rich-text-actions', loadComponent: () => import('./demos/inputs/rich-text-actions-demo.component').then(m => m.RichTextActionsDemoComponent) },
  { path: 'rich-text-view', loadComponent: () => import('./demos/inputs/rich-text-view-demo.component').then(m => m.RichTextViewDemoComponent) },
  { path: 'field-mapper', loadComponent: () => import('./demos/inputs/field-mapper-demo.component').then(m => m.FieldMapperDemoComponent) },

  // Overlay
  { path: 'dialog', loadComponent: () => import('./demos/overlay/dialog-demo.component').then(m => m.DialogDemoComponent) },
  { path: 'editor-in-dialog', loadComponent: () => import('./demos/overlay/editor-in-dialog-demo.component').then(m => m.EditorInDialogDemoComponent) },
  { path: 'tooltip', loadComponent: () => import('./demos/overlay/tooltip-demo.component').then(m => m.TooltipDemoComponent) },
  { path: 'dropdown-menu', loadComponent: () => import('./demos/overlay/dropdown-menu-demo.component').then(m => m.DropdownMenuDemoComponent) },
  { path: 'popover', loadComponent: () => import('./demos/overlay/popover-demo.component').then(m => m.PopoverDemoComponent) },
  { path: 'sheet', loadComponent: () => import('./demos/overlay/sheet-demo.component').then(m => m.SheetDemoComponent) },
  { path: 'alert-dialog', loadComponent: () => import('./demos/overlay/alert-dialog-demo.component').then(m => m.AlertDialogDemoComponent) },
  { path: 'context-menu', loadComponent: () => import('./demos/overlay/context-menu-demo.component').then(m => m.ContextMenuDemoComponent) },
  { path: 'drawer', loadComponent: () => import('./demos/overlay/drawer-demo.component').then(m => m.DrawerDemoComponent) },
  { path: 'hover-card', loadComponent: () => import('./demos/overlay/hover-card-demo.component').then(m => m.HoverCardDemoComponent) },
  { path: 'command', loadComponent: () => import('./demos/overlay/command-demo.component').then(m => m.CommandDemoComponent) },
  { path: 'speed-dial', loadComponent: () => import('./demos/overlay/speed-dial-demo.component').then(m => m.SpeedDialDemoComponent) },
  { path: 'shortcut-bindings-dialog', loadComponent: () => import('./demos/overlay/shortcut-bindings-dialog-demo.component').then(m => m.ShortcutBindingsDialogDemoComponent) },

  // Navigation
  { path: 'tabs', loadComponent: () => import('./demos/navigation/tabs-demo.component').then(m => m.TabsDemoComponent) },
  { path: 'stepper', loadComponent: () => import('./demos/navigation/stepper-demo.component').then(m => m.StepperDemoComponent) },
  { path: 'pagination', loadComponent: () => import('./demos/navigation/pagination-demo.component').then(m => m.PaginationDemoComponent) },
  { path: 'menubar', loadComponent: () => import('./demos/navigation/menubar-demo.component').then(m => m.MenubarDemoComponent) },
  { path: 'navigation-menu', loadComponent: () => import('./demos/navigation/navigation-menu-demo.component').then(m => m.NavigationMenuDemoComponent) },

  // Layout
  { path: 'scroll-area', loadComponent: () => import('./demos/layout/scroll-area-demo.component').then(m => m.ScrollAreaDemoComponent) },
  { path: 'page-header', loadComponent: () => import('./demos/layout/page-header-demo.component').then(m => m.PageHeaderDemoComponent) },
  { path: 'masonry', loadComponent: () => import('./demos/layout/masonry-demo.component').then(m => m.MasonryDemoComponent) },
  { path: 'aspect-ratio', loadComponent: () => import('./demos/layout/aspect-ratio-demo.component').then(m => m.AspectRatioDemoComponent) },
  { path: 'resizable', loadComponent: () => import('./demos/layout/resizable-demo.component').then(m => m.ResizableDemoComponent) },
  { path: 'sidebar', loadComponent: () => import('./demos/layout/sidebar-demo.component').then(m => m.SidebarDemoComponent) },
  { path: 'bento-grid', loadComponent: () => import('./demos/layout/bento-grid-demo.component').then(m => m.BentoGridDemoComponent) },
  { path: 'virtual-scroll', loadComponent: () => import('./demos/layout/virtual-scroll-demo.component').then(m => m.VirtualScrollDemoComponent) },
  { path: 'infinite-canvas', loadComponent: () => import('./demos/layout/infinite-canvas-demo.component').then(m => m.InfiniteCanvasDemoComponent) },
  { path: 'infinite-canvas-stress', loadComponent: () => import('./demos/layout/infinite-canvas-stress-demo.component').then(m => m.InfiniteCanvasStressDemoComponent) },
  // The node editor is the canvas's edit mode, and shares its page. Kept as a
  // redirect because the old route is linked from released docs and llms.txt.
  { path: 'node-editor', redirectTo: 'infinite-canvas', pathMatch: 'full' },
  { path: 'comparison-slider', loadComponent: () => import('./demos/layout/comparison-slider-demo.component').then(m => m.ComparisonSliderDemoComponent) },
  { path: 'collapsible', loadComponent: () => import('./demos/layout/collapsible-demo.component').then(m => m.CollapsibleDemoComponent) },

  // Charts
  { path: 'charts', loadComponent: () => import('./demos/charts/charts-demo.component').then(m => m.ChartsDemoComponent) },

  // Data Display
  { path: 'card', loadComponent: () => import('./demos/data-display/card-demo.component').then(m => m.CardDemoComponent) },
  { path: 'badge', loadComponent: () => import('./demos/data-display/badge-demo.component').then(m => m.BadgeDemoComponent) },
  { path: 'avatar', loadComponent: () => import('./demos/data-display/avatar-demo.component').then(m => m.AvatarDemoComponent) },
  { path: 'table', loadComponent: () => import('./demos/data-display/table-demo.component').then(m => m.TableDemoComponent) },
  { path: 'accordion', loadComponent: () => import('./demos/data-display/accordion-demo.component').then(m => m.AccordionDemoComponent) },
  { path: 'card-accordion', loadComponent: () => import('./demos/data-display/card-accordion-demo.component').then(m => m.CardAccordionDemoComponent) },
  { path: 'breadcrumb', loadComponent: () => import('./demos/data-display/breadcrumb-demo.component').then(m => m.BreadcrumbDemoComponent) },
  { path: 'carousel', loadComponent: () => import('./demos/data-display/carousel-demo.component').then(m => m.CarouselDemoComponent) },
  { path: 'code-block', loadComponent: () => import('./demos/data-display/code-block-demo.component').then(m => m.CodeBlockDemoComponent) },
  { path: 'tree-view', loadComponent: () => import('./demos/data-display/tree-view-demo.component').then(m => m.TreeViewDemoComponent) },
  { path: 'timeline', loadComponent: () => import('./demos/data-display/timeline-demo.component').then(m => m.TimelineDemoComponent) },
  { path: 'empty', loadComponent: () => import('./demos/data-display/empty-demo.component').then(m => m.EmptyDemoComponent) },
  { path: 'stat-card', loadComponent: () => import('./demos/data-display/stat-card-demo.component').then(m => m.StatCardDemoComponent) },
  { path: 'kbd', loadComponent: () => import('./demos/data-display/kbd-demo.component').then(m => m.KbdDemoComponent) },
  { path: 'separator', loadComponent: () => import('./demos/data-display/separator-demo.component').then(m => m.SeparatorDemoComponent) },
  { path: 'number-ticker', loadComponent: () => import('./demos/data-display/number-ticker-demo.component').then(m => m.NumberTickerDemoComponent) },
  { path: 'data-list', loadComponent: () => import('./demos/data-display/data-list-demo.component').then(m => m.DataListDemoComponent) },
  { path: 'stat-card', loadComponent: () => import('./demos/data-display/stat-card-demo.component').then(m => m.StatCardDemoComponent) },
  { path: 'data-table', loadComponent: () => import('./demos/data-display/data-table-demo.component').then(m => m.DataTableDemoComponent) },
  { path: 'icon', loadComponent: () => import('./demos/data-display/icon-demo.component').then(m => m.IconDemoComponent) },
  { path: 'file-viewer', loadComponent: () => import('./demos/data-display/file-viewer-demo.component').then(m => m.FileViewerDemoComponent) },
  { path: 'pdf-readable-compare', loadComponent: () => import('./demos/data-display/pdf-readable-compare-demo.component').then(m => m.PdfReadableCompareDemoComponent) },
  { path: 'component-outlet', loadComponent: () => import('./demos/data-display/component-outlet-demo.component').then(m => m.ComponentOutletDemoComponent) },
  { path: 'copy-to', loadComponent: () => import('./demos/data-display/copy-to-demo.component').then(m => m.CopyToDemoComponent) },
  { path: 'context-menu-attach', loadComponent: () => import('./demos/data-display/context-menu-attach-demo.component').then(m => m.ContextMenuAttachDemoComponent) },
  { path: 'tree-context-menu', loadComponent: () => import('./demos/data-display/tree-context-menu-demo.component').then(m => m.TreeContextMenuDemoComponent) },
  { path: 'table-context-menu', loadComponent: () => import('./demos/data-display/table-context-menu-demo.component').then(m => m.TableContextMenuDemoComponent) },
  { path: 'data-table-context-menu', loadComponent: () => import('./demos/data-display/data-table-context-menu-demo.component').then(m => m.DataTableContextMenuDemoComponent) },

  // Animations
  { path: 'animations', loadComponent: () => import('./demos/animations/animations-demo.component').then(m => m.AnimationsDemoComponent) },
  { path: 'confetti', loadComponent: () => import('./demos/animations/confetti-demo.component').then(m => m.ConfettiDemoComponent) },

  // Patterns
  { path: 'scheduler', loadComponent: () => import('./demos/patterns/scheduler-demo.component').then(m => m.SchedulerDemoComponent) },
  { path: 'kanban', loadComponent: () => import('./demos/patterns/kanban-demo.component').then(m => m.KanbanDemoComponent) },
  { path: 'chat', loadComponent: () => import('./demos/patterns/chat-demo.component').then(m => m.ChatDemoComponent) },
  { path: 'dock', loadComponent: () => import('./demos/patterns/dock-demo.component').then(m => m.DockDemoComponent) },
  { path: 'tour', loadComponent: () => import('./demos/patterns/tour-demo.component').then(m => m.TourDemoComponent) },
  { path: 'page-builder', loadComponent: () => import('./demos/patterns/page-builder-demo.component').then(m => m.PageBuilderDemoComponent) },
  { path: 'page-renderer', loadComponent: () => import('./demos/patterns/page-renderer-demo.component').then(m => m.PageRendererDemoComponent) },

  // Blocks
  { path: 'login', loadComponent: () => import('./demos/blocks/login-block-demo.component').then(m => m.LoginBlockDemoComponent) },
  { path: 'dashboard', loadComponent: () => import('./demos/blocks/dashboard-block-demo.component').then(m => m.DashboardBlockDemoComponent) },
  { path: 'settings-profile', loadComponent: () => import('./demos/blocks/settings-profile-block-demo.component').then(m => m.SettingsProfileBlockDemoComponent) },
  { path: 'pricing', loadComponent: () => import('./demos/blocks/pricing-block-demo.component').then(m => m.PricingBlockDemoComponent) },
  { path: 'signup', loadComponent: () => import('./demos/blocks/signup-block-demo.component').then(m => m.SignupBlockDemoComponent) },
  { path: 'forgot-password', loadComponent: () => import('./demos/blocks/forgot-password-block-demo.component').then(m => m.ForgotPasswordBlockDemoComponent) },
  { path: 'settings-account', loadComponent: () => import('./demos/blocks/settings-account-block-demo.component').then(m => m.SettingsAccountBlockDemoComponent) },
  { path: 'hero', loadComponent: () => import('./demos/blocks/hero-block-demo.component').then(m => m.HeroBlockDemoComponent) },
  { path: 'features', loadComponent: () => import('./demos/blocks/features-block-demo.component').then(m => m.FeaturesBlockDemoComponent) },
  { path: 'faq', loadComponent: () => import('./demos/blocks/faq-block-demo.component').then(m => m.FaqBlockDemoComponent) },


  // Composed patterns. Each one is compiled verbatim by the `recipes` e2e spec.
  {
    path: 'recipes',
    loadComponent: () => import('./docs/recipes.component').then(m => m.RecipesComponent),
  },

  // Visual front end for the four theming CLI commands. The CSS it emits is
  // byte-identical to what they write — see packages/cli/scripts/theme-parity.spec.ts.
  {
    path: 'theme-playground',
    loadComponent: () =>
      import('./docs/theme-playground.component').then(m => m.ThemePlaygroundComponent),
  },

  // Generated documentation — one page for EVERY registry component, including
  // the 62 that share a demo route (all charts on /charts, all text effects on
  // /animations, the rich-text addons on the editor page) and therefore have no
  // page of their own. Driven entirely by `component-docs.json`.
  {
    path: 'docs/:name',
    loadComponent: () => import('./docs/docs-page.component').then(m => m.DocsPageComponent),
  },

  { path: 'diff-viewer', loadComponent: () => import('./demos/data-display/diff-viewer-demo.component').then(m => m.DiffViewerDemoComponent) },
  { path: 'form-renderer', loadComponent: () => import('./demos/inputs/form-renderer-demo.component').then(m => m.FormRendererDemoComponent) },

  // Wildcard
  { path: '**', redirectTo: '' },
];
