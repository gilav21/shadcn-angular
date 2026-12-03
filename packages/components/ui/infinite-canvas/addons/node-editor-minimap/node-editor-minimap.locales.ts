import type { LocaleMeta } from '../../../../lib/i18n';

export interface NodeEditorMinimapLocale extends LocaleMeta {
  /** Accessible name of the control that opens a folded map. */
  expand: string;
  /** Accessible name of the control that folds it away. */
  collapse: string;
  /** Accessible name of the overview when the consumer sets no `ariaLabel`. */
  overview: string;
}

export const NODE_EDITOR_MINIMAP_LOCALES: Record<string, NodeEditorMinimapLocale> = {
  en: { code: 'en', expand: 'Show graph overview', collapse: 'Hide overview', overview: 'Graph overview' },
  he: { code: 'he', rtl: true, expand: 'הצגת מפת הגרף', collapse: 'הסתרת המפה', overview: 'מפת הגרף' },
  ar: { code: 'ar', rtl: true, expand: 'إظهار نظرة عامة', collapse: 'إخفاء النظرة العامة', overview: 'نظرة عامة على الرسم البياني' },
  de: { code: 'de', expand: 'Übersicht anzeigen', collapse: 'Übersicht ausblenden', overview: 'Graphübersicht' },
  fr: { code: 'fr', expand: 'Afficher l’aperçu', collapse: 'Masquer l’aperçu', overview: 'Aperçu du graphe' },
  es: { code: 'es', expand: 'Mostrar vista general', collapse: 'Ocultar vista general', overview: 'Vista general del grafo' },
  ja: { code: 'ja', expand: '全体図を表示', collapse: '全体図を隠す', overview: 'グラフの全体図' },
  zh: { code: 'zh', expand: '显示缩略图', collapse: '隐藏缩略图', overview: '图缩略图' },
  ru: { code: 'ru', expand: 'Показать обзор', collapse: 'Скрыть обзор', overview: 'Обзор графа' },
  pt: { code: 'pt', expand: 'Mostrar visão geral', collapse: 'Ocultar visão geral', overview: 'Visão geral do grafo' },
};
