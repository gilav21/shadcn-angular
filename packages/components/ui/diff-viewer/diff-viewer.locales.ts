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
    /** Announced when the browser copied nothing: no clipboard here (a page not served over https), or it was denied. */
    copyFailed: string;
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
    /** Name of a thread's region: `{author}` opened it; `{details}` lists severity, lines and state. */
    threadLabel: string;
    /** The line a thread points at: `{side}` is `sideOld` / `sideNew`. */
    lineOne: string;
    lineRange: string;
    sideOld: string;
    sideNew: string;
    messagesOne: string;
    messagesMany: string;
    /** What an author is: a person, or an agent (shown with its product and model). */
    person: string;
    agent: string;
    severityError: string;
    severityWarning: string;
    severityInfo: string;
    /** Thread states. `outdated` is GitHub's: the code changed since; it stays open until resolved. */
    open: string;
    resolved: string;
    outdated: string;
    /** Caption of the code an outdated thread was written against. */
    writtenOn: string;
    /** Opens and folds a resolved thread. */
    showThread: string;
    hideThread: string;
    /** Marks a message the app has not posted yet (`status: 'pending'`). */
    draft: string;
    /** Shown under an agent's message while it is still streaming. */
    replying: string;
    /** Header: the open threads (`{count}`), and their split by severity for screen readers (`{list}` of `threadCountItem`). */
    openThreads: string;
    openThreadsBy: string;
    threadCountItem: string;
    noSeverity: string;
    /** Thread actions. `replyTo` names the message a reply answers, while it is written and once posted; `cancelReplyTo` drops that. */
    reply: string;
    replyPlaceholder: string;
    replyLabel: string;
    replyTo: string;
    cancelReplyTo: string;
    replyToMessage: string;
    post: string;
    save: string;
    cancel: string;
    editMessage: string;
    editLabel: string;
    deleteMessage: string;
    resolve: string;
    reopen: string;
    /** A suggested change: its caption, Accept / Decline, and the state of one no longer actionable. `suggestionStale` explains a disabled Accept. */
    suggestion: string;
    acceptSuggestion: string;
    declineSuggestion: string;
    suggestionAccepted: string;
    suggestionDeclined: string;
    suggestionRevised: string;
    suggestionStale: string;
    /** Screen-reader prefixes of the suggestion's lines. */
    suggestionRemoved: string;
    suggestionAdded: string;
    suggestionOldSide: string;
    /** A thread with no messages yet: its details only. */
    threadLabelNoAuthor: string;
    /** Thread navigation (UC-13): buttons, the filter and what moving to a thread says. */
    previousThread: string;
    nextThread: string;
    threadPosition: string;
    threadBy: string;
    threadFilter: string;
    filterAll: string;
    filterPeople: string;
    filterAgents: string;
    threadsShownOne: string;
    threadsShown: string;
    threadsNone: string;
    /** Accessible name of a line's "+"; `{n}` is the line number. */
    commentOnNewLine: string;
    /** Accessible name of an original line's "+"; `{n}` is the line number. */
    commentOnOldLine: string;
    /** Accessible name of the button beside selected code. */
    commentOnSelection: string;
    /** Name of a new thread's composer; `{lines}` is `lineOne` or `lineRange`. */
    newThreadOn: string;
    /** Accessible name of a new thread's text field. */
    newThreadField: string;
    /** Hint in a new thread's empty text field. */
    newThreadPlaceholder: string;
    /** Accessible name of the `@` list of agents to mention. */
    mentionList: string;
    /** Announced as the arrows move through that list: `{name}` is the agent, `{index}` of `{total}`. */
    mentionActive: string;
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
        copyFailed: 'Could not copy',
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
        threadLabel: 'Thread by {author}: {details}',
        lineOne: '{side} line {line}',
        lineRange: '{side} lines {start}–{end}',
        sideOld: 'old',
        sideNew: 'new',
        messagesOne: '1 message',
        messagesMany: '{count} messages',
        person: 'Person',
        agent: 'Agent',
        severityError: 'Error',
        severityWarning: 'Warning',
        severityInfo: 'Info',
        open: 'Open',
        resolved: 'Resolved',
        outdated: 'Outdated',
        writtenOn: 'Written on',
        showThread: 'Show',
        hideThread: 'Hide',
        draft: 'Draft',
        replying: '{name} is replying…',
        openThreads: '{count} open',
        openThreadsBy: 'Open threads: {list}',
        threadCountItem: '{severity} {count}',
        noSeverity: 'Other',
        reply: 'Reply',
        replyPlaceholder: 'Reply…',
        replyLabel: 'Reply to the thread',
        replyTo: 'Replying to {name}',
        cancelReplyTo: 'Reply to the whole thread instead',
        replyToMessage: 'Reply to {name}',
        post: 'Comment',
        save: 'Save',
        cancel: 'Cancel',
        editMessage: 'Edit message',
        editLabel: 'Edit your message',
        deleteMessage: 'Delete message',
        resolve: 'Resolve',
        reopen: 'Reopen',
        suggestion: 'Suggested change',
        acceptSuggestion: 'Accept suggestion',
        declineSuggestion: 'Decline',
        suggestionAccepted: 'Accepted',
        suggestionDeclined: 'Declined',
        suggestionRevised: 'Revised below',
        suggestionStale: 'Cannot apply: the code it changes is different now',
        suggestionRemoved: 'Removed: ',
        suggestionAdded: 'Added: ',
        suggestionOldSide: 'Cannot apply: a suggestion changes the new text, and this thread points at the original',
        threadLabelNoAuthor: 'Thread: {details}',
        previousThread: 'Previous thread',
        nextThread: 'Next thread',
        threadPosition: 'Thread {index} of {total}',
        threadBy: 'by {name}',
        threadFilter: 'Show threads',
        filterAll: 'All threads',
        filterPeople: 'Opened by people',
        filterAgents: 'Opened by agents',
        threadsShownOne: '1 thread shown',
        threadsShown: '{count} threads shown',
        threadsNone: 'No threads match',
        commentOnNewLine: 'Comment on line {n}',
        commentOnOldLine: 'Comment on line {n} of the original',
        commentOnSelection: 'Comment on the selected text',
        newThreadOn: 'New comment on {lines}',
        newThreadField: 'Write a comment',
        newThreadPlaceholder: 'Leave a comment…',
        mentionList: 'Agents to mention',
        mentionActive: '{name}, {index} of {total}',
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
        copyFailed: 'לא ניתן להעתיק',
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
        threadLabel: 'שרשור מאת {author}: {details}',
        lineOne: 'שורה {line} ב{side}',
        lineRange: 'שורות {start}–{end} ב{side}',
        sideOld: 'מקור',
        sideNew: 'שינוי',
        messagesOne: 'הודעה אחת',
        messagesMany: '{count} הודעות',
        person: 'אדם',
        agent: 'סוכן',
        severityError: 'שגיאה',
        severityWarning: 'אזהרה',
        severityInfo: 'מידע',
        open: 'פתוח',
        resolved: 'נפתר',
        outdated: 'לא עדכני',
        writtenOn: 'נכתב על',
        showThread: 'הצג',
        hideThread: 'הסתר',
        draft: 'טיוטה',
        replying: '{name} עונה…',
        openThreads: '{count} פתוחים',
        openThreadsBy: 'שרשורים פתוחים: {list}',
        threadCountItem: '{severity} {count}',
        noSeverity: 'אחר',
        reply: 'השב',
        replyPlaceholder: 'תגובה…',
        replyLabel: 'תגובה לשרשור',
        replyTo: 'בתגובה ל{name}',
        cancelReplyTo: 'להגיב לשרשור כולו',
        replyToMessage: 'השב ל{name}',
        post: 'הגב',
        save: 'שמור',
        cancel: 'ביטול',
        editMessage: 'עריכת ההודעה',
        editLabel: 'ערוך את ההודעה שלך',
        deleteMessage: 'מחיקת ההודעה',
        resolve: 'סמן כנפתר',
        reopen: 'פתח מחדש',
        suggestion: 'שינוי מוצע',
        acceptSuggestion: 'קבל את ההצעה',
        declineSuggestion: 'דחה',
        suggestionAccepted: 'התקבל',
        suggestionDeclined: 'נדחה',
        suggestionRevised: 'עודכן בהמשך',
        suggestionStale: 'אי אפשר להחיל: הקוד שהשינוי נוגע בו השתנה',
        suggestionRemoved: 'הוסר: ',
        suggestionAdded: 'נוסף: ',
        suggestionOldSide: 'אי אפשר להחיל: הצעה משנה את הטקסט החדש, והשרשור מצביע על המקור',
        threadLabelNoAuthor: 'שרשור: {details}',
        previousThread: 'השרשור הקודם',
        nextThread: 'השרשור הבא',
        threadPosition: 'שרשור {index} מתוך {total}',
        threadBy: 'מאת {name}',
        threadFilter: 'הצגת שרשורים',
        filterAll: 'כל השרשורים',
        filterPeople: 'נפתחו על ידי אנשים',
        filterAgents: 'נפתחו על ידי סוכנים',
        threadsShownOne: 'מוצג שרשור אחד',
        threadsShown: 'מוצגים {count} שרשורים',
        threadsNone: 'אין שרשורים מתאימים',
        commentOnNewLine: 'הוספת תגובה לשורה {n}',
        commentOnOldLine: 'הוספת תגובה לשורה {n} במקור',
        commentOnSelection: 'הגב על הטקסט שנבחר',
        newThreadOn: 'תגובה חדשה על {lines}',
        newThreadField: 'כתיבת תגובה',
        newThreadPlaceholder: 'כתבו תגובה…',
        mentionList: 'סוכנים לאזכור',
        mentionActive: '{name}, {index} מתוך {total}',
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
        copyFailed: 'تعذر النسخ',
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
        threadLabel: 'سلسلة من {author}: {details}',
        lineOne: 'السطر {line} في {side}',
        lineRange: 'الأسطر {start}–{end} في {side}',
        sideOld: 'الأصل',
        sideNew: 'المعدَّل',
        messagesOne: 'رسالة واحدة',
        messagesMany: '{count} رسائل',
        person: 'شخص',
        agent: 'وكيل',
        severityError: 'خطأ',
        severityWarning: 'تحذير',
        severityInfo: 'معلومة',
        open: 'مفتوح',
        resolved: 'تم الحل',
        outdated: 'قديم',
        writtenOn: 'كُتب على',
        showThread: 'إظهار',
        hideThread: 'إخفاء',
        draft: 'مسودة',
        replying: '{name} يرد…',
        openThreads: '{count} مفتوحة',
        openThreadsBy: 'السلاسل المفتوحة: {list}',
        threadCountItem: '{severity} {count}',
        noSeverity: 'أخرى',
        reply: 'رد',
        replyPlaceholder: 'رد…',
        replyLabel: 'الرد على السلسلة',
        replyTo: 'ردًا على {name}',
        cancelReplyTo: 'الرد على السلسلة كلها بدلًا من ذلك',
        replyToMessage: 'الرد على {name}',
        post: 'تعليق',
        save: 'حفظ',
        cancel: 'إلغاء',
        editMessage: 'تعديل الرسالة',
        editLabel: 'عدّل رسالتك',
        deleteMessage: 'حذف الرسالة',
        resolve: 'وضع علامة كمحلول',
        reopen: 'إعادة فتح',
        suggestion: 'تغيير مقترح',
        acceptSuggestion: 'قبول الاقتراح',
        declineSuggestion: 'رفض',
        suggestionAccepted: 'مقبول',
        suggestionDeclined: 'مرفوض',
        suggestionRevised: 'عُدّل لاحقًا',
        suggestionStale: 'لا يمكن التطبيق: تغيّر الكود الذي يعدّله',
        suggestionRemoved: 'حُذف: ',
        suggestionAdded: 'أُضيف: ',
        suggestionOldSide: 'لا يمكن التطبيق: الاقتراح يغيّر النص الجديد، وهذه السلسلة تشير إلى الأصل',
        threadLabelNoAuthor: 'سلسلة: {details}',
        previousThread: 'السلسلة السابقة',
        nextThread: 'السلسلة التالية',
        threadPosition: 'السلسلة {index} من {total}',
        threadBy: 'من {name}',
        threadFilter: 'عرض السلاسل',
        filterAll: 'كل السلاسل',
        filterPeople: 'فتحها أشخاص',
        filterAgents: 'فتحها وكلاء',
        threadsShownOne: 'سلسلة واحدة معروضة',
        threadsShown: '{count} سلاسل معروضة',
        threadsNone: 'لا توجد سلاسل مطابقة',
        commentOnNewLine: 'أضف تعليقًا على السطر {n}',
        commentOnOldLine: 'أضف تعليقًا على السطر {n} في الأصل',
        commentOnSelection: 'تعليق على النص المحدد',
        newThreadOn: 'تعليق جديد على {lines}',
        newThreadField: 'اكتب تعليقًا',
        newThreadPlaceholder: 'اترك تعليقًا…',
        mentionList: 'وكلاء للإشارة إليهم',
        mentionActive: '{name}، {index} من {total}',
    },
};
