import type { LocaleMeta } from '../../../../../packages/components/lib/i18n';

export interface SchedulerDemoLocale extends LocaleMeta {
  title: string;
  description: string;
  basicHeading: string;
  basicDescription: string;
  ownDataHeading: string;
  ownDataDescription: string;
  secondZone: string;
  lastAction: string;
  nothingYet: string;
}

export const SCHEDULER_DEMO_LOCALES: Record<string, SchedulerDemoLocale> = {
  en: {
    code: 'en',
    title: 'Scheduler',
    description: 'A calendar over your own objects. Day, week, work week, N-day, month, year and agenda views, with a side panel.',
    basicHeading: 'A team week',
    basicDescription: 'Plain events: recurring meetings, an offsite over the weekend, a call from another zone and three meetings at once.',
    ownDataHeading: 'Your own data',
    ownDataDescription: 'Hospital shifts through an adapter, with one look per item type. No mapping into a scheduler shape.',
    secondZone: 'Show New York hours',
    lastAction: 'Last action',
    nothingYet: 'Click an event or an empty slot.',
  },
  he: {
    code: 'he',
    rtl: true,
    title: 'לוח זמנים',
    description: 'לוח שנה מעל האובייקטים שלכם. תצוגות יום, שבוע, שבוע עבודה, מספר ימים, חודש, שנה וסדר יום, עם לוח צד.',
    basicHeading: 'שבוע של צוות',
    basicDescription: 'אירועים פשוטים: פגישות חוזרות, יום גיבוש על פני סוף השבוע, שיחה מאזור זמן אחר ושלוש פגישות במקביל.',
    ownDataHeading: 'הנתונים שלכם',
    ownDataDescription: 'משמרות בבית חולים דרך מתאם, עם מראה לכל סוג פריט. בלי המרה למבנה של הרכיב.',
    secondZone: 'הצגת שעות ניו יורק',
    lastAction: 'הפעולה האחרונה',
    nothingYet: 'לחצו על אירוע או על משבצת ריקה.',
  },
};
