export type BaseColor = 'neutral' | 'slate' | 'stone' | 'gray' | 'zinc';
export type ThemeColor = 'zinc' | 'slate' | 'stone' | 'gray' | 'neutral' | 'red' | 'rose' | 'orange' | 'green' | 'blue' | 'yellow' | 'violet' | 'amber';

export type ColorBlock = { light: Record<string, string>; dark: Record<string, string> };

export const baseColors: Record<BaseColor, ColorBlock> = {
  neutral: {
    light: {
      '--background': 'oklch(1 0 0)',
      '--foreground': 'oklch(0.145 0 0)',
      '--card': 'oklch(1 0 0)',
      '--card-foreground': 'oklch(0.145 0 0)',
      '--popover': 'oklch(1 0 0)',
      '--popover-foreground': 'oklch(0.145 0 0)',
      '--secondary': 'oklch(0.97 0 0)',
      '--secondary-foreground': 'oklch(0.205 0 0)',
      '--muted': 'oklch(0.97 0 0)',
      '--muted-foreground': 'oklch(0.556 0 0)',
      '--accent': 'oklch(0.922 0 0)',
      '--accent-foreground': 'oklch(0.205 0 0)',
      '--destructive': 'oklch(0.577 0.245 27.325)',
      '--border': 'oklch(0.922 0 0)',
      '--input': 'oklch(0.922 0 0)',
    },
    dark: {
      '--background': 'oklch(0.145 0 0)',
      '--foreground': 'oklch(0.985 0 0)',
      '--card': 'oklch(0.205 0 0)',
      '--card-foreground': 'oklch(0.985 0 0)',
      '--popover': 'oklch(0.269 0 0)',
      '--popover-foreground': 'oklch(0.985 0 0)',
      '--secondary': 'oklch(0.269 0 0)',
      '--secondary-foreground': 'oklch(0.985 0 0)',
      '--muted': 'oklch(0.269 0 0)',
      '--muted-foreground': 'oklch(0.708 0 0)',
      '--accent': 'oklch(0.371 0 0)',
      '--accent-foreground': 'oklch(0.985 0 0)',
      '--destructive': 'oklch(0.704 0.191 22.216)',
      '--border': 'oklch(1 0 0 / 10%)',
      '--input': 'oklch(1 0 0 / 15%)',
    },
  },
  slate: {
    light: {
      '--background': 'oklch(1 0 0)',
      '--foreground': 'oklch(0.129 0.042 264.695)',
      '--card': 'oklch(1 0 0)',
      '--card-foreground': 'oklch(0.129 0.042 264.695)',
      '--popover': 'oklch(1 0 0)',
      '--popover-foreground': 'oklch(0.129 0.042 264.695)',
      '--secondary': 'oklch(0.968 0.007 247.896)',
      '--secondary-foreground': 'oklch(0.208 0.042 265.755)',
      '--muted': 'oklch(0.968 0.007 247.896)',
      '--muted-foreground': 'oklch(0.554 0.046 257.417)',
      '--accent': 'oklch(0.922 0.007 247.896)',
      '--accent-foreground': 'oklch(0.208 0.042 265.755)',
      '--destructive': 'oklch(0.577 0.245 27.325)',
      '--border': 'oklch(0.929 0.013 255.508)',
      '--input': 'oklch(0.929 0.013 255.508)',
    },
    dark: {
      '--background': 'oklch(0.129 0.042 264.695)',
      '--foreground': 'oklch(0.984 0.003 247.858)',
      '--card': 'oklch(0.208 0.042 265.755)',
      '--card-foreground': 'oklch(0.984 0.003 247.858)',
      '--popover': 'oklch(0.269 0.04 260.031)',
      '--popover-foreground': 'oklch(0.984 0.003 247.858)',
      '--secondary': 'oklch(0.269 0.04 260.031)',
      '--secondary-foreground': 'oklch(0.984 0.003 247.858)',
      '--muted': 'oklch(0.269 0.04 260.031)',
      '--muted-foreground': 'oklch(0.704 0.04 256.788)',
      '--accent': 'oklch(0.372 0.044 257.287)',
      '--accent-foreground': 'oklch(0.984 0.003 247.858)',
      '--destructive': 'oklch(0.704 0.191 22.216)',
      '--border': 'oklch(1 0 0 / 10%)',
      '--input': 'oklch(1 0 0 / 15%)',
    },
  },
  stone: {
    light: {
      '--background': 'oklch(1 0 0)',
      '--foreground': 'oklch(0.147 0.004 49.25)',
      '--card': 'oklch(1 0 0)',
      '--card-foreground': 'oklch(0.147 0.004 49.25)',
      '--popover': 'oklch(1 0 0)',
      '--popover-foreground': 'oklch(0.147 0.004 49.25)',
      '--secondary': 'oklch(0.97 0.001 106.424)',
      '--secondary-foreground': 'oklch(0.216 0.006 56.043)',
      '--muted': 'oklch(0.97 0.001 106.424)',
      '--muted-foreground': 'oklch(0.553 0.013 58.071)',
      '--accent': 'oklch(0.922 0.001 106.424)',
      '--accent-foreground': 'oklch(0.216 0.006 56.043)',
      '--destructive': 'oklch(0.577 0.245 27.325)',
      '--border': 'oklch(0.923 0.003 48.717)',
      '--input': 'oklch(0.923 0.003 48.717)',
    },
    dark: {
      '--background': 'oklch(0.147 0.004 49.25)',
      '--foreground': 'oklch(0.985 0.001 106.423)',
      '--card': 'oklch(0.216 0.006 56.043)',
      '--card-foreground': 'oklch(0.985 0.001 106.423)',
      '--popover': 'oklch(0.268 0.007 34.298)',
      '--popover-foreground': 'oklch(0.985 0.001 106.423)',
      '--secondary': 'oklch(0.268 0.007 34.298)',
      '--secondary-foreground': 'oklch(0.985 0.001 106.423)',
      '--muted': 'oklch(0.268 0.007 34.298)',
      '--muted-foreground': 'oklch(0.709 0.01 56.259)',
      '--accent': 'oklch(0.374 0.01 67.558)',
      '--accent-foreground': 'oklch(0.985 0.001 106.423)',
      '--destructive': 'oklch(0.704 0.191 22.216)',
      '--border': 'oklch(1 0 0 / 10%)',
      '--input': 'oklch(1 0 0 / 15%)',
    },
  },
  gray: {
    light: {
      '--background': 'oklch(1 0 0)',
      '--foreground': 'oklch(0.13 0.028 261.692)',
      '--card': 'oklch(1 0 0)',
      '--card-foreground': 'oklch(0.13 0.028 261.692)',
      '--popover': 'oklch(1 0 0)',
      '--popover-foreground': 'oklch(0.13 0.028 261.692)',
      '--secondary': 'oklch(0.967 0.003 264.542)',
      '--secondary-foreground': 'oklch(0.21 0.028 264.532)',
      '--muted': 'oklch(0.967 0.003 264.542)',
      '--muted-foreground': 'oklch(0.551 0.027 264.364)',
      '--accent': 'oklch(0.922 0.003 264.542)',
      '--accent-foreground': 'oklch(0.21 0.028 264.532)',
      '--destructive': 'oklch(0.577 0.245 27.325)',
      '--border': 'oklch(0.928 0.006 264.531)',
      '--input': 'oklch(0.928 0.006 264.531)',
    },
    dark: {
      '--background': 'oklch(0.13 0.028 261.692)',
      '--foreground': 'oklch(0.985 0.002 247.839)',
      '--card': 'oklch(0.21 0.028 264.532)',
      '--card-foreground': 'oklch(0.985 0.002 247.839)',
      '--popover': 'oklch(0.274 0.029 256.848)',
      '--popover-foreground': 'oklch(0.985 0.002 247.839)',
      '--secondary': 'oklch(0.274 0.029 256.848)',
      '--secondary-foreground': 'oklch(0.985 0.002 247.839)',
      '--muted': 'oklch(0.274 0.029 256.848)',
      '--muted-foreground': 'oklch(0.707 0.022 264.436)',
      '--accent': 'oklch(0.37 0.029 259.733)',
      '--accent-foreground': 'oklch(0.985 0.002 247.839)',
      '--destructive': 'oklch(0.704 0.191 22.216)',
      '--border': 'oklch(1 0 0 / 10%)',
      '--input': 'oklch(1 0 0 / 15%)',
    },
  },
  zinc: {
    light: {
      '--background': 'oklch(1 0 0)',
      '--foreground': 'oklch(0.141 0.005 285.823)',
      '--card': 'oklch(1 0 0)',
      '--card-foreground': 'oklch(0.141 0.005 285.823)',
      '--popover': 'oklch(1 0 0)',
      '--popover-foreground': 'oklch(0.141 0.005 285.823)',
      '--secondary': 'oklch(0.967 0.001 286.375)',
      '--secondary-foreground': 'oklch(0.21 0.006 285.885)',
      '--muted': 'oklch(0.967 0.001 286.375)',
      '--muted-foreground': 'oklch(0.552 0.016 285.938)',
      '--accent': 'oklch(0.922 0.001 286.375)',
      '--accent-foreground': 'oklch(0.21 0.006 285.885)',
      '--destructive': 'oklch(0.577 0.245 27.325)',
      '--border': 'oklch(0.92 0.004 286.32)',
      '--input': 'oklch(0.92 0.004 286.32)',
    },
    dark: {
      '--background': 'oklch(0.141 0.005 285.823)',
      '--foreground': 'oklch(0.985 0 0)',
      '--card': 'oklch(0.21 0.006 285.885)',
      '--card-foreground': 'oklch(0.985 0 0)',
      '--popover': 'oklch(0.274 0.006 286.033)',
      '--popover-foreground': 'oklch(0.985 0 0)',
      '--secondary': 'oklch(0.274 0.006 286.033)',
      '--secondary-foreground': 'oklch(0.985 0 0)',
      '--muted': 'oklch(0.274 0.006 286.033)',
      '--muted-foreground': 'oklch(0.705 0.015 286.067)',
      '--accent': 'oklch(0.37 0.013 285.805)',
      '--accent-foreground': 'oklch(0.985 0 0)',
      '--destructive': 'oklch(0.704 0.191 22.216)',
      '--border': 'oklch(1 0 0 / 10%)',
      '--input': 'oklch(1 0 0 / 15%)',
    },
  },
};

