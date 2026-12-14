import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LAST_CHANGE_LOOKBACK } from './last-change.js'
import { refreshMarketData } from './refresh.js'
import { fetchTaifexSeries } from './taifex-client.js'

// 實測教訓：加新 source 卻沒補既有測試的 fetcher mock，deps 會 fall-through 到真實
// fetcher、對外網發請求變 flaky。這道守衛讓「漏補 mock」當場炸掉，而不是靜默打外網。
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => {
    throw new Error('refresh.test 不得對外網發請求：某個 source 的 fetcher mock 漏補了')
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('refreshMarketData', () => {
  it('continues other series when one source fails, reports failures', async () => {
    const deps = {
      fredApiKey: 'k',
      fetchFred: vi.fn(async ({ fredId }: { fredId: string }) => {
        if (fredId === 'DGS10')
          throw new Error('boom')
        return [{ date: '2026-06-11', value: 1 }]
      }),
      fetchTwseSeries: vi.fn(async () => [{ date: '2026-06-11', value: 23150 }]),
      fetchTaifexSeries: vi.fn(async () => []),
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries: vi.fn(async () => []),
      upsert: vi.fn(async (pts: unknown[]) => pts.length),
      getLatest: vi.fn(async () => [{ date: '2026-06-11', value: 1 }]),
    }
    const r = await refreshMarketData(deps)
    expect(r.failures).toContain('us-10y-yield')
    expect(r.seriesProcessed).toBeGreaterThan(0)
    // 失敗的 fred 序列不擋其他：twse 仍被呼叫
    expect(deps.fetchTwseSeries).toHaveBeenCalled()
  })

  // #209：refresh 每次只抓最近 10 筆時，DB 從序列接上那天起才有資料，找不到更早的調整；
  // 前值基準是上次調整的序列要抓到跟快照往回找的範圍一樣深。
  it('前值基準是上次調整的 FRED 序列抓到快照回看的深度，其他 daily 照舊 10 筆', async () => {
    const fetchFred = vi.fn(async (_: { fredId: string, limit: number }) => [])
    await refreshMarketData({
      fredApiKey: 'k',
      fetchFred,
      fetchTwseSeries: vi.fn(async () => []),
      fetchTaifexSeries: vi.fn(async () => []),
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries: vi.fn(async () => []),
      upsert: vi.fn(async () => 0),
      getLatest: vi.fn(async () => []),
    })
    const limitOf = (fredId: string) => fetchFred.mock.calls.find(([p]) => p.fredId === fredId)?.[0].limit
    expect(limitOf('DFEDTARU')).toBe(LAST_CHANGE_LOOKBACK)
    expect(limitOf('DFEDTARL')).toBe(LAST_CHANGE_LOOKBACK)
    expect(limitOf('DGS10')).toBe(10)
    expect(limitOf('CPIAUCSL')).toBe(15)
  })

  it('skips FRED series entirely without api key', async () => {
    const fetchFred = vi.fn()
    const r = await refreshMarketData({
      fredApiKey: '',
      fetchFred,
      fetchTwseSeries: vi.fn(async () => []),
      fetchTaifexSeries: vi.fn(async () => []),
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries: vi.fn(async () => []),
      upsert: vi.fn(async () => 0),
      getLatest: vi.fn(async () => []),
    })
    expect(fetchFred).not.toHaveBeenCalled()
    expect(r.failures).toEqual(expect.arrayContaining(['us-cpi-yoy']))
  })

  it('computes derived spread from landed leg values via getLatest', async () => {
    const upsert = vi.fn(async (pts: unknown[]) => pts.length)
    // 兩腿在 DB 落地值（同日）：10y=4.32、2y=3.90 → spread 0.42
    const getLatest = vi.fn(async (seriesId: string) => {
      if (seriesId === 'us-10y-yield')
        return [{ date: '2026-06-11', value: 4.32 }]
      if (seriesId === 'us-2y-yield')
        return [{ date: '2026-06-11', value: 3.90 }]
      return []
    })
    await refreshMarketData({
      fredApiKey: 'k',
      fetchFred: vi.fn(async () => [{ date: '2026-06-11', value: 1 }]),
      fetchTwseSeries: vi.fn(async () => []),
      fetchTaifexSeries: vi.fn(async () => []),
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries: vi.fn(async () => []),
      upsert,
      getLatest,
    })
    const spreadCall = upsert.mock.calls.find(call =>
      Array.isArray(call[0])
      && (call[0] as { seriesId?: string }[])[0]?.seriesId === 'us-yield-spread-10y2y')
    expect(spreadCall).toBeDefined()
    expect(spreadCall?.[0]).toEqual([
      { seriesId: 'us-yield-spread-10y2y', date: '2026-06-11', value: expect.closeTo(0.42, 5) },
    ])
  })

  it('fetches taifex source and isolates its failures', async () => {
    const fetchTaifexSeries = vi.fn(async () => {
      throw new Error('taifex boom')
    })
    const r = await refreshMarketData({
      fredApiKey: 'k',
      fetchFred: vi.fn(async () => [{ date: '2026-07-07', value: 1 }]),
      fetchTwseSeries: vi.fn(async () => [{ date: '2026-07-07', value: 23150 }]),
      fetchTaifexSeries,
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries: vi.fn(async () => []),
      upsert: vi.fn(async (pts: unknown[]) => pts.length),
      getLatest: vi.fn(async () => [{ date: '2026-07-07', value: 1 }]),
    })
    expect(fetchTaifexSeries).toHaveBeenCalled()
    expect(r.failures).toContain('foreign-taifex-net')
    // taifex 失敗不擋其他：fred/twse 仍 upsert
    expect(r.pointsUpserted).toBeGreaterThan(0)
  })

  it('期交所回錯誤網頁時只有外資台指期列入失敗，紀錄寫出回應內容', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      '<html><script>alert("日期時間錯誤 DateTime error")</script></html>',
      { headers: { 'content-type': 'text/html;charset=UTF-8' } },
    )))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const point = [{ date: '2026-12-11', value: 1 }]
    const upsert = vi.fn(async (pts: unknown[]) => pts.length)
    const r = await refreshMarketData({
      fredApiKey: 'k',
      fetchFred: vi.fn(async () => point),
      fetchTwseSeries: vi.fn(async () => point),
      fetchTaifexSeries: spec => fetchTaifexSeries(spec, new Date('2026-12-13T21:05:00Z')),
      fetchNasdaqSeries: vi.fn(async () => point),
      fetchTpexSeries: vi.fn(async () => point),
      upsert,
      upsertGaps: vi.fn(async () => 0),
      getLatest: vi.fn(async () => point),
    })
    const logged = warn.mock.calls.map(args => args.join(' ')).join('\n')
    warn.mockRestore()
    expect(r.failures).toEqual(['foreign-taifex-net'])
    expect(logged).toContain('foreign-taifex-net failed')
    expect(logged).toContain('text/html;charset=UTF-8')
    expect(logged).toContain('DateTime error')
    const upserted = upsert.mock.calls.flatMap(([pts]) => (pts as { seriesId: string }[]).map(p => p.seriesId))
    expect(upserted).toEqual(expect.arrayContaining(['us-10y-yield', 'taiex-close', 'us-sox', 'tpex-close']))
    expect(upserted).not.toContain('foreign-taifex-net')
  })

  it('upserts fetched taifex points for foreign-taifex-net', async () => {
    const upsert = vi.fn(async (pts: unknown[]) => pts.length)
    const fetchTaifexSeries = vi.fn(async () => [{ date: '2026-07-07', value: -80042 }])
    await refreshMarketData({
      fredApiKey: 'k',
      fetchFred: vi.fn(async () => [{ date: '2026-07-07', value: 1 }]),
      fetchTwseSeries: vi.fn(async () => [{ date: '2026-07-07', value: 23150 }]),
      fetchTaifexSeries,
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries: vi.fn(async () => []),
      upsert,
      getLatest: vi.fn(async () => []),
    })
    const taifexCall = upsert.mock.calls.find(call =>
      Array.isArray(call[0])
      && (call[0] as { seriesId?: string }[]).some(p => p.seriesId === 'foreign-taifex-net'))
    expect(taifexCall).toBeDefined()
    expect(taifexCall?.[0]).toEqual([
      { seriesId: 'foreign-taifex-net', date: '2026-07-07', value: -80042 },
    ])
  })

  it('upserts fetched tpex points for tpex-close and isolates its failures', async () => {
    const upsert = vi.fn(async (pts: unknown[]) => pts.length)
    const fetchTpexSeries = vi.fn(async () => [{ date: '2026-11-25', value: 275.97 }])
    await refreshMarketData({
      fredApiKey: 'k',
      fetchFred: vi.fn(async () => []),
      fetchTwseSeries: vi.fn(async () => []),
      fetchTaifexSeries: vi.fn(async () => []),
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries,
      upsert,
      getLatest: vi.fn(async () => []),
    })
    const tpexCall = upsert.mock.calls.find(call =>
      Array.isArray(call[0])
      && (call[0] as { seriesId?: string }[]).some(p => p.seriesId === 'tpex-close'))
    expect(tpexCall?.[0]).toEqual([{ seriesId: 'tpex-close', date: '2026-11-25', value: 275.97 }])

    const failing = await refreshMarketData({
      fredApiKey: 'k',
      fetchFred: vi.fn(async () => []),
      fetchTwseSeries: vi.fn(async () => []),
      fetchTaifexSeries: vi.fn(async () => []),
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries: vi.fn(async () => {
        throw new Error('tpex boom')
      }),
      upsert: vi.fn(async () => 0),
      getLatest: vi.fn(async () => []),
    })
    expect(failing.failures).toContain('tpex-close')
    expect(failing.failures).not.toContain('taiex-close')
  })

  it('upserts fetched nasdaq points for us-sox and isolates its failures', async () => {
    const upsert = vi.fn(async (pts: unknown[]) => pts.length)
    // 兩條 nasdaq 序列共用同一個 fetcher：SOX 成功、COMP 失敗，驗互不牽連。
    const fetchNasdaqSeries = vi.fn(async (spec: { sourceCode: string }) => {
      if (spec.sourceCode === 'COMP')
        throw new Error('nasdaq boom')
      return [{ date: '2026-07-30', value: 11302.99 }]
    })
    const r = await refreshMarketData({
      fredApiKey: 'k',
      fetchFred: vi.fn(async () => [{ date: '2026-07-30', value: 1 }]),
      fetchTwseSeries: vi.fn(async () => [{ date: '2026-07-30', value: 23150 }]),
      fetchTaifexSeries: vi.fn(async () => []),
      fetchNasdaqSeries,
      fetchTpexSeries: vi.fn(async () => []),
      upsert,
      getLatest: vi.fn(async () => []),
    })
    expect(fetchNasdaqSeries).toHaveBeenCalled()
    expect(r.failures).toContain('us-nasdaq-comp')
    expect(r.failures).not.toContain('us-sox')
    const soxCall = upsert.mock.calls.find(call =>
      Array.isArray(call[0])
      && (call[0] as { seriesId?: string }[]).some(p => p.seriesId === 'us-sox'))
    expect(soxCall?.[0]).toEqual([
      { seriesId: 'us-sox', date: '2026-07-30', value: 11302.99 },
    ])
  })

  describe('yoy 缺基期', () => {
    const cpiRaw = [
      { date: '2025-09-01', value: 100 },
      { date: '2026-09-01', value: 103 },
      { date: '2026-10-01', value: 104 },
    ]
    const baseDeps = () => ({
      fredApiKey: 'k',
      fetchFred: vi.fn(async ({ fredId }: { fredId: string }) => fredId === 'CPIAUCSL' ? cpiRaw : []),
      fetchTwseSeries: vi.fn(async () => []),
      fetchTaifexSeries: vi.fn(async () => []),
      fetchNasdaqSeries: vi.fn(async () => []),
      fetchTpexSeries: vi.fn(async () => []),
      upsert: vi.fn(async (pts: unknown[]) => pts.length),
      getLatest: vi.fn(async () => []),
    })

    it('records the skipped month with its reason', async () => {
      const upsertGaps = vi.fn(async (gaps: unknown[]) => gaps.length)
      await refreshMarketData({ ...baseDeps(), upsertGaps })
      expect(upsertGaps).toHaveBeenCalledTimes(1)
      expect(upsertGaps).toHaveBeenCalledWith([
        { seriesId: 'us-cpi-yoy', date: '2026-10-01', baseMonth: '2025-10', reason: 'missing-base' },
      ])
    })

    it('keeps the series out of failures when recording gaps fails', async () => {
      const deps = baseDeps()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const r = await refreshMarketData({ ...deps, upsertGaps: vi.fn(async () => {
        throw new Error('no table')
      }) })
      warn.mockRestore()
      expect(r.failures).not.toContain('us-cpi-yoy')
      expect(deps.upsert).toHaveBeenCalledWith([{ seriesId: 'us-cpi-yoy', date: '2026-09-01', value: expect.closeTo(3, 5) }])
    })
  })
})
