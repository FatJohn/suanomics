import type { SeriesSpec } from './series-config.js'
import type { SeriesLatest } from './snapshot.js'
import { autoAttachSeriesRefs, HOLIDAY_COVERAGE_START } from '@suanomics/shared'
import { describe, expect, it, vi } from 'vitest'
import { isBackgroundOnly, SERIES_SPECS } from './series-config.js'
import { displayValueOf, formatSeriesValue } from './series-format.js'
import { buildSnapshotBlock, resolveSeriesRenderState, selectCitableSeries, selectSeriesAnchors } from './snapshot.js'

// #262 停接 Nasdaq 後 SERIES_SPECS 沒有美股指數；這兩條只當夾具，驗美股區與「點」位數的通用處理。
const US_INDEX_FIXTURES: SeriesSpec[] = [
  { seriesId: 'us-sox', source: 'fred', sourceCode: 'TEST-SOX', displayName: '費城半導體指數', unit: '點', frequency: 'daily', transform: 'level', section: 'us-equity', kind: 'level', freshness: { cadence: 'trading-daily', market: 'us', lagTradingDays: 1 } },
  { seriesId: 'us-nasdaq-comp', source: 'fred', sourceCode: 'TEST-COMP', displayName: '納斯達克綜合指數', unit: '點', frequency: 'daily', transform: 'level', section: 'us-equity', kind: 'level', freshness: { cadence: 'trading-daily', market: 'us', lagTradingDays: 1 } },
]

function spec(id: string) {
  const s = [...SERIES_SPECS, ...US_INDEX_FIXTURES].find(x => x.seriesId === id)
  if (!s)
    throw new Error(id)
  return s
}
const NOW = new Date('2026-06-12T08:00:00Z')
// NOW 的台北曆日即 2026-06-12；reportDate 改必填後顯式帶入同一天，行為與改動前逐字相同。
const REPORT_DATE = '2026-06-12'

