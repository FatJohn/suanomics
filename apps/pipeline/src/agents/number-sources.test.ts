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

describe('checkSentence 的「月-日」日期', () => {
  const dated = buildSourcePool([
    { text: '- 10 年期通膨預期：2.18%（2026-12-29）\n- 2026-10-15：法說會\n- 2027-01-04：開市\n- 2026-10-12、2026-01-03、2026-12-16', source: null },
    { text: '12/28 開低，12 月 30 日公布', source: null },
  ])

  it.each([
    '通膨預期 2.18%（12-29）。',
    '通膨預期 2.18%（資料日 12-29）。',
    '（2.18%，12-29）',
    '截至 12-29，通膨預期為 2.18%。',
    '12-29 收盤 2.18%。',
    '12-28 開低、12-30 公布。',
    '01-04 日圓貶值、01-04 年增、01-04 月營收、01-04 美股收高。',
    '實質利率 2.18%（12-29）使估值承壓。',
  ])('素材出現過的日期不算數字：%s', (sentence) => {
    expect(checkSentence(sentence, dated).unsourced).toEqual([])
  })

  it.each([
    ['出口年增 10-15%。', [10, 15]],
    ['出口年增 10-15。', [10, 15]],
    ['上漲（10-15）點。', [10, 15]],
    ['本益比（10-12）倍。', [10, 12]],
    ['同業 10-15 區間。', [10, 15]],
    ['每桶多 01-03 美元。', [1, 3]],
    ['約 10-15 個百分點。', [10, 15]],
    ['交期拉長至 12-16 週。', [12, 16]],
    ['堆疊 12-16 層。', [12, 16]],
    ['延誤 10-15 分鐘。', [10, 15]],
    ['股利 10-12 元大幅優於去年。', [10, 12]],
    ['貶值（10-12）韓元。', [10, 12]],
    ['年增（10-15）。', [10, 15]],
    ['截至 12-27 公布。', [12, 27]],
  ])('範圍，或素材沒出現過的日期，照樣受檢：%s', (sentence, unsourced) => {
    expect(checkSentence(sentence, dated).unsourced).toEqual(unsourced)
  })

  it('素材裡的範圍仍可當數字的出處', () => {
    expect(checkSentence('EPS 預估 10 至 12 元。', buildSourcePool([{ text: 'EPS 預估（10-12）元', source: null }])).unsourced).toEqual([])
  })

  it('範圍剛好等於素材裡的日期時，仍可當數字的出處', () => {
    const p = buildSourcePool([{ text: '先進封裝交期 12-16 週，2026-12-16 公布', source: null }])
    expect(checkSentence('交期約 12 至 16 週。', p).unsourced).toEqual([])
  })

  it('「10 月 15%」不是 10 月 15 日', () => {
    const p = buildSourcePool([{ text: '10 月 15% 年增', source: null }])
    expect(checkSentence('同業為 10-12、10-15。', p).unsourced).toEqual([10, 12, 10])
  })

  it('素材裡的日期不能當數字的出處', () => {
    const p = buildSourcePool([{ text: '通膨預期（12-29），2026-12-29 公布', source: null }])
    expect(checkSentence('下跌 29 點。', p).unsourced).toEqual([29])
  })
})

