import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { Meta, StoryObj, applicationConfig, moduleMetadata } from '@storybook/angular';
import { provideRouter, RouterOutlet } from '@angular/router';
import {
  SidebarComponent,
  SidebarProviderComponent,
  SidebarHeaderComponent,
  SidebarContentComponent,
  SidebarFooterComponent,
  SidebarGroupComponent,
  SidebarGroupLabelComponent,
  SidebarGroupContentComponent,
  SidebarMenuComponent,
  SidebarMenuItemComponent,
  SidebarMenuButtonComponent,
  SidebarMenuLinkComponent,
  SidebarMenuSubComponent,
  SidebarMenuSubItemComponent,
  SidebarMenuSubButtonComponent,
  SidebarMenuSubTriggerComponent,
  SidebarMenuActionComponent,
  SidebarMenuBadgeComponent,
  SidebarMenuSkeletonComponent,
  SidebarRailComponent,
  SidebarTriggerComponent,
  SidebarInsetComponent,
  SidebarSeparatorComponent,
  SidebarService,
} from './';

/**
 * Test-scaffolding helper: forces the shared `SidebarService` (provided by
 * the nearest `ui-sidebar-provider` ancestor) into the collapsed state so the
 * `collapseMode` stories render collapsed without requiring a click on the
 * trigger. Not a shipped component.
 */
@Component({
  selector: 'story-force-collapsed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-content />`,
  host: { class: 'contents' },
})
class ForceCollapsedDemoComponent {
  private readonly service = inject(SidebarService);

  constructor() {
    this.service.isCollapsed.set(true);
  }
}

/** Test-scaffolding route target for the RouterNavigation story. Not a shipped component. */
@Component({
  selector: 'story-route-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="p-4 text-sm text-muted-foreground">Routed page: {{ name }}</div>`,
})
class RoutePageDemoComponent {
  name = 'home';
}

// Every input is exposed as an interactive control (argTypes) with a sensible
// default (args); the Playground binds all of them so the Controls panel drives
// the live component. Dedicated stories below capture each distinct visual mode.
const meta: Meta<SidebarComponent> = {
  title: 'UI/Sidebar',
  component: SidebarComponent,
  tags: ['autodocs'],
  argTypes: {
    side: {
      control: 'select',
      options: ['left', 'right'],
      description: 'Which edge of the viewport the sidebar docks to.',
    },
    variant: {
      control: 'select',
      options: ['sidebar', 'floating', 'inset'],
      description: 'Structural style variant, reserved as a styling hook for consumers.',
    },
    collapsible: {
      control: 'boolean',
      description: 'Whether consumers may wire a collapse/expand toggle for this sidebar.',
    },
    collapseMode: {
      control: 'select',
      options: ['icon', 'hidden'],
      description: 'Width the sidebar collapses to once SidebarService reports collapsed: a narrow icon rail, or fully hidden.',
    },
    class: { control: 'text', description: 'Extra classes merged onto the host aside element.' },
    locale: {
      control: 'select',
      options: ['en', 'he', 'ar', 'de', 'fr', 'es', 'ja', 'zh', 'ru', 'pt'],
      description: 'Locale key for the mobile sheet\'s "Close sidebar" name. `ui-sidebar-trigger` ("Toggle sidebar") and `ui-sidebar-rail` ("Expand/Collapse sidebar") each take their own `locale`; the stories bind this one control to all three. Unset, each follows the app-wide `UI_LOCALE_ID`.',
    },
  },
  args: {
    side: 'left',
    variant: 'sidebar',
    collapsible: true,
    collapseMode: 'icon',
    class: '',
    locale: 'en',
  },
  decorators: [
    moduleMetadata({
      imports: [
        SidebarComponent,
        SidebarProviderComponent,
        SidebarHeaderComponent,
        SidebarContentComponent,
        SidebarFooterComponent,
        SidebarGroupComponent,
        SidebarGroupLabelComponent,
        SidebarGroupContentComponent,
        SidebarMenuComponent,
        SidebarMenuItemComponent,
        SidebarMenuButtonComponent,
        SidebarMenuLinkComponent,
        SidebarMenuSubComponent,
        SidebarMenuSubItemComponent,
        SidebarMenuSubButtonComponent,
        SidebarMenuSubTriggerComponent,
        SidebarMenuActionComponent,
        SidebarMenuBadgeComponent,
        SidebarMenuSkeletonComponent,
        SidebarRailComponent,
        SidebarTriggerComponent,
        SidebarInsetComponent,
        SidebarSeparatorComponent,
        ForceCollapsedDemoComponent,
        RouterOutlet,
      ],
    }),
  ],
};