export const themeColors: Record<ThemeColor, ColorBlock> = {
  neutral: {
    light: { '--primary': 'oklch(0.205 0 0)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.708 0 0)' },
    dark: { '--primary': 'oklch(0.985 0 0)', '--primary-foreground': 'oklch(0.205 0 0)', '--ring': 'oklch(0.708 0 0)' },
  },
  zinc: { // Same as neutral for now
    light: { '--primary': 'oklch(0.205 0 0)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.708 0 0)' },
    dark: { '--primary': 'oklch(0.985 0 0)', '--primary-foreground': 'oklch(0.205 0 0)', '--ring': 'oklch(0.708 0 0)' },
  },
  slate: {
    light: { '--primary': 'oklch(0.208 0.042 265.755)', '--primary-foreground': 'oklch(0.984 0.003 247.858)', '--ring': 'oklch(0.704 0.04 256.788)' },
    dark: { '--primary': 'oklch(0.929 0.013 255.508)', '--primary-foreground': 'oklch(0.208 0.042 265.755)', '--ring': 'oklch(0.704 0.04 256.788)' },
  },
  stone: {
    light: { '--primary': 'oklch(0.216 0.006 56.043)', '--primary-foreground': 'oklch(0.985 0.001 106.423)', '--ring': 'oklch(0.709 0.01 56.259)' },
    dark: { '--primary': 'oklch(0.923 0.003 48.717)', '--primary-foreground': 'oklch(0.216 0.006 56.043)', '--ring': 'oklch(0.553 0.013 58.071)' },
  },
  gray: {
    light: { '--primary': 'oklch(0.21 0.028 264.532)', '--primary-foreground': 'oklch(0.985 0.002 247.839)', '--ring': 'oklch(0.707 0.022 264.436)' },
    dark: { '--primary': 'oklch(0.928 0.006 264.531)', '--primary-foreground': 'oklch(0.21 0.028 264.532)', '--ring': 'oklch(0.551 0.027 264.364)' },
  },
  red: {
    light: { '--primary': 'oklch(0.577 0.245 27.325)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.577 0.245 27.325)' },
    dark: { '--primary': 'oklch(0.577 0.245 27.325)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.577 0.245 27.325)' },
  },
  rose: {
    light: { '--primary': 'oklch(0.645 0.246 16.439)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.645 0.246 16.439)' },
    dark: { '--primary': 'oklch(0.645 0.246 16.439)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.645 0.246 16.439)' },
  },
  orange: {
    light: { '--primary': 'oklch(0.646 0.222 41.116)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.646 0.222 41.116)' },
    dark: { '--primary': 'oklch(0.646 0.222 41.116)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.646 0.222 41.116)' },
  },
  green: {
    light: { '--primary': 'oklch(0.623 0.214 131.655)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.623 0.214 131.655)' },
    dark: { '--primary': 'oklch(0.623 0.214 131.655)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.623 0.214 131.655)' },
  },
  blue: {
    light: { '--primary': 'oklch(0.546 0.245 262.881)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.546 0.245 262.881)' },
    dark: { '--primary': 'oklch(0.546 0.245 262.881)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.546 0.245 262.881)' },
  },
  yellow: {
    light: { '--primary': 'oklch(0.82 0.185 84.67)', '--primary-foreground': 'oklch(0.205 0 0)', '--ring': 'oklch(0.82 0.185 84.67)' },
    dark: { '--primary': 'oklch(0.82 0.185 84.67)', '--primary-foreground': 'oklch(0.205 0 0)', '--ring': 'oklch(0.82 0.185 84.67)' },
  },
  violet: {
    light: { '--primary': 'oklch(0.558 0.288 302.321)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.558 0.288 302.321)' },
    dark: { '--primary': 'oklch(0.558 0.288 302.321)', '--primary-foreground': 'oklch(0.985 0 0)', '--ring': 'oklch(0.558 0.288 302.321)' },
  },
  amber: {
    light: { '--primary': 'oklch(0.77 0.16 70)', '--primary-foreground': 'oklch(0.145 0 0)', '--ring': 'oklch(0.77 0.16 70)' },
    dark: { '--primary': 'oklch(0.77 0.16 70)', '--primary-foreground': 'oklch(0.145 0 0)', '--ring': 'oklch(0.77 0.16 70)' },
  },
};

