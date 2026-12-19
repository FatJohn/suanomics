import { describe, expect, it } from 'vitest'
import { anchorValues, buildSourcePool, checkedNumbers, checkSentence, snapshotMaterials } from './number-sources.js'

const SNAPSHOT = [
  '### 台股',
  '- 加權指數：37,028 點（2026-12-14、前值 36,814 點、+214 點 / +0.58%）',
  '- 外資買賣超：+249 億元（2026-12-14、前值 -502 億元、由賣轉買）',
  '### 利率與市場',
  '- 有效聯邦資金利率（月平均）：3.88%（2026-11、前月 3.88%、與前月持平）',
  '- 美債 2 年期殖利率：4.61%（2026-11-25、前值 4.6%、較前值 +0.01 個百分點）',
].join('\n')
const ANCHORS = [
  { seriesId: 'taiex-close', displayName: '加權指數', asOf: '2026-12-14', value: 37028.31, displayValue: 37028 },
  { seriesId: 'taiex-close', displayName: '加權指數', asOf: '2026-12-11', value: 36814.02, displayValue: 36814 },
  { seriesId: 'taiex-foreign-net', displayName: '外資買賣超', asOf: '2026-12-14', value: 249.1, displayValue: 249 },
  { seriesId: 'taiex-foreign-net', displayName: '外資買賣超', asOf: '2026-12-11', value: -502.3, displayValue: -502 },
  { seriesId: 'us-fed-funds', displayName: '有效聯邦資金利率（月平均）', asOf: '2026-11-01', value: 3.88, displayValue: 3.88 },
  { seriesId: 'us-2y-yield', displayName: '美債 2 年期殖利率', asOf: '2026-11-25', value: 4.61, displayValue: 4.61 },
]
const NEWS = { kind: 'news', url: 'https://example.com/a', title: '出口年增' } as const

function pool() {
  return buildSourcePool([
    ...snapshotMaterials(SNAPSHOT, ANCHORS),
    { text: '財政部統計，10 月出口 967.6 億美元、年增 58.9%。', source: NEWS },
    { text: '## 本週財經行事曆\n- 2026-12-17：台灣央行理監事聯席會議', source: null },
  ], anchorValues(ANCHORS))
}

describe('checkedNumbers', () => {
  it('日期不算數字：斜線日期、年月、中文日期都不抽', () => {
    expect(checkedNumbers('12/11 加權收 36,814 點，2026-11 的數據，12 月 10 日公布')).toEqual([36814])
  })

  it('指數名稱裡的 500 不算數字', () => {
    expect(checkedNumbers('標普 500 於年底達 9000 點')).toEqual([9000])
  })
})

