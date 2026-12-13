import { Meta, StoryObj, moduleMetadata } from '@storybook/angular';
import { FileViewerComponent, FileViewerToolbarDirective, FileViewerContentDirective, type FileViewerMarkdownRenderer } from './file-viewer.component';

/** The usual renderer: rich-text-view, fetched only when a markdown file opens. */
const loadRichTextView: FileViewerMarkdownRenderer = () => import('../rich-text-view').then(m => m.RichTextViewComponent);

function createMarkdownFile(): File {
    const content = [
        '# Release 2.4',
        '',
        'Search is **twice as fast**, and saved filters now sync across devices.',
        '',
        '## Upgrading',
        '',
        '1. Update the package: `npm install app@2.4`',
        '2. Run the migration:',
        '',
        '```bash',
        'npx app migrate --to 2.4',
        '```',
        '',
        '| Setting | Old default | New default |',
        '| --- | --- | --- |',
        '| `cache` | off | on |',
        '| `pageSize` | 20 | 50 |',
        '',
        '> Filters saved before 2.0 have to be saved again.',
        '',
        'See the [full changelog](https://example.com/changelog).',
        '',
    ].join('\n');
    return new File([content], 'RELEASE-NOTES.md', { type: 'text/markdown' });
}

function createTextFile(): File {
    const content = `# Sample Text File

This is a sample text file for previewing in the file viewer component.

## Features
- Line 1: Text rendering
- Line 2: Scrollable content
- Line 3: Zoom support

## Code Example
function hello() {
    console.log("Hello, World!");
}

Lorem ipsum dolor sit amet, consectetur adipiscing elit.
Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.
`;
    return new File([content], 'readme.md', { type: 'text/plain' });
}