function generateCssVars(vars: Record<string, string>, indent: string = '  '): string {
  return Object.entries(vars)
    .map(([key, value]) => `${indent}${key}: ${value};`)
    .join('\n');
}

const STYLES_THEME_BLOCK = `
@theme inline {
  --font-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --radius-2xl: calc(var(--radius) + 8px);
  --radius-3xl: calc(var(--radius) + 12px);
  --radius-4xl: calc(var(--radius) + 16px);
  /* Every duration scales with --motion (0 = none, 1 = default, 1.5 = expressive). */
  --default-transition-duration: calc(150ms * var(--motion, 1));
  --transition-duration-75: calc(75ms * var(--motion, 1));
  --transition-duration-100: calc(100ms * var(--motion, 1));
  --transition-duration-150: calc(150ms * var(--motion, 1));
  --transition-duration-200: calc(200ms * var(--motion, 1));
  --transition-duration-300: calc(300ms * var(--motion, 1));
  --transition-duration-500: calc(500ms * var(--motion, 1));
  --transition-duration-700: calc(700ms * var(--motion, 1));
  --transition-duration-1000: calc(1000ms * var(--motion, 1));
  --transition-delay-75: calc(75ms * var(--motion, 1));
  --transition-delay-100: calc(100ms * var(--motion, 1));
  --transition-delay-150: calc(150ms * var(--motion, 1));
  --transition-delay-200: calc(200ms * var(--motion, 1));
  --transition-delay-300: calc(300ms * var(--motion, 1));
  --transition-delay-500: calc(500ms * var(--motion, 1));
  --transition-delay-700: calc(700ms * var(--motion, 1));
  --transition-delay-1000: calc(1000ms * var(--motion, 1));
  /* Not spin: it is the loading indicator, and a spinner that stops no longer
     says work is pending (WCAG 2.3.3 treats progress indicators as essential). */
  --animate-spin: spin 1s linear infinite;
  --animate-ping: ping calc(1s * var(--motion, 1)) cubic-bezier(0, 0, 0.2, 1) infinite;
  --animate-pulse: pulse calc(2s * var(--motion, 1)) cubic-bezier(0.4, 0, 0.6, 1) infinite;
  --animate-bounce: bounce calc(1s * var(--motion, 1)) infinite;
}`;

