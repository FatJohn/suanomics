import { CROSS_MARKET_SIGNAL_GROUPS, KEY_NUMBER_SERIES } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { isBackgroundOnly, SERIES_SPECS } from './series-config.js'
import { FLOW_PHRASES } from './series-format.js'

describe('series config', () => {
  it('has 45 series with unique ids', () => {
    expect(SERIES_SPECS).toHaveLength(45)
    expect(new Set(SERIES_SPECS.map(s => s.seriesId)).size).toBe(45)
  })
  // #256：「哪些序列只當背景」只由 isBackgroundOnly 決定，快照走勢、跨市場訊號與 prompt 標記都從它來。
  // #270：黃金現貨每個台股交易日都有，但只涵蓋台灣時段、不含前一晚的國際行情，所以也只當背景。
  it('每週才發布的三個序列與黃金現貨只當背景', () => {
    expect(SERIES_SPECS.filter(isBackgroundOnly).map(s => s.seriesId)).toEqual(['usd-index', 'wti-oil', 'usd-twd', 'tw-gold-spot'])
  })
  it('黃金現貨走 TPEx OpenAPI，台股交易日 T-1', () => {
    expect(SERIES_SPECS.find(s => s.seriesId === 'tw-gold-spot')).toMatchObject({
      source: 'tpex',
      sourceCode: '/tpex_gold_latest',
      unit: '元',
      section: 'taiwan',
      kind: 'level',
      freshness: { cadence: 'trading-daily', market: 'tw', lagTradingDays: 1 },
    })
  })
  // #174：FEDFUNDS 是有效利率的月平均，不是 Fed 設定的目標；目標區間另接 DFEDTARU／DFEDTARL。
  it('names FEDFUNDS as the monthly-average effective rate', () => {
    expect(SERIES_SPECS.find(s => s.seriesId === 'us-fed-funds')).toMatchObject({
      sourceCode: 'FEDFUNDS',
      displayName: '有效聯邦資金利率（月平均）',
    })
  })
  // 2026-12-04 實測：FRED 頁面標 Daily, 7-Day，台北 12/4 14:43 最新觀測是 12/3（Updated: Dec 3 7:01 AM CST），
  // pipeline 台北 06:08 起跑時已有美國前一曆日的值，US_TRADING_T1 是保守下界。
  it('carries the federal funds target range upper and lower limits from FRED', () => {
    const byId = new Map(SERIES_SPECS.map(s => [s.seriesId, s]))
    expect(byId.get('us-fed-target-upper')).toMatchObject({ sourceCode: 'DFEDTARU', displayName: '聯邦資金利率目標區間上限' })
    expect(byId.get('us-fed-target-lower')).toMatchObject({ sourceCode: 'DFEDTARL', displayName: '聯邦資金利率目標區間下限' })
    for (const id of ['us-fed-target-upper', 'us-fed-target-lower']) {
      expect(byId.get(id)).toMatchObject({
        source: 'fred',
        unit: '%',
        frequency: 'daily',
        transform: 'level',
        section: 'rates-markets',
        kind: 'level',
        freshness: { cadence: 'trading-daily', market: 'us', lagTradingDays: 1 },
      })
    }
  })
  // #262：Nasdaq 條款禁止自動擷取與 AI 用途、api.nasdaq.com 的 robots 全站 Disallow，維護者決定停接。
  it('does not fetch SOX or COMP from Nasdaq', () => {
    const sources: string[] = SERIES_SPECS.map(s => s.source)
    expect(sources).not.toContain('nasdaq')
    const ids = SERIES_SPECS.map(s => s.seriesId)
    expect(ids).not.toContain('us-sox')
    expect(ids).not.toContain('us-nasdaq-comp')
  })
  it('carries the 10Y real-rate + breakeven FRED series (real-rate frame)', () => {
    const byId = new Map(SERIES_SPECS.map(s => [s.seriesId, s]))
    expect(byId.get('us-10y-breakeven')?.sourceCode).toBe('T10YIE')
    expect(byId.get('us-10y-real-rate')?.sourceCode).toBe('DFII10')
    for (const id of ['us-10y-breakeven', 'us-10y-real-rate']) {
      expect(byId.get(id)?.source).toBe('fred')
      expect(byId.get(id)?.section).toBe('rates-markets')
    }
  })
  // 發布日實測（FRED release 54 Personal Income and Outlays，各參考月首版 realtime_start）：
  // 5 月→06-25、6 月→07-30、7 月→08-26、8 月→09-30、9 月→10-29、10 月→11-25，月底後最多 30 天。
  it('carries headline + core PCE yoy from FRED', () => {
    const byId = new Map(SERIES_SPECS.map(s => [s.seriesId, s]))
    expect(byId.get('us-pce-yoy')?.sourceCode).toBe('PCEPI')
    expect(byId.get('us-core-pce-yoy')?.sourceCode).toBe('PCEPILFE')
    for (const id of ['us-pce-yoy', 'us-core-pce-yoy']) {
      expect(byId.get(id)).toMatchObject({
        source: 'fred',
        unit: '%',
        frequency: 'monthly',
        transform: 'yoy',
        section: 'us-macro',
        kind: 'level',
        freshness: { cadence: 'monthly', releaseDaysAfterMonthEnd: 31 },
      })
    }
  })
  it('carries the TPEx index from the TPEx OpenAPI', () => {
    expect(SERIES_SPECS.find(s => s.seriesId === 'tpex-close')).toMatchObject({
      source: 'tpex',
      sourceCode: '/tpex_index',
      unit: '點',
      frequency: 'daily',
      section: 'taiwan',
      kind: 'level',
      freshness: { cadence: 'trading-daily', market: 'tw', lagTradingDays: 1 },
    })
  })
  it('spread series reference existing legs', () => {
    const ids = new Set(SERIES_SPECS.map(s => s.seriesId))
    for (const s of SERIES_SPECS.filter(x => x.transform === 'spread')) {
      expect(s.spreadOf, `${s.seriesId} is a spread but missing spreadOf`).toHaveLength(2)
      for (const leg of s.spreadOf ?? [])
        expect(ids.has(leg)).toBe(true)
    }
  })
  // refresh 依 transform 分兩條路跑（spread 從已落地的兩腿算、其餘對外抓），
  // 但 fetchOneRaw 是依 source 派 adapter 的。兩邊對不起來時——source='derived'
  // 卻不是 spread——那條序列會走進沒有抓取路徑的分支。這條把兩個欄位綁死。
  it('source=derived 與 transform=spread 是同一組序列', () => {
    const derivedSource = SERIES_SPECS.filter(s => s.source === 'derived').map(s => s.seriesId).sort()
    const spreadTransform = SERIES_SPECS.filter(s => s.transform === 'spread').map(s => s.seriesId).sort()
    expect(derivedSource).toEqual(spreadTransform)
    expect(derivedSource.length).toBeGreaterThan(0)
  })

  it('non-spread series do not carry spreadOf', () => {
    for (const s of SERIES_SPECS.filter(x => x.transform !== 'spread'))
      expect(s.spreadOf, `${s.seriesId} is not a spread but has spreadOf`).toBeUndefined()
  })
  it('every series has a snapshot section', () => {
    for (const s of SERIES_SPECS)
      expect(['us-macro', 'rates-markets', 'us-equity', 'taiwan', 'taiwan-sector']).toContain(s.section)
  })
  // #287：盤面與央行段落要落到具名產業，素材才需要類股。
  it('12 條類股單日漲跌幅自成一區，台股交易日 T-1', () => {
    const sectors = SERIES_SPECS.filter(s => s.section === 'taiwan-sector')
    expect(sectors).toHaveLength(12)
    for (const s of sectors) {
      expect(s).toMatchObject({ source: 'twse', unit: '%', kind: 'flow', transform: 'level', freshness: { cadence: 'trading-daily', market: 'tw', lagTradingDays: 1 } })
      expect(s.displayName).toMatch(/類股$/)
    }
  })
})

