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
    conflicts: string;
    noConflicts: string;
    /** `{count}` conflicts in the period. */
    conflictCount: string;
    /** A conflict measured on fewer dates than its rule reads. */
    partial: string;
    /** A slot that cannot be picked; `{label}` is what blocks it. */
    blocked: string;
    /** A skipped occurrence; `{title}` is its item. */
    cancelled: string;
    severityError: string;
    severityWarning: string;
    severityInfo: string;
    /** Heading of the conflicts of the `overlap` shorthand. */
    overlap: string;
}

export const SCHEDULER_LOCALE_EN: SchedulerLocale = {
    code: 'en', today: 'Today', previous: 'Previous', next: 'Next', view: 'View', day: 'Day', week: 'Week', workWeek: 'Work week',
    days: '{count} days', month: 'Month', year: 'Year', agenda: 'Agenda', allDay: 'All day', repeats: 'Repeats', continues: 'Continues',
    newItem: 'New item', earlier: '{count} earlier', later: '{count} later', more: "+{count} more", noEvents: "No events", calendars: "Calendars", weekNumber: "Week {count}", sidePanel: 'Calendar panel',
    conflicts: 'Conflicts', noConflicts: 'No conflicts', conflictCount: 'Conflicts: {count}', partial: 'Based on the loaded dates only', blocked: 'Not available: {label}', cancelled: 'Cancelled: {title}', severityError: 'Error', severityWarning: 'Warning', severityInfo: 'Note', overlap: 'Double booking',
};