describe('buildSnapshotBlock', () => {
  it('renders sections with latest value + previous comparison', () => {
    const out = buildSnapshotBlock([
      { spec: spec('us-cpi-yoy'), points: [{ date: '2026-05-01', value: 3.1 }, { date: '2026-04-01', value: 3.3 }] },
      { spec: spec('us-10y-yield'), points: [{ date: '2026-06-11', value: 4.32 }, { date: '2026-06-10', value: 4.28 }] },
      { spec: spec('taiex-close'), points: [{ date: '2026-06-11', value: 23150 }] },
    ], NOW, REPORT_DATE)
    expect(out).toContain('## 市場數據（含與前期變化、各序列日期見各行、非報告當日）')
    expect(out).toContain('### 美國總經')
    expect(out).toContain('- CPI 年增率：3.1%（2026-05、前月 3.3%、較前月 -0.2 個百分點）')
    expect(out).toContain('### 利率與市場')
    expect(out).toContain('- 美債 10 年期殖利率：4.32%（2026-06-11、前值 4.28%、較前值 +0.04 個百分點）')
    expect(out).toContain('### 台股')
    expect(out).toContain('- 加權指數：23,150 點（2026-06-11）')
  })

  it('marks stale series（monthly > 45d、daily > 5d）', () => {
    const out = buildSnapshotBlock([
      { spec: spec('us-10y-yield'), points: [{ date: '2026-05-01', value: 4.1 }] },
    ], NOW, REPORT_DATE)
    expect(out).toContain('- 美債 10 年期殖利率：資料未更新')
  })

  it('omits empty sections; returns null when nothing renders', () => {
    expect(buildSnapshotBlock([], NOW, REPORT_DATE)).toBeNull()
  })

  // 以下兩條是 characterization test：釘住 renderRow 三條抑制路徑裡原本**沒有任何斷言**的兩條。
  // 沒有它們，把抑制邏輯抽成共用函式時漏掉或反轉這兩條，測試照樣全綠——而下游的
  // selectCitableSeries 會因此列出 block 沒印數字的序列，讓合法的 series ref 被 D3 判成幻覺。
  it('無點位的序列一律抑制（不印數字、不印日期）', () => {
    const out = buildSnapshotBlock([
      { spec: spec('us-10y-yield'), points: [] },
      { spec: spec('taiex-close'), points: [{ date: '2026-06-11', value: 23150 }] },
    ], NOW, REPORT_DATE)
    expect(out).toContain('- 美債 10 年期殖利率：資料未更新')
    expect(out).toContain('- 加權指數：23,150 點（2026-06-11）')
  })

  it('假日表涵蓋窗外 + 超過絕對曆日門檻 → 仍抑制（降級路徑的抑制分支）', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = buildSnapshotBlock(
      [{ spec: spec('us-sox'), points: [{ date: '2027-12-20', value: 5432 }] }],
      new Date('2028-01-05T05:10:00+08:00'),
      '2028-01-05',
    )
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('超出假日表涵蓋窗'))
    expect(out).toContain('- 費城半導體指數：資料未更新')
    expect(out).not.toContain('5,432')
    warnSpy.mockRestore()
  })

  // 降級路徑（假日表涵蓋窗外）的絕對曆日粗判要錨在 reportDate、不是 now。
  // 補跑舊報告時 now 是「今天」，latest.date 距 reportDate 只有 3 天（門檻內），但距
  // 「今天」可以是數十天（門檻外）——修前會被誤判成 stale、整條序列悄悄消失，而那天
  // 的資料其實是齊的。
  it('降級路徑錨在 reportDate：補跑舊報告時，距 reportDate 在門檻內就該顯示（即使距 now 已超過門檻）', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = buildSnapshotBlock(
      [{ spec: spec('us-sox'), points: [{ date: '2028-01-02', value: 5432 }] }],
      new Date('2028-06-01T05:10:00+08:00'), // 執行當下（補跑當天）——距 latest 已遠超 5 天門檻
      '2028-01-05', // reportDate，距 latest（2028-01-02）僅 3 天（門檻內）
    )
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('超出假日表涵蓋窗'))
    expect(out).toContain('- 費城半導體指數：5,432 點（2028-01-02）')
    warnSpy.mockRestore()
  })

  // positive control（配對上面那條）：同樣是補跑舊報告（now 遠在 reportDate 之後），
  // 但這次 latest.date 距 **reportDate** 本身也超過門檻——證明修法不是「乾脆不再抑制」，
  // 而是把比較基準換了。用同一組遠期 now，排除「reportDate 剛好等於 now」這種巧合掩蓋
  // 基準錯誤的可能（上面「假日表涵蓋窗外 + 超過絕對曆日門檻」那條 now===reportDate，
  // 無法單獨證明基準是哪一個）。
  it('降級路徑錨在 reportDate 的 positive control：距 reportDate 也超過門檻時仍抑制', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = buildSnapshotBlock(
      [{ spec: spec('us-sox'), points: [{ date: '2027-11-01', value: 5432 }] }],
      new Date('2028-06-01T05:10:00+08:00'), // 與上面那條同一個遠期 now
      '2028-01-05', // reportDate，距 latest（2027-11-01）65 天、遠超 5 天門檻
    )
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('超出假日表涵蓋窗'))
    expect(out).toContain('- 費城半導體指數：資料未更新')
    expect(out).not.toContain('5,432')
    warnSpy.mockRestore()
  })

  // 門檻邊界：距 reportDate 剛好等於 STALE_DAYS.daily（5 天）→ 仍顯示（`>` 不是 `>=`）。
  // 若錨點誤用 reportDate 前一天（例如疊了一天的時區/off-by-one），這裡的距離會多算
  // 一天而被誤判成超過門檻、悄悄變成抑制。
  it('降級路徑門檻邊界：距 reportDate 剛好等於 STALE_DAYS 天數 → 顯示', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = buildSnapshotBlock(
      [{ spec: spec('us-sox'), points: [{ date: '2028-01-05', value: 5432 }] }],
      new Date('2028-06-01T05:10:00+08:00'), // 同一組遠期 now，確保基準真的是 reportDate
      '2028-01-10', // reportDate，距 latest（2028-01-05）剛好 5 天＝STALE_DAYS.daily
    )
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('超出假日表涵蓋窗'))
    expect(out).toContain('- 費城半導體指數：5,432 點（2028-01-05）')
    warnSpy.mockRestore()
  })

  // 上一條的鄰居：距 reportDate 多一天（6 天）就要跨過門檻、抑制。
  it('降級路徑門檻邊界：距 reportDate 為 STALE_DAYS+1 天 → 抑制', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = buildSnapshotBlock(
      [{ spec: spec('us-sox'), points: [{ date: '2028-01-04', value: 5432 }] }],
      new Date('2028-06-01T05:10:00+08:00'),
      '2028-01-10', // reportDate，距 latest（2028-01-04）6 天＝STALE_DAYS.daily+1
    )
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('超出假日表涵蓋窗'))
    expect(out).toContain('- 費城半導體指數：資料未更新')
    expect(out).not.toContain('5,432')
    warnSpy.mockRestore()
  })

  describe('reportDate 無效時 fail-closed', () => {
    // 降級粗判的比較基準從 now 換成 reportDate 後，reportDate 若不合法
    // （undefined、空字串、'2026-13-45' 這種形狀合法但語意非法的值），calendarDaysBetween
    // 的錨點會是 Invalid Date、算出來的天數是 NaN——`NaN > STALE_DAYS[...]` 恆為 false，
    // 過舊資料反而被放行（fail-open）。這裡釘住 fail-closed：一律抑制＋出聲。
    const cases: { label: string, reportDate: unknown }[] = [
      { label: 'undefined', reportDate: undefined },
      { label: '空字串', reportDate: '' },
      { label: '形狀合法但語意非法（2026-13-45）', reportDate: '2026-13-45' },
    ]

    for (const { label, reportDate } of cases) {
      it(`resolveSeriesRenderState 對 reportDate=${label} 抑制並出聲`, () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const item = { spec: spec('us-sox'), points: [{ date: '2026-06-11', value: 5432 }] }
        const resolved = resolveSeriesRenderState(item, NOW, reportDate as string, { warnOnDegrade: true })
        expect(resolved.state).toBe('suppressed')
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('不是合法日期'))
        warnSpy.mockRestore()
      })

      it(`buildSnapshotBlock 對 reportDate=${label} 也抑制、不放行過舊資料`, () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const out = buildSnapshotBlock(
          [{ spec: spec('us-sox'), points: [{ date: '2026-06-11', value: 5432 }] }],
          NOW,
          reportDate as string,
        )
        expect(out).toContain('- 費城半導體指數：資料未更新')
        expect(out).not.toContain('5,432')
        warnSpy.mockRestore()
      })
    }
  })

  // 格式邊角：億元帶千分位 + 正號（買賣超有方向）、0 位小數
  it('formats 億元 with thousands separator and explicit sign', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-institutional-net'), points: [{ date: '2026-06-11', value: 505.698 }] },
    ], NOW, REPORT_DATE)
    expect(out).toContain('- 三大法人買賣超：+506 億元（2026-06-11）')
  })

  it('formats negative 億元 with minus sign', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-institutional-net'), points: [{ date: '2026-06-11', value: -125.4 }] },
    ], NOW, REPORT_DATE)
    expect(out).toContain('- 三大法人買賣超：-125 億元（2026-06-11）')
  })

  // 格式邊角：% 用 toFixed(2) 去尾零
  it('formats % via toFixed(2) trimming trailing zeros', () => {
    const out = buildSnapshotBlock([
      { spec: spec('us-fed-funds'), points: [{ date: '2026-05-01', value: 4.32 }] },
      { spec: spec('us-10y-yield'), points: [{ date: '2026-06-11', value: 3.10 }] },
    ], NOW, REPORT_DATE)
    expect(out).toContain('- 有效聯邦資金利率（月平均）：4.32%')
    expect(out).toContain('- 美債 10 年期殖利率：3.1%')
  })

  // 區內順序 = SERIES_SPECS 宣告順序（fed-funds 宣告在 10y 之前）
  it('orders rows within a section by SERIES_SPECS declaration order', () => {
    const out = buildSnapshotBlock([
      { spec: spec('us-10y-yield'), points: [{ date: '2026-06-11', value: 4.32 }] },
      { spec: spec('us-fed-funds'), points: [{ date: '2026-05-01', value: 4.5 }] },
    ], NOW, REPORT_DATE)
    expect(out).not.toBeNull()
    const text = out ?? ''
    expect(text.indexOf('有效聯邦資金利率（月平均）')).toBeLessThan(text.indexOf('美債 10 年期殖利率'))
  })

  // #174：目標區間上下限各一行，接在有效利率之後，利率判讀才有區間可比。
  it('renders the federal funds target range rows after the effective rate', () => {
    const text = buildSnapshotBlock([
      { spec: spec('us-fed-target-lower'), points: [{ date: '2026-06-11', value: 3.75 }] },
      { spec: spec('us-fed-target-upper'), points: [{ date: '2026-06-11', value: 4 }] },
      { spec: spec('us-fed-funds'), points: [{ date: '2026-05-01', value: 3.88 }] },
    ], NOW, REPORT_DATE) ?? ''
    expect(text).toContain('- 聯邦資金利率目標區間上限：4%')
    expect(text).toContain('- 聯邦資金利率目標區間下限：3.75%')
    expect(text.indexOf('有效聯邦資金利率（月平均）')).toBeLessThan(text.indexOf('聯邦資金利率目標區間上限'))
    expect(text.indexOf('聯邦資金利率目標區間上限')).toBeLessThan(text.indexOf('聯邦資金利率目標區間下限'))
  })

  // #209：目標區間每天都有值，前值取前一曆日幾乎永遠持平；改成和上次調整前的區間比。
  // #253：括號裡第一個日期是資料日，生效日另寫成「YYYY-MM-DD 起調升／調降」，與 RATE_PATH_SECTION 的說法一致。
  it('目標區間的前值是上次調整前的值，並標出調整方向、生效日與碼數', () => {
    const text = buildSnapshotBlock([
      { spec: spec('us-fed-target-upper'), points: [
        { date: '2026-06-11', value: 4 },
        { date: '2026-06-10', value: 4 },
        { date: '2026-03-19', value: 4 },
        { date: '2026-03-18', value: 4.25 },
      ] },
      { spec: spec('us-fed-target-lower'), points: [
        { date: '2026-06-11', value: 4 },
        { date: '2026-01-29', value: 4 },
        { date: '2026-01-28', value: 3.75 },
      ] },
    ], NOW, REPORT_DATE) ?? ''
    expect(text).toContain('- 聯邦資金利率目標區間上限：4%（2026-06-11、調整前 4.25%、2026-03-19 起調降 0.25 個百分點、即 1 碼）')
    expect(text).toContain('- 聯邦資金利率目標區間下限：4%（2026-06-11、調整前 3.75%、2026-01-29 起調升 0.25 個百分點、即 1 碼）')
  })

  // #253：12/14 報告把資料日 12/13 寫成生效日；FRED 的 DFEDTARU 從 12-10 起就是 4.25。
  it('2026-12-05 到 12-13 的目標區間序列：生效日是 12-10，12-13 只當資料日', () => {
    const points = (before: number, after: number) => Array.from({ length: 9 }, (_, i) => {
      const day = 13 - i
      return { date: `2026-12-${String(day).padStart(2, '0')}`, value: day >= 10 ? after : before }
    })
    const text = buildSnapshotBlock([
      { spec: spec('us-fed-target-upper'), points: points(4, 4.25) },
      { spec: spec('us-fed-target-lower'), points: points(3.75, 4) },
    ], new Date('2026-12-13T21:00:00Z'), '2026-12-14') ?? ''
    expect(text).toContain('- 聯邦資金利率目標區間上限：4.25%（2026-12-13、調整前 4%、2026-12-10 起調升 0.25 個百分點、即 1 碼）')
    expect(text).toContain('- 聯邦資金利率目標區間下限：4%（2026-12-13、調整前 3.75%、2026-12-10 起調升 0.25 個百分點、即 1 碼）')
    expect(text).not.toContain('2026-12-13 起')
  })

  it('調整前後的資料缺日時只寫幅度，不寫生效日', () => {
    const text = buildSnapshotBlock([
      { spec: spec('us-fed-target-upper'), points: [
        { date: '2026-06-11', value: 4.5 },
        { date: '2026-06-08', value: 4 },
      ] },
    ], NOW, REPORT_DATE) ?? ''
    expect(text).toContain('（2026-06-11、調整前 4%、調升 0.5 個百分點、即 2 碼）')
    expect(text).not.toContain(' 起調')
  })

  it('目標區間在資料範圍內沒有調整時寫明未調整，不寫持平', () => {
    const text = buildSnapshotBlock([
      { spec: spec('us-fed-target-upper'), points: [
        { date: '2026-06-11', value: 4 },
        { date: '2026-06-10', value: 4 },
        { date: '2026-05-20', value: 4 },
      ] },
    ], NOW, REPORT_DATE) ?? ''
    expect(text).toContain('- 聯邦資金利率目標區間上限：4%（2026-06-11、資料範圍內未調整）')
    expect(text).not.toContain(' 起')
    expect(text).not.toContain('持平')
    expect(text).not.toContain('前值')
  })

  // 4 條 CPI 成分序列在美國總經區 render 出 % 格式 + yoy 前月 delta
  it('renders CPI component series under 美國總經', () => {
    const out = buildSnapshotBlock([
      { spec: spec('us-cpi-energy-yoy'), points: [{ date: '2026-05-01', value: 2.4 }, { date: '2026-04-01', value: 3.0 }] },
      { spec: spec('us-cpi-food-yoy'), points: [{ date: '2026-05-01', value: 2.9 }, { date: '2026-04-01', value: 2.8 }] },
      { spec: spec('us-cpi-shelter-yoy'), points: [{ date: '2026-05-01', value: 4.1 }, { date: '2026-04-01', value: 4.3 }] },
      { spec: spec('us-cpi-supercore-yoy'), points: [{ date: '2026-05-01', value: 3.7 }, { date: '2026-04-01', value: 3.6 }] },
    ], NOW, REPORT_DATE)
    expect(out).toContain('### 美國總經')
    expect(out).toContain('- CPI 能源年增率：2.4%（2026-05、前月 3%、較前月 -0.6 個百分點）')
    expect(out).toContain('- CPI 食物年增率：2.9%（2026-05、前月 2.8%、較前月 +0.1 個百分點）')
    expect(out).toContain('- CPI 房租年增率：4.1%（2026-05、前月 4.3%、較前月 -0.2 個百分點）')
    expect(out).toContain('- CPI 核心服務年增率：3.7%（2026-05、前月 3.6%、較前月 +0.1 個百分點）')
  })

  // 美股指數獨立成「美股」區（as-of 是美國交易日、與台股/月頻語意不同）。
  // 數值取 2026-07-30 實測收盤，delta 即當初漏掉的那個 +8.19%。
  it('renders 美股 section with the two Nasdaq index series', () => {
    const out = buildSnapshotBlock([
      { spec: spec('us-sox'), points: [{ date: '2026-07-30', value: 11302.99 }, { date: '2026-07-29', value: 10447.49 }] },
      { spec: spec('us-nasdaq-comp'), points: [{ date: '2026-07-30', value: 25122.18 }, { date: '2026-07-29', value: 24500.05 }] },
    ], new Date('2026-07-31T00:00:00Z'), '2026-07-31')
    expect(out).toContain('### 美股')
    expect(out).toContain('- 費城半導體指數：11,303 點（2026-07-30、前值 10,447 點、+856 點 / +8.19%）')
    expect(out).toContain('- 納斯達克綜合指數：25,122 點（2026-07-30、前值 24,500 點、+622 點 / +2.54%）')
  })

  // 美股區排在利率與市場之後、台股之前（兩個股市相鄰、方便寫美台連動）。
  it('orders 美股 between 利率與市場 and 台股', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-close'), points: [{ date: '2026-07-30', value: 23150 }] },
      { spec: spec('us-sox'), points: [{ date: '2026-07-30', value: 11302.99 }] },
      { spec: spec('us-10y-yield'), points: [{ date: '2026-07-30', value: 4.32 }] },
    ], new Date('2026-07-31T00:00:00Z'), '2026-07-31')
    const order = ['### 利率與市場', '### 美股', '### 台股'].map(h => out?.indexOf(h) ?? -1)
    expect(order.every(i => i >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  // 外資台指期淨部位 口 單位(signed 千分位) + FLOW net-position 方向語
  it('renders 外資台指期淨部位 with 口 unit and 持續淨空 phrase', () => {
    const out = buildSnapshotBlock([
      { spec: spec('foreign-taifex-net'), points: [{ date: '2026-07-07', value: -80042 }, { date: '2026-07-06', value: -80087 }] },
    ], new Date('2026-07-08T08:00:00Z'), '2026-07-08')
    expect(out).toContain('### 台股')
    expect(out).toContain('- 外資台指期淨部位：-80,042 口（2026-07-07、前值 -80,087 口、持續淨空）')
  })

  it('renders 由淨空轉淨多 phrase when net position flips sign', () => {
    const out = buildSnapshotBlock([
      { spec: spec('foreign-taifex-net'), points: [{ date: '2026-07-07', value: 5000 }, { date: '2026-07-06', value: -3000 }] },
    ], new Date('2026-07-08T08:00:00Z'), '2026-07-08')
    expect(out).toContain('- 外資台指期淨部位：+5,000 口（2026-07-07、前值 -3,000 口、由淨空轉淨多）')
  })

  it('renders 持續淨多 phrase when both values positive', () => {
    const out = buildSnapshotBlock([
      { spec: spec('foreign-taifex-net'), points: [{ date: '2026-07-07', value: 50000 }, { date: '2026-07-06', value: 30000 }] },
    ], new Date('2026-07-08T08:00:00Z'), '2026-07-08')
    expect(out).toContain('- 外資台指期淨部位：+50,000 口（2026-07-07、前值 +30,000 口、持續淨多）')
  })

  it('renders 由淨多轉淨空 phrase when net position flips from positive to negative', () => {
    const out = buildSnapshotBlock([
      { spec: spec('foreign-taifex-net'), points: [{ date: '2026-07-07', value: -20000 }, { date: '2026-07-06', value: 10000 }] },
    ], new Date('2026-07-08T08:00:00Z'), '2026-07-08')
    expect(out).toContain('- 外資台指期淨部位：-20,000 口（2026-07-07、前值 +10,000 口、由淨多轉淨空）')
  })

  // 借券賣出餘額 億股 單位（2 位小數去尾零、無正負號、存量走水準值 delta）
  it('renders 借券賣出餘額 with 億股 unit and level delta', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-sbl-balance'), points: [{ date: '2026-07-09', value: 179.64 }, { date: '2026-07-08', value: 179.47 }] },
    ], new Date('2026-07-10T08:00:00Z'), '2026-07-10')
    expect(out).toContain('### 台股')
    expect(out).toContain('- 借券賣出餘額：179.64 億股（2026-07-09、前值 179.47 億股、+0.17 億股 / +0.09%）')
  })

  it('formats 億股 trailing zeros trimmed and unsigned', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-sbl-balance'), points: [{ date: '2026-07-09', value: 180 }] },
    ], new Date('2026-07-10T08:00:00Z'), '2026-07-10')
    expect(out).toContain('- 借券賣出餘額：180 億股（2026-07-09）')
    expect(out).not.toContain('+180')
  })

  // ≥1000 億股 需帶千分位（整數部分）、保留小數
  it('formats 億股 ≥1000 with thousands separator', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-sbl-balance'), points: [{ date: '2026-07-09', value: 1234.5 }] },
    ], new Date('2026-07-10T08:00:00Z'), '2026-07-10')
    expect(out).toContain('- 借券賣出餘額：1,234.5 億股（2026-07-09）')
  })

  // 融券餘額 張 單位（千分位、無正負號、存量走水準值 delta）
  it('renders 融券餘額 with 張 unit and level delta', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-margin-short-balance'), points: [{ date: '2026-07-09', value: 203714 }, { date: '2026-07-08', value: 200000 }] },
    ], new Date('2026-07-10T08:00:00Z'), '2026-07-10')
    expect(out).toContain('### 台股')
    expect(out).toContain('- 融券餘額：203,714 張（2026-07-09、前值 200,000 張、+3,714 張 / +1.86%）')
  })

  it('formats 張 unsigned (存量、無前導正負號)', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-margin-short-balance'), points: [{ date: '2026-07-09', value: 203714 }] },
    ], new Date('2026-07-10T08:00:00Z'), '2026-07-10')
    expect(out).toContain('- 融券餘額：203,714 張（2026-07-09）')
    expect(out).not.toContain('+203,714')
  })

  // 全文契約：三區各至少 1 條（含一條過舊、一條帶前期比較）、把 ## 標題 / ### 階層 /
  // 空行 / 行序整塊釘死。這串是給 LLM 的 prompt 契約、結構若被小改動悄悄破壞、此測試先紅。
  // 日期要落在假日表涵蓋窗內，交易日落後標注才算得出來；取 REPORT_DATE 往後 26 週的同一個週五。
  const CONTRACT_NOW = new Date('2026-12-11T08:00:00Z')
  const CONTRACT_REPORT_DATE = '2026-12-11'
  it('pins the full block structure (LLM prompt contract)', () => {
    const out = buildSnapshotBlock([
      // us-macro：帶前月比較 + 過舊（失業率 2026-08 落後期望 3 個月、達硬上限）
      { spec: spec('us-cpi-yoy'), points: [{ date: '2026-11-01', value: 3.1 }, { date: '2026-10-01', value: 3.3 }] },
      { spec: spec('us-unemployment'), points: [{ date: '2026-08-01', value: 4.0 }] },
      // rates-markets：daily 帶前值
      { spec: spec('us-10y-yield'), points: [{ date: '2026-12-10', value: 4.32 }, { date: '2026-12-09', value: 4.28 }] },
      // 落後 1 個交易日的標注格式（T-1 序列給到 T-2）
      { spec: spec('us-10y-breakeven'), points: [{ date: '2026-12-09', value: 2.31 }] },
      // taiwan：億元帶正號 + 加權指數
      { spec: spec('taiex-close'), points: [{ date: '2026-12-10', value: 23150 }] },
      { spec: spec('taiex-institutional-net'), points: [{ date: '2026-12-10', value: 505.698 }] },
    ], CONTRACT_NOW, CONTRACT_REPORT_DATE)
    expect(out).toMatchInlineSnapshot(`
      "## 市場數據（含與前期變化、各序列日期見各行、非報告當日）

      ### 美國總經
      - CPI 年增率：3.1%（2026-11、前月 3.3%、較前月 -0.2 個百分點）
      - 失業率：資料未更新（最新僅到 2026-08）

      ### 利率與市場
      - 美債 10 年期殖利率：4.32%（2026-12-10、前值 4.28%、較前值 +0.04 個百分點）
      - 10 年期通膨預期：2.31%（2026-12-09、落後 1 個交易日）

      ### 台股
      - 加權指數：23,150 點（2026-12-10）
      - 三大法人買賣超：+506 億元（2026-12-10）"
    `)
  })
})

