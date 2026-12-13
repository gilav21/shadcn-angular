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
    /** `aria-label` of the hex text field. */
    hexValue: string;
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
    /** Heading of the palette extracted from an image. */
    fromImage: string;
    /** Heading of the preset swatches. */
    presets: string;
    /** Heading of the colour harmonies. */
    harmonies: string;
    /** Button that drops the extracted palette. */
    clear: string;
    /** Between the two colours of the contrast checker. */
    versus: string;
    /** Contrast grade that passes for large text only. `AA` and `AAA` are level names. */
    contrastAaLarge: string;
    /** Contrast grade below every level. */
    contrastFail: string;
    /** Name of a colour harmony. */
    harmonyReadable: string;
    /** Tooltip explaining the harmony of the same name. */
    harmonyReadableHint: string;
    /** Name of a colour harmony. */
    harmonyOpposite: string;
    /** Tooltip explaining the harmony of the same name. */
    harmonyOppositeHint: string;
    /** Name of a colour harmony. */
    harmonyNeighbors: string;
    /** Tooltip explaining the harmony of the same name. */
    harmonyNeighborsHint: string;
    /** Name of a colour harmony. */
    harmonyTrio: string;
    /** Tooltip explaining the harmony of the same name. */
    harmonyTrioHint: string;
    /** Name of a colour harmony. */
    harmonyQuartet: string;
    /** Tooltip explaining the harmony of the same name. */
    harmonyQuartetHint: string;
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
        hexValue: 'Hex value',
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
        fromImage: 'From image',
        presets: 'Presets',
        harmonies: 'Harmonies',
        clear: 'Clear',
        versus: 'vs',
        contrastAaLarge: 'AA Large',
        contrastFail: 'Fail',
        harmonyReadable: 'Readable',
        harmonyReadableHint: 'Best color for TEXT on this background. Black or white, whichever has higher WCAG contrast. Use this for labels, body text, or icons that must stay legible.',
        harmonyOpposite: 'Opposite',
        harmonyOppositeHint: 'Opposite on the color wheel — vibrant visual pop. Use for accents that should grab the eye (buttons, badges, highlights). NOT a readable text color: complementary pairs often have similar brightness, so contrast for text can be poor. Use "Readable" above for text.',
        harmonyNeighbors: 'Neighbors',
        harmonyNeighborsHint: 'Sit right next to this color on the wheel — calm and harmonious. Great for backgrounds, gradients, and sections that should feel related.',
        harmonyTrio: 'Trio',
        harmonyTrioHint: 'Three evenly-spaced colors — balanced and lively without clashing. Use one as the main color and the others as accents.',
        harmonyQuartet: 'Quartet',
        harmonyQuartetHint: 'Two pairs of opposites — a rich, bold four-color palette. Pick one as the dominant color, the rest as supporting accents.',
    },
    he: {
        code: 'he', rtl: true,
        pickColorFromImage: 'בחר צבע מתמונה',
        saturationValue: 'רוויה וערך',
        hue: 'גוון', alpha: 'אלפא',
        recent: 'אחרונים', recentColors: 'צבעים אחרונים', extractedPalette: 'פלטה שחולצה',
        editColorA: 'ערוך צבע A', editColorB: 'ערוך צבע B',
        copyHex: 'העתק hex', copyRgb: 'העתק rgb', copyHsl: 'העתק hsl', copyOklch: 'העתק oklch',
        hexValue: 'ערך hex',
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
        fromImage: 'מתוך תמונה',
        presets: 'ערכים מוכנים',
        harmonies: 'הרמוניות',
        clear: 'ניקוי',
        versus: 'מול',
        contrastAaLarge: 'AA טקסט גדול',
        contrastFail: 'נכשל',
        harmonyReadable: 'קריא',
        harmonyReadableHint: 'הצבע הטוב ביותר לטקסט על רקע זה: שחור או לבן, לפי הניגודיות הגבוהה יותר לפי WCAG. מתאים לתוויות, לטקסט רץ ולסמלים שחייבים להישאר קריאים.',
        harmonyOpposite: 'משלים',
        harmonyOppositeHint: 'הצבע הנגדי בגלגל הצבעים — בולט ותוסס. מתאים להדגשות שאמורות למשוך את העין (כפתורים, תגים, סימונים). לא צבע טקסט קריא: לזוגות משלימים יש לעיתים בהירות דומה. לטקסט השתמשו ב"קריא" שלמעלה.',
        harmonyNeighbors: 'שכנים',
        harmonyNeighborsHint: 'צבעים סמוכים בגלגל הצבעים — רגועים והרמוניים. מתאימים לרקעים, למעברי צבע ולאזורים שאמורים להרגיש קשורים.',
        harmonyTrio: 'שלישייה',
        harmonyTrioHint: 'שלושה צבעים במרווחים שווים — מאוזנים וחיים בלי להתנגש. השתמשו באחד כצבע ראשי ובאחרים להדגשה.',
        harmonyQuartet: 'רביעייה',
        harmonyQuartetHint: 'שני זוגות נגדיים — פלטה עשירה ונועזת של ארבעה צבעים. בחרו אחד כצבע דומיננטי ואת השאר כתומכים.',
    },
    ar: {
        code: 'ar', rtl: true,
        pickColorFromImage: 'اختر اللون من الصورة',
        saturationValue: 'التشبع والقيمة',
        hue: 'تدرج اللون', alpha: 'الشفافية',
        recent: 'الأخيرة', recentColors: 'الألوان الأخيرة', extractedPalette: 'اللوحة المستخرجة',
        editColorA: 'تعديل اللون A', editColorB: 'تعديل اللون B',
        copyHex: 'نسخ hex', copyRgb: 'نسخ rgb', copyHsl: 'نسخ hsl', copyOklch: 'نسخ oklch',
        hexValue: 'قيمة hex',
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
        fromImage: 'من الصورة',
        presets: 'الإعدادات المسبقة',
        harmonies: 'التناغمات',
        clear: 'مسح',
        versus: 'مقابل',
        contrastAaLarge: 'AA للنص الكبير',
        contrastFail: 'غير مستوفٍ',
        harmonyReadable: 'مقروء',
        harmonyReadableHint: 'أفضل لون للنص على هذه الخلفية: الأسود أو الأبيض، أيهما أعلى تباينًا وفق WCAG. استخدمه للتسميات والنص الأساسي والأيقونات التي يجب أن تبقى مقروءة.',
        harmonyOpposite: 'مقابل',
        harmonyOppositeHint: 'اللون المقابل على عجلة الألوان — بروز بصري قوي. استخدمه للعناصر التي يجب أن تلفت النظر (الأزرار والشارات والتمييز). ليس لونًا مقروءًا للنص: كثيرًا ما تتقارب شدة سطوع اللونين المتكاملين. للنص استخدم "مقروء" أعلاه.',
        harmonyNeighbors: 'متجاورة',
        harmonyNeighborsHint: 'ألوان مجاورة على عجلة الألوان — هادئة ومتناغمة. ممتازة للخلفيات والتدرجات والأقسام المترابطة.',
        harmonyTrio: 'ثلاثي',
        harmonyTrioHint: 'ثلاثة ألوان متساوية التباعد — متوازنة وحيوية دون تنافر. استخدم أحدها لونًا رئيسيًا والباقي للتمييز.',
        harmonyQuartet: 'رباعي',
        harmonyQuartetHint: 'زوجان من الألوان المتقابلة — لوحة غنية وجريئة من أربعة ألوان. اختر أحدها سائدًا والباقي مساندًا.',
    },
    de: {
        code: 'de',
        pickColorFromImage: 'Farbe aus Bild wählen',
        saturationValue: 'Sättigung und Wert',
        hue: 'Farbton', alpha: 'Alpha',
        recent: 'Zuletzt', recentColors: 'Letzte Farben', extractedPalette: 'Extrahierte Palette',
        editColorA: 'Farbe A bearbeiten', editColorB: 'Farbe B bearbeiten',
        copyHex: 'Hex kopieren', copyRgb: 'RGB kopieren', copyHsl: 'HSL kopieren', copyOklch: 'Oklch kopieren',
        hexValue: 'Hex-Wert',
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
        fromImage: 'Aus Bild',
        presets: 'Voreinstellungen',
        harmonies: 'Harmonien',
        clear: 'Leeren',
        versus: 'vs.',
        contrastAaLarge: 'AA (groß)',
        contrastFail: 'Ungenügend',
        harmonyReadable: 'Lesbar',
        harmonyReadableHint: 'Beste Farbe für TEXT auf diesem Hintergrund: Schwarz oder Weiß, je nachdem, was nach WCAG den höheren Kontrast hat. Für Beschriftungen, Fließtext und Symbole, die lesbar bleiben müssen.',
        harmonyOpposite: 'Gegenfarbe',
        harmonyOppositeHint: 'Gegenüber im Farbkreis – ein kräftiger Blickfang. Für Akzente, die auffallen sollen (Schaltflächen, Badges, Hervorhebungen). KEINE lesbare Textfarbe: Komplementärpaare sind oft ähnlich hell. Für Text oben „Lesbar“ verwenden.',
        harmonyNeighbors: 'Nachbarn',
        harmonyNeighborsHint: 'Direkt daneben im Farbkreis – ruhig und harmonisch. Gut für Hintergründe, Verläufe und zusammengehörige Bereiche.',
        harmonyTrio: 'Trio',
        harmonyTrioHint: 'Drei gleichmäßig verteilte Farben – ausgewogen und lebendig, ohne sich zu beißen. Eine als Hauptfarbe, die anderen als Akzente.',
        harmonyQuartet: 'Quartett',
        harmonyQuartetHint: 'Zwei Gegenfarbenpaare – eine reiche, kräftige Palette aus vier Farben. Eine dominiert, die übrigen unterstützen.',
    },
    fr: {
        code: 'fr',
        pickColorFromImage: 'Sélectionner la couleur dans l\'image',
        saturationValue: 'Saturation et valeur',
        hue: 'Teinte', alpha: 'Alpha',
        recent: 'Récents', recentColors: 'Couleurs récentes', extractedPalette: 'Palette extraite',
        editColorA: 'Modifier la couleur A', editColorB: 'Modifier la couleur B',
        copyHex: 'Copier hex', copyRgb: 'Copier rgb', copyHsl: 'Copier hsl', copyOklch: 'Copier oklch',
        hexValue: 'Valeur hex',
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
        fromImage: 'Depuis l\'image',
        presets: 'Préréglages',
        harmonies: 'Harmonies',
        clear: 'Effacer',
        versus: 'vs',
        contrastAaLarge: 'AA grand texte',
        contrastFail: 'Échec',
        harmonyReadable: 'Lisible',
        harmonyReadableHint: 'Meilleure couleur pour du TEXTE sur ce fond : noir ou blanc, selon le contraste WCAG le plus élevé. Pour les libellés, le texte courant et les icônes qui doivent rester lisibles.',
        harmonyOpposite: 'Opposée',
        harmonyOppositeHint: 'À l\'opposé sur le cercle chromatique : un contraste vif. Pour les accents qui doivent attirer l\'œil (boutons, badges, surlignages). PAS une couleur de texte lisible : les complémentaires ont souvent une luminosité proche. Pour le texte, utilisez « Lisible » ci-dessus.',
        harmonyNeighbors: 'Voisines',
        harmonyNeighborsHint: 'Juste à côté sur le cercle chromatique : calmes et harmonieuses. Idéales pour les fonds, les dégradés et les sections liées.',
        harmonyTrio: 'Trio',
        harmonyTrioHint: 'Trois couleurs équidistantes : équilibrées et vives sans se heurter. Une en couleur principale, les autres en accents.',
        harmonyQuartet: 'Quatuor',
        harmonyQuartetHint: 'Deux paires opposées : une palette riche et audacieuse de quatre couleurs. Une dominante, les autres en soutien.',
    },
    es: {
        code: 'es',
        pickColorFromImage: 'Elegir color de la imagen',
        saturationValue: 'Saturación y valor',
        hue: 'Tono', alpha: 'Alfa',
        recent: 'Recientes', recentColors: 'Colores recientes', extractedPalette: 'Paleta extraída',
        editColorA: 'Editar color A', editColorB: 'Editar color B',
        copyHex: 'Copiar hex', copyRgb: 'Copiar rgb', copyHsl: 'Copiar hsl', copyOklch: 'Copiar oklch',
        hexValue: 'Valor hex',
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
        fromImage: 'De la imagen',
        presets: 'Predefinidos',
        harmonies: 'Armonías',
        clear: 'Borrar',
        versus: 'vs.',
        contrastAaLarge: 'AA texto grande',
        contrastFail: 'No apto',
        harmonyReadable: 'Legible',
        harmonyReadableHint: 'El mejor color para TEXTO sobre este fondo: negro o blanco, el que tenga mayor contraste WCAG. Úsalo en etiquetas, texto y iconos que deban leerse.',
        harmonyOpposite: 'Opuesto',
        harmonyOppositeHint: 'Opuesto en la rueda de color: un contraste vibrante. Para acentos que deban llamar la atención (botones, insignias, resaltados). NO es un color de texto legible: los complementarios suelen tener un brillo parecido. Para texto usa «Legible» arriba.',
        harmonyNeighbors: 'Vecinos',
        harmonyNeighborsHint: 'Justo al lado en la rueda de color: tranquilos y armoniosos. Ideales para fondos, degradados y secciones relacionadas.',
        harmonyTrio: 'Trío',
        harmonyTrioHint: 'Tres colores equidistantes: equilibrados y vivos sin chocar. Usa uno como principal y los otros como acentos.',
        harmonyQuartet: 'Cuarteto',
        harmonyQuartetHint: 'Dos pares de opuestos: una paleta rica y atrevida de cuatro colores. Elige uno dominante y los demás de apoyo.',
    },
    ja: {
        code: 'ja',
        pickColorFromImage: '画像から色を選択',
        saturationValue: '彩度と明度',
        hue: '色相', alpha: 'アルファ',
        recent: '最近', recentColors: '最近の色', extractedPalette: '抽出されたパレット',
        editColorA: '色 A を編集', editColorB: '色 B を編集',
        copyHex: 'HEX をコピー', copyRgb: 'RGB をコピー', copyHsl: 'HSL をコピー', copyOklch: 'OKLCH をコピー',
        hexValue: 'HEX 値',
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
        fromImage: '画像から',
        presets: 'プリセット',
        harmonies: '配色',
        clear: 'クリア',
        versus: '対',
        contrastAaLarge: 'AA 大きい文字',
        contrastFail: '不合格',
        harmonyReadable: '可読',
        harmonyReadableHint: 'この背景上の文字に最適な色です。黒か白のうち、WCAG コントラストが高い方です。ラベル、本文、読みやすさが必要なアイコンに使います。',
        harmonyOpposite: '反対色',
        harmonyOppositeHint: '色相環の反対側の色で、鮮やかに目立ちます。目を引きたいアクセント（ボタン、バッジ、強調）に使います。読みやすい文字色ではありません。補色は明るさが近いことが多いためです。文字には上の「可読」を使ってください。',
        harmonyNeighbors: '類似色',
        harmonyNeighborsHint: '色相環で隣り合う色で、落ち着いた調和があります。背景、グラデーション、関連するセクションに最適です。',
        harmonyTrio: '3色',
        harmonyTrioHint: '等間隔の3色で、ぶつからずに生き生きとした調和があります。1色をメインに、残りをアクセントに使います。',
        harmonyQuartet: '4色',
        harmonyQuartetHint: '2組の反対色からなる、豊かで大胆な4色パレットです。1色を主役に、残りを補助に使います。',
    },
    zh: {
        code: 'zh',
        pickColorFromImage: '从图像中选取颜色',
        saturationValue: '饱和度和明度',
        hue: '色相', alpha: '透明度',
        recent: '最近', recentColors: '最近的颜色', extractedPalette: '提取的调色板',
        editColorA: '编辑颜色 A', editColorB: '编辑颜色 B',
        copyHex: '复制 hex', copyRgb: '复制 rgb', copyHsl: '复制 hsl', copyOklch: '复制 oklch',
        hexValue: 'hex 值',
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
        fromImage: '来自图片',
        presets: '预设',
        harmonies: '配色方案',
        clear: '清除',
        versus: '对',
        contrastAaLarge: 'AA 大号文本',
        contrastFail: '未通过',
        harmonyReadable: '易读',
        harmonyReadableHint: '此背景上文字的最佳颜色：黑色或白色中 WCAG 对比度较高者。用于标签、正文和必须清晰可辨的图标。',
        harmonyOpposite: '对比色',
        harmonyOppositeHint: '色轮上的相对色，视觉冲击强。用于需要引人注目的强调元素（按钮、徽章、高亮）。并非易读的文字颜色：互补色的亮度往往相近。文字请使用上方的“易读”。',
        harmonyNeighbors: '邻近色',
        harmonyNeighborsHint: '色轮上紧邻的颜色，沉稳和谐。适合背景、渐变和需要呈现关联感的区块。',
        harmonyTrio: '三色',
        harmonyTrioHint: '均匀分布的三种颜色，平衡活泼而不冲突。一种作主色，其余作点缀。',
        harmonyQuartet: '四色',
        harmonyQuartetHint: '两组相对色构成的四色盘，丰富大胆。选一种为主色，其余作辅助。',
    },
    ru: {
        code: 'ru',
        pickColorFromImage: 'Выбрать цвет из изображения',
        saturationValue: 'Насыщенность и значение',
        hue: 'Оттенок', alpha: 'Альфа',
        recent: 'Недавние', recentColors: 'Недавние цвета', extractedPalette: 'Извлечённая палитра',
        editColorA: 'Изменить цвет A', editColorB: 'Изменить цвет B',
        copyHex: 'Копировать hex', copyRgb: 'Копировать rgb', copyHsl: 'Копировать hsl', copyOklch: 'Копировать oklch',
        hexValue: 'Значение hex',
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
        fromImage: 'Из изображения',
        presets: 'Заготовки',
        harmonies: 'Гармонии',
        clear: 'Очистить',
        versus: 'и',
        contrastAaLarge: 'AA крупный текст',
        contrastFail: 'Не пройдено',
        harmonyReadable: 'Читаемый',
        harmonyReadableHint: 'Лучший цвет для ТЕКСТА на этом фоне: чёрный или белый — тот, у которого выше контраст по WCAG. Для подписей, основного текста и значков, которые должны читаться.',
        harmonyOpposite: 'Контрастный',
        harmonyOppositeHint: 'Противоположный цвет на цветовом круге — яркий акцент. Для элементов, которые должны бросаться в глаза (кнопки, значки, выделения). НЕ читаемый цвет текста: дополнительные цвета часто близки по яркости. Для текста используйте «Читаемый» выше.',
        harmonyNeighbors: 'Соседние',
        harmonyNeighborsHint: 'Соседи на цветовом круге — спокойные и гармоничные. Хороши для фонов, градиентов и связанных разделов.',
        harmonyTrio: 'Триада',
        harmonyTrioHint: 'Три цвета на равном расстоянии — сбалансированно и живо, без конфликтов. Один — основной, остальные — акценты.',
        harmonyQuartet: 'Тетрада',
        harmonyQuartetHint: 'Две пары противоположных цветов — богатая и смелая палитра из четырёх. Один доминирует, остальные поддерживают.',
    },
    pt: {
        code: 'pt',
        pickColorFromImage: 'Escolher cor da imagem',
        saturationValue: 'Saturação e valor',
        hue: 'Matiz', alpha: 'Alfa',
        recent: 'Recentes', recentColors: 'Cores recentes', extractedPalette: 'Paleta extraída',
        editColorA: 'Editar cor A', editColorB: 'Editar cor B',
        copyHex: 'Copiar hex', copyRgb: 'Copiar rgb', copyHsl: 'Copiar hsl', copyOklch: 'Copiar oklch',
        hexValue: 'Valor hex',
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
        fromImage: 'Da imagem',
        presets: 'Predefinições',
        harmonies: 'Harmonias',
        clear: 'Limpar',
        versus: 'vs.',
        contrastAaLarge: 'AA texto grande',
        contrastFail: 'Reprovado',
        harmonyReadable: 'Legível',
        harmonyReadableHint: 'Melhor cor para TEXTO sobre este fundo: preto ou branco, o que tiver maior contraste WCAG. Use em rótulos, texto corrido e ícones que precisam ficar legíveis.',
        harmonyOpposite: 'Oposta',
        harmonyOppositeHint: 'Oposta no círculo cromático: destaque vibrante. Para realces que precisam chamar a atenção (botões, selos, marcações). NÃO é uma cor de texto legível: pares complementares costumam ter brilho parecido. Para texto, use "Legível" acima.',
        harmonyNeighbors: 'Vizinhas',
        harmonyNeighborsHint: 'Logo ao lado no círculo cromático: calmas e harmoniosas. Ótimas para fundos, degradês e seções relacionadas.',
        harmonyTrio: 'Trio',
        harmonyTrioHint: 'Três cores igualmente espaçadas: equilibradas e vivas sem destoar. Use uma como principal e as outras como realce.',
        harmonyQuartet: 'Quarteto',
        harmonyQuartetHint: 'Dois pares opostos: uma paleta rica e ousada de quatro cores. Escolha uma dominante e as demais como apoio.',
    },
};