export default meta;
type Story = StoryObj<SidebarComponent>;

const SIDEBAR_HEADER = `
  <ui-sidebar-header>
    <ui-sidebar-menu>
      <ui-sidebar-menu-item>
        <ui-sidebar-menu-button size="lg" [class]="'data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground'">
          <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-4"><path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/></svg>
          </div>
          <div class="grid flex-1 text-left text-sm leading-tight">
            <span class="truncate font-semibold">Acme Inc</span>
            <span class="truncate text-xs">Enterprise</span>
          </div>
        </ui-sidebar-menu-button>
      </ui-sidebar-menu-item>
    </ui-sidebar-menu>
  </ui-sidebar-header>`;

const SIDEBAR_CONTENT_GROUPS = `
  <ui-sidebar-content>
    <ui-sidebar-group>
      <ui-sidebar-group-label>Platform</ui-sidebar-group-label>
      <ui-sidebar-group-content>
        <ui-sidebar-menu>
          <ui-sidebar-menu-item>
            <ui-sidebar-menu-button tooltip="Playground">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><line x1="9" x2="9" y1="3" y2="21"/></svg>
              <span>Playground</span>
            </ui-sidebar-menu-button>
          </ui-sidebar-menu-item>
          <ui-sidebar-menu-item>
            <ui-sidebar-menu-button tooltip="Models">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
              <span>Models</span>
            </ui-sidebar-menu-button>
          </ui-sidebar-menu-item>
        </ui-sidebar-menu>
      </ui-sidebar-group-content>
    </ui-sidebar-group>
    <ui-sidebar-separator></ui-sidebar-separator>
    <ui-sidebar-group>
      <ui-sidebar-group-label>Projects</ui-sidebar-group-label>
      <ui-sidebar-group-content>
        <ui-sidebar-menu>
          <ui-sidebar-menu-item>
            <ui-sidebar-menu-button>
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
              <span>Design Engineering</span>
            </ui-sidebar-menu-button>
          </ui-sidebar-menu-item>
        </ui-sidebar-menu>
      </ui-sidebar-group-content>
    </ui-sidebar-group>
  </ui-sidebar-content>`;

const SIDEBAR_FOOTER = `
  <ui-sidebar-footer>
    <ui-sidebar-menu>
      <ui-sidebar-menu-item>
        <ui-sidebar-menu-button>
          <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-accent text-sidebar-accent-foreground">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          </div>
          <div class="grid flex-1 text-left text-sm leading-tight">
            <span class="truncate font-semibold">shadcn</span>
            <span class="truncate text-xs">m@example.com</span>
          </div>
        </ui-sidebar-menu-button>
      </ui-sidebar-menu-item>
    </ui-sidebar-menu>
  </ui-sidebar-footer>`;

const SIDEBAR_INSET = `
  <ui-sidebar-inset>
    <header class="flex h-16 shrink-0 items-center gap-2 transition-[width,height] ease-linear group-has-[[data-collapsible=icon]]/sidebar-wrapper:h-12 border-b px-4">
      <div class="flex items-center gap-2">
        <ui-sidebar-trigger class="-ml-1" [locale]="locale"></ui-sidebar-trigger>
      </div>
    </header>
    <div class="flex flex-1 flex-col gap-4 p-4 pt-0">
      <div class="min-h-[100vh] flex-1 rounded-xl bg-muted/50 md:min-h-min p-4">
        Content Area
      </div>
    </div>
  </ui-sidebar-inset>`;

