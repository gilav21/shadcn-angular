/**
 * Default violation messages of the built-in rules, in the library's ten
 * languages. Every rule also takes a `message` override (a string, or a
 * function of the violation). Parameters arrive formatted: `value` and
 * `bound` with their unit, `when` as a localized date or time range.
 */

/** The formatted parts a message is built from. */
export interface RuleMessageParams {
    /** The group key: a worker, a room. Empty when the rule has none. */
    key: string;
    value: string;
    bound: string;
    when: string;
    /** A dimension, marking or rule name, depending on the message. */
    label: string;
}

type Message = (params: RuleMessageParams) => string;

/** One language's messages. Spread an existing locale to override a few. */
export interface RuleMessages {
    /** Two items of one key at the same time. */
    doubleBooked: Message;
    /** More items (or more weight) at once than a level allows. */
    concurrent: Message;
    /** Too little time between consecutive items of a key. */
    gap: Message;
    /** Too much time (or too many items) in a day, week or month. */
    perPeriod: Message;
    /** A level given as a minimum: less than `bound` (a short week). */
    belowMin: Message;
    /** A level reached at `bound` exactly, where "of max" has no whole number below it (1.5 seats, 40 h). */
    atLimit: Message;
    tooShort: Message;
    tooLong: Message;
    /** A length exactly at a level's inclusive edge (no shorter or longer than it). */
    lengthAtLimit: Message;
    /** Outside the key's available hours. */
    outsideWindows: Message;
    /** No key assigned in a dimension (`label` is the dimension). */
    unassigned: Message;
    /** Touches a block marking (`label` is the marking). */
    blocked: Message;
    /** A pair rule broken (`label` is the rule). */
    paired: Message;
    /** A key not allowed on an item (`key` is the key). */
    notEligible: Message;
    /** Too few items covering one (`value` the fewest at once, `bound` the minimum). */
    uncovered: Message;
    /** A change rule refuses a change (`label` is the rule). */
    changeRefused: Message;
    /** A rule threw (`label` is the rule, `value` the error). */
    ruleFailed: Message;
    /** A change rule could not judge a series too long to walk, so it refuses the change (`label` is the rule). */
    changeUnjudged: Message;
    /** A rule action's gate threw, rejected or timed out, so the change was refused (`label` is the action, `value` the error). */
    actionFailed: Message;
    /** Unit words for durations: `8 h 30 min`. */
    hours: string;
    minutes: string;
}

const EN: RuleMessages = {
    doubleBooked: p => `${p.key} is double-booked, ${p.when}`,
    concurrent: p => `${p.key}: ${p.value} of max ${p.bound} at once, ${p.when}`,
    gap: p => `${p.key}: ${p.value} between items, at least ${p.bound} needed, ${p.when}`,
    perPeriod: p => `${p.key}: ${p.value} of max ${p.bound}, ${p.when}`,
    belowMin: p => `${p.key}: ${p.value}, below the minimum of ${p.bound}, ${p.when}`,
    atLimit: p => `${p.key}: ${p.value}, limit of ${p.bound} reached, ${p.when}`,
    tooShort: p => `${p.value}, shorter than ${p.bound}`,
    tooLong: p => `${p.value}, longer than ${p.bound}`,
    lengthAtLimit: p => `${p.value}, limit of ${p.bound} reached`,
    outsideWindows: p => `${p.key}: outside the available hours, ${p.when}`,
    unassigned: p => `No ${p.label} assigned, ${p.when}`,
    blocked: p => `Blocked by ${p.label}, ${p.when}`,
    paired: p => `${p.label}, ${p.when}`,
    notEligible: p => `${p.key} is not eligible, ${p.when}`,
    uncovered: p => `${p.value} of at least ${p.bound} covering, ${p.when}`,
    changeRefused: p => `${p.label}: change not allowed, ${p.when}`,
    ruleFailed: p => `Rule ${p.label} failed: ${p.value}`,
    changeUnjudged: p => `Rule ${p.label} cannot judge a series this long, so the change is refused`,
    actionFailed: p => `Rule action ${p.label} failed: ${p.value}`,
    hours: 'h',
    minutes: 'min',
};

