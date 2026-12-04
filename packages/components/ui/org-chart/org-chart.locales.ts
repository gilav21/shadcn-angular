import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-org-chart>`'s accessible name. The English wording
 * matches the previously hardcoded label, except that one member now reads
 * "1 member". A `title` is joined with ". " as on the other charts, not ": ".
 */
export interface OrgChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` members; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const ORG_CHART_LOCALES: Record<string, OrgChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Organization chart with ${n} member${n === 1 ? '' : 's'}`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים ארגוני, מספר חברים: ${n}`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `المخطط التنظيمي، عدد الأعضاء: ${n}`,
    },
    de: {
        code: 'de',
        summary: (n) => `Organigramm mit ${n} Mitglied${n === 1 ? '' : 'ern'}`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Organigramme avec ${n} membre${n > 1 ? 's' : ''}`,
    },
    es: {
        code: 'es',
        summary: (n) => `Organigrama con ${n} miembro${n === 1 ? '' : 's'}`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `組織図、メンバー ${n} 人`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `组织结构图，共 ${n} 名成员`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Организационная диаграмма, участников: ${n}`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Organograma com ${n} membro${n === 1 ? '' : 's'}`,
    },
};
