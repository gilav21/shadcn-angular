// demo/src/app/demos/inputs/calendar-demo.locales.ts
import type { LocaleMeta } from '../../../../../packages/components/lib/i18n';

export interface CalendarDemoLocale extends LocaleMeta {
  title: string;
  description: string;
  modes: {
    single: string;
    range: string;
    multi: string;
    withSelectors: string;
    dateTime: string;
    dateTimeRange: string;
    rangeWithTimeRange: string;
    startMonString: string;
    timeApplied: string;
    constrained: string;
  };
  captions: {
    timeApplied: string;
    constrained: string;
  };
  selectedValueLabel: string;
  showcase: {
    defaultEnglish: string;
    hebrewRtl: string;
    japanese: string;
  };
}

export const CALENDAR_DEMO_LOCALES: Record<string, CalendarDemoLocale> = {
  en: { code: 'en',
    title: 'Calendar',
    description: 'A date picker calendar component supporting single, range, and multi-selection modes.',
    modes: {
      single: 'Single Mode', range: 'Range Mode', multi: 'Multi Mode',
      withSelectors: 'With Selectors', dateTime: 'Date & Time',
      dateTimeRange: 'Date & Time Range', rangeWithTimeRange: 'Range with Time Range',
      startMonString: 'Start Mon (String)',
      timeApplied: 'Single + Time (value shown)',
      constrained: 'Constrained dates',
    },
    captions: {
      timeApplied: 'Try it: pick a day, then change the time below — the value keeps the hour and minute you set.',
      constrained: 'Weekdays in the next two months. Use the arrow keys, Home, End and Page Up/Down to move between days.',
    },
    selectedValueLabel: 'Selected:',
    showcase: { defaultEnglish: 'Default (English)', hebrewRtl: 'Hebrew (RTL)', japanese: 'Japanese' },
  },
  he: { code: 'he', rtl: true,
    title: 'לוח שנה',
    description: 'רכיב לוח שנה לבחירת תאריך, תומך במצבי בחירה יחידה, טווח ובחירה מרובה.',
    modes: {
      single: 'מצב יחיד', range: 'מצב טווח', multi: 'מצב מרובה',
      withSelectors: 'עם בוררים', dateTime: 'תאריך ושעה',
      dateTimeRange: 'טווח תאריך ושעה', rangeWithTimeRange: 'טווח עם טווח שעות',
      startMonString: 'התחלה ביום שני (מחרוזת)',
      timeApplied: 'יחיד + שעה (הערך מוצג)',
      constrained: 'תאריכים מוגבלים',
    },
    captions: {
      timeApplied: 'נסה: בחר יום ואז שנה את השעה למטה — הערך שומר על השעה והדקה שהגדרת.',
      constrained: 'ימי חול בחודשיים הקרובים. אפשר לנוע בין הימים במקשי החצים, Home,‏ End ו-Page Up/Down.',
    },
    selectedValueLabel: 'נבחר:',
    showcase: { defaultEnglish: 'ברירת מחדל (אנגלית)', hebrewRtl: 'עברית (RTL)', japanese: 'יפנית' },
  },
  ar: { code: 'ar', rtl: true,
    title: 'التقويم',
    description: 'مكوّن تقويم لاختيار التاريخ يدعم وضع الاختيار الفردي والنطاق والاختيار المتعدد.',
    modes: {
      single: 'الوضع الفردي', range: 'وضع النطاق', multi: 'الوضع المتعدد',
      withSelectors: 'مع المحدِّدات', dateTime: 'التاريخ والوقت',
      dateTimeRange: 'نطاق التاريخ والوقت', rangeWithTimeRange: 'نطاق مع نطاق وقت',
      startMonString: 'البداية الإثنين (نص)',
      timeApplied: 'فردي + وقت (القيمة ظاهرة)',
      constrained: 'تواريخ مقيّدة',
    },
    captions: {
      timeApplied: 'جرّب: اختر يومًا ثم غيّر الوقت بالأسفل — تحتفظ القيمة بالساعة والدقيقة اللتين ضبطتهما.',
      constrained: 'أيام العمل خلال الشهرين القادمين. تنقّل بين الأيام بمفاتيح الأسهم وHome وEnd وPage Up/Down.',
    },
    selectedValueLabel: 'المحدد:',
    showcase: { defaultEnglish: 'الافتراضي (الإنجليزية)', hebrewRtl: 'العبرية (RTL)', japanese: 'اليابانية' },
  },
  de: { code: 'de',
    title: 'Kalender',
    description: 'Eine Datumsauswahl-Komponente, die Einzel-, Bereichs- und Mehrfachauswahl unterstützt.',
    modes: {
      single: 'Einzelmodus', range: 'Bereichsmodus', multi: 'Mehrfachmodus',
      withSelectors: 'Mit Auswahlfeldern', dateTime: 'Datum & Uhrzeit',
      dateTimeRange: 'Datum & Zeitbereich', rangeWithTimeRange: 'Bereich mit Zeitbereich',
      startMonString: 'Beginn Montag (String)',
      timeApplied: 'Einzeln + Uhrzeit (Wert sichtbar)',
      constrained: 'Eingeschränkte Daten',
    },
    captions: {
      timeApplied: 'Ausprobieren: einen Tag wählen, dann unten die Uhrzeit ändern — der Wert behält die gesetzte Stunde und Minute.',
      constrained: 'Werktage der nächsten zwei Monate. Mit Pfeiltasten, Pos1, Ende und Bild auf/ab zwischen den Tagen wechseln.',
    },
    selectedValueLabel: 'Ausgewählt:',
    showcase: { defaultEnglish: 'Standard (Englisch)', hebrewRtl: 'Hebräisch (RTL)', japanese: 'Japanisch' },
  },
  fr: { code: 'fr',
    title: 'Calendrier',
    description: 'Un sélecteur de date prenant en charge les modes simple, plage et sélection multiple.',
    modes: {
      single: 'Mode simple', range: 'Mode plage', multi: 'Mode multiple',
      withSelectors: 'Avec sélecteurs', dateTime: 'Date et heure',
      dateTimeRange: 'Plage date et heure', rangeWithTimeRange: 'Plage avec plage horaire',
      startMonString: 'Début lundi (chaîne)',
      timeApplied: 'Simple + heure (valeur affichée)',
      constrained: 'Dates limitées',
    },
    captions: {
      timeApplied: 'Essayez : choisissez un jour, puis modifiez l\'heure en dessous — la valeur conserve l\'heure et la minute définies.',
      constrained: 'Jours de semaine des deux prochains mois. Les flèches, Origine, Fin et Page préc./suiv. déplacent d\'un jour à l\'autre.',
    },
    selectedValueLabel: 'Sélectionné :',
    showcase: { defaultEnglish: 'Par défaut (anglais)', hebrewRtl: 'Hébreu (RTL)', japanese: 'Japonais' },
  },
  es: { code: 'es',
    title: 'Calendario',
    description: 'Componente de calendario para seleccionar fechas, con modos único, rango y múltiple.',
    modes: {
      single: 'Modo único', range: 'Modo rango', multi: 'Modo múltiple',
      withSelectors: 'Con selectores', dateTime: 'Fecha y hora',
      dateTimeRange: 'Rango de fecha y hora', rangeWithTimeRange: 'Rango con rango de hora',
      startMonString: 'Inicio lunes (cadena)',
      timeApplied: 'Único + hora (valor mostrado)',
      constrained: 'Fechas restringidas',
    },
    captions: {
      timeApplied: 'Pruébalo: elige un día y luego cambia la hora de abajo — el valor conserva la hora y el minuto que fijaste.',
      constrained: 'Días laborables de los próximos dos meses. Muévete con las flechas, Inicio, Fin y Re Pág/Av Pág.',
    },
    selectedValueLabel: 'Seleccionado:',
    showcase: { defaultEnglish: 'Predeterminado (inglés)', hebrewRtl: 'Hebreo (RTL)', japanese: 'Japonés' },
  },
  ja: { code: 'ja',
    title: 'カレンダー',
    description: '単一・範囲・複数選択をサポートする日付選択コンポーネントです。',
    modes: {
      single: '単一モード', range: '範囲モード', multi: '複数モード',
      withSelectors: 'セレクター付き', dateTime: '日付と時刻',
      dateTimeRange: '日付と時刻の範囲', rangeWithTimeRange: '範囲＋時刻範囲',
      startMonString: '月曜開始（文字列）',
      timeApplied: '単一＋時刻（値を表示）',
      constrained: '日付の制限',
    },
    captions: {
      timeApplied: 'お試しください: 日付を選び、下の時刻を変更すると、値は設定した時と分を保持します。',
      constrained: '今後 2 か月の平日のみ選択できます。矢印キー、Home、End、Page Up/Down で日付を移動します。',
    },
    selectedValueLabel: '選択中:',
    showcase: { defaultEnglish: 'デフォルト (英語)', hebrewRtl: 'ヘブライ語 (RTL)', japanese: '日本語' },
  },
  zh: { code: 'zh',
    title: '日历',
    description: '日期选择器组件，支持单选、区间和多选模式。',
    modes: {
      single: '单选模式', range: '区间模式', multi: '多选模式',
      withSelectors: '带选择器', dateTime: '日期和时间',
      dateTimeRange: '日期与时间区间', rangeWithTimeRange: '区间与时间区间',
      startMonString: '周一开始（字符串）',
      timeApplied: '单选＋时间（显示取值）',
      constrained: '受限日期',
    },
    captions: {
      timeApplied: '试一试：先选一天，再修改下方的时间——取值会保留你设置的时和分。',
      constrained: '仅可选择未来两个月内的工作日。使用方向键、Home、End 和 Page Up/Down 在日期间移动。',
    },
    selectedValueLabel: '已选择:',
    showcase: { defaultEnglish: '默认（英语）', hebrewRtl: '希伯来语（RTL）', japanese: '日语' },
  },
  ru: { code: 'ru',
    title: 'Календарь',
    description: 'Компонент выбора даты с режимами одиночного, диапазонного и множественного выбора.',
    modes: {
      single: 'Одиночный режим', range: 'Диапазон', multi: 'Множественный режим',
      withSelectors: 'С селекторами', dateTime: 'Дата и время',
      dateTimeRange: 'Диапазон даты и времени', rangeWithTimeRange: 'Диапазон с диапазоном времени',
      startMonString: 'Начало с понедельника (строка)',
      timeApplied: 'Одиночный + время (значение видно)',
      constrained: 'Ограниченные даты',
    },
    captions: {
      timeApplied: 'Попробуйте: выберите день, затем измените время ниже — значение сохранит заданные часы и минуты.',
      constrained: 'Будни ближайших двух месяцев. Перемещайтесь стрелками, Home, End и Page Up/Down.',
    },
    selectedValueLabel: 'Выбрано:',
    showcase: { defaultEnglish: 'По умолчанию (английский)', hebrewRtl: 'Иврит (RTL)', japanese: 'Японский' },
  },
  pt: { code: 'pt',
    title: 'Calendário',
    description: 'Componente de seleção de datas com modos único, intervalo e múltipla seleção.',
    modes: {
      single: 'Modo único', range: 'Modo intervalo', multi: 'Modo múltiplo',
      withSelectors: 'Com seletores', dateTime: 'Data e hora',
      dateTimeRange: 'Intervalo de data e hora', rangeWithTimeRange: 'Intervalo com intervalo de hora',
      startMonString: 'Início segunda (string)',
      timeApplied: 'Único + hora (valor exibido)',
      constrained: 'Datas restritas',
    },
    captions: {
      timeApplied: 'Experimente: escolha um dia e depois altere a hora abaixo — o valor mantém a hora e o minuto definidos.',
      constrained: 'Dias úteis dos próximos dois meses. Use as setas, Home, End e Page Up/Down para mudar de dia.',
    },
    selectedValueLabel: 'Selecionado:',
    showcase: { defaultEnglish: 'Padrão (inglês)', hebrewRtl: 'Hebraico (RTL)', japanese: 'Japonês' },
  },
};