/**
 * Unlayered and placed after the main `:root` so it beats it (an `@layer base`
 * rule would lose). `setRootVar` edits the FIRST `:root {` in the file, so this
 * one must never come before the token block. An inline style or a later rule
 * still overrides it.
 */
const STYLES_REDUCED_MOTION_BLOCK = `
@media (prefers-reduced-motion: reduce) {
  :root {
    --motion: 0;
  }
}`;

const STYLES_BASE_BLOCK = `
@layer base {
  * {
    border-color: var(--border);
    outline-color: color-mix(in oklch, var(--ring) 50%, transparent);
  }
  body {
    font-family: var(--font-sans);
    background-color: var(--background);
    color: var(--foreground);
  }
  html {
    font-family: var(--font-sans);
    font-size: 16px;
  }
  button:not(:disabled),
  [role="button"]:not(:disabled) {
    cursor: pointer;
  }

  /* Prevent media elements from causing horizontal overflow */
  img, video, canvas {
    max-width: 100%;
    height: auto;
  }

  /* Minimum touch target size (WCAG 2.5.8) */
  @media (pointer: coarse) {
    button:not([data-slot]),
    [role="button"]:not([data-slot]),
    input,
    select,
    textarea {
      min-height: 44px;
    }
  }

  /* Show hover-dependent controls on touch devices */
  @media (hover: none) {
    .hover-only {
      display: none;
    }
    .touch-visible {
      opacity: 1 !important;
    }
  }
}`;

