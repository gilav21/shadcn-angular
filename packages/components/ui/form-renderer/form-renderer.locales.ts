import type { LocaleMeta } from '../../lib/i18n';
import type { FormValidatorKind } from '../../lib/form-schema';
import { FIELD_ERROR_LOCALES } from '../field';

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
    errorSummary: string;
    /** The summary when exactly one field needs attention. */
    errorSummaryOne: string;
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
    schemaIssues: string;
    url: string;
    minItems: string;
    maxItems: string;
}

export const FORM_RENDERER_LOCALES: Record<string, FormRendererLocale> = {
    en: {
        code: 'en',
        submit: 'Submit',
        reset: 'Reset',
        next: 'Next',
        back: 'Back',
        stepOf: 'Step {current} of {total}: {title}',
        errorSummary: '{count} fields need attention',
        errorSummaryOne: '1 field needs attention',
        submitted: 'Form submitted',
        required: 'required',
        addItem: 'Add item',
        schemaIssues: 'This form cannot be shown: its schema has {count} problems',
        url: 'Enter a valid web address',
        minItems: 'Select at least {requiredCount}',
        maxItems: 'Select at most {requiredCount}',
    },
    he: {
        code: 'he',
        rtl: true,
        submit: 'שליחה',
        reset: 'איפוס',
        next: 'הבא',
        back: 'הקודם',
        stepOf: 'שלב {current} מתוך {total}: {title}',
        errorSummary: '{count} שדות דורשים תיקון',
        errorSummaryOne: 'שדה אחד דורש תיקון',
        submitted: 'הטופס נשלח',
        required: 'חובה',
        addItem: 'הוספת פריט',
        schemaIssues: 'לא ניתן להציג את הטופס: נמצאו {count} בעיות בהגדרה שלו',
        url: 'יש להזין כתובת אינטרנט תקינה',
        minItems: 'יש לבחור לפחות {requiredCount}',
        maxItems: 'יש לבחור לכל היותר {requiredCount}',
    },
    ar: {
        code: 'ar',
        rtl: true,
        submit: 'إرسال',
        reset: 'إعادة تعيين',
        next: 'التالي',
        back: 'السابق',
        stepOf: 'الخطوة {current} من {total}: {title}',
        errorSummary: '{count} حقول تحتاج إلى تصحيح',
        errorSummaryOne: 'حقل واحد يحتاج إلى تصحيح',
        submitted: 'تم إرسال النموذج',
        required: 'مطلوب',
        addItem: 'إضافة عنصر',
        schemaIssues: 'لا يمكن عرض هذا النموذج: في مخططه {count} مشكلات',
        url: 'أدخل عنوان ويب صالحًا',
        minItems: 'اختر {requiredCount} على الأقل',
        maxItems: 'اختر {requiredCount} على الأكثر',
    },
    de: {
        code: 'de',
        submit: 'Absenden',
        reset: 'Zurücksetzen',
        next: 'Weiter',
        back: 'Zurück',
        stepOf: 'Schritt {current} von {total}: {title}',
        errorSummary: '{count} Felder müssen korrigiert werden',
        errorSummaryOne: '1 Feld muss korrigiert werden',
        submitted: 'Formular gesendet',
        required: 'Pflichtfeld',
        addItem: 'Eintrag hinzufügen',
        schemaIssues: 'Dieses Formular kann nicht angezeigt werden: sein Schema hat {count} Fehler',
        url: 'Geben Sie eine gültige Webadresse ein',
        minItems: 'Wählen Sie mindestens {requiredCount}',
        maxItems: 'Wählen Sie höchstens {requiredCount}',
    },
    fr: {
        code: 'fr',
        submit: 'Envoyer',
        reset: 'Réinitialiser',
        next: 'Suivant',
        back: 'Précédent',
        stepOf: 'Étape {current} sur {total} : {title}',
        errorSummary: '{count} champs à corriger',
        errorSummaryOne: '1 champ à corriger',
        submitted: 'Formulaire envoyé',
        required: 'obligatoire',
        addItem: 'Ajouter un élément',
        schemaIssues: 'Ce formulaire ne peut pas être affiché : son schéma comporte {count} problèmes',
        url: 'Saisissez une adresse web valide',
        minItems: 'Sélectionnez au moins {requiredCount}',
        maxItems: 'Sélectionnez au plus {requiredCount}',
    },
    es: {
        code: 'es',
        submit: 'Enviar',
        reset: 'Restablecer',
        next: 'Siguiente',
        back: 'Atrás',
        stepOf: 'Paso {current} de {total}: {title}',
        errorSummary: '{count} campos necesitan corrección',
        errorSummaryOne: '1 campo necesita corrección',
        submitted: 'Formulario enviado',
        required: 'obligatorio',
        addItem: 'Añadir elemento',
        schemaIssues: 'No se puede mostrar este formulario: su esquema tiene {count} problemas',
        url: 'Introduce una dirección web válida',
        minItems: 'Selecciona al menos {requiredCount}',
        maxItems: 'Selecciona como máximo {requiredCount}',
    },
    ja: {
        code: 'ja',
        submit: '送信',
        reset: 'リセット',
        next: '次へ',
        back: '戻る',
        stepOf: 'ステップ {current} / {total}：{title}',
        errorSummary: '{count} 件の項目を修正してください',
        errorSummaryOne: '1 件の項目を修正してください',
        submitted: 'フォームを送信しました',
        required: '必須',
        addItem: '項目を追加',
        schemaIssues: 'このフォームは表示できません: スキーマに {count} 件の問題があります',
        url: '有効なウェブアドレスを入力してください',
        minItems: '{requiredCount} 個以上選択してください',
        maxItems: '{requiredCount} 個以下で選択してください',
    },
    zh: {
        code: 'zh',
        submit: '提交',
        reset: '重置',
        next: '下一步',
        back: '上一步',
        stepOf: '第 {current} 步，共 {total} 步：{title}',
        errorSummary: '有 {count} 个字段需要修改',
        errorSummaryOne: '有 1 个字段需要修改',
        submitted: '表单已提交',
        required: '必填',
        addItem: '添加项目',
        schemaIssues: '无法显示此表单：其架构有 {count} 个问题',
        url: '请输入有效的网址',
        minItems: '请至少选择 {requiredCount} 项',
        maxItems: '最多选择 {requiredCount} 项',
    },
    ru: {
        code: 'ru',
        submit: 'Отправить',
        reset: 'Сбросить',
        next: 'Далее',
        back: 'Назад',
        stepOf: 'Шаг {current} из {total}: {title}',
        errorSummary: 'Нужно исправить полей: {count}',
        errorSummaryOne: 'Нужно исправить 1 поле',
        submitted: 'Форма отправлена',
        required: 'обязательно',
        addItem: 'Добавить элемент',
        schemaIssues: 'Форму нельзя показать: в её схеме проблем — {count}',
        url: 'Введите корректный веб-адрес',
        minItems: 'Выберите не меньше {requiredCount}',
        maxItems: 'Выберите не больше {requiredCount}',
    },
    pt: {
        code: 'pt',
        submit: 'Enviar',
        reset: 'Redefinir',
        next: 'Próximo',
        back: 'Voltar',
        stepOf: 'Etapa {current} de {total}: {title}',
        errorSummary: '{count} campos precisam de correção',
        errorSummaryOne: '1 campo precisa de correção',
        submitted: 'Formulário enviado',
        required: 'obrigatório',
        addItem: 'Adicionar item',
        schemaIssues: 'Não é possível exibir este formulário: o esquema tem {count} problemas',
        url: 'Insira um endereço da web válido',
        minItems: 'Selecione pelo menos {requiredCount}',
        maxItems: 'Selecione no máximo {requiredCount}',
    },
};

/**
 * The validation messages for `locale`, keyed by `FormFieldError.code`: the
 * field locales' words (their keys are Angular's lowercase `minlength`), plus
 * this dictionary's own.
 */
export function formRendererMessages(locale: FormRendererLocale): Partial<Record<FormValidatorKind, string>> {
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
    };
}