export const SCHEDULER_LOCALES: Record<string, SchedulerLocale> = {
    en: SCHEDULER_LOCALE_EN,
    he: {
        code: 'he', rtl: true, today: 'היום', previous: 'הקודם', next: 'הבא', view: 'תצוגה', day: 'יום', week: 'שבוע', workWeek: 'שבוע עבודה',
        days: '{count} ימים', month: 'חודש', year: 'שנה', agenda: 'סדר יום', allDay: 'כל היום', repeats: 'חוזר', continues: 'נמשך',
        newItem: 'פריט חדש', earlier: '{count} מוקדם יותר', later: '{count} מאוחר יותר', more: "+{count} נוספים", noEvents: "אין אירועים", calendars: "לוחות שנה", weekNumber: "שבוע {count}", sidePanel: 'לוח צד',
        conflicts: 'התנגשויות', noConflicts: 'אין התנגשויות', conflictCount: 'התנגשויות: {count}', partial: 'מבוסס על התאריכים שנטענו בלבד', blocked: 'לא זמין: {label}', cancelled: 'בוטל: {title}', severityError: 'שגיאה', severityWarning: 'אזהרה', severityInfo: 'הערה', overlap: 'כפל שיבוץ',
    },
    ar: {
        code: 'ar', rtl: true, today: 'اليوم', previous: 'السابق', next: 'التالي', view: 'العرض', day: 'يوم', week: 'أسبوع', workWeek: 'أسبوع العمل',
        days: '{count} أيام', month: 'شهر', year: 'سنة', agenda: 'جدول الأعمال', allDay: 'طوال اليوم', repeats: 'متكرر', continues: 'مستمر',
        newItem: 'عنصر جديد', earlier: '{count} قبل ذلك', later: '{count} بعد ذلك', more: "+{count} أخرى", noEvents: "لا توجد أحداث", calendars: "التقاويم", weekNumber: "الأسبوع {count}", sidePanel: 'اللوحة الجانبية',
        conflicts: 'التعارضات', noConflicts: 'لا توجد تعارضات', conflictCount: 'التعارضات: {count}', partial: 'استنادًا إلى التواريخ المحمّلة فقط', blocked: 'غير متاح: {label}', cancelled: 'أُلغي: {title}', severityError: 'خطأ', severityWarning: 'تحذير', severityInfo: 'ملاحظة', overlap: 'حجز مزدوج',
    },
    de: {
        code: 'de', today: 'Heute', previous: 'Zurück', next: 'Weiter', view: 'Ansicht', day: 'Tag', week: 'Woche', workWeek: 'Arbeitswoche',
        days: '{count} Tage', month: 'Monat', year: 'Jahr', agenda: 'Terminliste', allDay: 'Ganztägig', repeats: 'Wiederholt sich', continues: 'Wird fortgesetzt',
        newItem: 'Neuer Eintrag', earlier: '{count} früher', later: '{count} später', more: "+{count} weitere", noEvents: "Keine Termine", calendars: "Kalender", weekNumber: "Woche {count}", sidePanel: 'Seitenleiste',
        conflicts: 'Konflikte', noConflicts: 'Keine Konflikte', conflictCount: 'Konflikte: {count}', partial: 'Nur aus den geladenen Tagen berechnet', blocked: 'Nicht verfügbar: {label}', cancelled: 'Abgesagt: {title}', severityError: 'Fehler', severityWarning: 'Warnung', severityInfo: 'Hinweis', overlap: 'Doppelbuchung',
    },
    fr: {
        code: 'fr', today: "Aujourd'hui", previous: 'Précédent', next: 'Suivant', view: 'Affichage', day: 'Jour', week: 'Semaine', workWeek: 'Semaine de travail',
        days: '{count} jours', month: 'Mois', year: 'Année', agenda: 'Agenda', allDay: 'Toute la journée', repeats: 'Se répète', continues: 'Continue',
        newItem: 'Nouvel élément', earlier: '{count} plus tôt', later: '{count} plus tard', more: "+{count} autres", noEvents: "Aucun événement", calendars: "Agendas", weekNumber: "Semaine {count}", sidePanel: 'Panneau latéral',
        conflicts: 'Conflits', noConflicts: 'Aucun conflit', conflictCount: 'Conflits : {count}', partial: 'Calculé sur les seules dates chargées', blocked: 'Indisponible : {label}', cancelled: 'Annulé : {title}', severityError: 'Erreur', severityWarning: 'Avertissement', severityInfo: 'Remarque', overlap: 'Double réservation',
    },
    es: {
        code: 'es', today: 'Hoy', previous: 'Anterior', next: 'Siguiente', view: 'Vista', day: 'Día', week: 'Semana', workWeek: 'Semana laboral',
        days: '{count} días', month: 'Mes', year: 'Año', agenda: 'Agenda', allDay: 'Todo el día', repeats: 'Se repite', continues: 'Continúa',
        newItem: 'Nuevo elemento', earlier: '{count} antes', later: '{count} después', more: "+{count} más", noEvents: "No hay eventos", calendars: "Calendarios", weekNumber: "Semana {count}", sidePanel: 'Panel lateral',
        conflicts: 'Conflictos', noConflicts: 'Sin conflictos', conflictCount: 'Conflictos: {count}', partial: 'Basado solo en las fechas cargadas', blocked: 'No disponible: {label}', cancelled: 'Cancelado: {title}', severityError: 'Error', severityWarning: 'Advertencia', severityInfo: 'Nota', overlap: 'Reserva doble',
    },
    ja: {
        code: 'ja', today: '今日', previous: '前へ', next: '次へ', view: '表示', day: '日', week: '週', workWeek: '稼働日',
        days: '{count}日間', month: '月', year: '年', agenda: '予定一覧', allDay: '終日', repeats: '繰り返し', continues: '継続',
        newItem: '新しい項目', earlier: '前に{count}件', later: '後に{count}件', more: "他{count}件", noEvents: "予定はありません", calendars: "カレンダー", weekNumber: "第{count}週", sidePanel: 'サイドパネル',
        conflicts: '競合', noConflicts: '競合はありません', conflictCount: '競合: {count}件', partial: '読み込んだ期間のみに基づく値', blocked: '利用できません: {label}', cancelled: '中止: {title}', severityError: 'エラー', severityWarning: '警告', severityInfo: '注意', overlap: '二重予約',
    },
    zh: {
        code: 'zh', today: '今天', previous: '上一页', next: '下一页', view: '视图', day: '日', week: '周', workWeek: '工作周',
        days: '{count}天', month: '月', year: '年', agenda: '日程', allDay: '全天', repeats: '重复', continues: '继续',
        newItem: '新建项目', earlier: '更早 {count} 项', later: '更晚 {count} 项', more: "还有{count}项", noEvents: "没有日程", calendars: "日历", weekNumber: "第{count}周", sidePanel: '侧边栏',
        conflicts: '冲突', noConflicts: '没有冲突', conflictCount: '冲突：{count}', partial: '仅依据已加载的日期', blocked: '不可用：{label}', cancelled: '已取消：{title}', severityError: '错误', severityWarning: '警告', severityInfo: '提示', overlap: '重复预订',
    },
    ru: {
        code: 'ru', today: 'Сегодня', previous: 'Назад', next: 'Вперёд', view: 'Вид', day: 'День', week: 'Неделя', workWeek: 'Рабочая неделя',
        days: 'Дней: {count}', month: 'Месяц', year: 'Год', agenda: 'Расписание', allDay: 'Весь день', repeats: 'Повторяется', continues: 'Продолжается',
        newItem: 'Новый элемент', earlier: 'Раньше: {count}', later: 'Позже: {count}', more: "ещё {count}", noEvents: "Нет событий", calendars: "Календари", weekNumber: "Неделя {count}", sidePanel: 'Боковая панель',
        conflicts: 'Конфликты', noConflicts: 'Конфликтов нет', conflictCount: 'Конфликтов: {count}', partial: 'Только по загруженным датам', blocked: 'Недоступно: {label}', cancelled: 'Отменено: {title}', severityError: 'Ошибка', severityWarning: 'Предупреждение', severityInfo: 'Замечание', overlap: 'Двойное бронирование',
    },
    pt: {
        code: 'pt', today: 'Hoje', previous: 'Anterior', next: 'Próximo', view: 'Visualização', day: 'Dia', week: 'Semana', workWeek: 'Semana de trabalho',
        days: '{count} dias', month: 'Mês', year: 'Ano', agenda: 'Agenda', allDay: 'Dia inteiro', repeats: 'Repete', continues: 'Continua',
        newItem: 'Novo item', earlier: '{count} antes', later: '{count} depois', more: "mais {count}", noEvents: "Nenhum evento", calendars: "Calendários", weekNumber: "Semana {count}", sidePanel: 'Painel lateral',
        conflicts: 'Conflitos', noConflicts: 'Sem conflitos', conflictCount: 'Conflitos: {count}', partial: 'Com base apenas nas datas carregadas', blocked: 'Indisponível: {label}', cancelled: 'Cancelado: {title}', severityError: 'Erro', severityWarning: 'Aviso', severityInfo: 'Nota', overlap: 'Reserva dupla',
    },
};
