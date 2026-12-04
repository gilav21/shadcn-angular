import type { LocaleMeta } from '../../../../lib/i18n';

export interface NodeEditorMinimapLocale extends LocaleMeta {
  /** Accessible name of the control that opens a folded map. */
  expand: string;
  /** Accessible name of the control that folds it away. */
  collapse: string;
  /** Accessible name of the overview when the consumer sets no `ariaLabel`. */
  overview: string;
  /**
   * What the map shows, appended to `expand` and to the overview's name. A
   * function so each language can pluralize.
   */
  summary: (nodes: number, connections: number) => string;
}

export const NODE_EDITOR_MINIMAP_LOCALES: Record<string, NodeEditorMinimapLocale> = {
  en: {
    code: 'en', expand: 'Show graph overview', collapse: 'Hide overview', overview: 'Graph overview',
    summary: (n, c) => `${n} node${n === 1 ? '' : 's'}, ${c} connection${c === 1 ? '' : 's'}`,
  },
  he: {
    code: 'he', rtl: true, expand: 'הצגת מפת הגרף', collapse: 'הסתרת המפה', overview: 'מפת הגרף',
    summary: (n, c) => `צמתים: ${n}, חיבורים: ${c}`,
  },
  ar: {
    code: 'ar', rtl: true, expand: 'إظهار نظرة عامة', collapse: 'إخفاء النظرة العامة', overview: 'نظرة عامة على الرسم البياني',
    summary: (n, c) => `العُقد: ${n}، الاتصالات: ${c}`,
  },
  de: {
    code: 'de', expand: 'Übersicht anzeigen', collapse: 'Übersicht ausblenden', overview: 'Graphübersicht',
    summary: (n, c) => `${n} Knoten, ${c} Verbindung${c === 1 ? '' : 'en'}`,
  },
  fr: {
    code: 'fr', expand: 'Afficher l’aperçu', collapse: 'Masquer l’aperçu', overview: 'Aperçu du graphe',
    summary: (n, c) => `${n} nœud${n > 1 ? 's' : ''}, ${c} connexion${c > 1 ? 's' : ''}`,
  },
  es: {
    code: 'es', expand: 'Mostrar vista general', collapse: 'Ocultar vista general', overview: 'Vista general del grafo',
    summary: (n, c) => `${n} nodo${n === 1 ? '' : 's'}, ${c} conexi${c === 1 ? 'ón' : 'ones'}`,
  },
  ja: {
    code: 'ja', expand: '全体図を表示', collapse: '全体図を隠す', overview: 'グラフの全体図',
    summary: (n, c) => `ノード ${n} 個、接続 ${c} 本`,
  },
  zh: {
    code: 'zh', expand: '显示缩略图', collapse: '隐藏缩略图', overview: '图缩略图',
    summary: (n, c) => `${n} 个节点，${c} 个连接`,
  },
  ru: {
    code: 'ru', expand: 'Показать обзор', collapse: 'Скрыть обзор', overview: 'Обзор графа',
    summary: (n, c) => `узлов: ${n}, связей: ${c}`,
  },
  pt: {
    code: 'pt', expand: 'Mostrar visão geral', collapse: 'Ocultar visão geral', overview: 'Visão geral do grafo',
    summary: (n, c) => `${n} n${n === 1 ? 'ó' : 'ós'}, ${c} conex${c === 1 ? 'ão' : 'ões'}`,
  },
};
