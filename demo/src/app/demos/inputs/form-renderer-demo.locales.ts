import type { LocaleMeta } from '../../../../../packages/components/lib/i18n';

export interface FormRendererDemoLocale extends LocaleMeta {
    heading: string;
    description: string;
    simpleHeading: string;
    simpleDescription: string;
    submittedLabel: string;
    nothingSubmitted: string;
    valueLabel: string;
    codeLabel: string;
    stepsHeading: string;
    stepsDescription: string;
    signalHeading: string;
    signalDescription: string;
    reactiveHeading: string;
    reactiveDescription: string;
    controlState: string;
    customHeading: string;
    customDescription: string;
    rtlHeading: string;
    rtlDescription: string;
}

export const FORM_RENDERER_DEMO_LOCALES: Record<string, FormRendererDemoLocale> = {
    en: {
        code: 'en',
        heading: 'Form Renderer',
        description: 'Render a whole form from JSON you can store in a database: fields, sections, steps, rules and validation.',
        simpleHeading: 'A job application',
        simpleDescription: 'Turn on "Do you need a visa to work here?" and the visa type appears. Submit with mistakes to see the first one focused and the count announced.',
        submittedLabel: 'Last submission',
        nothingSubmitted: 'Nothing submitted yet.',
        valueLabel: 'Live value',
        codeLabel: 'Usage',
        stepsHeading: 'Steps',
        stepsDescription: 'Each step is checked before Next. A theft or a police report makes the reference number required.',
        signalHeading: 'Signal Forms',
        signalDescription: 'Bind one field of your model with [formField]; a validate() rule running the same schema keeps the parent form\'s validity in step.',
        reactiveHeading: 'Reactive Forms',
        reactiveDescription: 'Bind the renderer with [formControl]; formSchemaValidator keeps the control\'s validity in step with the schema.',
        controlState: 'valid: {valid} · dirty: {dirty} · touched: {touched}',
        customHeading: 'Custom types, templates and actions',
        customDescription: 'A custom "stars" type drawn by ui-rating, every url field drawn by your template, and your own buttons.',
        rtlHeading: 'Hebrew, right to left',
        rtlDescription: 'Schema text can hold every language; the renderer picks its locale\'s and mirrors the layout.',
    },
    he: {
        code: 'he',
        rtl: true,
        heading: 'מציג טפסים',
        description: 'הצגת טופס שלם מ-JSON שאפשר לשמור במסד נתונים: שדות, מקטעים, שלבים, כללים ובדיקות תקינות.',
        simpleHeading: 'מועמדות למשרה',
        simpleDescription: 'הפעילו את "Do you need a visa to work here?" ויופיע סוג הוויזה. שלחו עם טעויות כדי לראות את הראשונה מקבלת מיקוד ואת מספרן מוכרז.',
        submittedLabel: 'השליחה האחרונה',
        nothingSubmitted: 'עדיין לא נשלח דבר.',
        valueLabel: 'הערך הנוכחי',
        codeLabel: 'שימוש',
        stepsHeading: 'שלבים',
        stepsDescription: 'כל שלב נבדק לפני "הבא". גניבה או דיווח למשטרה הופכים את מספר האסמכתה לחובה.',
        signalHeading: 'Signal Forms',
        signalDescription: 'חברו שדה אחד של המודל שלכם עם [formField]; כלל validate() שמריץ את אותה סכמה שומר על תקינות הטופס האב בהתאם.',
        reactiveHeading: 'Reactive Forms',
        reactiveDescription: 'חברו את המציג עם [formControl]; formSchemaValidator שומר על תקינות הבקר בהתאם לסכמה.',
        controlState: 'תקין: {valid} · שונה: {dirty} · נגעו: {touched}',
        customHeading: 'סוגים, תבניות ופעולות מותאמים',
        customDescription: 'סוג "stars" מותאם שמצויר על ידי ui-rating, כל שדה url מצויר בתבנית שלכם, וכפתורים משלכם.',
        rtlHeading: 'עברית, מימין לשמאל',
        rtlDescription: 'טקסט הסכמה יכול להכיל כל שפה; המציג בוחר את שפת המקום שלו ומשקף את הפריסה.',
    },
};
