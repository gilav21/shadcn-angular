import type { LocaleMeta } from '../../../../../packages/components/lib/i18n';

export interface InputOtpDemoLocale extends LocaleMeta {
    heading: string;
    description: string;
    formHeading: string;
    formDescription: string;
    formValueLabel: string;
    digitsHeading: string;
    digitsDescription: string;
    completedLabel: string;
}

export const INPUT_OTP_DEMO_LOCALES: Record<string, InputOtpDemoLocale> = {
    en: {
        code: 'en',
        heading: 'Input OTP',
        description: 'One-time password input fields.',
        formHeading: 'Reactive forms',
        formDescription: 'Bind formControlName: the form value renders, each change reaches the form once, and disable() disables the control.',
        formValueLabel: 'Form value',
        digitsHeading: 'Digits only, with auto-submit',
        digitsDescription: 'Letters are rejected, and (completed) fires when the last slot is filled.',
        completedLabel: 'Completed code',
    },
    he: {
        code: 'he',
        rtl: true,
        heading: 'קלט סיסמה חד-פעמית',
        description: 'שדות קלט לסיסמה חד-פעמית.',
        formHeading: 'טפסים ריאקטיביים',
        formDescription: 'קשרו formControlName: ערך הטופס מוצג, כל שינוי מגיע לטופס פעם אחת, ו-disable() משבית את הרכיב.',
        formValueLabel: 'ערך הטופס',
        digitsHeading: 'ספרות בלבד, עם שליחה אוטומטית',
        digitsDescription: 'אותיות נדחות, ו-(completed) נפלט כשהתא האחרון מתמלא.',
        completedLabel: 'הקוד שהושלם',
    },
    ar: {
        code: 'ar',
        rtl: true,
        heading: 'إدخال كلمة المرور لمرة واحدة',
        description: 'حقول إدخال كلمة المرور لمرة واحدة.',
        formHeading: 'النماذج التفاعلية',
        formDescription: 'اربط formControlName: تظهر قيمة النموذج، ويصل كل تغيير إلى النموذج مرة واحدة، و disable() يعطّل العنصر.',
        formValueLabel: 'قيمة النموذج',
        digitsHeading: 'أرقام فقط مع إرسال تلقائي',
        digitsDescription: 'تُرفض الحروف، ويُطلق (completed) عند امتلاء الخانة الأخيرة.',
        completedLabel: 'الرمز المكتمل',
    },
    de: {
        code: 'de',
        heading: 'Einmalpasswort-Eingabe',
        description: 'Eingabefelder für Einmalpasswörter.',
        formHeading: 'Reaktive Formulare',
        formDescription: 'formControlName binden: Der Formularwert wird angezeigt, jede Änderung erreicht das Formular genau einmal, und disable() deaktiviert das Steuerelement.',
        formValueLabel: 'Formularwert',
        digitsHeading: 'Nur Ziffern, mit automatischem Absenden',
        digitsDescription: 'Buchstaben werden abgewiesen, und (completed) feuert, sobald das letzte Feld gefüllt ist.',
        completedLabel: 'Vollständiger Code',
    },
    fr: {
        code: 'fr',
        heading: 'Saisie OTP',
        description: 'Champs de saisie pour mot de passe à usage unique.',
        formHeading: 'Formulaires réactifs',
        formDescription: 'Liez formControlName : la valeur du formulaire s’affiche, chaque changement atteint le formulaire une seule fois, et disable() désactive le composant.',
        formValueLabel: 'Valeur du formulaire',
        digitsHeading: 'Chiffres uniquement, avec envoi automatique',
        digitsDescription: 'Les lettres sont refusées, et (completed) se déclenche quand la dernière case est remplie.',
        completedLabel: 'Code complet',
    },
    es: {
        code: 'es',
        heading: 'Entrada OTP',
        description: 'Campos de entrada para contraseña de un solo uso.',
        formHeading: 'Formularios reactivos',
        formDescription: 'Vincula formControlName: el valor del formulario se muestra, cada cambio llega al formulario una vez y disable() desactiva el componente.',
        formValueLabel: 'Valor del formulario',
        digitsHeading: 'Solo dígitos, con envío automático',
        digitsDescription: 'Las letras se rechazan y (completed) se emite al rellenar la última casilla.',
        completedLabel: 'Código completado',
    },
    ja: {
        code: 'ja',
        heading: 'ワンタイムパスワード入力',
        description: 'ワンタイムパスワードの入力フィールド。',
        formHeading: 'リアクティブフォーム',
        formDescription: 'formControlName をバインド：フォームの値が表示され、各変更は一度だけフォームに届き、disable() でコンポーネントが無効になります。',
        formValueLabel: 'フォームの値',
        digitsHeading: '数字のみ・自動送信',
        digitsDescription: '文字は受け付けず、最後の枠が埋まると (completed) が発火します。',
        completedLabel: '入力完了コード',
    },
    zh: {
        code: 'zh',
        heading: '一次性密码输入',
        description: '一次性密码输入字段。',
        formHeading: '响应式表单',
        formDescription: '绑定 formControlName：显示表单值，每次更改只传给表单一次，disable() 会禁用组件。',
        formValueLabel: '表单值',
        digitsHeading: '仅限数字，自动提交',
        digitsDescription: '字母会被拒绝，填满最后一格时触发 (completed)。',
        completedLabel: '已完成的验证码',
    },
    ru: {
        code: 'ru',
        heading: 'Ввод одноразового пароля',
        description: 'Поля для ввода одноразового пароля.',
        formHeading: 'Реактивные формы',
        formDescription: 'Привяжите formControlName: значение формы отображается, каждое изменение попадает в форму один раз, а disable() отключает компонент.',
        formValueLabel: 'Значение формы',
        digitsHeading: 'Только цифры с автоотправкой',
        digitsDescription: 'Буквы отклоняются, а (completed) срабатывает, когда заполнена последняя ячейка.',
        completedLabel: 'Готовый код',
    },
    pt: {
        code: 'pt',
        heading: 'Entrada de senha única',
        description: 'Campos de entrada para senha de uso único.',
        formHeading: 'Formulários reativos',
        formDescription: 'Vincule formControlName: o valor do formulário é exibido, cada alteração chega ao formulário uma vez e disable() desativa o componente.',
        formValueLabel: 'Valor do formulário',
        digitsHeading: 'Apenas dígitos, com envio automático',
        digitsDescription: 'Letras são rejeitadas e (completed) é emitido quando a última casa é preenchida.',
        completedLabel: 'Código concluído',
    },
};