const HE: RuleMessages = {
    doubleBooked: p => `${p.key} משובץ פעמיים, ${p.when}`,
    concurrent: p => `${p.key}: ${p.value} מתוך מקסימום ${p.bound} בו-זמנית, ${p.when}`,
    gap: p => `${p.key}: ${p.value} בין פריטים, נדרשים לפחות ${p.bound}, ${p.when}`,
    perPeriod: p => `${p.key}: ${p.value} מתוך מקסימום ${p.bound}, ${p.when}`,
    belowMin: p => `${p.key}: ${p.value}, מתחת למינימום של ${p.bound}, ${p.when}`,
    atLimit: p => `${p.key}: ${p.value}, הגיע למגבלה של ${p.bound}, ${p.when}`,
    tooShort: p => `${p.value}, קצר מ-${p.bound}`,
    tooLong: p => `${p.value}, ארוך מ-${p.bound}`,
    lengthAtLimit: p => `${p.value}, הגיע למגבלה של ${p.bound}`,
    outsideWindows: p => `${p.key}: מחוץ לשעות הזמינות, ${p.when}`,
    unassigned: p => `לא שובץ ${p.label}, ${p.when}`,
    blocked: p => `חסום על ידי ${p.label}, ${p.when}`,
    paired: p => `${p.label}, ${p.when}`,
    notEligible: p => `${p.key} אינו מתאים, ${p.when}`,
    uncovered: p => `${p.value} מתוך ${p.bound} לפחות בכיסוי, ${p.when}`,
    changeRefused: p => `${p.label}: השינוי אינו מותר, ${p.when}`,
    ruleFailed: p => `הכלל ${p.label} נכשל: ${p.value}`,
    changeUnjudged: p => `הכלל ${p.label} אינו יכול לבדוק סדרה ארוכה כל כך, ולכן השינוי נדחה`,
    actionFailed: p => `פעולת הכלל ${p.label} נכשלה: ${p.value}`,
    hours: 'ש׳',
    minutes: 'דק׳',
};

const AR: RuleMessages = {
    doubleBooked: p => `${p.key} محجوز مرتين، ${p.when}`,
    concurrent: p => `${p.key}: ${p.value} من أصل ${p.bound} كحد أقصى في الوقت نفسه، ${p.when}`,
    gap: p => `${p.key}: ${p.value} بين العناصر، والمطلوب ${p.bound} على الأقل، ${p.when}`,
    perPeriod: p => `${p.key}: ${p.value} من أصل ${p.bound} كحد أقصى، ${p.when}`,
    belowMin: p => `${p.key}: ${p.value}، أقل من الحد الأدنى ${p.bound}، ${p.when}`,
    atLimit: p => `${p.key}: ${p.value}، تم بلوغ الحد ${p.bound}، ${p.when}`,
    tooShort: p => `${p.value}، أقصر من ${p.bound}`,
    tooLong: p => `${p.value}، أطول من ${p.bound}`,
    lengthAtLimit: p => `${p.value}، تم بلوغ الحد ${p.bound}`,
    outsideWindows: p => `${p.key}: خارج ساعات التوفر، ${p.when}`,
    unassigned: p => `لم يُعيَّن ${p.label}، ${p.when}`,
    blocked: p => `محظور بسبب ${p.label}، ${p.when}`,
    paired: p => `${p.label}، ${p.when}`,
    notEligible: p => `${p.key} غير مؤهل، ${p.when}`,
    uncovered: p => `${p.value} من ${p.bound} على الأقل للتغطية، ${p.when}`,
    changeRefused: p => `${p.label}: التغيير غير مسموح، ${p.when}`,
    ruleFailed: p => `فشلت القاعدة ${p.label}: ${p.value}`,
    changeUnjudged: p => `لا تستطيع القاعدة ${p.label} فحص سلسلة بهذا الطول، لذلك رُفض التغيير`,
    actionFailed: p => `فشل إجراء القاعدة ${p.label}: ${p.value}`,
    hours: 'س',
    minutes: 'د',
};