function createSvgFile(): File {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
  <defs>
    <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#4F46E5"/>
      <stop offset="100%" stop-color="#7C3AED"/>
    </linearGradient>
  </defs>
  <rect width="200" height="200" rx="20" fill="url(#grad)"/>
  <text x="100" y="110" text-anchor="middle" fill="white" font-size="24" font-family="sans-serif">SVG</text>
</svg>`;
    return new File([svg], 'sample.svg', { type: 'image/svg+xml' });
}

const meta: Meta<FileViewerComponent> = {
    title: 'UI/FileViewer',
    component: FileViewerComponent,
    tags: ['autodocs'],
    decorators: [
        moduleMetadata({
            imports: [FileViewerComponent, FileViewerToolbarDirective, FileViewerContentDirective],
        }),
    ],
    argTypes: {
        class: { control: 'text', description: 'Extra classes merged onto the host.' },
        file: { control: false, description: 'File or Blob to preview. Takes precedence over src.' },
        src: { control: 'text', description: 'URL to fetch and preview when no file/blob is provided.' },
        type: {
            control: 'select',
            options: ['', 'image', 'pdf', 'xlsx', 'docx', 'pptx', 'doc', 'ppt', 'text', 'video', 'audio', 'unknown'],
            description: 'Forces the viewer mode instead of auto-detecting it from the file/filename/MIME type.',
        },
        height: { control: 'text', description: 'CSS height of the viewer, e.g. "500px".' },
        zoom: { control: { type: 'range', min: 0.25, max: 3, step: 0.25 }, description: 'Zoom level for zoomable content (image, docx, pptx, text, pdf).' },
        page: { control: 'number', description: 'Current page for paginated content (pptx, pdf).', min: 1 },
        filename: { control: 'text', description: 'Display filename override; falls back to the File object\'s name.' },
        markdownRenderer: { control: false, description: 'Loader of the component that renders markdown files, e.g. rich-text-view. Unset: markdown shows as text, no toggle.' },
        markdownView: { control: 'inline-radio', options: ['rendered', 'text'], description: 'Rendered or text view of a markdown file; the toolbar toggle writes it back.' },
    },
    args: {
        class: '',
        file: null,
        src: '',
        type: '',
        height: '500px',
        zoom: 1,
        page: 1,
        filename: '',
        markdownRenderer: null,
        markdownView: 'rendered',
    },
};

export default meta;
type Story = StoryObj<FileViewerComponent>;

const TEMPLATE = `
    <ui-file-viewer
        [file]="file" [src]="src" [type]="type" [height]="height"
        [zoom]="zoom" [page]="page" [filename]="filename" [class]="class"
        [markdownRenderer]="markdownRenderer" [(markdownView)]="markdownView"
    />`;

const render: NonNullable<Story['render']> = (args) => ({
    props: { ...args, file: args.file ?? createTextFile() },
    template: TEMPLATE,
});

/** Interactive playground — every input is wired to the Controls panel. */
export const Playground: Story = { render };

export const TextFile: Story = {
    render: (args) => ({
        props: { ...args, file: createTextFile() },
        template: `<ui-file-viewer [file]="file" [height]="height" [zoom]="zoom" [filename]="filename" />`,
    }),
};

/** A markdown file opens rendered; the toolbar's Rendered / Text toggle shows its source. */
export const MarkdownFile: Story = {
    render: (args) => ({
        props: { ...args, file: createMarkdownFile(), markdownRenderer: loadRichTextView },
        template: `<ui-file-viewer [file]="file" [height]="height" [markdownRenderer]="markdownRenderer" [(markdownView)]="markdownView" />`,
    }),
};

/** `markdownView="text"` opens on the source; the toggle still offers the rendered view. */
export const MarkdownStartsAsText: Story = {
    render: (args) => ({
        props: { ...args, file: createMarkdownFile(), markdownRenderer: loadRichTextView },
        template: `<ui-file-viewer [file]="file" [height]="height" [markdownRenderer]="markdownRenderer" markdownView="text" />`,
    }),
};

/** No renderer given (rich-text-view not installed): markdown shows as text and there is no toggle. */
export const MarkdownWithoutRenderer: Story = {
    render: (args) => ({
        props: { ...args, file: createMarkdownFile() },
        template: `<ui-file-viewer [file]="file" [height]="height" />`,
    }),
};

export const SvgImage: Story = {
    render: (args) => ({
        props: { ...args, file: createSvgFile() },
        template: `<ui-file-viewer [file]="file" [height]="height" [zoom]="zoom" filename="sample.svg" />`,
    }),
};

export const UnknownFile: Story = {
    render: (args) => ({
        props: {
            ...args,
            file: new File([new Uint8Array([0x00, 0x01, 0x02])], 'data.bin', { type: 'application/octet-stream' }),
        },
        template: `<ui-file-viewer [file]="file" [height]="height" filename="data.bin" />`,
    }),
};

export const ExplicitTypeOverride: Story = {
    render: (args) => ({
        props: { ...args, file: createTextFile() },
        template: `<ui-file-viewer [file]="file" [height]="height" type="text" filename="forced-text.log" />`,
    }),
};

export const ErrorState: Story = {
    render: (args) => ({
        props: {
            ...args,
            file: new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x00])], 'broken.pdf', { type: 'application/pdf' }),
        },
        template: `<ui-file-viewer [file]="file" [height]="height" type="pdf" filename="broken.pdf" />`,
    }),
};

export const CustomHeight: Story = {
    render: () => ({
        props: { file: createTextFile() },
        template: `<ui-file-viewer [file]="file" height="300px" filename="small-viewer.txt" />`,
    }),
};

export const CustomMode: Story = {
    render: () => ({
        props: { file: createTextFile() },
        template: `
            <ui-file-viewer [file]="file" height="400px">
                <ui-file-viewer-toolbar>
                    <div class="flex items-center gap-2 px-3 py-2 border-b">
                        <span class="font-bold">Custom Toolbar</span>
                        <span class="text-muted-foreground text-sm">- You can put anything here</span>
                    </div>
                </ui-file-viewer-toolbar>
                <ui-file-viewer-content />
            </ui-file-viewer>
        `,
    }),
};

export const MultipleFiles: Story = {
    render: () => ({
        props: {
            textFile: createTextFile(),
            svgFile: createSvgFile(),
        },
        template: `
            <div class="grid grid-cols-2 gap-4">
                <ui-file-viewer [file]="textFile" height="400px" filename="readme.md" />
                <ui-file-viewer [file]="svgFile" height="400px" filename="logo.svg" />
            </div>
        `,
    }),
};
