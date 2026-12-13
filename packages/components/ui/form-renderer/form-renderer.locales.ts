import type { LocaleMeta } from '../../lib/i18n';
import type { FormValidatorKind } from '../../lib/form-schema';
import { FIELD_ERROR_LOCALES } from '../field';

/**
 * A text with a count, one form per CLDR plural category the language uses
 * (`Intl.PluralRules`): Russian and Arabic need more than one/other. A
 * category a language does not use, or that a locale leaves out, reads `other`.
 */
export type FormRendererPlural = { readonly other: string } & Readonly<Partial<Record<Intl.LDMLPluralRule, string>>>;

/**
 * Locale dictionary for `<ui-form-renderer>`: its own words, plus the error
 * messages for the checks `ui-field`'s locales do not cover (`url`,
 * `minItems`, `maxItems`). The other messages come from `FIELD_ERROR_LOCALES`,
 * so a translation fixed there is fixed here. `{placeholders}` interpolate.
 */
export interface FormRendererLocale extends LocaleMeta {
    submit: string;
    reset: string;
    /** Step navigation. */
    next: string;
    back: string;
    /** `{current}` of `{total}`, announced when the step changes. */
    stepOf: string;
    /** Announced after a submit that found errors; `{count}` is the number of fields. */
    errorSummary: FormRendererPlural;
    /** Announced after a valid submit. */
    submitted: string;
    /**
     * Read after the label of a required field whose control cannot carry
     * `aria-required` (a group, a button, a range, a canvas); the visible
     * marker is an aria-hidden asterisk.
     */
    required: string;
    /** Placeholder of a `tags` field that sets none. */
    addItem: string;
    /** The dev panel shown instead of a broken schema. */
    schemaIssues: FormRendererPlural;
    url: string;
    minItems: string;
    maxItems: string;
    /** A stored value its field's control could not have produced (a select value no longer among the options). */
    invalidValue: string;
}

