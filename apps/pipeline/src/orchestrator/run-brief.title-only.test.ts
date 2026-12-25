import type { DailyProgress, RunStage } from './daily.js'
import type { GenerateBriefParams } from './run-brief.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callAnalystTier1 } from '../agents/analyst.js'
import { tagChainForceGroups } from '../agents/chain-grouper.js'
import { callDecomposer } from '../agents/decomposer.js'
import { attachIndustryCitations } from '../agents/industry-citations.js'
import { callNarrativeWriter } from '../agents/narrative-writer.js'
import { retrieveForDecomposed } from '../agents/retrieve-for-decomposed.js'
import { callSynthesizer } from '../agents/synthesizer.js'
import { runTier2Fanout } from '../agents/tier2-fanout.js'
import { runCounterpoints } from '../agents/viewpoints-debate.js'
import { EMPTY_MARKET_CONTEXT } from '../ingest/market-data/context.js'
import { generateBrief } from './run-brief.js'

vi.mock('../agents/analyst.js')
vi.mock('../agents/decomposer.js')
vi.mock('../agents/synthesizer.js')
vi.mock('../agents/retrieve-for-decomposed.js')
vi.mock('../agents/chain-grouper.js')
vi.mock('../agents/industry-citations.js')
vi.mock('../agents/narrative-writer.js')
vi.mock('../agents/viewpoints-debate.js')
vi.mock('../agents/tier2-fanout.js', () => ({ stampTier1: (c: unknown) => c, runTier2Fanout: vi.fn() }))

// 來源條款只允許收標題的新聞：沒檢索到文件的只列線索，不送 analyst；檢索到的以文件為依據。
const ROBOT = { id: 3, title: '繼稀土後中國再祭出口管制！這次輪到出貨占全球97%的人形機器人產業', url: 'https://news.example.com/3', text: '繼稀土後中國再祭出口管制！這次輪到出貨占全球97%的人形機器人產業', publishedAt: null }
const FULL = [1, 2].map(id => ({ id, title: `官方新聞稿 ${id}`, url: `https://gov.example.com/${id}`, text: `新聞稿 ${id} 的內文，說明政策細節。`, publishedAt: null }))
const DOC = { id: 'd', url: 'https://doc.example.com/notice', title: '公告', contentSummary: '12 月 29 日起管制', entities: [{ name: '中國商務部', kind: 'org' }], topicTags: [], fetchedAt: '2026-11-30' }
// 只和檢索 hypothesis 的下游 entity／topic 重疊、與事件本身無關的文件。
const UNRELATED = { id: 'u', url: 'https://doc.example.com/unrelated', title: '晶圓代工月營收', contentSummary: '月營收創高', entities: [{ name: '台積電', kind: 'company' }], topicTags: ['semiconductor'], fetchedAt: '2026-11-30' }
const SYNTH = { headline: 'h', summary: 's', relatedNews: [], affectedIndustries: [], relatedETFs: [], reasoningChain: ['r1', 'r2'] }

function params(news = [...FULL, ROBOT]): GenerateBriefParams {
  const stage: RunStage = (_name, run) => run()
  const progress: DailyProgress = { completedStages: [] }
  return {
    date: '2026-12-01',
    news,
    market: EMPTY_MARKET_CONTEXT,
    editor: { news, selection: null, storyline: null, storylineBlock: null, continuityHint: null },
    stage,
    progress,
  }
}

function newsIdsSentToAnalyst(): string[] {
  return vi.mocked(callAnalystTier1).mock.calls.map(c => c[0].newsId ?? '')
}

