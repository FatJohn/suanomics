import { describe, expect, it } from 'vitest'
import { contradictsForeignFlow, foreignFlowFromSnapshot } from './narrative-flow-direction.js'

// 12/4 外資賣超 412 億元、前一筆買超 344 億元（issue #240 情境一）。
const SNAPSHOT_1204 = [
  '## 市場數據參考',
  '- 三大法人買賣超：-380 億元（2026-12-04、前值 +310 億元、由買轉賣）',
  '- 外資買賣超：-412 億元（2026-12-04、前值 +344 億元、由買轉賣）',
  '- 外資台指期淨部位：-21,000 口（2026-12-04、前值 -18,000 口、持續淨空）',
].join('\n')
const SELL_TO_BUY = '- 外資買賣超：+120 億元（2026-12-04、前值 -85 億元、由賣轉買）'
const FLOW_1204 = { latest: -412, previous: 344 }

describe('foreignFlowFromSnapshot', () => {
  it('讀出外資買賣超的最新值與前值，不誤讀三大法人那一行', () => {
    expect(foreignFlowFromSnapshot(SNAPSHOT_1204)).toEqual(FLOW_1204)
    expect(foreignFlowFromSnapshot(SELL_TO_BUY)).toEqual({ latest: 120, previous: -85 })
  })

  it('沒有前值或沒有這一行時回 null', () => {
    expect(foreignFlowFromSnapshot('- 外資買賣超：-412 億元（2026-12-04）')).toBeNull()
    expect(foreignFlowFromSnapshot('- 外資買賣超：資料未更新')).toBeNull()
    expect(foreignFlowFromSnapshot(null)).toBeNull()
  })
})

describe('contradictsForeignFlow（前一筆買超、這一筆賣超）', () => {
  it.each([
    // 12/7 影子報告的 takeaway 原句
    '外資賣超412億元使前一日的賣壓收斂反轉。',
    '外資由賣轉買，買超 412 億元。',
    '外資連續賣超，賣壓延續。',
    '外資前一筆的賣超擴大到 412 億元。',
    '外資賣超 412 億元，前一日賣壓持續。',
    '外資連續賣超 412 億元。',
    '外資與投信同步由賣轉買。',
    // 12/7 影子報告 takeaway 原句與日期寫法（日期不是多日回顧）
    '12/4（五）外資賣超412億元使前一日的賣壓收斂反轉，中油累計吸收370.7億元顯示成本壓力仍在。',
    '12/4（週五）外資賣超412億元使前一日的賣壓收斂反轉。',
    '12 月 4 日外資賣超 412 億元，前一日的賣壓收斂反轉。',
  ])('擋下：%s', (sentence) => {
    expect(contradictsForeignFlow(sentence, FLOW_1204)).toBe(true)
  })

  it.each([
    '外資賣超412億元，前一筆買超344億元，由買轉賣。',
    '外資由買轉賣，賣超 412 億元。',
    // fresh review 與 verifier 找到的誤擋句
    '外資由前一日的買超轉為賣超412億元。',
    '外資前一日買超後轉為賣超412億元。',
    '外資前一日並非賣超，而是買超344億元。',
    '外資由買轉賣，賣超 412 億元，賣壓短期難以收斂。',
    '外資賣超 412 億元，前一日美股大跌造成賣壓。',
    '外資轉為賣超 412 億元，若後續賣超縮小，指數有機會止穩。',
    '外資賣超 412 億元，觀察明日賣壓是否減輕。',
    '外資賣超 412 億元，結束前一日的買超，賣超集中在電子股。',
    '外資本週前三日連續賣超，週四短暫回補，週五再賣超412億元。',
    '外資連續賣超台積電五個交易日。',
    '外資賣超 412 億元，投信則連續賣超。',
    '外資台指期淨空增加，賣壓收斂的跡象尚未出現。',
    '加權指數下跌 1.2%，成交量放大。',
  ])('不誤擋：%s', (sentence) => {
    expect(contradictsForeignFlow(sentence, FLOW_1204)).toBe(false)
  })
})

describe('contradictsForeignFlow（前一筆賣超、這一筆買超）', () => {
  const flow = { latest: 120, previous: -85 }
  it.each([
    '外資由買轉賣。',
    '外資連續買超 120 億元。',
    '外資買超 120 億元，前一日的買盤延續。',
  ])('擋下：%s', (sentence) => {
    expect(contradictsForeignFlow(sentence, flow)).toBe(true)
  })

  it.each([
    '外資買超 120 億元，前一筆賣超 85 億元，由賣轉買。',
    '外資買超 120 億元，前一日的賣壓收斂。',
    '外資由前一日的賣超轉為買超120億元。',
    '外資連續買超台積電五個交易日。',
  ])('不誤擋：%s', (sentence) => {
    expect(contradictsForeignFlow(sentence, flow)).toBe(false)
  })
})
