import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DailyCostLimitExceededError, LlmAccountError } from '../agents/cost-gate.js'
import { callEditor } from '../agents/editor.js'
import { getRecentBriefSummaries, selectNewsForBrief } from '../db/repos/news-repo.js'
import { getOpenStorylines } from '../db/repos/storylines-repo.js'
import { EMPTY_MARKET_CONTEXT } from '../ingest/market-data/context.js'
import { selectNewsViaEditor } from './editor-stage.js'

vi.mock('../agents/editor.js')
vi.mock('../db/repos/news-repo.js')
vi.mock('../db/repos/storylines-repo.js')

const selected = [{ id: 1, title: 't', url: 'u', contentText: 'x', category: 'macro' as const, publishedAt: null, fetchedAt: new Date(), sourceSlug: 's', topicTags: [] }]
const params = { date: '2026-11-09', selected, market: EMPTY_MARKET_CONTEXT, basis: 'published' as const }

describe('selectNewsViaEditor', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getOpenStorylines).mockResolvedValue([])
    vi.mocked(getRecentBriefSummaries).mockResolvedValue([])
    vi.mocked(selectNewsForBrief).mockResolvedValue([{ id: 9, title: 'f', url: 'u', text: 'x', publishedAt: new Date('2026-11-08T12:00:00Z') }, { id: 10, title: 'g', url: 'v', text: 'y', publishedAt: null }])
  })

  it('花費閘例外往外丟，不退回 recency 繼續花錢', async () => {
    vi.mocked(callEditor).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    await expect(selectNewsViaEditor(params)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(selectNewsForBrief).not.toHaveBeenCalled()
  })

  it('帳務錯誤往外丟，不退回 recency', async () => {
    vi.mocked(callEditor).mockRejectedValue(new LlmAccountError('db down'))
    await expect(selectNewsViaEditor(params)).rejects.toBeInstanceOf(LlmAccountError)
    expect(selectNewsForBrief).not.toHaveBeenCalled()
  })

  it('一般錯誤退回 recency', async () => {
    vi.mocked(callEditor).mockRejectedValue(new Error('bad'))
    expect((await selectNewsViaEditor(params)).news.map(n => n.id)).toEqual([9, 10])
    // 備援選稿要沿用同一個候選窗，補跑時才不會退回抓取時間。
    expect(selectNewsForBrief).toHaveBeenCalledWith('2026-11-09', 'published')
  })

  it('退回 recency 時保留發布時間，narrative 才標得出相對日期', async () => {
    vi.mocked(callEditor).mockRejectedValue(new Error('bad'))
    expect((await selectNewsViaEditor(params)).news.map(n => n.publishedAt)).toEqual(['2026-11-08T12:00:00.000Z', null])
  })

  it('沒有候選時不打 editor', async () => {
    await selectNewsViaEditor({ ...params, selected: [] })
    expect(callEditor).not.toHaveBeenCalled()
  })

  // #173：只有標題的新聞仍可選題，只是不進推論；選稿層不因它沒有內文而排除。
  it('只有標題的新聞仍可被 editor 選中，往下傳時保留標題與連結', async () => {
    const titleOnly = { id: 2, category: 'macro' as const, publishedAt: null, fetchedAt: new Date(), sourceSlug: 's', topicTags: [], title: '繼稀土後中國再祭出口管制！這次輪到出貨占全球97%的人形機器人產業', url: 'https://news.example.com/2', contentText: null }
    vi.mocked(callEditor).mockResolvedValue({
      selection: { mainThemes: ['出口管制'], dailyThesis: '出口管制從稀土延伸到機器人供應鏈，是今日主軸', selectedNewsIds: [2, 1] },
      storyline: { storylineTouches: [], resolveStorylines: [], newStorylines: [] },
      schemaDroppedEntries: 0,
    } as never)
    const out = await selectNewsViaEditor({ ...params, selected: [...selected, titleOnly] })
    expect(vi.mocked(callEditor).mock.calls[0]?.[0].candidates.map(c => c.id)).toEqual([1, 2])
    expect(out.selection?.ok).toBe(true)
    expect(out.news[0]).toMatchObject({ id: 2, title: titleOnly.title, url: titleOnly.url, text: titleOnly.title })
  })

  // #253：12/11 報告的當日論點寫「Fed升息2碼」，快照是 1 碼。
  it('當日論點、主軸與敘事線的升息碼數與快照不符時，拿掉碼數', async () => {
    vi.mocked(callEditor).mockResolvedValue({
      selection: { mainThemes: ['Fed 升息 2 碼後的資金流向'], dailyThesis: 'Fed升息2碼已落地，美股仍重挫，壓力轉向融資疑慮', selectedNewsIds: [1, 2] },
      storyline: { storylineTouches: [], resolveStorylines: [], newStorylines: [{ title: 't', thesis: 'Fed 升息 2 碼壓抑估值', entities: [] }] },
      selectionIssues: [],
      schemaDroppedEntries: 0,
    })
    const market = { ...EMPTY_MARKET_CONTEXT, snapshotBlock: '- 聯邦資金利率目標區間上限：4.25%（2026-12-13、調整前 4%、2026-12-10 起調升 0.25 個百分點、即 1 碼）' }
    const second = { id: 2, title: 't2', url: 'u2', contentText: 'x', category: 'macro' as const, publishedAt: null, fetchedAt: new Date(), sourceSlug: 's', topicTags: [] }
    const out = await selectNewsViaEditor({ ...params, market, selected: [...selected, second] })
    expect(out.selection?.dailyThesis).toBe('Fed升息已落地，美股仍重挫，壓力轉向融資疑慮')
    expect(out.selection?.mainThemes).toEqual(['Fed 升息後的資金流向'])
    expect(out.storyline?.newStorylines[0]?.thesis).toBe('Fed 升息壓抑估值')
  })

  // #264：寫回資料庫的故事線與餵給 narrative 的 block 用同一份過濾結果。
  it('故事線 note 沒來源的句子不寫回、也不進 block；留下的記出處', async () => {
    vi.mocked(getOpenStorylines).mockResolvedValue([{ id: 7, title: '台股急跌', thesis: '外資賣壓決定修復。', status: 'open', entities: [], updates: [], thesisSources: [], lastTouchedBriefDate: null }])
    vi.mocked(callEditor).mockResolvedValue({
      selection: { mainThemes: ['台股'], dailyThesis: '台股急跌後的修復路徑取決於外資', selectedNewsIds: [1, 2] },
      storyline: { storylineTouches: [{ storylineId: 7, valence: 'support', note: '外資賣超502億元。單週跌幅10.13%。' }], resolveStorylines: [], newStorylines: [] },
      selectionIssues: [],
      schemaDroppedEntries: 0,
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const second = { id: 2, title: '外資賣超', url: 'https://n.example/2', contentText: '外資昨賣超 502 億元', category: 'macro' as const, publishedAt: null, fetchedAt: new Date(), sourceSlug: 's', topicTags: [] }
    const out = await selectNewsViaEditor({ ...params, selected: [...selected, second] })
    expect(out.storyline?.storylineTouches).toEqual([{ storylineId: 7, valence: 'support', note: '外資賣超502億元。', sources: [{ kind: 'news', url: 'https://n.example/2', title: '外資賣超' }] }])
    expect(out.storylineBlock).toContain('外資賣超502億元。')
    expect(out.storylineBlock).not.toContain('10.13')
    expect(out.continuityHint).not.toContain('10.13')
  })

  it('editor 選太多只有標題的新聞時，超出上限的換成有內文的候選，總則數不變', async () => {
    const make = (id: number, contentText: string | null) => ({ id, category: 'macro' as const, publishedAt: null, fetchedAt: new Date(), sourceSlug: 's', topicTags: [], title: `標題 ${id}`, url: `u${id}`, contentText })
    const pool = [1, 2, 3, 4, 5].map(id => make(id, null)).concat([6, 7, 8].map(id => make(id, `標題 ${id}。內文交代事件經過。`)))
    vi.mocked(callEditor).mockResolvedValue({
      selection: { mainThemes: ['m'], dailyThesis: '今日主軸是只有標題新聞的名額', selectedNewsIds: [1, 2, 3, 4, 5, 6] },
      storyline: { storylineTouches: [], resolveStorylines: [], newStorylines: [] },
      schemaDroppedEntries: 0,
    } as never)
    const out = await selectNewsViaEditor({ ...params, selected: pool })
    expect(out.news.map(n => n.id)).toEqual([1, 2, 3, 6, 7, 8])
    const sent = vi.mocked(callEditor).mock.calls[0]?.[0].candidates ?? []
    expect(sent.filter(c => c.titleOnly === true).map(c => c.id)).toEqual([1, 2, 3, 4, 5])
    expect(sent.filter(c => c.id > 5).every(c => !('titleOnly' in c))).toBe(true)
  })

  it('休市後第一個交易日把統整指示傳給 editor，一般交易日不傳', async () => {
    vi.mocked(callEditor).mockRejectedValue(new Error('bad'))
    await selectNewsViaEditor({ ...params, date: '2026-09-29' })
    expect(vi.mocked(callEditor).mock.calls[0]?.[0].closureBlock).toContain('9/25（五）至 9/28（一）')
    await selectNewsViaEditor({ ...params, date: '2026-09-30' })
    expect(vi.mocked(callEditor).mock.calls[1]?.[0].closureBlock ?? null).toBeNull()
  })

  // #175：editor 定論點時要知道台股最近收盤是哪一天，才分得出台股資料與同日美股的先後。
  it('把台股收盤時間框架傳給 editor，沒有台股資料日時不傳', async () => {
    vi.mocked(callEditor).mockRejectedValue(new Error('bad'))
    await selectNewsViaEditor({ ...params, date: '2026-11-30', market: { ...EMPTY_MARKET_CONTEXT, taiexCloseDate: '2026-11-27' } })
    expect(vi.mocked(callEditor).mock.calls[0]?.[0].marketCloseFraming).toContain('（資料日 11/27）')
    // editor 的候選沒有發布時間標籤，境外市場的資料日要指向快照。
    expect(vi.mocked(callEditor).mock.calls[0]?.[0].marketCloseFraming).not.toContain('發布時間')
    expect(vi.mocked(callEditor).mock.calls[0]?.[0].marketCloseFraming).toContain('看市場數據快照每行括號裡的資料日')
    await selectNewsViaEditor(params)
    expect(vi.mocked(callEditor).mock.calls[1]?.[0].marketCloseFraming ?? null).toBeNull()
  })
})