const DE: RuleMessages = {
    doubleBooked: p => `${p.key} ist doppelt gebucht, ${p.when}`,
    concurrent: p => `${p.key}: ${p.value} von höchstens ${p.bound} gleichzeitig, ${p.when}`,
    gap: p => `${p.key}: ${p.value} zwischen Einträgen, mindestens ${p.bound} nötig, ${p.when}`,
    perPeriod: p => `${p.key}: ${p.value} von höchstens ${p.bound}, ${p.when}`,
    belowMin: p => `${p.key}: ${p.value}, unter dem Minimum von ${p.bound}, ${p.when}`,
    atLimit: p => `${p.key}: ${p.value}, Grenze von ${p.bound} erreicht, ${p.when}`,
    tooShort: p => `${p.value}, kürzer als ${p.bound}`,
    tooLong: p => `${p.value}, länger als ${p.bound}`,
    lengthAtLimit: p => `${p.value}, Grenze von ${p.bound} erreicht`,
    outsideWindows: p => `${p.key}: außerhalb der verfügbaren Zeiten, ${p.when}`,
    unassigned: p => `Kein ${p.label} zugewiesen, ${p.when}`,
    blocked: p => `Blockiert durch ${p.label}, ${p.when}`,
    paired: p => `${p.label}, ${p.when}`,
    notEligible: p => `${p.key} ist nicht geeignet, ${p.when}`,
    uncovered: p => `${p.value} von mindestens ${p.bound} zur Abdeckung, ${p.when}`,
    changeRefused: p => `${p.label}: Änderung nicht erlaubt, ${p.when}`,
    ruleFailed: p => `Regel ${p.label} fehlgeschlagen: ${p.value}`,
    changeUnjudged: p => `Regel ${p.label} kann eine so lange Serie nicht prüfen, daher wird die Änderung abgelehnt`,
    actionFailed: p => `Regelaktion ${p.label} fehlgeschlagen: ${p.value}`,
    hours: 'Std.',
    minutes: 'Min.',
};

const FR: RuleMessages = {
    doubleBooked: p => `${p.key} est réservé deux fois, ${p.when}`,
    concurrent: p => `${p.key} : ${p.value} sur ${p.bound} maximum en même temps, ${p.when}`,
    gap: p => `${p.key} : ${p.value} entre deux éléments, au moins ${p.bound} requis, ${p.when}`,
    perPeriod: p => `${p.key} : ${p.value} sur ${p.bound} maximum, ${p.when}`,
    belowMin: p => `${p.key} : ${p.value}, sous le minimum de ${p.bound}, ${p.when}`,
    atLimit: p => `${p.key} : ${p.value}, limite de ${p.bound} atteinte, ${p.when}`,
    tooShort: p => `${p.value}, plus court que ${p.bound}`,
    tooLong: p => `${p.value}, plus long que ${p.bound}`,
    lengthAtLimit: p => `${p.value}, limite de ${p.bound} atteinte`,
    outsideWindows: p => `${p.key} : en dehors des heures disponibles, ${p.when}`,
    unassigned: p => `Aucun ${p.label} attribué, ${p.when}`,
    blocked: p => `Bloqué par ${p.label}, ${p.when}`,
    paired: p => `${p.label}, ${p.when}`,
    notEligible: p => `${p.key} n'est pas éligible, ${p.when}`,
    uncovered: p => `${p.value} sur au moins ${p.bound} pour la couverture, ${p.when}`,
    changeRefused: p => `${p.label} : modification non autorisée, ${p.when}`,
    ruleFailed: p => `La règle ${p.label} a échoué : ${p.value}`,
    changeUnjudged: p => `La règle ${p.label} ne peut pas juger une série aussi longue : la modification est refusée`,
    actionFailed: p => `L’action de règle ${p.label} a échoué : ${p.value}`,
    hours: 'h',
    minutes: 'min',
};

const ES: RuleMessages = {
    doubleBooked: p => `${p.key} tiene una reserva doble, ${p.when}`,
    concurrent: p => `${p.key}: ${p.value} de un máximo de ${p.bound} a la vez, ${p.when}`,
    gap: p => `${p.key}: ${p.value} entre elementos, se necesitan al menos ${p.bound}, ${p.when}`,
    perPeriod: p => `${p.key}: ${p.value} de un máximo de ${p.bound}, ${p.when}`,
    belowMin: p => `${p.key}: ${p.value}, por debajo del mínimo de ${p.bound}, ${p.when}`,
    atLimit: p => `${p.key}: ${p.value}, límite de ${p.bound} alcanzado, ${p.when}`,
    tooShort: p => `${p.value}, más corto que ${p.bound}`,
    tooLong: p => `${p.value}, más largo que ${p.bound}`,
    lengthAtLimit: p => `${p.value}, límite de ${p.bound} alcanzado`,
    outsideWindows: p => `${p.key}: fuera del horario disponible, ${p.when}`,
    unassigned: p => `Sin ${p.label} asignado, ${p.when}`,
    blocked: p => `Bloqueado por ${p.label}, ${p.when}`,
    paired: p => `${p.label}, ${p.when}`,
    notEligible: p => `${p.key} no es apto, ${p.when}`,
    uncovered: p => `${p.value} de al menos ${p.bound} de cobertura, ${p.when}`,
    changeRefused: p => `${p.label}: cambio no permitido, ${p.when}`,
    ruleFailed: p => `La regla ${p.label} falló: ${p.value}`,
    changeUnjudged: p => `La regla ${p.label} no puede evaluar una serie tan larga, así que el cambio se rechaza`,
    actionFailed: p => `La acción de regla ${p.label} falló: ${p.value}`,
    hours: 'h',
    minutes: 'min',
};

