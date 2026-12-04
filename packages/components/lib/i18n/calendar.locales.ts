import type { LocaleMeta } from './i18n.types';

/**
 * Locale dictionary for `<ui-calendar>` and its date-filter sub-components
 * (date-picker, date-range-picker, data-table date filters).
 *
 * Only date-related strings live here. Data-table chrome (column-menu
 * actions, pagination labels, etc.) moved to `DataTableLocale` in
 * `ui/data-table/data-table.locales.ts` — Task 9 of the i18n migration.
 */
export interface CalendarLocale extends LocaleMeta {
    monthNames: string[];
    dayNames: string[];
    timeLabel?: string;
    startTimeLabel?: string;
    endTimeLabel?: string;
    prevMonthLabel?: string;
    nextMonthLabel?: string;
    todayLabel?: string;
    clearLabel?: string;
    last7DaysLabel?: string;
    last30DaysLabel?: string;
    thisMonthLabel?: string;
    /** Accessible name of the month dropdown (`showMonthSelect`). */
    monthLabel?: string;
    /** Accessible name of the year dropdown (`showYearSelect`). */
    yearLabel?: string;
}

/**
 * The English dictionary, typed with every label present: what a component
 * falls back to when a partial custom locale omits one.
 */
export const CALENDAR_LOCALE_EN = {
    code: 'en',
    monthNames: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    dayNames: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
    timeLabel: 'Time',
    startTimeLabel: 'Start time',
    endTimeLabel: 'End time',
    prevMonthLabel: 'Previous month',
    nextMonthLabel: 'Next month',
    rtl: false,
    todayLabel: 'Today',
    clearLabel: 'Clear',
    last7DaysLabel: 'Last 7 days',
    last30DaysLabel: 'Last 30 days',
    thisMonthLabel: 'This month',
    monthLabel: 'Month',
    yearLabel: 'Year',
} satisfies Required<CalendarLocale>;