describe('#123 新序列進快照並帶資料日', () => {
  // 2026-11-26 報告的真實輸入：BFI82U 11/25、PCE 10 月（11/25 發布）。
  const REPORT = '2026-11-26'
  const RUN_AT = new Date('2026-11-26T05:00:00+08:00')

  it('三大法人分項各自一行、帶正負號與資料日', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-foreign-net'), points: [{ date: '2026-11-25', value: -1236.55 }] },
      { spec: spec('taiex-trust-net'), points: [{ date: '2026-11-25', value: 550.35 }] },
      { spec: spec('taiex-dealer-net'), points: [{ date: '2026-11-25', value: -128.33 }] },
    ], RUN_AT, REPORT)
    expect(out).toContain('- 外資買賣超：-1,237 億元（2026-11-25）')
    expect(out).toContain('- 投信買賣超：+550 億元（2026-11-25）')
    expect(out).toContain('- 自營商買賣超：-128 億元（2026-11-25）')
  })

  it('櫃買指數帶資料日與前值變化', () => {
    const out = buildSnapshotBlock([
      { spec: spec('tpex-close'), points: [{ date: '2026-11-25', value: 275.97 }, { date: '2026-11-24', value: 293.23 }] },
    ], RUN_AT, REPORT)
    expect(out).toContain('- 櫃買指數：276 點（2026-11-25、前值 293 點、-17 點 / -5.89%）')
  })

  it('pce 年增率以參考月標日期', () => {
    const out = buildSnapshotBlock([
      { spec: spec('us-pce-yoy'), points: [{ date: '2026-10-01', value: 2.84 }, { date: '2026-09-01', value: 2.79 }] },
      { spec: spec('us-core-pce-yoy'), points: [{ date: '2026-10-01', value: 2.91 }] },
    ], RUN_AT, REPORT)
    expect(out).toContain('- PCE 年增率：2.84%（2026-10、前月 2.79%、較前月 +0.05 個百分點）')
    expect(out).toContain('- 核心 PCE 年增率：2.91%（2026-10）')
  })
})

