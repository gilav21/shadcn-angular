import { Meta, StoryObj , moduleMetadata } from '@storybook/angular';
import { ToastComponent, ToastService } from './toast.component';
import { ToasterComponent } from './sub/toaster.component';
import { ButtonComponent } from '../button';

import { Component, inject, input } from '@angular/core';

// Create a wrapper component to trigger toasts with configurable position
@Component({
    selector: 'toast-story-wrapper',
    imports: [ButtonComponent, ToasterComponent],
    template: `
    <div class="flex flex-col gap-4">
      <ui-toaster [vertical]="vertical()" [horizontal]="horizontal()" [maxVisible]="maxVisible()" [class]="class()" />
      <div class="flex gap-2 flex-wrap">
        <ui-button (click)="showDefault()">Default</ui-button>
        <ui-button variant="destructive" (click)="showDestructive()">Destructive</ui-button>
        <ui-button variant="outline" (click)="showSuccess()">Success</ui-button>
        <ui-button variant="secondary" (click)="showWithAction()">With Action</ui-button>
        <ui-button variant="ghost" (click)="showCountdown()">With Countdown</ui-button>
        <ui-button variant="outline" (click)="showPausable()">Pauses on hover / focus</ui-button>
      </div>
      <div class="flex gap-2 flex-wrap">
        <ui-button variant="outline" (click)="showInfo()">Info</ui-button>
        <ui-button variant="outline" (click)="showWarning()">Warning</ui-button>
        <ui-button variant="outline" (click)="showLoading()">Loading (sticky)</ui-button>
        <ui-button variant="secondary" (click)="showPromiseSuccess()">promise() — resolves</ui-button>
        <ui-button variant="secondary" (click)="showPromiseFailure()">promise() — rejects</ui-button>
        <ui-button variant="ghost" (click)="showUpdate()">update() in place</ui-button>
        <ui-button variant="outline" (click)="showSticky()">Sticky (Infinity)</ui-button>
        <ui-button variant="outline" (click)="showBurst()">Five at once</ui-button>
      </div>
      <p class="text-sm text-muted-foreground">
        Position: {{ vertical() }}-{{ horizontal() }}
      </p>
    </div>
  `
})
class ToastStoryWrapperComponent {
    private readonly toastService = inject(ToastService);

    vertical = input<'top' | 'center' | 'bottom'>('bottom');
    horizontal = input<'start' | 'center' | 'end'>('end');
    maxVisible = input<number>();
    class = input('');

    showDefault() {
        this.toastService.toast({
            title: 'Scheduled: Catch up',
            description: 'Friday, February 10, 2023 at 5:57 PM',
        });
    }

    showDestructive() {
        this.toastService.error('Uh oh! Something went wrong.', 'There was a problem with your request.');
    }

    showSuccess() {
        this.toastService.success('Success!', 'Your changes have been saved.');
    }

    showWithAction() {
        this.toastService.toast({
            title: 'Uh oh! Something went wrong.',
            description: 'There was a problem with your request.',
            action: {
                label: 'Try again',
                onClick: () => { /* undo handler */ },
            },
        });
    }

    showInfo() {
        this.toastService.info('Heads up', 'A new version is available.');
    }

    showWarning() {
        this.toastService.warning('Almost out of space', 'You are using 92% of your quota.');
    }

    showLoading() {
        const id = this.toastService.loading('Working…', 'This toast is sticky until you resolve it.');
        setTimeout(() => this.toastService.dismiss(id), 4000);
    }

    showPromiseSuccess() {
        void this.toastService.promise(
            new Promise<string>(resolve => setTimeout(() => resolve('Ada'), 2000)),
            {
                loading: 'Saving…',
                success: name => `Saved ${name}`,
                error: 'Could not save',
            },
        );
    }

    showPromiseFailure() {
        void this.toastService
            .promise(
                new Promise<never>((...[, reject]) => setTimeout(() => reject(new Error('network down')), 2000)),
                {
                    loading: 'Saving…',
                    success: 'Saved',
                    error: e => `Failed: ${(e as Error).message}`,
                },
            )
            .catch(() => { /* the toast already reported it */ });
    }

    showUpdate() {
        const id = this.toastService.toast({ title: 'Step 1 of 3', duration: 0 });
        setTimeout(() => this.toastService.update(id, { title: 'Step 2 of 3' }), 1200);
        setTimeout(() => this.toastService.update(id, { title: 'Done', variant: 'success', duration: 3000 }), 2400);
    }

    showSticky() {
        this.toastService.toast({ title: 'Stays until closed', duration: Infinity });
    }

