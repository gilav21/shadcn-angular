import type { LocaleMeta } from '../../../../../packages/components/lib/i18n';

export interface DiffViewerDemoLocale extends LocaleMeta {
  heading: string;
  description: string;
  labelCode: string;
  labelJson: string;
  labelUnified: string;
  labelIgnore: string;
  labelProse: string;
  labelCustomHeader: string;
  labelUsage: string;
  accept: string;
  accepted: string;
  reject: string;
  rejected: string;
}

export const DIFF_VIEWER_DEMO_LOCALES: Record<string, DiffViewerDemoLocale> = {
  en: {
    code: 'en',
    heading: 'Diff Viewer',
    description: 'Shows what changed between two texts, side by side or unified, with word-level emphasis, collapsed unchanged runs and syntax highlighting. Use Alt+↓ / Alt+↑ to jump between changes.',
    labelCode: 'TypeScript, side by side',
    labelJson: 'JSON config, unified',
    labelUnified: 'Unified with every line shown',
    labelIgnore: 'Ignoring whitespace and case',
    labelProse: 'Prose (Hebrew release notes)',
    labelCustomHeader: 'Custom header with actions',
    labelUsage: 'Usage',
    accept: 'Accept',
    accepted: 'Accepted',
    reject: 'Reject',
    rejected: 'Rejected',
  },
  he: {
    code: 'he',
    rtl: true,
    heading: 'מציג הבדלים',
    description: 'מציג מה השתנה בין שני טקסטים, זה לצד זה או מאוחד, עם הדגשת מילים, כיווץ שורות שלא השתנו והדגשת תחביר. Alt+↓ / Alt+↑ עוברים בין השינויים.',
    labelCode: 'TypeScript, זה לצד זה',
    labelJson: 'קובץ הגדרות JSON, מאוחד',
    labelUnified: 'מאוחד, כל השורות גלויות',
    labelIgnore: 'בהתעלמות מרווחים ומאותיות גדולות',
    labelProse: 'טקסט חופשי (הערות גרסה)',
    labelCustomHeader: 'כותרת מותאמת עם פעולות',
    labelUsage: 'שימוש',
    accept: 'אשר',
    accepted: 'אושר',
    reject: 'דחה',
    rejected: 'נדחה',
  },
};