export const CALENDAR_LOCALES: Record<string, CalendarLocale> = {
    en: CALENDAR_LOCALE_EN,
    he: {
        code: 'he',
        rtl: true,
        monthNames: ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'],
        dayNames: ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'],
        timeLabel: 'זמן',
        startTimeLabel: 'שעת התחלה',
        endTimeLabel: 'שעת סיום',
        prevMonthLabel: 'החודש הקודם',
        nextMonthLabel: 'החודש הבא',
        todayLabel: 'היום',
        clearLabel: 'נקה',
        last7DaysLabel: '7 ימים אחרונים',
        last30DaysLabel: '30 ימים אחרונים',
        thisMonthLabel: 'החודש הנוכחי',
        monthLabel: 'חודש',
        yearLabel: 'שנה',
    },
    ar: {
        code: 'ar',
        rtl: true,
        monthNames: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
        dayNames: ['أح', 'إث', 'ثل', 'أر', 'خم', 'جم', 'سب'],
        timeLabel: 'الوقت',
        startTimeLabel: 'وقت البداية',
        endTimeLabel: 'وقت النهاية',
        prevMonthLabel: 'الشهر السابق',
        nextMonthLabel: 'الشهر التالي',
        todayLabel: 'اليوم',
        clearLabel: 'مسح',
        last7DaysLabel: 'آخر 7 أيام',
        last30DaysLabel: 'آخر 30 يومًا',
        thisMonthLabel: 'هذا الشهر',
        monthLabel: 'الشهر',
        yearLabel: 'السنة',
    },
    de: {
        code: 'de',
        monthNames: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
        dayNames: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
        timeLabel: 'Zeit',
        startTimeLabel: 'Startzeit',
        endTimeLabel: 'Endzeit',
        prevMonthLabel: 'Vorheriger Monat',
        nextMonthLabel: 'Nächster Monat',
        rtl: false,
        todayLabel: 'Heute',
        clearLabel: 'Löschen',
        last7DaysLabel: 'Letzte 7 Tage',
        last30DaysLabel: 'Letzte 30 Tage',
        thisMonthLabel: 'Dieser Monat',
        monthLabel: 'Monat',
        yearLabel: 'Jahr',
    },
    fr: {
        code: 'fr',
        monthNames: ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'],
        dayNames: ['Di', 'Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa'],
        timeLabel: 'Heure',
        startTimeLabel: 'Heure de début',
        endTimeLabel: 'Heure de fin',
        prevMonthLabel: 'Mois précédent',
        nextMonthLabel: 'Mois suivant',
        rtl: false,
        todayLabel: 'Aujourd\'hui',
        clearLabel: 'Effacer',
        last7DaysLabel: '7 derniers jours',
        last30DaysLabel: '30 derniers jours',
        thisMonthLabel: 'Ce mois-ci',
        monthLabel: 'Mois',
        yearLabel: 'Année',
    },
    es: {
        code: 'es',
        monthNames: ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'],
        dayNames: ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'],
        timeLabel: 'Hora',
        startTimeLabel: 'Hora de inicio',
        endTimeLabel: 'Hora de fin',
        prevMonthLabel: 'Mes anterior',
        nextMonthLabel: 'Mes siguiente',
        rtl: false,
        todayLabel: 'Hoy',
        clearLabel: 'Borrar',
        last7DaysLabel: 'Últimos 7 días',
        last30DaysLabel: 'Últimos 30 días',
        thisMonthLabel: 'Este mes',
        monthLabel: 'Mes',
        yearLabel: 'Año',
    },
    ja: {
        code: 'ja',
        monthNames: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
        dayNames: ['日', '月', '火', '水', '木', '金', '土'],
        timeLabel: '時間',
        startTimeLabel: '開始時間',
        endTimeLabel: '終了時間',
        prevMonthLabel: '前月',
        nextMonthLabel: '翌月',
        rtl: false,
        todayLabel: '今日',
        clearLabel: 'クリア',
        last7DaysLabel: '過去7日間',
        last30DaysLabel: '過去30日間',
        thisMonthLabel: '今月',
        monthLabel: '月',
        yearLabel: '年',
    },
    zh: {
        code: 'zh',
        monthNames: ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'],
        dayNames: ['日', '一', '二', '三', '四', '五', '六'],
        timeLabel: '时间',
        startTimeLabel: '开始时间',
        endTimeLabel: '结束时间',
        prevMonthLabel: '上个月',
        nextMonthLabel: '下个月',
        rtl: false,
        todayLabel: '今天',
        clearLabel: '清除',
        last7DaysLabel: '最近7天',
        last30DaysLabel: '最近30天',
        thisMonthLabel: '本月',
        monthLabel: '月份',
        yearLabel: '年份',
    },
    ru: {
        code: 'ru',
        monthNames: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
        dayNames: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
        timeLabel: 'Время',
        startTimeLabel: 'Время начала',
        endTimeLabel: 'Время окончания',
        prevMonthLabel: 'Предыдущий месяц',
        nextMonthLabel: 'Следующий месяц',
        rtl: false,
        todayLabel: 'Сегодня',
        clearLabel: 'Очистить',
        last7DaysLabel: 'Последние 7 дней',
        last30DaysLabel: 'Последние 30 дней',
        thisMonthLabel: 'Этот месяц',
        monthLabel: 'Месяц',
        yearLabel: 'Год',
    },
    pt: {
        code: 'pt',
        monthNames: ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'],
        dayNames: ['Do', 'Se', 'Te', 'Qu', 'Qu', 'Se', 'Sá'],
        timeLabel: 'Hora',
        startTimeLabel: 'Hora de início',
        endTimeLabel: 'Hora de fim',
        prevMonthLabel: 'Mês anterior',
        nextMonthLabel: 'Próximo mês',
        rtl: false,
        todayLabel: 'Hoje',
        clearLabel: 'Limpar',
        last7DaysLabel: 'Últimos 7 dias',
        last30DaysLabel: 'Últimos 30 dias',
        thisMonthLabel: 'Este mês',
        monthLabel: 'Mês',
        yearLabel: 'Ano',
    },
};
