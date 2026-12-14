import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LlmAccountError } from '../agents/cost-gate.js'
import { runIngest } from './run.js'

vi.mock('./news/classify.js')
vi.mock('./structured.js')
vi.mock('./market-data/refresh.js')
vi.mock('../db/repos/news-repo.js')
vi.mock('./sec/ingest-8k.js')

const SATURDAY = new Date('2026-11-07T00:00:00Z')
const MONDAY = new Date('2026-11-08T21:00:00Z') // 台北 11-09 週一 05:00

async function mocks(): Promise<{
  classify: typeof import('./news/classify.js')
  structured: typeof import('./structured.js')
  repo: typeof import('../db/repos/news-repo.js')
  market: typeof import('./market-data/refresh.js')
}> {
  const classify = await import('./news/classify.js')
  const structured = await import('./structured.js')
  const repo = await import('../db/repos/news-repo.js')
  const market = await import('./market-data/refresh.js')
  vi.mocked(classify.classifyPendingNews).mockResolvedValue({ pending: 2, categorized: 2, tagged: 2 })
  vi.mocked(structured.refreshTwseOpenapi).mockResolvedValue({ pointsUpserted: 3, companies: [{ code: '2330', name: '台積電' }], topVolume: [{ code: '2317', name: '鴻海' }] })
  vi.mocked(structured.ingestMaterialAnnouncements).mockResolvedValue({ fetched: 5, kept: 1, inserted: 1 })
  vi.mocked(structured.ingestEconCalendar).mockResolvedValue({ manual: 20, fed: 2, upserted: 22 })
  vi.mocked(market.refreshMarketData).mockResolvedValue({ seriesProcessed: 1, pointsUpserted: 1, failures: [] })
  vi.mocked(repo.getRelevanceCandidates).mockResolvedValue([
    { id: 1, title: '台積電擴產', url: 'u', contentText: '內文', category: 'industry', publishedAt: null, fetchedAt: new Date(), sourceSlug: 'cna', topicTags: [] },
  ])
  return { classify, structured, repo, market }
}

describe('runIngest', () => {
  beforeEach(() => vi.resetAllMocks())

  it('非交易日直接結束，不抓任何來源', async () => {
    const { classify } = await mocks()
    const result = await runIngest({ now: SATURDAY })
    expect(result).toEqual({ status: 'skipped', date: '2026-11-07' })
    expect(classify.classifyPendingNews).not.toHaveBeenCalled()
  })

  it('補跑舊日期：分類與候選都以發布時間篩', async () => {
    const { repo, classify } = await mocks()
    const result = await runIngest({ now: new Date('2026-11-13T02:00:00Z'), date: '2026-11-10' })
    expect(result).toMatchObject({ status: 'done', date: '2026-11-10' })
    expect(classify.classifyPendingNews).toHaveBeenCalledWith('2026-11-10', 'published')
    expect(repo.getRelevanceCandidates).toHaveBeenCalledWith('2026-11-10', 2, 'published')
  })

  it('先補分類再取候選，選稿才看得到剛補上的分類', async () => {
    const { repo, classify } = await mocks()
    await runIngest({ now: MONDAY })
    expect(vi.mocked(classify.classifyPendingNews).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(repo.getRelevanceCandidates).mock.invocationCallOrder[0] ?? 0)
  })

  it('分類遇到帳務錯誤往外丟，不產缺分類的報告', async () => {
    const { classify } = await mocks()
    vi.mocked(classify.classifyPendingNews).mockRejectedValue(new LlmAccountError('401'))
    await expect(runIngest({ now: MONDAY })).rejects.toBeInstanceOf(LlmAccountError)
  })

  it('force 時非交易日也跑（本機驗證用）', async () => {
    const { classify } = await mocks()
    await runIngest({ now: SATURDAY, force: true })
    expect(classify.classifyPendingNews).toHaveBeenCalled()
  })

  it('交易日依台北日期取候選，並把入選新聞與成交量前段的公司交給重訊過濾', async () => {
    const { repo, structured } = await mocks()
    const result = await runIngest({ now: MONDAY })
    // 週一往回涵蓋到上週五那次執行（candidate-window.ts）。
    expect(repo.getRelevanceCandidates).toHaveBeenCalledWith('2026-11-09', 4, 'fetched')
    expect(structured.ingestMaterialAnnouncements).toHaveBeenCalledWith(['台積電擴產\n內文'], [{ code: '2330', name: '台積電' }], [{ code: '2317', name: '鴻海' }])
    expect(result).toMatchObject({ status: 'done', date: '2026-11-09', failures: [] })
  })

  it('週一選稿逐日分散：當日新聞再多，週末的新聞仍入選（candidate-window.ts）', async () => {
    const { repo, structured } = await mocks()
    const at = (iso: string): Date => new Date(iso)
    const monday = Array.from({ length: 40 }, (_, i) => ({ id: 100 + i, title: `mon-${i}`, url: 'u', contentText: null, category: 'macro' as const, publishedAt: at('2026-11-08T20:00:00Z'), fetchedAt: at('2026-11-08T21:00:00Z'), sourceSlug: 'cna', topicTags: [] }))
    const saturday = { id: 200, title: 'sat', url: 'u', contentText: null, category: 'macro' as const, publishedAt: at('2026-11-07T04:00:00Z'), fetchedAt: at('2026-11-08T21:00:00Z'), sourceSlug: 'cna', topicTags: [] }
    vi.mocked(repo.getRelevanceCandidates).mockResolvedValue([...monday, saturday])
    const result = await runIngest({ now: MONDAY })
    expect(result.status === 'done' && result.selected.map(c => c.id)).toContain(200)
    expect(structured.ingestMaterialAnnouncements).toHaveBeenCalled()
  })

  it('單一步驟失敗不中斷其他步驟，失敗列在 failures', async () => {
    const { structured } = await mocks()
    vi.mocked(structured.ingestEconCalendar).mockRejectedValue(new Error('boom'))
    const result = await runIngest({ now: MONDAY })
    expect(result).toMatchObject({ status: 'done', failures: ['econ-calendar'] })
  })

  it('單一市場序列失敗時印在 run 的結果裡，其他步驟與選稿照常完成', async () => {
    const { market, structured } = await mocks()
    vi.mocked(market.refreshMarketData).mockResolvedValue({ seriesProcessed: 2, pointsUpserted: 1, failures: ['foreign-taifex-net'] })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await runIngest({ now: MONDAY })
    const logged = warn.mock.calls.map(args => args.join(' ')).join('\n')
    warn.mockRestore()
    expect(logged).toContain('failed series: foreign-taifex-net')
    expect(structured.ingestEconCalendar).toHaveBeenCalled()
    expect(result).toMatchObject({ status: 'done', failures: [], selected: [{ id: 1 }] })
  })

  it('證管會 8-K 失敗列在 failures，不中斷其他步驟', async () => {
    const { structured } = await mocks()
    const sec = await import('./sec/ingest-8k.js')
    vi.mocked(sec.ingestSec8k).mockRejectedValue(new Error('HTTP 403'))
    const result = await runIngest({ now: MONDAY })
    expect(sec.ingestSec8k).toHaveBeenCalledWith(MONDAY)
    expect(structured.ingestEconCalendar).toHaveBeenCalled()
    expect(result).toMatchObject({ status: 'done', failures: ['sec-8k'] })
  })
})
