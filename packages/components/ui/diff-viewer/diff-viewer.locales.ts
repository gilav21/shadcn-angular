import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-diff-viewer>`. `{placeholders}` are filled at
 * render time.
 *
 * - `addedLine` / `removedLine` are the screen-reader prefixes of changed lines.
 * - `unchangedLine` / `unchangedLines` label a collapse bar (singular / plural).
 * - `changePosition` is announced in the live region while navigating changes.
 */
export interface DiffViewerLocale extends LocaleMeta {
    viewMode: string;
    split: string;
    unified: string;
    previousChange: string;
    nextChange: string;
    copyOld: string;
    copyNew: string;
    copied: string;
    oldLabel: string;
    newLabel: string;
    summary: string;
    /** Accessible name of the focusable diff body, the keyboard entry point for Alt+↑/↓. */
    changes: string;
    addedLine: string;
    removedLine: string;
    unchangedLine: string;
    unchangedLines: string;
    expandUp: string;
    expandDown: string;
    changePosition: string;
    noChanges: string;
    degraded: string;
}

export const DIFF_VIEWER_LOCALES: Record<string, DiffViewerLocale> = {
    en: {
        code: 'en',
        viewMode: 'Diff layout',
        split: 'Split',
        unified: 'Unified',
        previousChange: 'Previous change',
        nextChange: 'Next change',
        copyOld: 'Copy original text',
        copyNew: 'Copy modified text',
        copied: 'Copied',
        oldLabel: 'Original',
        newLabel: 'Modified',
        summary: '{added} lines added, {removed} lines removed',
        changes: 'Changes',
        addedLine: 'Added line {n}: ',
        removedLine: 'Removed line {n}: ',
        unchangedLine: '1 unchanged line',
        unchangedLines: '{count} unchanged lines',
        expandUp: 'Show {count} more lines above the next change',
        expandDown: 'Show {count} more lines below the previous change',
        changePosition: 'Change {index} of {total}',
        noChanges: 'No changes',
        degraded: 'Too many differences to align line by line: shown as one replacement.',
    },
    he: {
        code: 'he',
        rtl: true,
        viewMode: 'פריסת ההשוואה',
        split: 'זה לצד זה',
        unified: 'מאוחד',
        previousChange: 'השינוי הקודם',
        nextChange: 'השינוי הבא',
        copyOld: 'העתק את הטקסט המקורי',
        copyNew: 'העתק את הטקסט המעודכן',
        copied: 'הועתק',
        oldLabel: 'מקור',
        newLabel: 'מעודכן',
        summary: '{added} שורות נוספו, {removed} שורות הוסרו',
        changes: 'שינויים',
        addedLine: 'שורה {n} נוספה: ',
        removedLine: 'שורה {n} הוסרה: ',
        unchangedLine: 'שורה אחת ללא שינוי',
        unchangedLines: '{count} שורות ללא שינוי',
        expandUp: 'הצג עוד {count} שורות מעל השינוי הבא',
        expandDown: 'הצג עוד {count} שורות מתחת לשינוי הקודם',
        changePosition: 'שינוי {index} מתוך {total}',
        noChanges: 'אין שינויים',
        degraded: 'יש יותר מדי הבדלים להתאמה שורה מול שורה: מוצג כהחלפה אחת.',
    },
    ar: {
        code: 'ar',
        rtl: true,
        viewMode: 'تخطيط المقارنة',
        split: 'جنبًا إلى جنب',
        unified: 'موحد',
        previousChange: 'التغيير السابق',
        nextChange: 'التغيير التالي',
        copyOld: 'نسخ النص الأصلي',
        copyNew: 'نسخ النص المعدل',
        copied: 'تم النسخ',
        oldLabel: 'الأصلي',
        newLabel: 'المعدل',
        summary: 'أضيف {added} سطر، وحذف {removed} سطر',
        changes: 'التغييرات',
        addedLine: 'السطر {n} مضاف: ',
        removedLine: 'السطر {n} محذوف: ',
        unchangedLine: 'سطر واحد دون تغيير',
        unchangedLines: '{count} أسطر دون تغيير',
        expandUp: 'عرض {count} أسطر أخرى فوق التغيير التالي',
        expandDown: 'عرض {count} أسطر أخرى تحت التغيير السابق',
        changePosition: 'التغيير {index} من {total}',
        noChanges: 'لا توجد تغييرات',
        degraded: 'الاختلافات كثيرة جدًا لمطابقتها سطرًا بسطر: معروضة كاستبدال واحد.',
    },
};