describe('變化描述（delta）', () => {
  const now = new Date('2026-06-12T00:00:00Z')

  function latestOf(seriesId: string, points: { date: string, value: number }[]): SeriesLatest {
    const spec = SERIES_SPECS.find(s => s.seriesId === seriesId)
    if (!spec)
      throw new Error(`unknown series ${seriesId}`)
    return { spec, points }
  }

  it('% 序列附百分點差（monthly 用「較前月」）', () => {
    const block = buildSnapshotBlock([latestOf('us-cpi-yoy', [
      { date: '2026-05-01', value: 4.2 },
      { date: '2026-04-01', value: 3.9 },
    ])], now, '2026-06-12')
    expect(block).toContain('- CPI 年增率：4.2%（2026-05、前月 3.9%、較前月 +0.3 個百分點）')
  })

  it('% 序列 daily 用「較前值」、變化為負', () => {
    const block = buildSnapshotBlock([latestOf('us-10y-yield', [
      { date: '2026-06-11', value: 4.4 },
      { date: '2026-06-10', value: 4.45 },
    ])], now, '2026-06-12')
    expect(block).toContain('較前值 -0.05 個百分點')
  })

  it('% 序列無變化 → 持平', () => {
    const block = buildSnapshotBlock([latestOf('us-unemployment', [
      { date: '2026-05-01', value: 4.1 },
      { date: '2026-04-01', value: 4.1 },
    ])], now, '2026-06-12')
    expect(block).toContain('與前月持平')
  })

  it('點 序列附差值與變動%', () => {
    const block = buildSnapshotBlock([latestOf('taiex-close', [
      { date: '2026-06-11', value: 23150 },
      { date: '2026-06-10', value: 22890 },
    ])], now, '2026-06-12')
    expect(block).toContain('- 加權指數：23,150 點（2026-06-11、前值 22,890 點、+260 點 / +1.14%）')
  })

  it('美元 序列差值為負、兩位小數', () => {
    const block = buildSnapshotBlock([latestOf('wti-oil', [
      { date: '2026-06-11', value: 79.48 },
      { date: '2026-06-10', value: 80 },
    ])], now, '2026-06-12')
    expect(block).toContain('-0.52美元 / -0.65%')
  })

  it('三大法人買賣超：轉向語意（由賣轉買）', () => {
    const block = buildSnapshotBlock([latestOf('taiex-institutional-net', [
      { date: '2026-06-11', value: 120 },
      { date: '2026-06-10', value: -85 },
    ])], now, '2026-06-12')
    expect(block).toContain('- 三大法人買賣超：+120 億元（2026-06-11、前值 -85 億元、由賣轉買）')
  })

  it('三大法人買賣超：連續同向（連續買超）', () => {
    const block = buildSnapshotBlock([latestOf('taiex-institutional-net', [
      { date: '2026-06-11', value: 120 },
      { date: '2026-06-10', value: 80 },
    ])], now, '2026-06-12')
    expect(block).toContain('連續買超')
  })

  it('非農就業：由增轉減', () => {
    const block = buildSnapshotBlock([latestOf('us-nonfarm-payrolls', [
      { date: '2026-05-01', value: -20 },
      { date: '2026-04-01', value: 30 },
    ])], now, '2026-06-12')
    expect(block).toContain('由增轉減')
  })

  it('流量序列任一值為 0 → 省略 delta 語意', () => {
    const block = buildSnapshotBlock([latestOf('taiex-institutional-net', [
      { date: '2026-06-11', value: 0 },
      { date: '2026-06-10', value: 80 },
    ])], now, '2026-06-12')
    expect(block).toContain('- 三大法人買賣超：+0 億元（2026-06-11、前值 +80 億元）')
  })

  it('flow 序列 id 必須存在於 SERIES_SPECS（FLOW_PHRASES 防 rename 失聯）', () => {
    for (const id of ['taiex-institutional-net', 'us-nonfarm-payrolls'])
      expect(SERIES_SPECS.some(s => s.seriesId === id)).toBe(true)
  })

  it('融資餘額（存量）走差值規則、不用轉向語意', () => {
    const block = buildSnapshotBlock([latestOf('taiex-margin-balance', [
      { date: '2026-06-11', value: 2825 },
      { date: '2026-06-10', value: 2800 },
    ])], now, '2026-06-12')
    expect(block).toContain('+25 億元 / +0.89%')
    expect(block).not.toContain('連續')
  })

  // 正負號應由序列的 flow/level 語意決定、不是由 unit 推。「億元」同時被
  // 三大法人買賣超（flow、值本身帶方向）與融資餘額（level、存量）使用，用 unit 判必然錯一邊。
  it('融資餘額（level）的當期值不得帶前導正號', () => {
    const block = buildSnapshotBlock([latestOf('taiex-margin-balance', [
      { date: '2026-06-11', value: 2825 },
      { date: '2026-06-10', value: 2800 },
    ])], now, '2026-06-12')
    expect(block).toContain('融資餘額：2,825 億元')
    expect(block).not.toContain('+2,825 億元')
    // 前值也是存量、同樣不帶正號；只有 delta（+25 億元 / +0.89%）才是帶方向的量。
    expect(block).toContain('- 融資餘額：2,825 億元（2026-06-11、前值 2,800 億元、+25 億元 / +0.89%）')
  })

  // review 揭露的既有缺陷（非這次改動造成、但被順手修掉）：level 走 sign='' + Math.abs()
  // 會把負值靜默寫成正的。今日的 level 序列都不會為負，所以沒出事——那是資料湊巧、
  // 不是設計。融券餘額拿來當代表：它是 level，但格式化不該吃掉負號。
  it('level 序列為負值時仍保留負號（不因 kind=level 就吃掉符號）', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-margin-short-balance'), points: [{ date: '2026-07-09', value: -1234 }] },
    ], new Date('2026-07-10T08:00:00Z'), '2026-07-10')
    expect(out).toContain('- 融券餘額：-1,234 張')
  })

  it('三大法人買賣超（flow）的當期值仍要帶正負號', () => {
    const block = buildSnapshotBlock([latestOf('taiex-institutional-net', [
      { date: '2026-06-11', value: 185 },
      { date: '2026-06-10', value: 120 },
    ])], now, '2026-06-12')
    expect(block).toContain('三大法人買賣超：+185 億元')
  })

  it('無前值 → 維持原格式、無 delta', () => {
    const block = buildSnapshotBlock([latestOf('us-cpi-yoy', [
      { date: '2026-05-01', value: 4.2 },
    ])], now, '2026-06-12')
    expect(block).toContain('- CPI 年增率：4.2%（2026-05）')
  })

  it('區塊標題含「含與前期變化」', () => {
    const block = buildSnapshotBlock([latestOf('us-cpi-yoy', [
      { date: '2026-05-01', value: 4.2 },
    ])], now, '2026-06-12')
    expect(block).toContain('## 市場數據（含與前期變化、各序列日期見各行、非報告當日）')
  })
})

