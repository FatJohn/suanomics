import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SERIES_SPECS } from '../ingest/market-data/series-config.js'
import { buildSnapshotBlock } from '../ingest/market-data/snapshot.js'
import { dropWrongRateSteps, rateMoveFromSnapshot } from './rate-steps.js'

const SNAPSHOT = '- 聯邦資金利率目標區間上限：4.25%（2026-12-13、調整前 4%、2026-12-10 起調升 0.25 個百分點、即 1 碼）'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('rateMoveFromSnapshot', () => {
  // 快照的格式改了而這裡沒跟上時，檢查會靜默失效，所以拿真的快照來讀。
  it('讀得懂 buildSnapshotBlock 印出的目標區間', () => {
    const spec = SERIES_SPECS.find(s => s.seriesId === 'us-fed-target-upper')
    if (!spec)
      throw new Error('us-fed-target-upper')
    const block = buildSnapshotBlock([{ spec, points: [
      { date: '2026-12-13', value: 3.75 },
      { date: '2026-12-10', value: 3.75 },
      { date: '2026-12-09', value: 4.25 },
    ] }], new Date('2026-12-13T21:00:00Z'), '2026-12-14')
    expect(rateMoveFromSnapshot(block)).toEqual({ hike: false, steps: 2, dataDate: '2026-12-13', changedOn: '2026-12-10' })
  })

  it('沒有生效日的列（缺日，或 #253 之前存下的快照）仍讀得到幅度', () => {
    expect(rateMoveFromSnapshot('- 聯邦資金利率目標區間上限：4%（2026-12-09、調整前 3.75%、調升 0.25 個百分點）'))
      .toEqual({ hike: true, steps: 1, dataDate: '2026-12-09', changedOn: null })
  })

  it.each([null, undefined, '', '- 聯邦資金利率目標區間上限：4%（2026-12-09、資料範圍內未調整）', '- 聯邦資金利率目標區間上限：資料未更新'])('沒有調整可比時回 null：%s', (snapshot) => {
    expect(rateMoveFromSnapshot(snapshot)).toBeNull()
  })
})

