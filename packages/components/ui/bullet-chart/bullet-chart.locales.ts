import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-bullet-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface BulletChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name around `reading`, its label, value and target;
     * the consumer's `title`, when set, goes before it.
     */
    summary: (reading: string) => string;
    /**
     * Added to the reading when a target is set, with any space it needs before it.
     * Interpolates `{target}`.
     */
    target: string;
}

export const BULLET_CHART_LOCALES: Record<string, BulletChartLocale> = {
    en: {
        code: 'en',
        summary: (reading) => `Bullet chart. ${reading}.`,
        target: ' (target {target})',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (reading) => `תרשים בולט. ${reading}.`,
        target: ' (יעד {target})',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (reading) => `مخطط الرصاصة. ${reading}.`,
        target: ' (الهدف {target})',
    },
    de: {
        code: 'de',
        summary: (reading) => `Bullet-Diagramm. ${reading}.`,
        target: ' (Ziel {target})',
    },
    fr: {
        code: 'fr',
        summary: (reading) => `Graphique à puces. ${reading}.`,
        target: ' (objectif {target})',
    },
    es: {
        code: 'es',
        summary: (reading) => `Gráfico de viñetas. ${reading}.`,
        target: ' (objetivo {target})',
    },
    ja: {
        code: 'ja',
        summary: (reading) => `ブレットチャート。${reading}。`,
        target: '（目標 {target}）',
    },
    zh: {
        code: 'zh',
        summary: (reading) => `子弹图。${reading}。`,
        target: '（目标 {target}）',
    },
    ru: {
        code: 'ru',
        summary: (reading) => `Пулевая диаграмма. ${reading}.`,
        target: ' (цель {target})',
    },
    pt: {
        code: 'pt',
        summary: (reading) => `Gráfico de marcadores. ${reading}.`,
        target: ' (meta {target})',
    },
};