export function getStylesTemplate(baseColor: BaseColor = 'neutral', themeColor: ThemeColor = 'zinc'): string {
  const base = baseColors[baseColor];
  const theme = themeColors[themeColor] || themeColors.neutral;
  const lightVars = { ...base.light, ...theme.light };
  const darkVars = { ...base.dark, ...theme.dark };

  return `@import "tailwindcss";

/* Tell Tailwind v4 where to scan for classes */
@source "../src/**/*.ts";
@source "../src/**/*.html";

@custom-variant dark (&:is(.dark *));

:root {
  --radius: 0.625rem;
${generateCssVars(lightVars)}
  --chart-1: oklch(0.646 0.222 41.116);
  --chart-2: oklch(0.6 0.118 184.704);
  --chart-3: oklch(0.398 0.07 227.392);
  --chart-4: oklch(0.828 0.189 84.429);
  --chart-5: oklch(0.769 0.188 70.08);
  --sidebar: oklch(0.985 0 0);
  --sidebar-foreground: oklch(0.145 0 0);
  --sidebar-primary: oklch(0.205 0 0);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.97 0 0);
  --sidebar-accent-foreground: oklch(0.205 0 0);
  --sidebar-border: oklch(0.922 0 0);
  --sidebar-ring: oklch(0.708 0 0);
}

.dark {
${generateCssVars(darkVars)}
  --chart-1: oklch(0.488 0.243 264.376);
  --chart-2: oklch(0.696 0.17 162.48);
  --chart-3: oklch(0.769 0.188 70.08);
  --chart-4: oklch(0.627 0.265 303.9);
  --chart-5: oklch(0.645 0.246 16.439);
  --sidebar: oklch(0.205 0 0);
  --sidebar-foreground: oklch(0.985 0 0);
  --sidebar-primary: oklch(0.488 0.243 264.376);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.269 0 0);
  --sidebar-accent-foreground: oklch(0.985 0 0);
  --sidebar-border: oklch(1 0 0 / 10%);
  --sidebar-ring: oklch(0.439 0 0);
}
${STYLES_REDUCED_MOTION_BLOCK}
${STYLES_THEME_BLOCK}
${STYLES_BASE_BLOCK}
`;
}