describe('checkSentence 被誤刪過的句子（#292）', () => {
  const dec31 = buildSourcePool([
    '- 美債 10 年期殖利率：5.04%（2026-12-28）',
    '- 美債 2 年期殖利率：4.85%（2026-12-28）',
    '- 10 年期實質利率：2.87%（2026-12-28）',
    '- 10 年期通膨預期：2.18%（2026-12-29）',
  ].map(text => ({ text, source: null })))
  // 句首條列編號「(2)」的 2 也會受檢，當天由別則素材對上。
  const dec29 = buildSourcePool([
    { text: '一度來到1美元兌162.60到162.70日圓區間，是今年7月聯合出手干預匯市以來的最低水準。', source: NEWS },
    { text: '共 2 項', source: null },
  ])

  it.each([
    '美債 10 年期殖利率 5.04%、2 年期 4.85%、10 年期實質利率 2.87%（皆為 12-28），10 年期通膨預期 2.18%（12-29）。',
    '目前 10 年期通膨預期為 2.18%（12-29），尚無此路徑被觸發的直接證據。',
    '其二，美債殖利率與實質利率更新後，是否偏離 12-28 的 5.04% 與 2.87%；',
  ])('2026-12-31：%s', (sentence) => {
    expect(checkSentence(sentence, dec31).unsourced).toEqual([])
  })

  it('2026-12-29：「162 區間」對得上 162.60–162.70，並記下出處', () => {
    expect(checkSentence('(2) 日本財務省或美方是否再度干預，日圓能否離開 162 區間；', dec29)).toEqual({ unsourced: [], sources: [NEWS] })
  })

  it('「162 以上」也算', () => {
    expect(checkSentence('日圓貶至 1 美元兌 162 以上。', dec29).unsourced).toEqual([])
  })

  it.each([
    ['日圓收 162。', [162]],
    ['日圓收 162，能否離開 162 區間。', [162, 162]],
    ['日圓能否離開 161 區間。', [161]],
    ['日圓在 150-162 區間。', [150, 162]],
    ['日圓在 160 至 162 區間。', [160, 162]],
    ['日圓在 150 - 162 區間。', [150, 162]],
    ['日圓在 150－162 區間。', [150, 162]],
    ['日圓在 150 至約 162 區間。', [150, 162]],
    ['油價在 160 美元至 162 區間。', [160, 162]],
    ['日圓在 150/162 區間。', [150, 162]],
    ['日圓在 150 至大約 162 區間。', [150, 162]],
    ['日圓在 −162 區間。', [162]],
    ['成交 162 億以上。', [162]],
    ['日圓在 162 區間，另一項是 12 點。', [12]],
    ['日圓在 162 區間，較 150 差 12。', [150, 12]],
  ])('一般寫法與範圍端點不放寬：%s', (sentence, unsourced) => {
    expect(checkSentence(sentence, dec29).unsourced).toEqual(unsourced)
  })

  it('快照序列的精確值對得上時，出處只記序列', () => {
    const series = { kind: 'series', seriesId: 'usd-jpy', asOf: '2026-12-28' } as const
    const p = buildSourcePool([{ text: '賣超 162.8 億元', source: NEWS }], [{ value: 162.65, source: series }])
    expect(checkSentence('日圓在 162 區間。', p).sources).toEqual([series])
  })

  it('模型以前寫的「162 區間」只能再當「162 區間」的出處', () => {
    const p = buildSourcePool([{ text: '日圓能否離開 162 區間。', source: NEWS, byModel: true }])
    expect(checkSentence('日圓仍在 162 區間。', p).unsourced).toEqual([])
    expect(checkSentence('日圓收 162。', p).unsourced).toEqual([162])
  })
})

describe('checkSentence', () => {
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

// #287：類股漲跌幅進快照後，文章寫「下跌 0.92%」不帶負號，也要對得回該類股，不能被當成沒有出處刪掉。
describe('類股單日漲跌幅', () => {
  const anchors = [
    { seriesId: 'twse-sector-semiconductor-pct', displayName: '半導體類股', asOf: '2026-12-31', value: -0.92, displayValue: -0.92 },
    { seriesId: 'twse-sector-shipping-pct', displayName: '航運類股', asOf: '2026-12-31', value: 1.07, displayValue: 1.07 },
  ]
  const block = '### 台股類股指數（單日漲跌幅）\n- 半導體類股：-0.92%（2026-12-31、前值 +0.98%、由漲轉跌）\n- 航運類股：+1.07%（2026-12-31）'
  const sectorPool = buildSourcePool(snapshotMaterials(block, anchors), anchorValues(anchors))

  it('照寫漲跌幅有出處，快照沒有的漲跌幅沒有', () => {
    expect(checkSentence('12/31 半導體類股下跌 0.92%、航運類股上漲 1.07%。', sectorPool)).toEqual({
      unsourced: [],
      sources: [
        { kind: 'series', seriesId: 'twse-sector-semiconductor-pct', asOf: '2026-12-31' },
        { kind: 'series', seriesId: 'twse-sector-shipping-pct', asOf: '2026-12-31' },
      ],
    })
    expect(checkSentence('12/31 鋼鐵類股下跌 2.35%。', sectorPool).unsourced).toEqual([2.35])
  })

  // 類股的值多半是 0～5 的小百分比，不限定句子的話，捏造的小數字幾乎都撞得到一條。
  it('句子沒寫到該類股時，不拿它的漲跌幅當出處', () => {
    for (const s of ['出口年增 1.07%。', '半導體出口年減 0.92%。', '類股輪動加快，出口年增 1.07%。', '鋼鐵類股下跌 0.92%。'])
      expect(checkSentence(s, sectorPool).unsourced, s).toHaveLength(1)
  })

  it('新聞寫過同一個數字時，出處仍是新聞', () => {
    const withNews = buildSourcePool([...snapshotMaterials(block, anchors), { text: '上修經濟成長率 0.9 個百分點', source: NEWS }], anchorValues(anchors))
    expect(checkSentence('主計總處上修經濟成長率 0.9 個百分點。', withNews)).toEqual({ unsourced: [], sources: [NEWS] })
  })

  it.each(['半導體股下跌 0.92%。', '半導體、航運類股分別下跌 0.92% 與上漲 1.07%。', '半導體族群收跌 0.92%。', '半導體類指數下跌 0.92%。'])('常見寫法認得到類股：%s', (s) => {
    expect(checkSentence(s, sectorPool).unsourced).toEqual([])
  })
})