    /** With `maxVisible` set, the overflow queues and each clock starts when its toast appears. */
    showBurst() {
        for (let n = 1; n <= 5; n++) this.toastService.info(`Notification ${n} of 5`);
    }

    /** Hover the stack or Tab to the action: the countdown freezes and resumes with the time left (WCAG 2.2.1). */
    showPausable() {
        this.toastService.toast({
            title: 'Pauses while you read it',
            description: 'Hover this toast, or Tab to its action — the timer stops until you leave.',
            duration: 8000,
            showCountdown: true,
            action: { label: 'Undo', onClick: () => { /* undo handler */ } },
        });
    }

    showCountdown() {
        this.toastService.toast({
            title: 'Auto-dismissing…',
            description: 'This toast shows a live countdown badge and progress bar.',
            showCountdown: true,
            duration: 8000,
        });
    }
}

const meta: Meta<ToastStoryWrapperComponent & { vertical: string; horizontal: string; maxVisible: number; class: string }> = {
    title: 'UI/Toast',
    component: ToastStoryWrapperComponent,
    tags: ['autodocs'],
    decorators: [
        moduleMetadata({
            imports: [ToastComponent, ToasterComponent, ButtonComponent],
            providers: [ToastService],
        }),
    ],
    argTypes: {
        vertical: {
            control: 'select',
            options: ['top', 'center', 'bottom'],
            description: 'Vertical position of toasts',
        },
        horizontal: {
            control: 'select',
            options: ['start', 'center', 'end'],
            description: 'Horizontal position of toasts',
        },
        maxVisible: {
            control: 'number',
            description: 'Most toasts on screen at once; the rest queue. Unset, there is no limit.',
        },
        class: {
            control: 'text',
            description: 'Extra classes merged onto the fixed toast stack, e.g. `bottom-24` to clear a footer bar.',
        },
    },
    args: {
        vertical: 'bottom',
        horizontal: 'end',
        maxVisible: undefined,
        class: '',
    },
};

export default meta;
type Story = StoryObj<ToastStoryWrapperComponent>;

const render: NonNullable<Story['render']> = (args) => ({
    props: args,
    template: `<toast-story-wrapper [vertical]="vertical" [horizontal]="horizontal" [maxVisible]="maxVisible" [class]="class"></toast-story-wrapper>`,
});

/** Interactive playground — trigger buttons drive the ToastService; position is wired to the Controls panel. */
export const Playground: Story = { render };

export const Default: Story = { render };

/** Press "Five at once": two show, three wait their turn. */
export const LimitedStack: Story = {
    args: { maxVisible: 2 },
    render,
};

export const WithCountdown: Story = {
    render: () => ({
        template: `<toast-story-wrapper></toast-story-wrapper>`,
    }),
};

export const TopStart: Story = {
    args: {
        vertical: 'top',
        horizontal: 'start',
    },
    render: (args) => ({
        props: args,
        template: `<toast-story-wrapper [vertical]="vertical" [horizontal]="horizontal"></toast-story-wrapper>`,
    }),
};

export const TopCenter: Story = {
    args: {
        vertical: 'top',
        horizontal: 'center',
    },
    render: (args) => ({
        props: args,
        template: `<toast-story-wrapper [vertical]="vertical" [horizontal]="horizontal"></toast-story-wrapper>`,
    }),
};

export const TopEnd: Story = {
    args: {
        vertical: 'top',
        horizontal: 'end',
    },
    render: (args) => ({
        props: args,
        template: `<toast-story-wrapper [vertical]="vertical" [horizontal]="horizontal"></toast-story-wrapper>`,
    }),
};

export const CenterStart: Story = {
    args: {
        vertical: 'center',
        horizontal: 'start',
    },
    render: (args) => ({
        props: args,
        template: `<toast-story-wrapper [vertical]="vertical" [horizontal]="horizontal"></toast-story-wrapper>`,
    }),
};

export const CenterEnd: Story = {
    args: {
        vertical: 'center',
        horizontal: 'end',
    },
    render: (args) => ({
        props: args,
        template: `<toast-story-wrapper [vertical]="vertical" [horizontal]="horizontal"></toast-story-wrapper>`,
    }),
};

export const BottomStart: Story = {
    args: {
        vertical: 'bottom',
        horizontal: 'start',
    },
    render: (args) => ({
        props: args,
        template: `<toast-story-wrapper [vertical]="vertical" [horizontal]="horizontal"></toast-story-wrapper>`,
    }),
};

export const BottomCenter: Story = {
    args: {
        vertical: 'bottom',
        horizontal: 'center',
    },
    render: (args) => ({
        props: args,
        template: `<toast-story-wrapper [vertical]="vertical" [horizontal]="horizontal"></toast-story-wrapper>`,
    }),
};
