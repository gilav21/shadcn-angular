import type { LocaleMeta } from '../../lib/i18n';

/** The scheduler's own words; day and month names come from `Intl`. */
export interface SchedulerLocale extends LocaleMeta {
    today: string;
    previous: string;
    next: string;
    view: string;
    day: string;
    week: string;
    workWeek: string;
    /** `{count}` is the number of days. */
    days: string;
    month: string;
    year: string;
    agenda: string;
    allDay: string;
    repeats: string;
    continues: string;
    newItem: string;
    /** `{count}` items before the first visible hour. */
    earlier: string;
    /** `{count}` items after the last visible hour. */
    later: string;
    /** `{count}` items that do not fit a day of the month. */
    more: string;
    noEvents: string;
    calendars: string;
    /** `{count}` is the ISO week number. */
    weekNumber: string;
    /** The mini month and calendar list, on a narrow scheduler. */
    sidePanel: string;
}

export const SCHEDULER_LOCALE_EN: SchedulerLocale = {
    code: 'en', today: 'Today', previous: 'Previous', next: 'Next', view: 'View', day: 'Day', week: 'Week', workWeek: 'Work week',
    days: '{count} days', month: 'Month', year: 'Year', agenda: 'Agenda', allDay: 'All day', repeats: 'Repeats', continues: 'Continues',
    newItem: 'New item', earlier: '{count} earlier', later: '{count} later', more: "+{count} more", noEvents: "No events", calendars: "Calendars", weekNumber: "Week {count}", sidePanel: 'Calendar panel',
};

export const SCHEDULER_LOCALES: Record<string, SchedulerLocale> = {
    en: SCHEDULER_LOCALE_EN,
    he: {
        code: 'he', rtl: true, today: 'היום', previous: 'הקודם', next: 'הבא', view: 'תצוגה', day: 'יום', week: 'שבוע', workWeek: 'שבוע עבודה',
        days: '{count} ימים', month: 'חודש', year: 'שנה', agenda: 'סדר יום', allDay: 'כל היום', repeats: 'חוזר', continues: 'נמשך',
        newItem: 'פריט חדש', earlier: '{count} מוקדם יותר', later: '{count} מאוחר יותר', more: "+{count} נוספים", noEvents: "אין אירועים", calendars: "לוחות שנה", weekNumber: "שבוע {count}", sidePanel: 'לוח צד',
    },
    ar: {
        code: 'ar', rtl: true, today: 'اليوم', previous: 'السابق', next: 'التالي', view: 'العرض', day: 'يوم', week: 'أسبوع', workWeek: 'أسبوع العمل',
        days: '{count} أيام', month: 'شهر', year: 'سنة', agenda: 'جدول الأعمال', allDay: 'طوال اليوم', repeats: 'متكرر', continues: 'مستمر',
        newItem: 'عنصر جديد', earlier: '{count} قبل ذلك', later: '{count} بعد ذلك', more: "+{count} أخرى", noEvents: "لا توجد أحداث", calendars: "التقاويم", weekNumber: "الأسبوع {count}", sidePanel: 'اللوحة الجانبية',
    },
    de: {
        code: 'de', today: 'Heute', previous: 'Zurück', next: 'Weiter', view: 'Ansicht', day: 'Tag', week: 'Woche', workWeek: 'Arbeitswoche',
        days: '{count} Tage', month: 'Monat', year: 'Jahr', agenda: 'Terminliste', allDay: 'Ganztägig', repeats: 'Wiederholt sich', continues: 'Wird fortgesetzt',
        newItem: 'Neuer Eintrag', earlier: '{count} früher', later: '{count} später', more: "+{count} weitere", noEvents: "Keine Termine", calendars: "Kalender", weekNumber: "Woche {count}", sidePanel: 'Seitenleiste',
    },
    fr: {
        code: 'fr', today: "Aujourd'hui", previous: 'Précédent', next: 'Suivant', view: 'Affichage', day: 'Jour', week: 'Semaine', workWeek: 'Semaine de travail',
        days: '{count} jours', month: 'Mois', year: 'Année', agenda: 'Agenda', allDay: 'Toute la journée', repeats: 'Se répète', continues: 'Continue',
        newItem: 'Nouvel élément', earlier: '{count} plus tôt', later: '{count} plus tard', more: "+{count} autres", noEvents: "Aucun événement", calendars: "Agendas", weekNumber: "Semaine {count}", sidePanel: 'Panneau latéral',
    },
    es: {
        code: 'es', today: 'Hoy', previous: 'Anterior', next: 'Siguiente', view: 'Vista', day: 'Día', week: 'Semana', workWeek: 'Semana laboral',
        days: '{count} días', month: 'Mes', year: 'Año', agenda: 'Agenda', allDay: 'Todo el día', repeats: 'Se repite', continues: 'Continúa',
        newItem: 'Nuevo elemento', earlier: '{count} antes', later: '{count} después', more: "+{count} más", noEvents: "No hay eventos", calendars: "Calendarios", weekNumber: "Semana {count}", sidePanel: 'Panel lateral',
    },
    ja: {
        code: 'ja', today: '今日', previous: '前へ', next: '次へ', view: '表示', day: '日', week: '週', workWeek: '稼働日',
        days: '{count}日間', month: '月', year: '年', agenda: '予定一覧', allDay: '終日', repeats: '繰り返し', continues: '継続',
        newItem: '新しい項目', earlier: '前に{count}件', later: '後に{count}件', more: "他{count}件", noEvents: "予定はありません", calendars: "カレンダー", weekNumber: "第{count}週", sidePanel: 'サイドパネル',
    },
    zh: {
        code: 'zh', today: '今天', previous: '上一页', next: '下一页', view: '视图', day: '日', week: '周', workWeek: '工作周',
        days: '{count}天', month: '月', year: '年', agenda: '日程', allDay: '全天', repeats: '重复', continues: '继续',
        newItem: '新建项目', earlier: '更早 {count} 项', later: '更晚 {count} 项', more: "还有{count}项", noEvents: "没有日程", calendars: "日历", weekNumber: "第{count}周", sidePanel: '侧边栏',
    },
    ru: {
        code: 'ru', today: 'Сегодня', previous: 'Назад', next: 'Вперёд', view: 'Вид', day: 'День', week: 'Неделя', workWeek: 'Рабочая неделя',
        days: 'Дней: {count}', month: 'Месяц', year: 'Год', agenda: 'Расписание', allDay: 'Весь день', repeats: 'Повторяется', continues: 'Продолжается',
        newItem: 'Новый элемент', earlier: 'Раньше: {count}', later: 'Позже: {count}', more: "ещё {count}", noEvents: "Нет событий", calendars: "Календари", weekNumber: "Неделя {count}", sidePanel: 'Боковая панель',
    },
    pt: {
        code: 'pt', today: 'Hoje', previous: 'Anterior', next: 'Próximo', view: 'Visualização', day: 'Dia', week: 'Semana', workWeek: 'Semana de trabalho',
        days: '{count} dias', month: 'Mês', year: 'Ano', agenda: 'Agenda', allDay: 'Dia inteiro', repeats: 'Repete', continues: 'Continua',
        newItem: 'Novo item', earlier: '{count} antes', later: '{count} depois', more: "mais {count}", noEvents: "Nenhum evento", calendars: "Calendários", weekNumber: "Semana {count}", sidePanel: 'Painel lateral',
    },
};