const JA: RuleMessages = {
    doubleBooked: p => `${p.key} が二重予約されています（${p.when}）`,
    concurrent: p => `${p.key}: 同時に ${p.value}（上限 ${p.bound}）、${p.when}`,
    gap: p => `${p.key}: 間隔が ${p.value}（最低 ${p.bound} 必要）、${p.when}`,
    perPeriod: p => `${p.key}: ${p.value}（上限 ${p.bound}）、${p.when}`,
    belowMin: p => `${p.key}: ${p.value}（最小 ${p.bound} 未満）、${p.when}`,
    atLimit: p => `${p.key}: ${p.value}（上限 ${p.bound} に到達）、${p.when}`,
    tooShort: p => `${p.value}、${p.bound} より短い`,
    tooLong: p => `${p.value}、${p.bound} より長い`,
    lengthAtLimit: p => `${p.value}（上限 ${p.bound} に到達）`,
    outsideWindows: p => `${p.key}: 対応時間外です（${p.when}）`,
    unassigned: p => `${p.label} が割り当てられていません（${p.when}）`,
    blocked: p => `${p.label} によりブロックされています（${p.when}）`,
    paired: p => `${p.label}（${p.when}）`,
    notEligible: p => `${p.key} は対象外です（${p.when}）`,
    uncovered: p => `カバー ${p.value}（最低 ${p.bound}）（${p.when}）`,
    changeRefused: p => `${p.label}: この変更は許可されていません（${p.when}）`,
    ruleFailed: p => `ルール ${p.label} が失敗しました: ${p.value}`,
    changeUnjudged: p => `ルール ${p.label} はこれほど長いシリーズを判定できないため、変更は拒否されました`,
    actionFailed: p => `ルールアクション ${p.label} が失敗しました: ${p.value}`,
    hours: '時間',
    minutes: '分',
};

const ZH: RuleMessages = {
    doubleBooked: p => `${p.key} 被重复预订，${p.when}`,
    concurrent: p => `${p.key}：同时 ${p.value}，上限 ${p.bound}，${p.when}`,
    gap: p => `${p.key}：间隔 ${p.value}，至少需要 ${p.bound}，${p.when}`,
    perPeriod: p => `${p.key}：${p.value}，上限 ${p.bound}，${p.when}`,
    belowMin: p => `${p.key}：${p.value}，低于最低值 ${p.bound}，${p.when}`,
    atLimit: p => `${p.key}：${p.value}，已达上限 ${p.bound}，${p.when}`,
    tooShort: p => `${p.value}，短于 ${p.bound}`,
    tooLong: p => `${p.value}，长于 ${p.bound}`,
    lengthAtLimit: p => `${p.value}，已达上限 ${p.bound}`,
    outsideWindows: p => `${p.key}：不在可用时间内，${p.when}`,
    unassigned: p => `未分配${p.label}，${p.when}`,
    blocked: p => `被 ${p.label} 阻止，${p.when}`,
    paired: p => `${p.label}，${p.when}`,
    notEligible: p => `${p.key} 不符合条件，${p.when}`,
    uncovered: p => `覆盖 ${p.value}（至少 ${p.bound}），${p.when}`,
    changeRefused: p => `${p.label}：不允许此更改，${p.when}`,
    ruleFailed: p => `规则 ${p.label} 失败：${p.value}`,
    changeUnjudged: p => `规则 ${p.label} 无法判定这么长的系列，因此拒绝此更改`,
    actionFailed: p => `规则操作 ${p.label} 失败：${p.value}`,
    hours: '小时',
    minutes: '分钟',
};

