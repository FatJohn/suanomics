// 外資前一筆買賣方向寫反的句子（#240）：12/7 影子報告的快照已寫「由買轉賣」，takeaway 仍把前一筆買超
// 寫成「前一日的賣壓」。只看外資現股買賣超；投信、自營商、台指期部位沒有實例，判斷主詞時一律略過。

export interface ForeignFlow { latest: number, previous: number }

// snapshot.ts renderRow 的格式：「- 外資買賣超：-412 億元（2026-12-04、前值 +344 億元、由買轉賣）」
const FOREIGN_NET_ROW = /^- 外資買賣超：([+-]?[\d,]+) 億元（[^）]*?前值 ([+-]?[\d,]+) 億元/m

function toNumber(s: string): number {
  return Number(s.replace(/,/g, ''))
}

/** 從市場數據快照讀出外資買賣超的最新值與前值；沒有這一行或沒有前值時回 null。 */
export function foreignFlowFromSnapshot(snapshot: string | null | undefined): ForeignFlow | null {
  const m = snapshot?.match(FOREIGN_NET_ROW)
  if (!m?.[1] || !m[2])
    return null
  return { latest: toNumber(m[1]), previous: toNumber(m[2]) }
}

const PREVIOUS = '(?:前一?(?:個交易)?[日天筆]|前值|先前|上一?[日筆])'
// 子句寫出「前一筆是賣」的說法；「賣壓收斂」「連續賣超」也預設了前一筆是賣。
const IMPLIES_PREVIOUS_SELL = new RegExp(`由賣轉買|連續賣超|${PREVIOUS}[^，。；]{0,6}?(?:賣壓|賣超)|賣(?:壓|超)[^，。；]{0,4}?(?:收斂|縮小|減輕|趨緩|反轉)`)
const IMPLIES_PREVIOUS_BUY = new RegExp(`由買轉賣|連續買超|${PREVIOUS}[^，。；]{0,6}?(?:買盤|買超)|買(?:盤|超)[^，。；]{0,4}?(?:收斂|縮小|減少|趨緩|反轉)`)
const OTHER_SUBJECT = /投信|自營商|三大法人|法人合計|台指期|期貨|淨部位|融資|融券/

function foreignClauses(sentence: string): string[] {
  const clauses: string[] = []
  let foreign = false
  for (const clause of sentence.split(/[，,；;]/)) {
    if (OTHER_SUBJECT.test(clause))
      foreign = false
    else if (clause.includes('外資'))
      foreign = true
    if (foreign)
      clauses.push(clause)
  }
  return clauses
}

/** 這一句描述的外資前一筆方向，是否與快照的前值正負相反。前值為 0 時不判。 */
export function contradictsForeignFlow(sentence: string, flow: ForeignFlow): boolean {
  if (flow.previous === 0)
    return false
  const wrong = flow.previous > 0 ? IMPLIES_PREVIOUS_SELL : IMPLIES_PREVIOUS_BUY
  return foreignClauses(sentence).some(c => wrong.test(c))
}