describe('dropWrongRateSteps', () => {
  // #253：2026-12-11 報告的當日論點原句。
  it('拿掉與快照不符的碼數，其他字照留', () => {
    expect(dropWrongRateSteps('12/9美債10年期殖利率回落至4.92%、Fed升息2碼已落地，美股12/10仍重挫', SNAPSHOT))
      .toBe('12/9美債10年期殖利率回落至4.92%、Fed升息已落地，美股12/10仍重挫')
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('升息2碼'))
  })

  it.each([
    ['聯準會升息兩碼後，殖利率回落。', '聯準會升息後，殖利率回落。'],
    ['聯準會決議出爐，調升 2 碼至 4.25%。', '聯準會決議出爐，調升至 4.25%。'],
    ['Fed 宣布升息幅度達 2 碼，符合預期。', 'Fed 宣布升息，符合預期。'],
    ['Fed 升息 2 碼符合預期。', 'Fed 升息符合預期。'],
    ['Fed 宣布 2 碼升息。', 'Fed 宣布升息。'],
    ['Fed 升息 2 碼（0.5 個百分點）至 4.25%。', 'Fed 升息至 4.25%。'],
    ['Fed 將目標區間上調 2 碼。', 'Fed 將目標區間上調。'],
    ['日銀按兵不動，Fed 升息 2 碼。', '日銀按兵不動，Fed 升息。'],
    ['Fed 此次升息 2 碼。', 'Fed 此次升息。'],
    ['Fed 上調利率 2 碼。', 'Fed 上調利率。'],
    ['聯準會調升基準利率兩碼，美股重挫。', '聯準會調升基準利率，美股重挫。'],
    ['Fed 調升目標區間 2 碼。', 'Fed 調升目標區間。'],
    ['Fed 升 2 碼。', 'Fed 升息。'],
    ['Fed 在 12/9 宣布加息 2 碼。', 'Fed 在 12/9 宣布加息。'],
    ['Fed 利率決議：升息 2 碼，符合市場預期。', 'Fed 利率決議：升息，符合市場預期。'],
    ['12/10 Fed 升息 2 碼生效。', '12/10 Fed 升息生效。'],
    ['Fed 升息達 2 碼。', 'Fed 升息。'],
    ['Fed 一次升息 2 碼。', 'Fed 一次升息。'],
    ['聯準會（Fed）昨夜如預期升息 2 碼，美債殖利率回落。', '聯準會（Fed）昨夜如預期升息，美債殖利率回落。'],
    ['不過 Fed 升息 2 碼。', '不過 Fed 升息。'],
    ['Fed 12/9 升息 2 碼。', 'Fed 12/9 升息。'],
    ['Fed 12 月升息 2 碼。', 'Fed 12 月升息。'],
  ])('改正：%s', (wrong, fixed) => {
    expect(dropWrongRateSteps(wrong, SNAPSHOT)).toBe(fixed)
  })

  // 快照只知道最近一次調整；講別的央行、別次調整、預期或累計的句子無從比對，不能動。
  it.each([
    'Fed升息1碼已落地。',
    '聯準會升息一碼，目標區間升至 4%～4.25%。',
    '日銀升息 2 碼，日圓走強。',
    'Fed 升息 1 碼後，日銀升息 2 碼。',
    '台灣央行理監事會升息 2 碼。',
    'Fed 去年降息 2 碼。',
    'Fed 降息 2 碼後，殖利率回落。',
    'Fed 9 月升息 2 碼。',
    'Fed 今年累計升息 3 碼。',
    'Fed 連兩次會議升息 2 碼。',
    '市場預期 Fed 升息 2 碼。',
    'FedWatch 顯示 Fed 升息 2 碼的機率為 30%。',
    'Fed 升息 2 碼的機率降至一成。',
    '若通膨再升溫，Fed 升息 2 碼將壓抑估值。',
    'Fed 可能升息 2 碼。',
    'Fed 升息 1 至 2 碼。',
    'Fed 並未升息 2 碼。',
    'Fed 升息 2 碼半。',
    '聯準會將升息 2 碼。',
    '聯準會會升息 2 碼。',
    '台積電代碼 2330，Fed 按兵不動。',
    'Fed 升息 1 碼，排除 2 碼升息。',
    'Fed 否決升息 2 碼，只升 1 碼。',
    'Fed 升息 1 碼，而非升息 2 碼。',
    'Fed 升息 1 碼，而非市場期待的升息 2 碼。',
    'Fed 討論升息 2 碼或 1 碼，最後選擇後者。',
    '點陣圖顯示，Fed 明年升息 2 碼。',
    '點陣圖顯示，Fed 升息 2 碼。',
    '高盛估 Fed 明年升息 2 碼。',
    'Fed 考慮升息 2 碼。',
    '假如 Fed 升息 2 碼，估值承壓。',
    '假如通膨再升溫，Fed 升息 2 碼。',
    '除非 Fed 升息 2 碼，資金不會外流。',
    'Fed 升息 2 碼的門檻很高。',
    'Fed 升息 2 碼，並非基本情境。',
    'Fed 升息 2 碼？',
    'Fed 主席鮑爾表示，升息 2 碼並非基本情境。',
    'Fed 升息 1 碼，並暗示明年僅升息 2 碼。',
    '聯準會升息1碼，米蘭反對並支持升息2碼。',
    'Fed 升息 1 碼，川普要求升息 2 碼。',
    'Fed 本輪已升息 2 碼。',
    'Fed 兩度升息 2 碼。',
    'Fed 連兩次升息、共升息 2 碼。',
    '歷史上 Fed 升息 2 碼後，美股多半回落。',
    'Fed 升息 2 碼後才會停手。',
    'Fed 升息 1 碼，南韓升息 2 碼。',
    'Fed 按兵不動，BoE 升息 2 碼。',
    'Fed 升息 1 碼後，南韓跟進升息 2 碼。',
    '日銀將政策利率目標區間上調 2 碼。',
    'Fed 上月升息 2 碼。',
    '升息 2 碼落地，美股重挫。',
    '日銀決議出爐，升息 2 碼。',
    '「Fed 升息 2 碼」是市場傳言。',
  ])('不動：%s', (text) => {
    expect(dropWrongRateSteps(text, SNAPSHOT)).toBe(text)
  })

  it('沒有快照或資料範圍內沒有調整時不檢查', () => {
    expect(dropWrongRateSteps('Fed 升息 2 碼。', null)).toBe('Fed 升息 2 碼。')
    expect(dropWrongRateSteps('Fed 升息 2 碼。', '- 聯邦資金利率目標區間上限：4%（2026-12-09、資料範圍內未調整）')).toBe('Fed 升息 2 碼。')
  })

  // 引文與來源標題要與原文一字不差，不能改。
  it('走遍巢狀欄位，但不改引文', () => {
    const citations = [{ url: 'https://e.com/1', title: 'Fed 升息 2 碼', quote: 'Fed 升息 2 碼。' }]
    expect(dropWrongRateSteps({ n: 1, none: null, chains: [{ mechanism: 'Fed 升息 2 碼。', citations }], points: ['Fed 升息 2 碼。'] }, SNAPSHOT))
      .toEqual({ n: 1, none: null, chains: [{ mechanism: 'Fed 升息。', citations }], points: ['Fed 升息。'] })
  })
})