describe('checkSentence', () => {
  // #270：黃金現貨的快照行尾附來源網址，網址裡的 v1 不能讓報告裡任一個 1 都算有出處。
  it('快照行的來源網址不算素材數字', () => {
    const line = '- 黃金現貨臺銀金（每台錢）：14734元（2026-12-18）；來源 https://www.tpex.org.tw/openapi/v1/tpex_gold_latest'
    const anchors = [{ seriesId: 'tw-gold-spot', displayName: '黃金現貨臺銀金（每台錢）', asOf: '2026-12-18', value: 14734, displayValue: 14734 }]
    const goldPool = buildSourcePool(snapshotMaterials(line, anchors), anchorValues(anchors))
    expect(checkSentence('金價 14734 元，央行升息 1 碼。', goldPool).unsourced).toEqual([1])
  })

  it('2026-12-15 的「單日下跌 5.31%」「單週跌幅 10.13%」在當天素材找不到，判為沒有來源', () => {
    const r = checkSentence('前一個交易日（12/11）加權指數單日下跌 5.31% 至 36,814 點、單週跌幅 10.13%，外資賣超 502 億元。', pool())
    expect(r.unsourced).toEqual([5.31, 10.13])
  })

  it('2026-12-11 的「再跌 1,121 點至 37,758.85 點」判為沒有來源', () => {
    expect(checkSentence('台股 12/11 開盤下跌 1,121 點至 37,758.85 點。', pool()).unsourced).toEqual([1121, 37758.85])
  })

  it('2026-12-14 的「自 49,968 點高點算起」判為沒有來源', () => {
    expect(checkSentence('自 49,968 點高點算起已是一個月內的急跌。', pool()).unsourced).toEqual([49968])
  })

  it('快照與新聞裡的數字有來源，並記下序列資料日或新聞網址', () => {
    const r = checkSentence('12/14 加權 +0.58% 至 37,028 點、外資由賣轉買 249 億元；10 月出口年增 58.9%。', pool())
    expect(r.unsourced).toEqual([])
    expect(r.sources).toEqual(expect.arrayContaining([
      { kind: 'series', seriesId: 'taiex-close', asOf: '2026-12-14' },
      { kind: 'series', seriesId: 'taiex-foreign-net', asOf: '2026-12-14' },
      NEWS,
    ]))
  })

  it('前值的出處是前值那天，不是最新那天', () => {
    const r = checkSentence('前一日外資賣超 502 億元。', pool())
    expect(r.sources).toEqual([{ kind: 'series', seriesId: 'taiex-foreign-net', asOf: '2026-12-11' }])
  })

  it('四捨五入的寫法算有來源', () => {
    expect(checkSentence('10 月出口約 968 億美元、年增 59%。', pool()).unsourced).toEqual([])
  })

  it('以萬為單位改寫的數字算有來源（2026-11-25「淨空增至 10.3 萬口」對 -103,182 口）', () => {
    const p = buildSourcePool([{ text: '- 外資台指期淨部位：-103,182 口（2026-11-24）', source: null }])
    expect(checkSentence('外資台指期淨空增至 10.3 萬口。', p).unsourced).toEqual([])
    expect(checkSentence('外資台指期淨空增至 10.3 口。', p).unsourced).toEqual([10.3])
  })

  it('負數以萬為單位寫也對得上', () => {
    const p = buildSourcePool([{ text: '- 外資台指期淨部位：-103,182 口（2026-11-24）', source: null }])
    expect(checkSentence('外資台指期淨部位 -10.3 萬口。', p).unsourced).toEqual([])
  })

  it('括號裡的股票代號不算數字', () => {
    expect(checkedNumbers('台積電（2330）與聯發科(2454)、元大高股息（0056）受惠')).toEqual([])
  })

  it('「籌碼」不是碼，不套碼換算', () => {
    const p = buildSourcePool([{ text: '外資賣超 125 億元', source: NEWS }])
    expect(checkSentence('籌碼面外資賣超 125 億元，融資減少 31.25 億元。', p).unsourced).toEqual([31.25])
  })

  it('同一句裡兩個有來源的數字相減，差值算有來源', () => {
    const r = checkSentence('美債 2 年期殖利率 4.61% 高於 Fed funds 3.88% 達 0.73 個百分點。', pool())
    expect(r.unsourced).toEqual([])
  })

  it('差值的兩個數字不在同一句時不算', () => {
    expect(checkSentence('兩者相差 0.73 個百分點。', pool()).unsourced).toEqual([0.73])
  })

  it('碼換成百分點算有來源', () => {
    const p = buildSourcePool([{ text: '理事主張升息 2 碼。', source: NEWS }])
    expect(checkSentence('理事提到升息 2 碼（0.5 個百分點）。', p).unsourced).toEqual([])
    expect(checkSentence('理事提到升息 0.5 個百分點。', p).unsourced).toEqual([0.5])
  })

  it('沒有數字的句子沒有來源也沒有缺', () => {
    expect(checkSentence('賣壓暫緩，是否延續待後續確認。', pool())).toEqual({ unsourced: [], sources: [] })
  })

  it('來源為 null 的素材（行事曆）讓數字算有來源，但不記出處', () => {
    expect(checkSentence('央行理監事會是 2026 年最後一次。', buildSourcePool([{ text: '第 4 次會議 4 項決議', source: null }]))).toEqual({ unsourced: [], sources: [] })
    expect(checkSentence('會議有 4 項決議。', buildSourcePool([{ text: '第 4 次會議 4 項決議', source: null }]))).toEqual({ unsourced: [], sources: [] })
  })
})