describe('snapshot 表頭日期中性', () => {
  it('表頭日期中性、不含「今日市場數據」字樣', () => {
    const block = buildSnapshotBlock(
      [{ spec: spec('taiex-close'), points: [{ date: '2026-06-26', value: 23150 }] }],
      new Date('2026-06-27T00:00:00Z'),
      '2026-06-27',
    )
    expect(block).not.toContain('今日市場數據')
    expect(block).toContain('市場數據')
  })
})

// 回歸：舊的絕對曆日門檻（monthly 45／daily 5）在 2026-07-31 把 26 行裡的 12 行
// 判成「資料未更新」——整個美國總經區塊都空掉、M2 因 57 天發布落差結構上永遠不可見。
// 下面這組日期是當天對 prod /api/market/snapshot 與 FRED API 的實測值。
// 它們全都是「準時發布」的狀態，改判後一行都不該消失。
describe('q3b 回歸：準時發布的序列不再被誤判為過舊', () => {
  const REAL_LATEST: Record<string, string> = {
    'us-cpi-yoy': '2026-06-01',
    'us-core-cpi-yoy': '2026-06-01',
    'us-cpi-energy-yoy': '2026-06-01',
    'us-cpi-food-yoy': '2026-06-01',
    'us-cpi-shelter-yoy': '2026-06-01',
    'us-cpi-supercore-yoy': '2026-06-01',
    'us-nonfarm-payrolls': '2026-06-01',
    'us-unemployment': '2026-06-01',
    'us-m2-yoy': '2026-06-01',
    'us-fed-funds': '2026-06-01',
    'us-pce-yoy': '2026-06-01',
    'us-core-pce-yoy': '2026-06-01',
    'us-10y-yield': '2026-07-29',
    'us-2y-yield': '2026-07-29',
    'us-10y-real-rate': '2026-07-29',
    'us-10y-breakeven': '2026-07-30',
    'us-yield-spread-10y2y': '2026-07-29',
    'usd-index': '2026-07-24',
    'wti-oil': '2026-07-27',
    'usd-twd': '2026-07-24',
    'taiex-close': '2026-07-30',
    'taiex-institutional-net': '2026-07-30',
    'taiex-margin-balance': '2026-07-30',
    'foreign-taifex-net': '2026-07-30',
    'taiex-sbl-balance': '2026-07-30',
    'taiex-margin-short-balance': '2026-07-30',
  }

  function realWorldBlock(reportDate: string): string {
    const latest: SeriesLatest[] = SERIES_SPECS.map(s => ({
      spec: s,
      points: [{ date: REAL_LATEST[s.seriesId] ?? '2026-07-30', value: 100 }],
    }))
    return buildSnapshotBlock(latest, new Date(`${reportDate}T05:10:00+08:00`), reportDate) ?? ''
  }

  it('2026-07-31（週五）：零行「資料未更新」、零行帶落後標注', () => {
    const block = realWorldBlock('2026-07-31')
    expect(block.split('\n').filter(l => l.includes('資料未更新'))).toEqual([])
    expect(block.split('\n').filter(l => l.includes('落後'))).toEqual([])
  })

  it('2026-08-03（週一）：WTI 與外匯照樣在（舊門檻在這天會多殺一行）', () => {
    const block = realWorldBlock('2026-08-03')
    expect(block).toContain('WTI 原油：')
    expect(block).toContain('美元兌台幣：')
    expect(block.split('\n').filter(l => l.includes('資料未更新'))).toEqual([])
  })

  it('每條序列都在區塊裡出現（SERIES_SPECS 全部、無漏排）', () => {
    const block = realWorldBlock('2026-07-31')
    for (const s of SERIES_SPECS)
      expect(block).toContain(`- ${s.displayName}：`)
  })
})

describe('q3b 守衛：freshness 設定的完整性', () => {
  it('每條序列都有 freshness（型別已擋、此處防 as 繞過）', () => {
    for (const s of SERIES_SPECS) {
      expect(s.freshness, s.seriesId).toBeDefined()
      expect(['trading-daily', 'weekly', 'monthly']).toContain(s.freshness.cadence)
    }
  })

  it('weekly 的覆蓋終點必為工作日（週一發蓋到週五、週三發蓋到週一）', () => {
    for (const s of SERIES_SPECS) {
      if (s.freshness.cadence !== 'weekly')
        continue
      const dow = ((s.freshness.releaseDow - s.freshness.coverageLagDays) % 7 + 7) % 7
      expect(dow, `${s.seriesId} 的覆蓋終點落在週末`).toBeGreaterThanOrEqual(1)
      expect(dow, `${s.seriesId} 的覆蓋終點落在週末`).toBeLessThanOrEqual(5)
    }
  })
})