const RU: RuleMessages = {
    doubleBooked: p => `${p.key}: двойное бронирование, ${p.when}`,
    concurrent: p => `${p.key}: ${p.value} из максимум ${p.bound} одновременно, ${p.when}`,
    gap: p => `${p.key}: ${p.value} между записями, нужно не менее ${p.bound}, ${p.when}`,
    perPeriod: p => `${p.key}: ${p.value} из максимум ${p.bound}, ${p.when}`,
    belowMin: p => `${p.key}: ${p.value}, ниже минимума ${p.bound}, ${p.when}`,
    atLimit: p => `${p.key}: ${p.value}, достигнут предел ${p.bound}, ${p.when}`,
    tooShort: p => `${p.value}, короче ${p.bound}`,
    tooLong: p => `${p.value}, длиннее ${p.bound}`,
    lengthAtLimit: p => `${p.value}, достигнут предел ${p.bound}`,
    outsideWindows: p => `${p.key}: вне доступного времени, ${p.when}`,
    unassigned: p => `Не назначено: ${p.label}, ${p.when}`,
    blocked: p => `Заблокировано: ${p.label}, ${p.when}`,
    paired: p => `${p.label}, ${p.when}`,
    notEligible: p => `${p.key} не подходит, ${p.when}`,
    uncovered: p => `${p.value} из минимум ${p.bound} для покрытия, ${p.when}`,
    changeRefused: p => `${p.label}: изменение не разрешено, ${p.when}`,
    ruleFailed: p => `Правило ${p.label} не выполнено: ${p.value}`,
    changeUnjudged: p => `Правило ${p.label} не может проверить такую длинную серию, поэтому изменение отклонено`,
    actionFailed: p => `Действие правила ${p.label} не выполнено: ${p.value}`,
    hours: 'ч',
    minutes: 'мин',
};

const PT: RuleMessages = {
    doubleBooked: p => `${p.key} tem reserva dupla, ${p.when}`,
    concurrent: p => `${p.key}: ${p.value} de no máximo ${p.bound} ao mesmo tempo, ${p.when}`,
    gap: p => `${p.key}: ${p.value} entre itens, são necessários pelo menos ${p.bound}, ${p.when}`,
    perPeriod: p => `${p.key}: ${p.value} de no máximo ${p.bound}, ${p.when}`,
    belowMin: p => `${p.key}: ${p.value}, abaixo do mínimo de ${p.bound}, ${p.when}`,
    atLimit: p => `${p.key}: ${p.value}, limite de ${p.bound} atingido, ${p.when}`,
    tooShort: p => `${p.value}, mais curto que ${p.bound}`,
    tooLong: p => `${p.value}, mais longo que ${p.bound}`,
    lengthAtLimit: p => `${p.value}, limite de ${p.bound} atingido`,
    outsideWindows: p => `${p.key}: fora do horário disponível, ${p.when}`,
    unassigned: p => `Nenhum ${p.label} atribuído, ${p.when}`,
    blocked: p => `Bloqueado por ${p.label}, ${p.when}`,
    paired: p => `${p.label}, ${p.when}`,
    notEligible: p => `${p.key} não é elegível, ${p.when}`,
    uncovered: p => `${p.value} de pelo menos ${p.bound} de cobertura, ${p.when}`,
    changeRefused: p => `${p.label}: alteração não permitida, ${p.when}`,
    ruleFailed: p => `A regra ${p.label} falhou: ${p.value}`,
    changeUnjudged: p => `A regra ${p.label} não consegue avaliar uma série tão longa, por isso a alteração foi recusada`,
    actionFailed: p => `A ação de regra ${p.label} falhou: ${p.value}`,
    hours: 'h',
    minutes: 'min',
};

/** The built-in message sets by language code (`iw` is the old code for Hebrew). */
export const RULE_MESSAGE_LOCALES: Readonly<Record<string, RuleMessages>> = {
    en: EN, he: HE, iw: HE, ar: AR, de: DE, fr: FR, es: ES, ja: JA, zh: ZH, ru: RU, pt: PT,
};

/**
 * The messages for `locale` by its language (`he-IL` → `he`), or English.
 *
 * @example ruleMessages('de-AT').doubleBooked({ key: 'Raum 1', when: '10:00–11:00', value: '', bound: '', label: '' })
 */
export function ruleMessages(locale: string | RuleMessages): RuleMessages {
    if (typeof locale !== 'string') return locale;
    return RULE_MESSAGE_LOCALES[locale.split(/[-_]/)[0].toLowerCase()] ?? EN;
}
