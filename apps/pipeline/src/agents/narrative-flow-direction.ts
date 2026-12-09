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

const PREVIOUS = '(?:前一?(?:個交易)?[日天筆]|前值|上一?[日筆])'
// 只認直接講前一筆是賣或是買的說法：「前一日的賣壓」「由賣轉買」「連續賣超 412 億元」。
// 「賣壓收斂」「前一日美股大跌造成賣壓」時態與主詞都不確定，不判（#240 fresh review 的誤擋例）。
// 連續買賣超後面直接接受詞（「連續賣超台積電」）是講個股，不判。
const IMPLIES_PREVIOUS_SELL = new RegExp(`由賣轉買|連續賣超(?=\\s*[\\d，。；、]|$)|${PREVIOUS}的?(?:賣壓|賣超)`)
const IMPLIES_PREVIOUS_BUY = new RegExp(`由買轉賣|連續買超(?=\\s*[\\d，。；、]|$)|${PREVIOUS}的?(?:買盤|買超)`)
// 外資台指期是未平倉部位，不是現股買賣超。
const FUTURES = /台指期|期貨|淨部位/
const OTHER_SUBJECT = /投信|自營商|三大法人|法人合計|融資|融券/
// 多日或週回顧講的不是快照的前一筆。
// 「週五」「4 日」是日期，不算；「一日」不列，避免「前一日」被當成多日。
const MULTI_DAY = /本週|上週|[兩二三四五六七八九十]+\s*(?:個交易日|日|天)|\d+\s*(?:個交易日|天)/

function foreignClauses(sentence: string): string[] {
  const clauses: string[] = []
  let foreign = false
  for (const clause of sentence.split(/[，,；;]/)) {
    if (FUTURES.test(clause))
      foreign = false
    else if (clause.includes('外資'))
      foreign = true
    else if (OTHER_SUBJECT.test(clause))
      foreign = false
    if (foreign)
      clauses.push(clause)
  }
  return clauses
}

/** 這一句描述的外資前一筆方向，是否與快照的前值正負相反。前值為 0 或句子講多日時不判；寧可漏抓，也不刪掉正確的句子。 */
export function contradictsForeignFlow(sentence: string, flow: ForeignFlow): boolean {
  if (flow.previous === 0 || MULTI_DAY.test(sentence))
    return false
  const wrong = flow.previous > 0 ? IMPLIES_PREVIOUS_SELL : IMPLIES_PREVIOUS_BUY
  return foreignClauses(sentence).some(c => wrong.test(c))
}