describe('q3b 降級：假日表涵蓋窗外', () => {
  it('warn 出聲並退回舊的絕對曆日粗判（症狀與要修的 bug 同形、不能無聲）', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = buildSnapshotBlock(
      [{ spec: spec('us-sox'), points: [{ date: '2028-01-04', value: 5432 }] }],
      new Date('2028-01-05T05:10:00+08:00'),
      '2028-01-05',
    )
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('超出假日表涵蓋窗'))
    // 涵蓋窗外仍在曆日門檻內 → 數字照給、但不帶落後標注（期望值算不出來）
    expect(out).toContain('- 費城半導體指數：5,432 點（2028-01-04）')
    expect(out).not.toContain('落後')
    warnSpy.mockRestore()
  })
  it('最新資料日早於涵蓋起點：警告講明原因，不叫人更新假日表，仍走曆日粗判抑制', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = buildSnapshotBlock(
      [{ spec: spec('us-sox'), points: [{ date: '2026-07-02', value: 5432 }] }],
      new Date('2026-07-31T05:10:00+08:00'),
      '2026-07-31',
    )
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(`早於假日表涵蓋起點 ${HOLIDAY_COVERAGE_START}`))
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('請更新 market-holidays.ts'))
    expect(out).toContain('- 費城半導體指數：資料未更新')
    warnSpy.mockRestore()
  })
})

// 把已經算好的跨市場訊號一致性事實接進快照。
// 缺口是「算得出來但沒有任何地方呼叫它」——現況仍是 prompt 叫 LLM 自己挑序列、自己判方向。
describe('跨市場訊號一致性小節', () => {
  // foreign-flow 組：外資賣超與外資期貨淨空增加落在同一極 → 兩項全數同向。
  // usd-twd 只當背景（#256），就算資料日夠近也不算進訊號。
  const FOREIGN_FLOW_ALIGNED: SeriesLatest[] = [
    { spec: spec('usd-twd'), points: [{ date: '2026-06-11', value: 32.5 }, { date: '2026-06-10', value: 32.1 }] },
    { spec: spec('taiex-foreign-net'), points: [{ date: '2026-06-11', value: -120 }, { date: '2026-06-10', value: -80 }] },
    { spec: spec('foreign-taifex-net'), points: [{ date: '2026-06-11', value: -15000 }, { date: '2026-06-10', value: -12000 }] },
  ]

  it('有訊號時輸出小節與事實句', () => {
    const out = buildSnapshotBlock(FOREIGN_FLOW_ALIGNED, NOW, REPORT_DATE)
    expect(out).toContain('### 跨市場訊號一致性')
    expect(out).toContain('- 外資動向：外資買賣超為賣超。外資台指期淨部位較前一筆淨空增加。2 項訊號全數指向賣方或避險力道')
    expect(out).not.toContain('美元兌台幣較前一筆')
  })

  // #172：上表期貨列以正負描述（持續淨空），訊號句看與前一筆的增減，引導句不能宣稱兩者同一套。
  it('引導句說明外資台指期淨部位比較的是與前一筆的增減', () => {
    const out = buildSnapshotBlock(FOREIGN_FLOW_ALIGNED, NOW, REPORT_DATE) ?? ''
    expect(out).toContain('外資台指期淨部位比較的是與前一筆的增減')
  })

  it('沒有訊號時整個小節不出現（不留空標題）', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-close'), points: [{ date: '2026-06-11', value: 23150 }] },
    ], NOW, REPORT_DATE)
    expect(out).not.toContain('### 跨市場訊號一致性')
  })

  // 引導句只描述「這是算好的事實」，不得暗示方向結論——本 issue 的 compliance 邊界。
  it('小節文字不含方向結論措辭', () => {
    const out = buildSnapshotBlock(FOREIGN_FLOW_ALIGNED, NOW, REPORT_DATE) ?? ''
    for (const banned of ['偏多', '偏空', '可信度', '開高走低', '布局', '看好', '看壞'])
      expect(out, `不該出現「${banned}」`).not.toContain(banned)
  })

  // 訊號是快照的加值資料，算爆了不該把整份市場數據一起帶走。
  it('訊號計算丟例外時，既有快照照常產出', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = buildSnapshotBlock(FOREIGN_FLOW_ALIGNED, NOW, REPORT_DATE, {
      computeSignals: () => {
        throw new Error('boom')
      },
    })
    expect(out).toContain('### 台股')
    expect(out).not.toContain('### 跨市場訊號一致性')
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})