const SIDEBAR_TAG = `
    <ui-sidebar [side]="side" [variant]="variant" [collapsible]="collapsible" [collapseMode]="collapseMode" [class]="class" [locale]="locale">
      ${SIDEBAR_HEADER}
      ${SIDEBAR_CONTENT_GROUPS}
      ${SIDEBAR_FOOTER}
    </ui-sidebar>`;

const TEMPLATE = `
  <ui-sidebar-provider>
    ${SIDEBAR_TAG}
    ${SIDEBAR_INSET}
  </ui-sidebar-provider>`;

const RTL_TEMPLATE = `
  <div dir="rtl">
    <ui-sidebar-provider>
      ${SIDEBAR_TAG}
      ${SIDEBAR_INSET}
    </ui-sidebar-provider>
  </div>`;

const COLLAPSED_TEMPLATE = `
  <ui-sidebar-provider>
    <story-force-collapsed>
      ${SIDEBAR_TAG}
    </story-force-collapsed>
    ${SIDEBAR_INSET}
  </ui-sidebar-provider>`;


const ROUTER_TEMPLATE = `
  <ui-sidebar-provider>
    <ui-sidebar [side]="side" [variant]="variant" [collapsible]="collapsible" [collapseMode]="collapseMode" [class]="class" [locale]="locale">
      ${SIDEBAR_HEADER}
      <ui-sidebar-content>
        <ui-sidebar-group>
          <ui-sidebar-group-label>Navigation</ui-sidebar-group-label>
          <ui-sidebar-group-content>
            <ui-sidebar-menu>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-link routerLink="/home">
                  <span>Home</span>
                </ui-sidebar-menu-link>
              </ui-sidebar-menu-item>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-link routerLink="/inbox">
                  <span>Inbox</span>
                </ui-sidebar-menu-link>
              </ui-sidebar-menu-item>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-link routerLink="/settings" [routerLinkActiveOptions]="{ exact: true }">
                  <span>Settings (exact match)</span>
                </ui-sidebar-menu-link>
              </ui-sidebar-menu-item>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-link href="https://angular.dev" target="_blank">
                  <span>External docs (plain href)</span>
                </ui-sidebar-menu-link>
              </ui-sidebar-menu-item>
            </ui-sidebar-menu>
          </ui-sidebar-group-content>
        </ui-sidebar-group>
      </ui-sidebar-content>
      ${SIDEBAR_FOOTER}
    </ui-sidebar>
    <ui-sidebar-inset>
      <header class="flex h-16 shrink-0 items-center gap-2 border-b px-4">
        <ui-sidebar-trigger class="-ml-1" [locale]="locale"></ui-sidebar-trigger>
      </header>
      <div class="flex flex-1 flex-col gap-4 p-4">
        <router-outlet />
      </div>
    </ui-sidebar-inset>
  </ui-sidebar-provider>`;


