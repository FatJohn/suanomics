import type { SeriesSpec } from './series-config.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import tpexGold from './__fixtures__/tpex-gold-latest.json' with { type: 'json' }
import tpexIndex from './__fixtures__/tpex-index.json' with { type: 'json' }
import { SERIES_SPECS } from './series-config.js'
import { fetchTpexSeries, parseTpexGold, parseTpexIndex } from './tpex-client.js'

afterEach(() => vi.unstubAllGlobals())

describe('parseTpexIndex', () => {
  it('取 Date（西元 yyyymmdd）與 Close', () => {
    const pts = parseTpexIndex(tpexIndex)
    expect(pts).toHaveLength(4)
    // 2026-11-25 櫃買跌 5.89%：收 275.97
    expect(pts.find(p => p.date === '2026-11-25')).toEqual({ date: '2026-11-25', value: 275.97 })
  })

  it('跳過收盤不是數字的列', () => {
    expect(parseTpexIndex([
      { Date: '20261127', Close: '285.77' },
      { Date: '20261126', Close: '--' },
      { Date: '', Close: '1' },
    ])).toEqual([{ date: '2026-11-27', value: 285.77 }])
  })

  it('body 不是陣列時回空並 warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(parseTpexIndex({ message: 'error' })).toEqual([])
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('fetchTpexSeries', () => {
  it('打 TPEx OpenAPI 的 sourceCode 路徑', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(tpexIndex), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const spec = SERIES_SPECS.find(s => s.seriesId === 'tpex-close') as SeriesSpec
    const pts = await fetchTpexSeries(spec)
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('https://www.tpex.org.tw/openapi/v1/tpex_index')
    expect(pts.at(-1)).toEqual({ date: '2026-11-27', value: 285.77 })
  })
})

// #270：櫃買中心公布的 2026-12-18 臺銀金成交均價是 14,734 元（每台錢）。
describe('parseTpexGold', () => {
  it('只取臺銀金 AU9901 的成交均價，日期由民國 7 碼轉西元', () => {
    expect(parseTpexGold(tpexGold)).toEqual([{ date: '2026-12-18', value: 14734 }])
  })

  it('當天沒有成交（均價不是正數）或日期不合格時不給點', () => {
    expect(parseTpexGold([
      { 'Date': '1151218', 'GoldCode': 'AU9901', 'TradingAvg.': '0' },
      { 'Date': '1151217', 'GoldCode': 'AU9901', 'TradingAvg.': '' },
      { 'Date': '', 'GoldCode': 'AU9901', 'TradingAvg.': '14734' },
      { 'Date': '1151216', 'GoldCode': 'AU9902', 'TradingAvg.': '14700' },
    ])).toEqual([])
  })

  it('body 不是陣列時回空並 warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(parseTpexGold({ message: 'error' })).toEqual([])
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('fetchTpexSeries（黃金現貨）', () => {
  it('打 tpex_gold_latest 並用黃金現貨的 parser', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(tpexGold), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const spec = SERIES_SPECS.find(s => s.seriesId === 'tw-gold-spot') as SeriesSpec
    expect(await fetchTpexSeries(spec)).toEqual([{ date: '2026-12-18', value: 14734 }])
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('https://www.tpex.org.tw/openapi/v1/tpex_gold_latest')
  })
})