// series evidenceRef 需要 seriesId + asOf，而共用的快照 block 只印 displayName。
// 這組測試釘住的是**清單與 block 的一致性**——清單列了 block 沒印的序列，模型就會引用一個
// 快照裡不存在的數字，D3 會把那個合法意圖判成幻覺。
describe('selectCitableSeries', () => {
  const MIXED: SeriesLatest[] = [
    { spec: spec('taiex-close'), points: [{ date: '2026-06-11', value: 23150 }] },
    { spec: spec('us-10y-yield'), points: [] },
    { spec: spec('us-cpi-yoy'), points: [{ date: '2026-01-01', value: 3.1 }] },
  ]

  it('列出的集合與 block 印出數字的集合完全相等（雙向）', () => {
    const block = buildSnapshotBlock(MIXED, NOW, REPORT_DATE) ?? ''
    const shown = MIXED
      .filter(i => !block.includes(`- ${i.spec.displayName}：資料未更新`))
      .map(i => i.spec.seriesId)
    const citable = selectCitableSeries(MIXED, NOW, REPORT_DATE).map(c => c.seriesId)
    expect(citable.slice().sort()).toEqual(shown.slice().sort())
    expect(citable).toEqual(['taiex-close'])
  })

  it('asOf 取該序列實際的最新日期、不是報告日', () => {
    const out = selectCitableSeries(MIXED, NOW, REPORT_DATE)
    expect(out[0]).toEqual({ seriesId: 'taiex-close', displayName: '加權指數', asOf: '2026-06-11' })
  })

  it('假日表窗外且超過曆日門檻的序列不列入，且不重複發出降級 warn', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = selectCitableSeries(
      [{ spec: spec('us-sox'), points: [{ date: '2027-12-20', value: 5432 }] }],
      new Date('2028-01-05T05:10:00+08:00'),
      '2028-01-05',
    )
    expect(out).toEqual([])
    // warn 屬渲染路徑（buildSnapshotBlock）的職責；清單路徑再叫一次等於同一次載入警告兩次
    expect(warnSpy).not.toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('輸出順序為 SERIES_SPECS 宣告序（與 block 區內順序同一套、不受傳入順序影響）', () => {
    const reversed: SeriesLatest[] = [
      { spec: spec('taiex-close'), points: [{ date: '2026-06-11', value: 23150 }] },
      { spec: spec('us-10y-yield'), points: [{ date: '2026-06-11', value: 4.32 }] },
    ]
    const ids = selectCitableSeries(reversed, NOW, REPORT_DATE).map(c => c.seriesId)
    const byDeclaration = [...ids].sort(
      (a, b) => SERIES_SPECS.findIndex(s => s.seriesId === a) - SERIES_SPECS.findIndex(s => s.seriesId === b),
    )
    expect(ids).toEqual(byDeclaration)
  })
})

describe('displayValueOf 與 formatSeriesValue 的單一真相', () => {
  // 從 formatter 的輸出把數字解析回來：去千分位、去單位詞、保留正負號。
  function parseRendered(s: string): number {
    const m = /-?\d+(?:\.\d+)?/.exec(s.replace(/,/g, ''))
    if (!m)
      throw new Error(`解析不出數字：${s}`)
    return Number(m[0]) + 0 // +0 把 -0 正規化成 0，否則 toBe 的 Object.is 語意會誤紅
  }

  // 刻意含會觸發四捨五入的值（10447.49 就是費半那個真實案例）。
  const VALUES = [10447.49, 24500.05, 4.325, 1234.567, 0, -120.6, -15000]

  it('every series spec: 解析 formatSeriesValue 的輸出 === displayValueOf', () => {
    for (const s of SERIES_SPECS) {
      for (const v of VALUES) {
        expect(
          parseRendered(formatSeriesValue(v, s)),
          `${s.seriesId}（${s.unit}）value=${v} → "${formatSeriesValue(v, s)}"`,
        ).toBe(displayValueOf(v, s) + 0)
      }
    }
  })

  it('covers every unit in SERIES_SPECS（新增 unit 沒被涵蓋就紅）', () => {
    const units = new Set(SERIES_SPECS.map(s => s.unit))
    expect(units.size).toBeGreaterThanOrEqual(7)
    for (const u of units)
      expect(SERIES_SPECS.some(s => s.unit === u)).toBe(true)
  })

  it('費半那個真實案例：原值 10447.49 顯示成 10,447 點', () => {
    const sox = spec('us-sox')
    expect(formatSeriesValue(10447.49, sox)).toBe('10,447 點')
    expect(displayValueOf(10447.49, sox)).toBe(10447)
  })
})

describe('selectSeriesAnchors', () => {
  const LATEST: SeriesLatest[] = [
    { spec: spec('us-sox'), points: [{ date: '2026-06-11', value: 10447.49 }, { date: '2026-06-10', value: 10910.2 }] },
    { spec: spec('taiex-close'), points: [{ date: '2026-06-11', value: 23150 }] },
  ]

  it('emits the latest and the previous point, each with its own as-of', () => {
    expect(selectSeriesAnchors(LATEST, NOW, '2026-06-12')).toEqual([
      { seriesId: 'us-sox', displayName: '費城半導體指數', asOf: '2026-06-11', value: 10447.49, displayValue: 10447 },
      { seriesId: 'us-sox', displayName: '費城半導體指數', asOf: '2026-06-10', value: 10910.2, displayValue: 10910 },
      { seriesId: 'taiex-close', displayName: '加權指數', asOf: '2026-06-11', value: 23150, displayValue: 23150 },
    ])
  })

  it('omits series the block suppresses（與 citable 清單同一套判斷）', () => {
    const stale: SeriesLatest[] = [{ spec: spec('us-10y-yield'), points: [{ date: '2026-05-01', value: 4.1 }] }]
    expect(selectSeriesAnchors(stale, NOW, '2026-06-12')).toEqual([])
    expect(selectCitableSeries(stale, NOW, '2026-06-12')).toEqual([])
  })

  // #209：目標區間印的是調整前的點，不是前一曆日；anchor 要跟 block 印的一致。
  it('目標區間的前值 anchor 是調整前的點，沒有調整就只有最新點', () => {
    const changed: SeriesLatest[] = [{ spec: spec('us-fed-target-upper'), points: [
      { date: '2026-06-11', value: 4 },
      { date: '2026-06-10', value: 4 },
      { date: '2026-03-19', value: 4 },
      { date: '2026-03-18', value: 4.25 },
    ] }]
    expect(selectSeriesAnchors(changed, NOW, '2026-06-12').map(a => [a.asOf, a.value])).toEqual([
      ['2026-06-11', 4],
      ['2026-03-18', 4.25],
    ])
    const unchanged: SeriesLatest[] = [{ spec: spec('us-fed-target-upper'), points: [
      { date: '2026-06-11', value: 4 },
      { date: '2026-06-10', value: 4 },
    ] }]
    expect(selectSeriesAnchors(unchanged, NOW, '2026-06-12').map(a => a.asOf)).toEqual(['2026-06-11'])
  })

  it('never leaks the previous point into the prompt list', () => {
    expect(selectCitableSeries(LATEST, NOW, '2026-06-12').map(c => c.asOf)).toEqual(['2026-06-11', '2026-06-11'])
  })
})

describe('年增率缺基期註記', () => {
  const reportDate = '2026-12-01'
  const now = new Date('2026-11-30T22:00:00Z')
  const cpiPoints = [{ date: '2026-09-01', value: 3.72 }, { date: '2026-08-01', value: 3.5 }]
  const gap = { date: '2026-10-01', baseMonth: '2025-10', reason: 'missing-base' as const }

  it('年增率行註明被略過的月份與原因（CPI）', () => {
    const block = buildSnapshotBlock([{ spec: spec('us-cpi-yoy'), points: cpiPoints, gaps: [gap] }], now, reportDate)
    expect(block).toContain('- CPI 年增率：3.72%（2026-09、落後 1 個月、前月 3.5%、較前月 +0.22 個百分點）；2026-10 因 2025-10 無資料、無法計算年增率')
  })

  it('最新點已涵蓋該月時不註記', () => {
    const block = buildSnapshotBlock([{
      spec: spec('us-cpi-yoy'),
      points: [{ date: '2026-10-01', value: 3.8 }, ...cpiPoints],
      gaps: [gap],
    }], now, reportDate)
    expect(block).not.toContain('無法計算年增率')
  })

  it('該月在報告日還不該有資料時不註記', () => {
    const block = buildSnapshotBlock([{ spec: spec('us-cpi-yoy'), points: cpiPoints, gaps: [gap] }], new Date('2026-11-10T00:00:00Z'), '2026-11-10')
    expect(block).not.toContain('無法計算年增率')
  })
})

// #256：每週才發布的序列早報時通常已落後數天，12/14 報告拿 12/8 油價推論現況。
describe('只當背景的序列附近兩週走勢（#256）', () => {
  const reportDate = '2026-12-14'
  const now = new Date('2026-12-13T21:00:00Z')
  const wti = (points: { date: string, value: number }[]): SeriesLatest[] => [{ spec: spec('wti-oil'), points }]
  const rowOf = (latest: SeriesLatest[]): string =>
    (buildSnapshotBlock(latest, now, reportDate) ?? '').split('\n').find(l => l.startsWith('- ')) ?? ''

  it('列出最新資料日往前 14 天內的點（含第 14 天、不含第 15 天），由舊到新', () => {
    expect(rowOf(wti([
      { date: '2026-12-08', value: 84.21 },
      { date: '2026-12-07', value: 83.58 },
      { date: '2026-11-24', value: 80 },
      { date: '2026-11-23', value: 79 },
    ]))).toBe('- WTI 原油：84.21美元（2026-12-08、前值 83.58美元、+0.63美元 / +0.75%）；只當背景，截至 2026-12-08 的近兩週走勢（由舊到新）：2026-11-24 80美元、2026-12-07 83.58美元、2026-12-08 84.21美元，期間 +4.21美元 / +5.26%')
  })

  it('期初與期末相同時寫持平', () => {
    expect(rowOf(wti([
      { date: '2026-12-08', value: 80 },
      { date: '2026-12-07', value: 83 },
      { date: '2026-12-04', value: 80 },
    ]))).toContain('2026-12-08 80美元，與期初持平')
  })

  it('不足兩週時只列現有的點，不補值', () => {
    expect(rowOf(wti([{ date: '2026-12-08', value: 84.21 }, { date: '2026-12-04', value: 83 }])))
      .toContain('近兩週走勢（由舊到新）：2026-12-04 83美元、2026-12-08 84.21美元，期間')
    expect(rowOf(wti([{ date: '2026-12-08', value: 84.21 }])))
      .toBe('- WTI 原油：84.21美元（2026-12-08）；只當背景，截至 2026-12-08 的近兩週走勢（由舊到新）：2026-12-08 84.21美元')
    expect(rowOf(wti([]))).toBe('- WTI 原油：資料未更新')
  })

  it('三個序列都帶走勢；其他序列給再多點也與只給兩點時相同', () => {
    const points = [
      { date: '2026-12-08', value: 103 },
      { date: '2026-12-07', value: 102 },
      { date: '2026-12-04', value: 101 },
    ]
    for (const s of SERIES_SPECS) {
      const full = rowOf([{ spec: s, points }])
      const two = rowOf([{ spec: s, points: points.slice(0, 2) }])
      if (['wti-oil', 'usd-index', 'usd-twd'].includes(s.seriesId))
        expect(full, s.seriesId).toMatch(/只當背景，截至 2026-12-08 的近兩週走勢（由舊到新）：2026-12-04 .*、2026-12-07 .*、2026-12-08 /)
      else if (s.prevBasis === undefined && s.seriesId !== 'taiex-close')
        expect(full, s.seriesId).toBe(two)
      if (!['wti-oil', 'usd-index', 'usd-twd'].includes(s.seriesId))
        expect(full, s.seriesId).not.toContain('只當背景')
    }
  })

  // block 印出來的點都要能對回來源；模型引用走勢裡較早的數字時才掛得上序列出處。
  it('走勢印出的點都進 anchors，兩週外的前值仍在、不重複', () => {
    const inWindow = wti([{ date: '2026-12-08', value: 84 }, { date: '2026-12-07', value: 83 }, { date: '2026-12-04', value: 82 }])
    expect(selectSeriesAnchors(inWindow, now, reportDate).map(a => a.asOf)).toEqual(['2026-12-08', '2026-12-07', '2026-12-04'])
    const gap = wti([{ date: '2026-12-08', value: 84 }, { date: '2026-11-20', value: 80 }])
    expect(selectSeriesAnchors(gap, now, reportDate).map(a => a.asOf)).toEqual(['2026-12-08', '2026-11-20'])
  })

  // 同一序列有兩個日期對得上同一個數字時 auto-attach 會兩個都不掛，引用最新值反而沒有出處。
  it('走勢裡有跟最新值相同或只差 0.01 的點時，引用最新值仍掛得上最新資料日', () => {
    for (const repeated of [32.15, 32.16]) {
      const anchors = selectSeriesAnchors([{ spec: spec('usd-twd'), points: [
        { date: '2026-12-04', value: 32.15 },
        { date: '2026-12-03', value: 32.4 },
        { date: '2026-11-25', value: repeated },
      ] }], now, reportDate)
      const claim = { id: 'c1', claim: '美元兌台幣 32.15 元', kind: 'fact', evidenceRefs: [] } as never
      expect(autoAttachSeriesRefs([claim], anchors).claims[0]?.evidenceRefs, String(repeated)).toEqual([{ kind: 'series', seriesId: 'usd-twd', asOf: '2026-12-04' }])
    }
  })
})

// #264：報告引用前幾天的台股行情時，快照要有來源可以對。
describe('加權指數近兩週每日收盤與漲跌幅（#264）', () => {
  const reportDate = '2026-12-15'
  const now = new Date('2026-12-14T21:00:00Z')
  const taiex = (points: { date: string, value: number }[]): SeriesLatest[] => [{ spec: spec('taiex-close'), points }]
  const rowOf = (latest: SeriesLatest[]): string =>
    (buildSnapshotBlock(latest, now, reportDate) ?? '').split('\n').find(l => l.startsWith('- ')) ?? ''
  const points = [
    { date: '2026-12-14', value: 37028.31 },
    { date: '2026-12-11', value: 36814.02 },
    { date: '2026-12-10', value: 38880.11 },
    { date: '2026-11-30', value: 40000 },
    { date: '2026-11-27', value: 41000 },
  ]

  it('窗內每個交易日印收盤與漲跌幅，第一天的漲跌幅用窗外前一日算；不標只當背景', () => {
    expect(rowOf(taiex(points))).toBe('- 加權指數：37,028 點（2026-12-14、前值 36,814 點、+214 點 / +0.58%）；截至 2026-12-14 的近兩週收盤與漲跌幅（由舊到新）：2026-11-30 40,000 點（-2.44%）、2026-12-10 38,880 點、2026-12-11 36,814 點（-5.31%）、2026-12-14 37,028 點（+0.58%）')
  })

  it('沒有窗外前一日時，第一天不印漲跌幅', () => {
    expect(rowOf(taiex(points.slice(0, 3)))).toContain('：2026-12-10 38,880 點、2026-12-11 36,814 點（-5.31%）')
  })

  it('前一筆不是前一個交易日（資料缺一天）時不印那天的漲跌幅', () => {
    const missing = [points[0], points[1], { date: '2026-12-08', value: 38000 }] as { date: string, value: number }[]
    expect(rowOf(taiex(missing))).toContain('：2026-12-08 38,000 點、2026-12-11 36,814 點、2026-12-14 37,028 點（+0.58%）')
  })

  it('印出的每日收盤都進 anchors，加權指數仍算跨市場訊號、不被當背景', () => {
    expect(selectSeriesAnchors(taiex(points), now, reportDate).map(a => a.asOf)).toEqual(['2026-12-14', '2026-12-11', '2026-12-10', '2026-11-30'])
    expect(isBackgroundOnly(spec('taiex-close'))).toBe(false)
  })
})

// #270：黃金現貨只涵蓋台灣時段，比照週更油價只當背景，行上附來源網址。
describe('黃金現貨（#270）', () => {
  const reportDate = '2026-12-21'
  const now = new Date('2026-12-20T21:00:00Z')
  const gold = (points: { date: string, value: number }[]): SeriesLatest[] => [{ spec: spec('tw-gold-spot'), points }]
  const rowOf = (latest: SeriesLatest[]): string =>
    (buildSnapshotBlock(latest, now, reportDate) ?? '').split('\n').find(l => l.startsWith('- ')) ?? ''

  it('標只當背景、附近兩週走勢，不附來源網址', () => {
    expect(rowOf(gold([
      { date: '2026-12-18', value: 14734 },
      { date: '2026-12-17', value: 14669.7 },
    ]))).toBe('- 黃金現貨臺銀金（每台錢）：14734元（2026-12-18、前值 14669.7元、+64.3元 / +0.44%）；只當背景，截至 2026-12-18 的近兩週走勢（由舊到新）：2026-12-17 14669.7元、2026-12-18 14734元，期間 +64.3元 / +0.44%')
  })

  it('只有一天時只列那一天，不湊走勢', () => {
    expect(rowOf(gold([{ date: '2026-12-18', value: 14734 }])))
      .toBe('- 黃金現貨臺銀金（每台錢）：14734元（2026-12-18）；只當背景，截至 2026-12-18 的近兩週走勢（由舊到新）：2026-12-18 14734元')
  })

  it('不算進跨市場訊號', () => {
    expect(isBackgroundOnly(spec('tw-gold-spot'))).toBe(true)
  })
})

describe('台股類股單日漲跌幅（#287）', () => {
  const semi = 'twse-sector-semiconductor-pct'

  it('自成一區，帶正負號、前值與轉向', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-close'), points: [{ date: '2026-06-11', value: 23150 }] },
      { spec: spec(semi), points: [{ date: '2026-06-11', value: -0.92 }, { date: '2026-06-10', value: 0.98 }] },
      { spec: spec('twse-sector-shipping-pct'), points: [{ date: '2026-06-11', value: 1.07 }] },
    ], NOW, REPORT_DATE)
    expect(out).toContain('### 台股類股指數（單日漲跌幅）\n- 半導體類股：-0.92%（2026-06-11、前值 +0.98%、由漲轉跌）\n- 航運類股：+1.07%（2026-06-11）')
  })

  // OpenAPI 版 05:21 才更新；傳統 JSON 版抓不到時類股會比加權指數舊一天，要標出來而不是默默並列。
  it('比加權指數舊一個交易日時標落後', () => {
    const out = buildSnapshotBlock([
      { spec: spec('taiex-close'), points: [{ date: '2026-12-16', value: 23150 }] },
      { spec: spec(semi), points: [{ date: '2026-12-15', value: 0.98 }] },
    ], new Date('2026-12-17T05:10:00+08:00'), '2026-12-17')
    expect(out).toContain('- 加權指數：23,150 點（2026-12-16）')
    expect(out).toContain('- 半導體類股：+0.98%（2026-12-15、落後 1 個交易日）')
  })

  it('claim 照抄帶號漲跌幅時補得上序列出處', () => {
    const anchors = selectSeriesAnchors([{ spec: spec(semi), points: [{ date: '2026-06-11', value: -0.92 }, { date: '2026-06-10', value: 0.98 }] }], NOW, REPORT_DATE)
    const { claims } = autoAttachSeriesRefs([{ id: 'c1', claim: '半導體類股單日 -0.92%', kind: 'fact', claimType: 'named-number', asOf: '2026-06-11', evidenceRefs: [], checks: [] }], anchors)
    expect(claims[0]?.evidenceRefs).toEqual([{ kind: 'series', seriesId: semi, asOf: '2026-06-11' }])
  })
})