const NESTED_TEMPLATE = `
  <ui-sidebar-provider [persistCollapsed]="false">
    <ui-sidebar [side]="side" [variant]="variant" [collapsible]="collapsible" [collapseMode]="collapseMode" [class]="class" [locale]="locale">
      ${SIDEBAR_HEADER}
      <ui-sidebar-content>
        <ui-sidebar-group>
          <ui-sidebar-group-label>Workspace</ui-sidebar-group-label>
          <ui-sidebar-group-content>
            <ui-sidebar-menu>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-link href="#" [isActive]="true"><span>Dashboard</span></ui-sidebar-menu-link>
              </ui-sidebar-menu-item>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-link href="#"><span>Inbox</span></ui-sidebar-menu-link>
                <ui-sidebar-menu-badge>12</ui-sidebar-menu-badge>
              </ui-sidebar-menu-item>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-sub-trigger [sub]="projects"><span>Projects</span></ui-sidebar-menu-sub-trigger>
                <ui-sidebar-menu-sub #projects>
                  <ui-sidebar-menu-sub-item>
                    <ui-sidebar-menu-sub-button href="#" [isActive]="true"><span>Apollo</span></ui-sidebar-menu-sub-button>
                  </ui-sidebar-menu-sub-item>
                  <ui-sidebar-menu-sub-item>
                    <ui-sidebar-menu-sub-button href="#"><span>Borealis</span></ui-sidebar-menu-sub-button>
                  </ui-sidebar-menu-sub-item>
                </ui-sidebar-menu-sub>
              </ui-sidebar-menu-item>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-sub-trigger [sub]="team"><span>Team</span></ui-sidebar-menu-sub-trigger>
                <ui-sidebar-menu-sub #team [expanded]="false">
                  <ui-sidebar-menu-sub-item>
                    <ui-sidebar-menu-sub-button href="#"><span>Members</span></ui-sidebar-menu-sub-button>
                  </ui-sidebar-menu-sub-item>
                </ui-sidebar-menu-sub>
              </ui-sidebar-menu-item>
              <ui-sidebar-menu-item>
                <ui-sidebar-menu-link href="#"><span>Settings</span></ui-sidebar-menu-link>
                <ui-sidebar-menu-action label="Settings options" showOnHover>
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
                </ui-sidebar-menu-action>
              </ui-sidebar-menu-item>
            </ui-sidebar-menu>
          </ui-sidebar-group-content>
        </ui-sidebar-group>
        <ui-sidebar-group>
          <ui-sidebar-group-label>Loading</ui-sidebar-group-label>
          <ui-sidebar-group-content>
            <ui-sidebar-menu>
              <ui-sidebar-menu-skeleton [seed]="0" />
              <ui-sidebar-menu-skeleton [seed]="1" />
              <ui-sidebar-menu-skeleton [seed]="2" />
            </ui-sidebar-menu>
          </ui-sidebar-group-content>
        </ui-sidebar-group>
      </ui-sidebar-content>
      <ui-sidebar-rail [side]="side" [locale]="locale" />
    </ui-sidebar>
    ${SIDEBAR_INSET}
  </ui-sidebar-provider>`;

const render: NonNullable<Story['render']> = (args) => ({
  props: args,
  template: TEMPLATE,
});

/** Interactive playground — every input is wired to the Controls panel. */
export const Playground: Story = { render };

export const RightSide: Story = {
  args: { side: 'right' },
  render,
};

export const FloatingVariant: Story = {
  args: { variant: 'floating' },
  render,
};

export const InsetVariant: Story = {
  args: { variant: 'inset' },
  render,
};

export const CollapseModeIcon: Story = {
  args: { collapseMode: 'icon' },
  render: (args) => ({
    props: args,
    template: COLLAPSED_TEMPLATE,
  }),
};

export const CollapseModeHidden: Story = {
  args: { collapseMode: 'hidden' },
  render: (args) => ({
    props: args,
    template: COLLAPSED_TEMPLATE,
  }),
};

export const Rtl: Story = {
  args: { side: 'right' },
  render: (args) => ({
    props: args,
    template: RTL_TEMPLATE,
  }),
};

/**
 * Router-driven navigation: clicking an item navigates and the active
 * highlight comes from the URL via `routerLinkActive`, not from a bound
 * boolean. The last item shows that a plain `href` still works alongside it
 * for external links.
 */
export const RouterNavigation: Story = {
  decorators: [
    applicationConfig({
      providers: [
        provideRouter([
          { path: '', redirectTo: 'home', pathMatch: 'full' },
          { path: 'home', component: RoutePageDemoComponent },
          { path: 'inbox', component: RoutePageDemoComponent },
          { path: 'settings', component: RoutePageDemoComponent },
          { path: 'settings/profile', component: RoutePageDemoComponent },
        ]),
      ],
    }),
  ],
  render: (args) => ({
    props: args,
    template: ROUTER_TEMPLATE,
  }),
};

/**
 * Nested menus with a badge, a hover-revealed row action, loading skeletons and
 * the edge rail. The sub list stays in the DOM and collapses with a grid-row
 * transition, so closing animates; closed rows are `inert` and Tab skips them.
 * `expanded` defaults to open — Team opts out with `[expanded]="false"`.
 */
export const NestedMenus: Story = {
  render: (args) => ({
    props: args,
    template: NESTED_TEMPLATE,
  }),
};