describe('generateBrief 只有標題的新聞', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(callDecomposer).mockResolvedValue({ primaryEntity: { name: '中國商務部', kind: 'org' }, topicTags: ['export-controls'], cascadeHypotheses: [] })
    vi.mocked(retrieveForDecomposed).mockResolvedValue([])
    // 每則 analyst 都產一條引用自己新聞網址的鏈：線索那則若被送進分析，網址就會流進 citations。
    vi.mocked(callAnalystTier1).mockImplementation(async p => ({
      primaryImpact: 'p',
      reasoning: 'r',
      claims: [],
      cascadeChains: [{ industry: 'i', mechanism: 'm', affectedTickers: [], direction: 'neutral', citations: [{ url: p.newsUrl ?? '', title: 't', quote: 'q' }] }],
    }))
    vi.mocked(runTier2Fanout).mockResolvedValue([])
    vi.mocked(callSynthesizer).mockResolvedValue(SYNTH as never)
    vi.mocked(tagChainForceGroups).mockResolvedValue([])
    vi.mocked(attachIndustryCitations).mockImplementation(async p => p.industries)
    vi.mocked(callNarrativeWriter).mockResolvedValue({ narrative: null } as never)
    vi.mocked(runCounterpoints).mockResolvedValue([])
  })

  describe('沒檢索到文件', () => {
    it('不送 analyst，不產以它為主新聞的連動鏈', async () => {
      const brief = await generateBrief(params())
      expect(newsIdsSentToAnalyst()).toEqual(['1', '2'])
      expect(brief.cascadeChains?.flatMap(c => c.citations.map(cit => cit.url)) ?? []).not.toContain(ROBOT.url)
    })

    it('narrative 的素材不含它的分析結果，引用來源不含它的網址', async () => {
      await generateBrief(params())
      const n = vi.mocked(callNarrativeWriter).mock.calls[0]?.[0]
      expect(n?.analystOutputs.map(a => a.newsId)).toEqual(['1', '2'])
      expect(n?.news.map(x => x.id)).toEqual(['1', '2'])
      expect(n?.citations.map(c => c.url)).not.toContain(ROBOT.url)
      expect(n?.brief.citations.map(c => c.url)).not.toContain(ROBOT.url)
    })

    it('報告輸出線索清單：只有標題與連結', async () => {
      const brief = await generateBrief(params())
      expect(brief.leads).toEqual([{ title: ROBOT.title, url: ROBOT.url }])
      expect(Object.keys(brief.newsTitlesById ?? {})).toEqual(['1', '2'])
    })

    // #256：線索標題與報告同頁，寫報告的 agent 看不到它就會寫出相反的結論。
    it('把線索標題交給每個寫報告內容的 agent', async () => {
      await generateBrief({ ...params(), editor: { ...params().editor, selection: { dailyThesis: '出口管制延伸到機器人供應鏈' } as never } })
      for (const call of [callAnalystTier1, runTier2Fanout, callSynthesizer, callNarrativeWriter, runCounterpoints])
        expect(vi.mocked(call).mock.calls[0]?.[0]).toMatchObject({ leadTitles: [ROBOT.title] })
    })
  })

  it('檢索到文件時送 analyst 並標成只有標題，不列線索', async () => {
    vi.mocked(retrieveForDecomposed).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([DOC])
    const brief = await generateBrief(params())
    const call = vi.mocked(callAnalystTier1).mock.calls.find(c => c[0].newsId === '3')?.[0]
    expect(call?.titleOnly).toBe(true)
    expect(call?.retrieved).toEqual([DOC])
    expect(brief.leads).toEqual([])
  })

  it('檢索到文件時 tier2 也帶只有標題的標記', async () => {
    vi.mocked(retrieveForDecomposed).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([DOC])
    await generateBrief(params())
    const news = vi.mocked(runTier2Fanout).mock.calls.map(c => c[0].news)
    expect(news.find(n => n.id === '3')?.titleOnly).toBe(true)
    expect(news.filter(n => n.id !== '3').every(n => !('titleOnly' in n))).toBe(true)
  })

  it('檢索結果只有主新聞自己的網址時不算有文件，列為線索', async () => {
    vi.mocked(retrieveForDecomposed).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...DOC, url: ROBOT.url }])
    const brief = await generateBrief(params())
    expect(newsIdsSentToAnalyst()).toEqual(['1', '2'])
    expect(brief.leads).toEqual([{ title: ROBOT.title, url: ROBOT.url }])
  })

  describe('檢索到的文件和事件不相關', () => {
    it('全部不相關時不送 analyst，列為線索', async () => {
      vi.mocked(retrieveForDecomposed).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([UNRELATED])
      const brief = await generateBrief(params())
      expect(newsIdsSentToAnalyst()).toEqual(['1', '2'])
      expect(brief.leads).toEqual([{ title: ROBOT.title, url: ROBOT.url }])
    })

    it('至少一份相關時送 analyst，只附相關的那些', async () => {
      vi.mocked(retrieveForDecomposed).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([UNRELATED, DOC])
      const brief = await generateBrief(params())
      const call = vi.mocked(callAnalystTier1).mock.calls.find(c => c[0].newsId === '3')?.[0]
      expect(call?.retrieved).toEqual([DOC])
      expect(brief.leads).toEqual([])
    })

    it('有內文的新聞照舊附上全部檢索結果', async () => {
      vi.mocked(retrieveForDecomposed).mockResolvedValueOnce([UNRELATED]).mockResolvedValueOnce([UNRELATED, DOC]).mockResolvedValueOnce([])
      await generateBrief(params())
      const retrievedById = Object.fromEntries(vi.mocked(callAnalystTier1).mock.calls.map(c => [c[0].newsId, c[0].retrieved]))
      expect(retrievedById).toEqual({ 1: [UNRELATED], 2: [UNRELATED, DOC] })
    })
  })

  it('有內文的新聞送 analyst 的參數不帶 titleOnly', async () => {
    await generateBrief(params())
    for (const c of vi.mocked(callAnalystTier1).mock.calls)
      expect(c[0]).not.toHaveProperty('titleOnly')
  })

  it('規則關閉時照舊：只有標題的也送 analyst、不帶標記、不輸出線索清單', async () => {
    const brief = await generateBrief({ ...params(), titleOnlyRule: false })
    expect(newsIdsSentToAnalyst()).toEqual(['1', '2', '3'])
    for (const c of vi.mocked(callAnalystTier1).mock.calls)
      expect(c[0]).not.toHaveProperty('titleOnly')
    expect(brief.leads).toBeUndefined()
  })

  // #282：撐不起一段的新聞不寫進詳解，讀者仍要看得到它。
  describe('有送分析但沒寫進任何一段的新聞', () => {
    const narrative = (relatedNewsIds: string[], citationUrls: string[], claimIds: string[] = []) => ({ narrative: { intro: 'i', outro: 'o', sections: [{ heading: 'h', takeaway: null, body: 'b', relatedNewsIds, claimIds, citationUrls }] } }) as never

    it('列進線索，接在只有標題的新聞後面', async () => {
      vi.mocked(callNarrativeWriter).mockResolvedValue(narrative(['1'], []))
      const brief = await generateBrief(params())
      expect(brief.leads).toEqual([{ title: ROBOT.title, url: ROBOT.url }, { title: '官方新聞稿 2', url: 'https://gov.example.com/2' }])
    })

    it('段落引用了它的網址就算寫進去了', async () => {
      vi.mocked(callNarrativeWriter).mockResolvedValue(narrative(['1'], ['https://gov.example.com/2']))
      expect((await generateBrief(params())).leads).toEqual([{ title: ROBOT.title, url: ROBOT.url }])
    })

    // 段落出處只留 3 個網址，被截掉的來源仍是這一段寫到的新聞。
    it('段落的 claim 以它為來源就算寫進去了', async () => {
      vi.mocked(callAnalystTier1).mockImplementation(async p => ({
        primaryImpact: 'p',
        reasoning: 'r',
        claims: [{ id: 'x', kind: 'fact', claimType: 'dated-event', claim: `事件 ${p.newsId}`, evidenceRefs: [{ kind: 'citation', url: p.newsUrl ?? '' }], asOf: '2026-12-01', checks: [] }],
        cascadeChains: [],
      }))
      vi.mocked(callNarrativeWriter).mockResolvedValue(narrative(['1'], [], ['c2']))
      expect((await generateBrief(params())).leads).toEqual([{ title: ROBOT.title, url: ROBOT.url }])
    })

    // 只寫盤面數據的段落沒有新聞可標，不能因此漏列其他沒寫進去的新聞。
    it('段落只寫盤面數據、沒標新聞也沒標 claim 時照樣列', async () => {
      vi.mocked(callNarrativeWriter).mockResolvedValue(narrative([], []))
      expect((await generateBrief(params())).leads?.map(l => l.url)).toEqual([ROBOT.url, ...FULL.map(n => n.url)])
    })

    it('網址不是 http(s) 時不列', async () => {
      vi.mocked(callNarrativeWriter).mockResolvedValue(narrative(['1'], []))
      const news = [FULL[0], { ...FULL[1], url: 'urn:x:2' }] as typeof FULL
      expect((await generateBrief(params(news))).leads).toEqual([])
    })

    // 文章沒產出時全部新聞都不在段落裡，全列成線索會說錯。
    it('文章沒產出時不列', async () => {
      expect((await generateBrief(params())).leads).toEqual([{ title: ROBOT.title, url: ROBOT.url }])
    })
  })
})
