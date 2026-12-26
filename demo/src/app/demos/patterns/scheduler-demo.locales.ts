import type { LocaleMeta } from '../../../../../packages/components/lib/i18n';

export interface SchedulerDemoLocale extends LocaleMeta {
  title: string;
  description: string;
  basicHeading: string;
  basicDescription: string;
  ownDataHeading: string;
  ownDataDescription: string;
  rulesHeading: string;
  rulesDescription: string;
  secondZone: string;
  customHeading: string;
  customDescription: string;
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
    rulesHeading: "A rota with rules",
    rulesDescription: "One nurse is booked twice and works too many hours; the fire drill is blocked. With no rules the same calendar marks nothing.",
    secondZone: 'Show New York hours',
    customHeading: 'Your own toolbar and headers',
    customDescription: 'Project a toolbar to choose what it holds, limit `views`, and draw events and day headers with your own templates.',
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
    rulesHeading: "סידור עבודה עם כללים",
    rulesDescription: "אחות אחת משובצת פעמיים ועובדת יותר מדי שעות; תרגיל הכיבוי חסום. בלי כללים אותו לוח לא מסמן דבר.",
    secondZone: 'הצגת שעות ניו יורק',
    customHeading: 'סרגל וכותרות משלכם',
    customDescription: 'אפשר להטיל סרגל כלים ולבחור מה יש בו, להגביל את התצוגות, ולצייר אירועים וכותרות ימים בתבניות משלכם.',
    lastAction: 'הפעולה האחרונה',
    nothingYet: 'לחצו על אירוע או על משבצת ריקה.',
  },
};