// flow/level 顯示語意的單一真相在 SeriesSpec.kind。以下三道守衛把「同一語意分散三處」
// 的漂移釘住——kind 標註本身、snapshot 的 delta 措辭表、shared 的關鍵數字卡清單。
describe('series kind（flow/level 顯示語意）', () => {
  it('every series carries a kind and only 值本身帶方向的量 is flow', () => {
    for (const s of SERIES_SPECS)
      expect(['level', 'flow'], `${s.seriesId} kind`).toContain(s.kind)
    expect(SERIES_SPECS.filter(s => s.kind === 'flow' && s.section !== 'taiwan-sector').map(s => s.seriesId).sort()).toEqual([
      'foreign-taifex-net',
      'taiex-dealer-net',
      'taiex-foreign-net',
      'taiex-institutional-net',
      'taiex-trust-net',
      'us-nonfarm-payrolls',
    ])
  })

  it('delta 措辭表（FLOW_PHRASES）的 key 與 kind === flow 的集合一致', () => {
    const flowIds = SERIES_SPECS.filter(s => s.kind === 'flow').map(s => s.seriesId).sort()
    expect(Object.keys(FLOW_PHRASES).sort()).toEqual(flowIds)
  })

  // shared 不能 import worker（依賴方向 worker → shared），兩份 kind 只能靠這道守衛防漂移。
  it('關鍵數字卡（KEY_NUMBER_SERIES）的 freshness 與 SERIES_SPECS 同序列一致', () => {
    // shared 不能依賴 worker、故 KEY_NUMBER_SERIES 刻意複製一份發布節奏；漂移會讓讀者面
    // 的落後標注與 LLM 讀到的 snapshot 不一致（同一天同一條序列、一邊標落後一邊沒標）。
    const freshnessById = new Map(SERIES_SPECS.map(s => [s.seriesId, s.freshness]))
    for (const spec of KEY_NUMBER_SERIES) {
      expect(freshnessById.has(spec.seriesId), `${spec.seriesId} 不在 SERIES_SPECS`).toBe(true)
      expect(spec.freshness, `${spec.seriesId} freshness 漂移`).toEqual(freshnessById.get(spec.seriesId))
    }
  })

  it('關鍵數字卡（KEY_NUMBER_SERIES）的 kind 與 SERIES_SPECS 同序列一致', () => {
    const kindById = new Map(SERIES_SPECS.map(s => [s.seriesId, s.kind]))
    for (const spec of KEY_NUMBER_SERIES) {
      expect(kindById.has(spec.seriesId), `${spec.seriesId} 不在 SERIES_SPECS`).toBe(true)
      expect(spec.kind, `${spec.seriesId} kind 漂移`).toBe(kindById.get(spec.seriesId))
    }
  })

  // 跨市場訊號組同樣把 kind 與 displayName 複製了一份到 shared。
  // kind 漂移會讓方向判反（flow 看正負、level 看差），label 漂移會讓報告裡的序列名
  // 與關鍵數字卡對不上，兩者都不會有任何 runtime 錯誤——只能靠這條擋。
  it('跨市場訊號組（CROSS_MARKET_SIGNAL_GROUPS）的 kind 與 label 與 SERIES_SPECS 一致', () => {
    const byId = new Map(SERIES_SPECS.map(s => [s.seriesId, s]))
    for (const group of CROSS_MARKET_SIGNAL_GROUPS) {
      for (const member of group.members) {
        const source = byId.get(member.seriesId)
        expect(source, `${group.id} 的 ${member.seriesId} 不在 SERIES_SPECS`).toBeDefined()
        expect(member.kind, `${member.seriesId} kind 漂移`).toBe(source?.kind)
        expect(member.label, `${member.seriesId} label 漂移`).toBe(source?.displayName)
      }
    }
  })
})
