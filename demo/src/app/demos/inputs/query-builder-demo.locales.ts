import type { LocaleMeta } from '../../../../../packages/components/lib/i18n';

export interface QueryBuilderDemoLocale extends LocaleMeta {
    heading: string;
    description: string;
    filterHeading: string;
    filterDescription: string;
    matchCount: string;
    incomplete: string;
    jsonLabel: string;
    shareLabel: string;
    codeLabel: string;
    sqlLabel: string;
    restrictedHeading: string;
    restrictedDescription: string;
    customHeading: string;
    customDescription: string;
    fieldName: string;
    fieldAge: string;
    fieldSignup: string;
    fieldActive: string;
    fieldCountry: string;
    fieldTags: string;
    fieldProduct: string;
    fieldRating: string;
    countryUs: string;
    countryDe: string;
    countryIl: string;
    countryJp: string;
    tagVip: string;
    tagTrial: string;
    tagChurn: string;
    columnName: string;
    columnAge: string;
    columnCountry: string;
    noMatches: string;
}

export const QUERY_BUILDER_DEMO_LOCALES: Record<string, QueryBuilderDemoLocale> = {
    en: {
        code: 'en',
        heading: 'Query Builder',
        description: 'Build nested AND / OR conditions over typed fields. The query is plain JSON: evaluate it in the browser, or export it to SQL, MongoDB or JSON Logic for a server.',
        filterHeading: 'Filter a list',
        filterDescription: 'Every complete query filters the customers below with evaluateQuery. While a condition is unfinished, the builder flags it and the list keeps the last complete query.',
        matchCount: '{count} of {total} customers match',
        incomplete: 'Finish the flagged conditions to apply them.',
        jsonLabel: 'Applied query (JSON)',
        shareLabel: 'The same query as a URL parameter (serializeQuery; parseQuery reads it back)',
        codeLabel: 'Usage',
        sqlLabel: 'PostgreSQL (toSql)',
        restrictedHeading: 'A flat AND list',
        restrictedDescription: 'allowGroups and allowNot off, one combinator: the builder becomes a simple list of conditions.',
        customHeading: 'A custom field type',
        customDescription: 'A rating field edited with ui-rating, registered with an ng-template uiQueryValueEditor.',
        fieldName: 'Name',
        fieldAge: 'Age',
        fieldSignup: 'Signed up',
        fieldActive: 'Active',
        fieldCountry: 'Country',
        fieldTags: 'Tags',
        fieldProduct: 'Product',
        fieldRating: 'Rating',
        countryUs: 'United States',
        countryDe: 'Germany',
        countryIl: 'Israel',
        countryJp: 'Japan',
        tagVip: 'VIP',
        tagTrial: 'Trial',
        tagChurn: 'Churn risk',
        columnName: 'Name',
        columnAge: 'Age',
        columnCountry: 'Country',
        noMatches: 'No customer matches.',
    },
    he: {
        code: 'he',
        rtl: true,
        heading: 'בונה שאילתות',
        description: 'בניית תנאים מקוננים של וגם / או על שדות עם טיפוס. השאילתה היא JSON פשוט: אפשר להעריך אותה בדפדפן, או לייצא אותה ל-SQL, ל-MongoDB או ל-JSON Logic עבור השרת.',
        filterHeading: 'סינון רשימה',
        filterDescription: 'כל שאילתה שלמה מסננת את הלקוחות שלמטה בעזרת evaluateQuery. כל עוד תנאי לא הושלם, הבונה מסמן אותו והרשימה נשארת לפי השאילתה השלמה האחרונה.',
        matchCount: '{count} מתוך {total} לקוחות תואמים',
        incomplete: 'השלימו את התנאים המסומנים כדי להחיל אותם.',
        jsonLabel: 'השאילתה המוחלת (JSON)',
        shareLabel: 'אותה שאילתה כפרמטר בכתובת (serializeQuery; parseQuery קורא אותה בחזרה)',
        codeLabel: 'שימוש',
        sqlLabel: 'PostgreSQL ‏(toSql)',
        restrictedHeading: 'רשימת וגם שטוחה',
        restrictedDescription: 'בלי קבוצות, בלי NOT וצירוף אחד בלבד: הבונה הופך לרשימת תנאים פשוטה.',
        customHeading: 'טיפוס שדה מותאם',
        customDescription: 'שדה דירוג שנערך עם ui-rating, ונרשם בעזרת ng-template uiQueryValueEditor.',
        fieldName: 'שם',
        fieldAge: 'גיל',
        fieldSignup: 'תאריך הצטרפות',
        fieldActive: 'פעיל',
        fieldCountry: 'מדינה',
        fieldTags: 'תגיות',
        fieldProduct: 'מוצר',
        fieldRating: 'דירוג',
        countryUs: 'ארצות הברית',
        countryDe: 'גרמניה',
        countryIl: 'ישראל',
        countryJp: 'יפן',
        tagVip: 'VIP',
        tagTrial: 'ניסיון',
        tagChurn: 'בסיכון נטישה',
        columnName: 'שם',
        columnAge: 'גיל',
        columnCountry: 'מדינה',
        noMatches: 'אין לקוחות תואמים.',
    },
};
