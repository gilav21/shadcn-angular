import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-diff-viewer>`. `{placeholders}` are filled at
 * render time.
 *
 * - `addedLine` / `removedLine` are the screen-reader prefixes of changed lines.
 * - `unchangedLine` / `unchangedLines` label a collapse bar (singular / plural).
 * - `summary` joins the `addedOne`/`addedMany` and `removedOne`/`removedMany`
 *   phrases (singular for a count of 1, else plural) into the screen-reader summary.
 * - `changePosition` is announced in the live region while navigating changes.
 * - `copyChangeOld` / `copyChangeNew` name the copy buttons above each change (`{index}` is
 *   1-based); their visible text is `copyChangeOldShort` / `copyChangeNewShort`, which each
 *   name must contain (WCAG 2.5.3, label in name).
 * - `findPosition` is announced while moving through find matches; `findPositionMany` when the
 *   search stopped counting at its cap; `findNone` when nothing matches.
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
    addedOne: string;
    addedMany: string;
    removedOne: string;
    removedMany: string;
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
    /** The header toggle that wraps long lines instead of scrolling them sideways. */
    wrapLines: string;
    /** Label of the optional checkbox that marks the file viewed and folds its body away. */
    viewed: string;
    /** Name of the chevron that folds and unfolds the file (its state is `aria-expanded`). */
    fileContents: string;
    /** Header button that copies the whole change as unified patch text. */
    copyPatch: string;
    copyChangeOld: string;
    copyChangeNew: string;
    copyChangeOldShort: string;
    copyChangeNewShort: string;
    /** Name of the header button that opens the find bar, and of its search field. */
    find: string;
    findPlaceholder: string;
    matchCase: string;
    wholeWord: string;
    previousMatch: string;
    nextMatch: string;
    closeFind: string;
    findPosition: string;
    findPositionMany: string;
    findNone: string;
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
        summary: '{added}, {removed}',
        addedOne: '1 line added',
        addedMany: '{count} lines added',
        removedOne: '1 line removed',
        removedMany: '{count} lines removed',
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
        wrapLines: 'Wrap long lines',
        viewed: 'Viewed',
        fileContents: 'File contents',
        copyPatch: 'Copy as patch',
        copyChangeOld: 'Copy original, change {index}',
        copyChangeNew: 'Copy modified, change {index}',
        copyChangeOldShort: 'Copy original',
        copyChangeNewShort: 'Copy modified',
        find: 'Find in diff',
        findPlaceholder: 'Find',
        matchCase: 'Match case',
        wholeWord: 'Whole word',
        previousMatch: 'Previous match',
        nextMatch: 'Next match',
        closeFind: 'Close find',
        findPosition: '{index} of {total}',
        findPositionMany: '{index} of {total}+',
        findNone: 'No results',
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
        summary: '{added}, {removed}',
        addedOne: 'שורה אחת נוספה',
        addedMany: '{count} שורות נוספו',
        removedOne: 'שורה אחת הוסרה',
        removedMany: '{count} שורות הוסרו',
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
        wrapLines: 'גלישת שורות ארוכות',
        viewed: 'נצפה',
        fileContents: 'תוכן הקובץ',
        copyPatch: 'העתק כקובץ טלאי',
        copyChangeOld: 'העתק מקור, שינוי {index}',
        copyChangeNew: 'העתק מעודכן, שינוי {index}',
        copyChangeOldShort: 'העתק מקור',
        copyChangeNewShort: 'העתק מעודכן',
        find: 'חיפוש בהשוואה',
        findPlaceholder: 'חיפוש',
        matchCase: 'התאמת רישיות',
        wholeWord: 'מילה שלמה',
        previousMatch: 'התוצאה הקודמת',
        nextMatch: 'התוצאה הבאה',
        closeFind: 'סגירת החיפוש',
        findPosition: '{index} מתוך {total}',
        findPositionMany: '{index} מתוך {total}+',
        findNone: 'אין תוצאות',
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
        summary: '{added}، {removed}',
        addedOne: 'أضيف سطر واحد',
        addedMany: 'الأسطر المضافة: {count}',
        removedOne: 'حذف سطر واحد',
        removedMany: 'الأسطر المحذوفة: {count}',
        changes: 'التغييرات',
        addedLine: 'السطر {n} مضاف: ',
        removedLine: 'السطر {n} محذوف: ',
        unchangedLine: 'سطر واحد دون تغيير',
        unchangedLines: 'أسطر دون تغيير: {count}',
        expandUp: 'عرض {count} أسطر أخرى فوق التغيير التالي',
        expandDown: 'عرض {count} أسطر أخرى تحت التغيير السابق',
        changePosition: 'التغيير {index} من {total}',
        noChanges: 'لا توجد تغييرات',
        degraded: 'الاختلافات كثيرة جدًا لمطابقتها سطرًا بسطر: معروضة كاستبدال واحد.',
        wrapLines: 'التفاف الأسطر الطويلة',
        viewed: 'تمت المشاهدة',
        fileContents: 'محتوى الملف',
        copyPatch: 'نسخ كملف تصحيح',
        copyChangeOld: 'نسخ الأصلي، التغيير {index}',
        copyChangeNew: 'نسخ المعدل، التغيير {index}',
        copyChangeOldShort: 'نسخ الأصلي',
        copyChangeNewShort: 'نسخ المعدل',
        find: 'البحث في المقارنة',
        findPlaceholder: 'بحث',
        matchCase: 'مطابقة حالة الأحرف',
        wholeWord: 'كلمة كاملة',
        previousMatch: 'النتيجة السابقة',
        nextMatch: 'النتيجة التالية',
        closeFind: 'إغلاق البحث',
        findPosition: '{index} من {total}',
        findPositionMany: '{index} من {total}+',
        findNone: 'لا توجد نتائج',
    },
};