export const FORM_RENDERER_LOCALES: Record<string, FormRendererLocale> = {
    en: {
        code: 'en',
        submit: 'Submit',
        reset: 'Reset',
        next: 'Next',
        back: 'Back',
        stepOf: 'Step {current} of {total}: {title}',
        errorSummary: { one: '{count} field needs attention', other: '{count} fields need attention' },
        submitted: 'Form submitted',
        required: 'required',
        addItem: 'Add item',
        schemaIssues: { one: 'This form cannot be shown: its schema has {count} problem', other: 'This form cannot be shown: its schema has {count} problems' },
        url: 'Enter a valid web address',
        minItems: 'Select at least {requiredCount}',
        maxItems: 'Select at most {requiredCount}',
        invalidValue: 'This value does not suit the field',
    },
    he: {
        code: 'he',
        rtl: true,
        submit: 'שליחה',
        reset: 'איפוס',
        next: 'הבא',
        back: 'הקודם',
        stepOf: 'שלב {current} מתוך {total}: {title}',
        errorSummary: { one: 'שדה אחד דורש תיקון', two: 'שני שדות דורשים תיקון', other: '{count} שדות דורשים תיקון' },
        submitted: 'הטופס נשלח',
        required: 'חובה',
        addItem: 'הוספת פריט',
        schemaIssues: { one: 'לא ניתן להציג את הטופס: נמצאה בעיה אחת בהגדרה שלו', other: 'לא ניתן להציג את הטופס: נמצאו {count} בעיות בהגדרה שלו' },
        url: 'יש להזין כתובת אינטרנט תקינה',
        minItems: 'יש לבחור לפחות {requiredCount}',
        maxItems: 'יש לבחור לכל היותר {requiredCount}',
        invalidValue: 'הערך אינו מתאים לשדה',
    },
    ar: {
        code: 'ar',
        rtl: true,
        submit: 'إرسال',
        reset: 'إعادة تعيين',
        next: 'التالي',
        back: 'السابق',
        stepOf: 'الخطوة {current} من {total}: {title}',
        errorSummary: { one: 'حقل واحد يحتاج إلى تصحيح', two: 'حقلان يحتاجان إلى تصحيح', few: '{count} حقول تحتاج إلى تصحيح', many: '{count} حقلًا يحتاج إلى تصحيح', other: '{count} حقل يحتاج إلى تصحيح' },
        submitted: 'تم إرسال النموذج',
        required: 'مطلوب',
        addItem: 'إضافة عنصر',
        schemaIssues: { one: 'لا يمكن عرض هذا النموذج: في مخططه مشكلة واحدة', two: 'لا يمكن عرض هذا النموذج: في مخططه مشكلتان', few: 'لا يمكن عرض هذا النموذج: في مخططه {count} مشكلات', many: 'لا يمكن عرض هذا النموذج: في مخططه {count} مشكلةً', other: 'لا يمكن عرض هذا النموذج: في مخططه {count} مشكلة' },
        url: 'أدخل عنوان ويب صالحًا',
        minItems: 'اختر {requiredCount} على الأقل',
        maxItems: 'اختر {requiredCount} على الأكثر',
        invalidValue: 'القيمة لا تناسب هذا الحقل',
    },
    de: {
        code: 'de',
        submit: 'Absenden',
        reset: 'Zurücksetzen',
        next: 'Weiter',
        back: 'Zurück',
        stepOf: 'Schritt {current} von {total}: {title}',
        errorSummary: { one: '{count} Feld muss korrigiert werden', other: '{count} Felder müssen korrigiert werden' },
        submitted: 'Formular gesendet',
        required: 'Pflichtfeld',
        addItem: 'Eintrag hinzufügen',
        schemaIssues: { other: 'Dieses Formular kann nicht angezeigt werden: sein Schema hat {count} Fehler' },
        url: 'Geben Sie eine gültige Webadresse ein',
        minItems: 'Wählen Sie mindestens {requiredCount}',
        maxItems: 'Wählen Sie höchstens {requiredCount}',
        invalidValue: 'Dieser Wert passt nicht zu diesem Feld',
    },
    fr: {
        code: 'fr',
        submit: 'Envoyer',
        reset: 'Réinitialiser',
        next: 'Suivant',
        back: 'Précédent',
        stepOf: 'Étape {current} sur {total} : {title}',
        errorSummary: { one: '{count} champ à corriger', other: '{count} champs à corriger' },
        submitted: 'Formulaire envoyé',
        required: 'obligatoire',
        addItem: 'Ajouter un élément',
        schemaIssues: { one: 'Ce formulaire ne peut pas être affiché : son schéma comporte {count} problème', other: 'Ce formulaire ne peut pas être affiché : son schéma comporte {count} problèmes' },
        url: 'Saisissez une adresse web valide',
        minItems: 'Sélectionnez au moins {requiredCount}',
        maxItems: 'Sélectionnez au plus {requiredCount}',
        invalidValue: 'Cette valeur ne convient pas à ce champ',
    },
    es: {
        code: 'es',
        submit: 'Enviar',
        reset: 'Restablecer',
        next: 'Siguiente',
        back: 'Atrás',
        stepOf: 'Paso {current} de {total}: {title}',
        errorSummary: { one: '{count} campo necesita corrección', other: '{count} campos necesitan corrección' },
        submitted: 'Formulario enviado',
        required: 'obligatorio',
        addItem: 'Añadir elemento',
        schemaIssues: { one: 'No se puede mostrar este formulario: su esquema tiene {count} problema', other: 'No se puede mostrar este formulario: su esquema tiene {count} problemas' },
        url: 'Introduce una dirección web válida',
        minItems: 'Selecciona al menos {requiredCount}',
        maxItems: 'Selecciona como máximo {requiredCount}',
        invalidValue: 'Este valor no es válido para este campo',
    },
    ja: {
        code: 'ja',
        submit: '送信',
        reset: 'リセット',
        next: '次へ',
        back: '戻る',
        stepOf: 'ステップ {current} / {total}：{title}',
        errorSummary: { other: '{count} 件の項目を修正してください' },
        submitted: 'フォームを送信しました',
        required: '必須',
        addItem: '項目を追加',
        schemaIssues: { other: 'このフォームは表示できません: スキーマに {count} 件の問題があります' },
        url: '有効なウェブアドレスを入力してください',
        minItems: '{requiredCount} 個以上選択してください',
        maxItems: '{requiredCount} 個以下で選択してください',
        invalidValue: 'この値はこの項目に使用できません',
    },
    zh: {
        code: 'zh',
        submit: '提交',
        reset: '重置',
        next: '下一步',
        back: '上一步',
        stepOf: '第 {current} 步，共 {total} 步：{title}',
        errorSummary: { other: '有 {count} 个字段需要修改' },
        submitted: '表单已提交',
        required: '必填',
        addItem: '添加项目',
        schemaIssues: { other: '无法显示此表单：其架构有 {count} 个问题' },
        url: '请输入有效的网址',
        minItems: '请至少选择 {requiredCount} 项',
        maxItems: '最多选择 {requiredCount} 项',
        invalidValue: '此值不适用于该字段',
    },
    ru: {
        code: 'ru',
        submit: 'Отправить',
        reset: 'Сбросить',
        next: 'Далее',
        back: 'Назад',
        stepOf: 'Шаг {current} из {total}: {title}',
        errorSummary: { one: 'Нужно исправить {count} поле', few: 'Нужно исправить {count} поля', many: 'Нужно исправить {count} полей', other: 'Нужно исправить {count} поля' },
        submitted: 'Форма отправлена',
        required: 'обязательно',
        addItem: 'Добавить элемент',
        schemaIssues: { one: 'Форму нельзя показать: в её схеме {count} проблема', few: 'Форму нельзя показать: в её схеме {count} проблемы', many: 'Форму нельзя показать: в её схеме {count} проблем', other: 'Форму нельзя показать: в её схеме {count} проблемы' },
        url: 'Введите корректный веб-адрес',
        minItems: 'Выберите не меньше {requiredCount}',
        maxItems: 'Выберите не больше {requiredCount}',
        invalidValue: 'Это значение не подходит для этого поля',
    },
    pt: {
        code: 'pt',
        submit: 'Enviar',
        reset: 'Redefinir',
        next: 'Próximo',
        back: 'Voltar',
        stepOf: 'Etapa {current} de {total}: {title}',
        errorSummary: { one: '{count} campo precisa de correção', other: '{count} campos precisam de correção' },
        submitted: 'Formulário enviado',
        required: 'obrigatório',
        addItem: 'Adicionar item',
        schemaIssues: { one: 'Não é possível exibir este formulário: o esquema tem {count} problema', other: 'Não é possível exibir este formulário: o esquema tem {count} problemas' },
        url: 'Insira um endereço da web válido',
        minItems: 'Selecione pelo menos {requiredCount}',
        maxItems: 'Selecione no máximo {requiredCount}',
        invalidValue: 'Este valor não é válido para este campo',
    },
};

/**
 * The validation messages for `locale`, keyed by `FormFieldError.code`: the
 * field locales' words (their keys are Angular's lowercase `minlength`), plus
 * this dictionary's own.
 */
export function formRendererMessages(locale: FormRendererLocale): Partial<Record<FormValidatorKind | 'invalidValue', string>> {
    const field = FIELD_ERROR_LOCALES[locale.code] ?? FIELD_ERROR_LOCALES[locale.code.split(/[-_]/)[0]] ?? FIELD_ERROR_LOCALES['en'];
    return {
        required: field.required,
        minLength: field.minlength,
        maxLength: field.maxlength,
        min: field.min,
        max: field.max,
        email: field.email,
        pattern: field.pattern,
        url: locale.url,
        minItems: locale.minItems,
        maxItems: locale.maxItems,
        invalidValue: locale.invalidValue,
    };
}

/** The form of `forms` for `count` in `code`'s plural rules, `other` when the locale lacks that form. */
export function pluralForm(forms: FormRendererPlural, count: number, code: string): string {
    return forms[new Intl.PluralRules(code).select(count)] ?? forms.other;
}
