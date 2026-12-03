import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-color-picker>`. Covers the various
 * aria-labels (saturation/hue/alpha/RGB/HSL channels), the "Recent"
 * and "Extracted palette" section labels, and the copy-format buttons.
 */
export interface ColorPickerLocale extends LocaleMeta {
    pickColorFromImage: string;
    saturationValue: string;
    hue: string;
    alpha: string;
    recent: string;
    recentColors: string;
    extractedPalette: string;
    editColorA: string;
    editColorB: string;
    copyHex: string;
    copyRgb: string;
    copyHsl: string;
    copyOklch: string;
    red: string;
    green: string;
    blue: string;
    saturation: string;
    lightness: string;
    /** `aria-label` of a recent-colors swatch. Interpolates `{color}`. */
    applyRecentColor: string;
    /** `aria-label` of an extracted-palette swatch. Interpolates `{color}`. */
    applyExtractedColor: string;
    /** `aria-label` of a preset swatch. Interpolates `{color}`. */
    selectColor: string;
    /** `aria-label` of a colour-harmony swatch, which copies the colour. Interpolates `{color}`. */
    copyColor: string;
    /** Tooltip of the screen eyedropper button. */
    pickColorFromScreen: string;
    /** `aria-valuetext` of the saturation/value area. Interpolates `{saturation}` and `{value}` (percentages). */
    areaValueText: string;
    /** Tooltip of the contrast checker's colour-A button. */
    editColorAHint: string;
    /** Tooltip of the contrast checker's colour-B button. */
    editColorBHint: string;
    /** Tooltip of a colour-harmony swatch before it is copied. Interpolates `{color}`. */
    clickToCopyColor: string;
    /** Tooltip of a colour-harmony swatch just copied. Interpolates `{color}`. */
    copiedColor: string;
}

export const COLOR_PICKER_LOCALES: Record<string, ColorPickerLocale> = {
    en: {
        code: 'en',
        pickColorFromImage: 'Pick color from image',
        saturationValue: 'Saturation and value',
        hue: 'Hue', alpha: 'Alpha',
        recent: 'Recent', recentColors: 'Recent colors', extractedPalette: 'Extracted palette',
        editColorA: 'Edit color A', editColorB: 'Edit color B',
        copyHex: 'Copy hex', copyRgb: 'Copy rgb', copyHsl: 'Copy hsl', copyOklch: 'Copy oklch',
        red: 'Red', green: 'Green', blue: 'Blue',
        saturation: 'Saturation', lightness: 'Lightness',
        applyRecentColor: 'Apply recent {color}',
        applyExtractedColor: 'Apply extracted {color}',
        selectColor: 'Select {color}',
        copyColor: 'Copy {color}',
        pickColorFromScreen: 'Pick color from screen',
        areaValueText: 'S {saturation}%, V {value}%',
        editColorAHint: 'Edit color A with the picker above',
        editColorBHint: 'Edit color B with the picker above',
        clickToCopyColor: 'Click to copy {color}',
        copiedColor: 'Copied {color}',
    },
    he: {
        code: 'he', rtl: true,
        pickColorFromImage: 'בחר צבע מתמונה',
        saturationValue: 'רוויה וערך',
        hue: 'גוון', alpha: 'אלפא',
        recent: 'אחרונים', recentColors: 'צבעים אחרונים', extractedPalette: 'פלטה שחולצה',
        editColorA: 'ערוך צבע A', editColorB: 'ערוך צבע B',
        copyHex: 'העתק hex', copyRgb: 'העתק rgb', copyHsl: 'העתק hsl', copyOklch: 'העתק oklch',
        red: 'אדום', green: 'ירוק', blue: 'כחול',
        saturation: 'רוויה', lightness: 'בהירות',
        applyRecentColor: 'החל צבע אחרון {color}',
        applyExtractedColor: 'החל צבע שחולץ {color}',
        selectColor: 'בחר {color}',
        copyColor: 'העתק {color}',
        pickColorFromScreen: 'בחר צבע מהמסך',
        areaValueText: 'רוויה {saturation}%, ערך {value}%',
        editColorAHint: 'ערוך את צבע A בבורר שלמעלה',
        editColorBHint: 'ערוך את צבע B בבורר שלמעלה',
        clickToCopyColor: 'לחץ כדי להעתיק {color}',
        copiedColor: '{color} הועתק',
    },
    ar: {
        code: 'ar', rtl: true,
        pickColorFromImage: 'اختر اللون من الصورة',
        saturationValue: 'التشبع والقيمة',
        hue: 'تدرج اللون', alpha: 'الشفافية',
        recent: 'الأخيرة', recentColors: 'الألوان الأخيرة', extractedPalette: 'اللوحة المستخرجة',
        editColorA: 'تعديل اللون A', editColorB: 'تعديل اللون B',
        copyHex: 'نسخ hex', copyRgb: 'نسخ rgb', copyHsl: 'نسخ hsl', copyOklch: 'نسخ oklch',
        red: 'أحمر', green: 'أخضر', blue: 'أزرق',
        saturation: 'التشبع', lightness: 'السطوع',
        applyRecentColor: 'تطبيق اللون الأخير {color}',
        applyExtractedColor: 'تطبيق اللون المستخرج {color}',
        selectColor: 'اختيار {color}',
        copyColor: 'نسخ {color}',
        pickColorFromScreen: 'اختر اللون من الشاشة',
        areaValueText: 'التشبع {saturation}%، القيمة {value}%',
        editColorAHint: 'عدّل اللون A باستخدام المنتقي أعلاه',
        editColorBHint: 'عدّل اللون B باستخدام المنتقي أعلاه',
        clickToCopyColor: 'انقر لنسخ {color}',
        copiedColor: 'تم نسخ {color}',
    },
    de: {
        code: 'de',
        pickColorFromImage: 'Farbe aus Bild wählen',
        saturationValue: 'Sättigung und Wert',
        hue: 'Farbton', alpha: 'Alpha',
        recent: 'Zuletzt', recentColors: 'Letzte Farben', extractedPalette: 'Extrahierte Palette',
        editColorA: 'Farbe A bearbeiten', editColorB: 'Farbe B bearbeiten',
        copyHex: 'Hex kopieren', copyRgb: 'RGB kopieren', copyHsl: 'HSL kopieren', copyOklch: 'Oklch kopieren',
        red: 'Rot', green: 'Grün', blue: 'Blau',
        saturation: 'Sättigung', lightness: 'Helligkeit',
        applyRecentColor: 'Letzte Farbe {color} anwenden',
        applyExtractedColor: 'Extrahierte Farbe {color} anwenden',
        selectColor: '{color} auswählen',
        copyColor: '{color} kopieren',
        pickColorFromScreen: 'Farbe vom Bildschirm wählen',
        areaValueText: 'S {saturation} %, V {value} %',
        editColorAHint: 'Farbe A mit dem Farbwähler oben bearbeiten',
        editColorBHint: 'Farbe B mit dem Farbwähler oben bearbeiten',
        clickToCopyColor: 'Klicken, um {color} zu kopieren',
        copiedColor: '{color} kopiert',
    },
    fr: {
        code: 'fr',
        pickColorFromImage: 'Sélectionner la couleur dans l\'image',
        saturationValue: 'Saturation et valeur',
        hue: 'Teinte', alpha: 'Alpha',
        recent: 'Récents', recentColors: 'Couleurs récentes', extractedPalette: 'Palette extraite',
        editColorA: 'Modifier la couleur A', editColorB: 'Modifier la couleur B',
        copyHex: 'Copier hex', copyRgb: 'Copier rgb', copyHsl: 'Copier hsl', copyOklch: 'Copier oklch',
        red: 'Rouge', green: 'Vert', blue: 'Bleu',
        saturation: 'Saturation', lightness: 'Luminosité',
        applyRecentColor: 'Appliquer la couleur récente {color}',
        applyExtractedColor: 'Appliquer la couleur extraite {color}',
        selectColor: 'Sélectionner {color}',
        copyColor: 'Copier {color}',
        pickColorFromScreen: 'Sélectionner une couleur à l\'écran',
        areaValueText: 'S {saturation} %, V {value} %',
        editColorAHint: 'Modifier la couleur A avec le sélecteur ci-dessus',
        editColorBHint: 'Modifier la couleur B avec le sélecteur ci-dessus',
        clickToCopyColor: 'Cliquer pour copier {color}',
        copiedColor: '{color} copié',
    },
    es: {
        code: 'es',
        pickColorFromImage: 'Elegir color de la imagen',
        saturationValue: 'Saturación y valor',
        hue: 'Tono', alpha: 'Alfa',
        recent: 'Recientes', recentColors: 'Colores recientes', extractedPalette: 'Paleta extraída',
        editColorA: 'Editar color A', editColorB: 'Editar color B',
        copyHex: 'Copiar hex', copyRgb: 'Copiar rgb', copyHsl: 'Copiar hsl', copyOklch: 'Copiar oklch',
        red: 'Rojo', green: 'Verde', blue: 'Azul',
        saturation: 'Saturación', lightness: 'Luminosidad',
        applyRecentColor: 'Aplicar color reciente {color}',
        applyExtractedColor: 'Aplicar color extraído {color}',
        selectColor: 'Seleccionar {color}',
        copyColor: 'Copiar {color}',
        pickColorFromScreen: 'Elegir color de la pantalla',
        areaValueText: 'S {saturation} %, V {value} %',
        editColorAHint: 'Editar el color A con el selector de arriba',
        editColorBHint: 'Editar el color B con el selector de arriba',
        clickToCopyColor: 'Haz clic para copiar {color}',
        copiedColor: '{color} copiado',
    },
    ja: {
        code: 'ja',
        pickColorFromImage: '画像から色を選択',
        saturationValue: '彩度と明度',
        hue: '色相', alpha: 'アルファ',
        recent: '最近', recentColors: '最近の色', extractedPalette: '抽出されたパレット',
        editColorA: '色 A を編集', editColorB: '色 B を編集',
        copyHex: 'HEX をコピー', copyRgb: 'RGB をコピー', copyHsl: 'HSL をコピー', copyOklch: 'OKLCH をコピー',
        red: '赤', green: '緑', blue: '青',
        saturation: '彩度', lightness: '明度',
        applyRecentColor: '最近の色 {color} を適用',
        applyExtractedColor: '抽出した色 {color} を適用',
        selectColor: '{color} を選択',
        copyColor: '{color} をコピー',
        pickColorFromScreen: '画面から色を選択',
        areaValueText: '彩度 {saturation}%、明度 {value}%',
        editColorAHint: '上のピッカーで色 A を編集',
        editColorBHint: '上のピッカーで色 B を編集',
        clickToCopyColor: 'クリックして {color} をコピー',
        copiedColor: '{color} をコピーしました',
    },
    zh: {
        code: 'zh',
        pickColorFromImage: '从图像中选取颜色',
        saturationValue: '饱和度和明度',
        hue: '色相', alpha: '透明度',
        recent: '最近', recentColors: '最近的颜色', extractedPalette: '提取的调色板',
        editColorA: '编辑颜色 A', editColorB: '编辑颜色 B',
        copyHex: '复制 hex', copyRgb: '复制 rgb', copyHsl: '复制 hsl', copyOklch: '复制 oklch',
        red: '红', green: '绿', blue: '蓝',
        saturation: '饱和度', lightness: '亮度',
        applyRecentColor: '应用最近使用的颜色 {color}',
        applyExtractedColor: '应用提取的颜色 {color}',
        selectColor: '选择 {color}',
        copyColor: '复制 {color}',
        pickColorFromScreen: '从屏幕选取颜色',
        areaValueText: '饱和度 {saturation}%，明度 {value}%',
        editColorAHint: '使用上方的取色器编辑颜色 A',
        editColorBHint: '使用上方的取色器编辑颜色 B',
        clickToCopyColor: '点击复制 {color}',
        copiedColor: '已复制 {color}',
    },
    ru: {
        code: 'ru',
        pickColorFromImage: 'Выбрать цвет из изображения',
        saturationValue: 'Насыщенность и значение',
        hue: 'Оттенок', alpha: 'Альфа',
        recent: 'Недавние', recentColors: 'Недавние цвета', extractedPalette: 'Извлечённая палитра',
        editColorA: 'Изменить цвет A', editColorB: 'Изменить цвет B',
        copyHex: 'Копировать hex', copyRgb: 'Копировать rgb', copyHsl: 'Копировать hsl', copyOklch: 'Копировать oklch',
        red: 'Красный', green: 'Зелёный', blue: 'Синий',
        saturation: 'Насыщенность', lightness: 'Светлота',
        applyRecentColor: 'Применить недавний цвет {color}',
        applyExtractedColor: 'Применить извлечённый цвет {color}',
        selectColor: 'Выбрать {color}',
        copyColor: 'Копировать {color}',
        pickColorFromScreen: 'Выбрать цвет с экрана',
        areaValueText: 'Насыщенность {saturation} %, значение {value} %',
        editColorAHint: 'Изменить цвет A с помощью палитры выше',
        editColorBHint: 'Изменить цвет B с помощью палитры выше',
        clickToCopyColor: 'Нажмите, чтобы скопировать {color}',
        copiedColor: '{color} скопирован',
    },
    pt: {
        code: 'pt',
        pickColorFromImage: 'Escolher cor da imagem',
        saturationValue: 'Saturação e valor',
        hue: 'Matiz', alpha: 'Alfa',
        recent: 'Recentes', recentColors: 'Cores recentes', extractedPalette: 'Paleta extraída',
        editColorA: 'Editar cor A', editColorB: 'Editar cor B',
        copyHex: 'Copiar hex', copyRgb: 'Copiar rgb', copyHsl: 'Copiar hsl', copyOklch: 'Copiar oklch',
        red: 'Vermelho', green: 'Verde', blue: 'Azul',
        saturation: 'Saturação', lightness: 'Luminosidade',
        applyRecentColor: 'Aplicar cor recente {color}',
        applyExtractedColor: 'Aplicar cor extraída {color}',
        selectColor: 'Selecionar {color}',
        copyColor: 'Copiar {color}',
        pickColorFromScreen: 'Escolher cor da tela',
        areaValueText: 'S {saturation}%, V {value}%',
        editColorAHint: 'Editar a cor A com o seletor acima',
        editColorBHint: 'Editar a cor B com o seletor acima',
        clickToCopyColor: 'Clique para copiar {color}',
        copiedColor: '{color} copiado',
    },
};
