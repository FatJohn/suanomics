import type { DailyProgress, RunStage, StageName } from './daily.js'
import type { GenerateBriefParams } from './run-brief.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callAnalystTier1 } from '../agents/analyst.js'
import { tagChainForceGroups } from '../agents/chain-grouper.js'
import { DailyCostLimitExceededError, LlmAccountError } from '../agents/cost-gate.js'
import { callDecomposer } from '../agents/decomposer.js'
import { attachIndustryCitations } from '../agents/industry-citations.js'
import { callNarrativeWriter } from '../agents/narrative-writer.js'
import { checkSentence } from '../agents/number-sources.js'
import { retrieveForDecomposed } from '../agents/retrieve-for-decomposed.js'
import { callSynthesizer } from '../agents/synthesizer.js'
import { runTier2Fanout } from '../agents/tier2-fanout.js'
import { runCounterpoints } from '../agents/viewpoints-debate.js'
import { assembleDailyBrief } from '../brief/assemble.js'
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
vi.mock('../brief/assemble.js')
vi.mock('../agents/tier2-fanout.js', () => ({ stampTier1: (c: unknown) => c, runTier2Fanout: vi.fn() }))

const NEWS = [1, 2, 3].map(id => ({ id, title: `t${id}`, url: `https://e.com/${id}`, text: 'x', publishedAt: null }))

function params(): { p: GenerateBriefParams, stages: StageName[] } {
  const stages: StageName[] = []
  const stage: RunStage = (name, run) => {
    stages.push(name)
    return run()
  }
  const progress: DailyProgress = { completedStages: [] }
  return {
    stages,
    p: {
      date: '2026-11-09',
      news: NEWS,
      market: EMPTY_MARKET_CONTEXT,
      editor: { news: NEWS, selection: null, storyline: null, storylineBlock: null, continuityHint: null },
      stage,
      progress,
    },
  }
}

const decomposed = { primaryEntity: { name: 'a', kind: 'b' }, topicTags: [], cascadeHypotheses: [] }
const analyst = { primaryImpact: 'p', cascadeChains: [], reasoning: 'r', claims: [] }

describe('generateBrief', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(callDecomposer).mockResolvedValue(decomposed)
    vi.mocked(retrieveForDecomposed).mockResolvedValue([])
    vi.mocked(callAnalystTier1).mockResolvedValue(analyst)
    vi.mocked(runTier2Fanout).mockResolvedValue([])
    vi.mocked(attachIndustryCitations).mockImplementation(async p => p.industries)
  })

  it('單則 decomposer 失敗只少該則，後續只分析存活的新聞', async () => {
    vi.mocked(callDecomposer).mockRejectedValueOnce(new Error('bad'))
    vi.mocked(callSynthesizer).mockRejectedValue(new Error('stop-here'))
    await expect(generateBrief(params().p)).rejects.toThrow('stop-here')
    expect(callAnalystTier1).toHaveBeenCalledTimes(2)
  })

  it('跨新聞的 chainId 不撞號，二階鏈仍指向同則新聞的父鏈', async () => {
    const chain = { industry: 'i', mechanism: 'm', affectedTickers: [], direction: 'neutral' as const, citations: [] }
    vi.mocked(callAnalystTier1).mockResolvedValue({ ...analyst, cascadeChains: [{ ...chain, chainId: 't1-0', tier: 1 }] })
    vi.mocked(runTier2Fanout).mockResolvedValue([{ ...chain, chainId: 't2-0', tier: 2, parentChainId: 't1-0' }])
    vi.mocked(callSynthesizer).mockRejectedValue(new Error('stop-here'))
    const { p } = params()
    await expect(generateBrief(p)).rejects.toThrow('stop-here')
    const chains = (p.progress.analystOutputs ?? []).flatMap(a => a.cascadeChains)
    expect(new Set(chains.map(c => c.chainId)).size).toBe(6)
    expect(chains.map(c => c.parentChainId)).toEqual([undefined, 't1-0', undefined, 't1-1', undefined, 't1-2'])
  })

  it('retrieveCorpus 為 false 時不查 corpus，analyst 拿到空的檢索結果', async () => {
    vi.mocked(retrieveForDecomposed).mockResolvedValue([{ url: 'u' }] as never)
    vi.mocked(callSynthesizer).mockRejectedValue(new Error('stop-here'))
    const { p, stages } = params()
    await expect(generateBrief({ ...p, retrieveCorpus: false })).rejects.toThrow('stop-here')
    expect(retrieveForDecomposed).not.toHaveBeenCalled()
    expect(vi.mocked(callAnalystTier1).mock.calls.map(c => c[0].retrieved)).toEqual([[], [], []])
    expect(stages).toContain('retrieve')
    // tier2 只靠 corpus 檢索產鏈，關掉 corpus 時整段不跑。
    expect(runTier2Fanout).not.toHaveBeenCalled()
  })

  it('預設照常查 corpus', async () => {
    vi.mocked(callSynthesizer).mockRejectedValue(new Error('stop-here'))
    await expect(generateBrief(params().p)).rejects.toThrow('stop-here')
    expect(retrieveForDecomposed).toHaveBeenCalledTimes(3)
  })

  it('存活新聞不足 2 則時中止', async () => {
    vi.mocked(callDecomposer).mockRejectedValue(new Error('bad'))
    await expect(generateBrief(params().p)).rejects.toThrow('存活新聞不足')
  })

  it('analyst 扇出的花費閘例外不被當成單則失敗', async () => {
    vi.mocked(callAnalystTier1).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const { p, stages } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(stages).toEqual(['decompose', 'retrieve', 'analyst'])
  })

  it('synthesize 觸發花費閘時 analyst 產出已進 progress', async () => {
    vi.mocked(callSynthesizer).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(p.progress.analystOutputs).toHaveLength(3)
    expect(p.progress.analystOutputs?.map(a => a.newsId)).toEqual(['1', '2', '3'])
  })

  it('analyst 中途觸發花費閘時，已完成的單則結果仍進 progress', async () => {
    vi.mocked(callAnalystTier1).mockResolvedValueOnce(analyst).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(p.progress.analystOutputs?.map(a => a.newsId)).toEqual(['1'])
  })

  describe('反證先於文章', () => {
    beforeEach(() => {
      vi.mocked(callSynthesizer).mockResolvedValue({} as never)
      vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', dailyThesis: '主軸', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
      vi.mocked(tagChainForceGroups).mockResolvedValue([])
      vi.mocked(callNarrativeWriter).mockResolvedValue({ narrative: null } as never)
    })

    it('反證交給寫文章的步驟，兩邊拿到同一份數字素材，報告不含正反觀點', async () => {
      vi.mocked(runCounterpoints).mockResolvedValue(['反證一'])
      const { p } = params()
      const brief = await generateBrief(p)
      const narrativeParams = vi.mocked(callNarrativeWriter).mock.calls[0]?.[0]
      expect(narrativeParams?.counterpoints).toEqual(['反證一'])
      expect(narrativeParams?.numberSources).toBeDefined()
      expect(vi.mocked(runCounterpoints).mock.calls[0]?.[0].numberSources).toBe(narrativeParams?.numberSources)
      expect(brief).not.toHaveProperty('viewpoints')
      expect(p.progress.finalize?.counterpoints).toEqual(['反證一'])
    })

    it('反方步驟沒有產出時文章照常產出', async () => {
      const narrative = { intro: 'i', sections: [], outro: 'o' }
      vi.mocked(runCounterpoints).mockResolvedValue([])
      vi.mocked(callNarrativeWriter).mockResolvedValue({ narrative } as never)
      expect((await generateBrief(params().p)).narrative).toEqual(narrative)
    })

    it('反方步驟觸發花費閘時往外丟，不再呼叫寫文章的步驟', async () => {
      vi.mocked(runCounterpoints).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
      await expect(generateBrief(params().p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
      expect(callNarrativeWriter).not.toHaveBeenCalled()
    })

    it('沒有主軸時不找反證，文章照常產出', async () => {
      vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
      await generateBrief(params().p)
      expect(runCounterpoints).not.toHaveBeenCalled()
      expect(callNarrativeWriter).toHaveBeenCalledTimes(1)
    })
  })

  // #264：檢索到的文章、各條連動鏈的引文與故事線區塊都算數字出處；近三日報告與 analyst 推理不算。
  it('narrative 拿到的數字素材含檢索文章、連動鏈引文與故事線區塊', async () => {
    const chain = { industry: 'i', mechanism: '推論 77.7%', affectedTickers: [], direction: 'neutral', citations: [{ url: 'https://c.com', title: 'c', quote: '出口年增 58.9%' }] }
    vi.mocked(retrieveForDecomposed).mockResolvedValue([{ id: 'a', url: 'https://r.com', title: 'r', contentSummary: '支出 2.397 兆美元', keyFigures: ['年增 53%'], entities: [], topicTags: [], fetchedAt: '' }])
    vi.mocked(callAnalystTier1).mockResolvedValue({ ...analyst, reasoning: '推論 66.6%', cascadeChains: [chain] } as never)
    vi.mocked(callSynthesizer).mockResolvedValue({} as never)
    vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
    vi.mocked(tagChainForceGroups).mockResolvedValue([])
    vi.mocked(callNarrativeWriter).mockResolvedValue({ narrative: null } as never)
    const { p } = params()
    await generateBrief({ ...p, editor: { ...p.editor, storylineBlock: '先前：加權收 36,814 點' } })
    const pool = vi.mocked(callNarrativeWriter).mock.calls[0]?.[0].numberSources
    if (!pool)
      throw new Error('narrative 沒拿到 numberSources')
    expect(checkSentence('出口年增 58.9%，支出 2.397 兆美元、年增 53%，加權 36,814 點。', pool).unsourced).toEqual([])
    expect(checkSentence('推論 66.6%、77.7%。', pool).unsourced).toEqual([66.6, 77.7])
  })

  // #255：出處要等連動鏈歸好產業才有候選可以核對。
  it('用歸組後的鏈核對產業出處，核對結果寫進報告', async () => {
    const industry = { name: '半導體業', direction: 'negative', confidence: 'low', reasoning: 'r' }
    const grouped = [{ industry: 'i', forceGroup: '半導體業' }]
    const citations = [{ url: 'https://e.com/1', title: 't', quote: 'q' }]
    vi.mocked(callSynthesizer).mockResolvedValue({} as never)
    vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations, affectedIndustries: [industry], cascadeChains: [{ industry: 'i' }] } as never)
    vi.mocked(tagChainForceGroups).mockResolvedValue(grouped as never)
    vi.mocked(callNarrativeWriter).mockResolvedValue({ narrative: null } as never)
    vi.mocked(attachIndustryCitations).mockResolvedValue([{ ...industry, citationUrls: ['https://e.com/1'] }] as never)
    const { p } = params()
    const brief = await generateBrief(p)
    expect(attachIndustryCitations).toHaveBeenCalledWith({ industries: [industry], chains: grouped, citations })
    expect(brief.affectedIndustries[0]?.citationUrls).toEqual(['https://e.com/1'])
    expect(p.progress.finalize).toMatchObject({ groupedChains: grouped, industries: brief.affectedIndustries })
  })

  it('核對產業出處觸發花費閘時往外丟，已完成的歸組結果留在 progress', async () => {
    const grouped = [{ industry: 'i', forceGroup: null }]
    vi.mocked(callSynthesizer).mockResolvedValue({} as never)
    vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
    vi.mocked(tagChainForceGroups).mockResolvedValue(grouped as never)
    vi.mocked(callNarrativeWriter).mockResolvedValue({ narrative: null } as never)
    vi.mocked(attachIndustryCitations).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(p.progress.finalize).toEqual({ narrative: { narrative: null }, groupedChains: grouped })
  })

  it('finalize 帳務錯誤與花費閘例外同時出現時丟帳務錯誤', async () => {
    vi.mocked(callSynthesizer).mockResolvedValue({} as never)
    vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
    vi.mocked(tagChainForceGroups).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    vi.mocked(callNarrativeWriter).mockRejectedValue(new LlmAccountError('billing'))
    await expect(generateBrief(params().p)).rejects.toBeInstanceOf(LlmAccountError)
  })

  it('finalize 觸發花費閘時等在途呼叫收尾才往外丟', async () => {
    let narrativeDone = false
    vi.mocked(callSynthesizer).mockResolvedValue({} as never)
    vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
    vi.mocked(tagChainForceGroups).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    vi.mocked(callNarrativeWriter).mockImplementation(async () => {
      await new Promise(r => setTimeout(r, 10))
      narrativeDone = true
      return { narrative: null } as never
    })
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(narrativeDone).toBe(true)
    expect(p.progress.brief).toMatchObject({ headline: 'h' })
    expect(p.progress.finalize).toEqual({ narrative: { narrative: null } })
  })

  it('帳務錯誤同樣穿透：finalize 觸發花費閘時等在途呼叫收尾才往外丟', async () => {
    let narrativeDone = false
    vi.mocked(callSynthesizer).mockResolvedValue({} as never)
    vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
    vi.mocked(tagChainForceGroups).mockRejectedValue(new LlmAccountError('billing'))
    vi.mocked(callNarrativeWriter).mockImplementation(async () => {
      await new Promise(r => setTimeout(r, 10))
      narrativeDone = true
      return { narrative: null } as never
    })
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(LlmAccountError)
    expect(narrativeDone).toBe(true)
    expect(p.progress.brief).toMatchObject({ headline: 'h' })
    expect(p.progress.finalize).toEqual({ narrative: { narrative: null } })
  })

  it('finalize 同時有一般錯誤與花費閘時優先回報花費閘', async () => {
    vi.mocked(callSynthesizer).mockResolvedValue({} as never)
    vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
    vi.mocked(callNarrativeWriter).mockRejectedValue(new Error('narrative'))
    vi.mocked(tagChainForceGroups).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    await expect(generateBrief(params().p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
  })

  it('decompose 完成後的產出進 progress', async () => {
    vi.mocked(callAnalystTier1).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(p.progress.decomposed?.map(d => d.newsId)).toEqual(['1', '2', '3'])
  })

  it('decompose 中途觸發花費閘時，已完成的單則結果仍進 progress', async () => {
    vi.mocked(callDecomposer).mockResolvedValueOnce(decomposed).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(p.progress.decomposed).toEqual([{ newsId: '1', decomposed }])
  })

  it('tier2 觸發花費閘時，該則 tier1 結果仍進 progress', async () => {
    vi.mocked(runTier2Fanout).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(p.progress.analystOutputs?.map(a => a.newsId)).toEqual(['1', '2', '3'])
  })

  it('tier2 完成後以含二階的結果取代同則 tier1，不重複累積', async () => {
    const t2 = { industry: 'x' } as never
    vi.mocked(runTier2Fanout).mockResolvedValue([t2])
    vi.mocked(callSynthesizer).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const { p } = params()
    await expect(generateBrief(p)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(p.progress.analystOutputs).toHaveLength(3)
    expect(p.progress.analystOutputs?.[0]?.cascadeChains).toEqual([t2])
  })

  // #253：升息碼數與快照不符時，在進到下一個 agent 與報告之前拿掉。
  it('analyst、tier2 與 synthesizer 的升息碼數與快照不符時，拿掉碼數', async () => {
    const chain = { industry: 'i', mechanism: 'Fed 升息 2 碼推升資金成本', affectedTickers: [], direction: 'neutral' as const, citations: [] }
    vi.mocked(callAnalystTier1).mockResolvedValue({ ...analyst, reasoning: 'Fed 升息 2 碼。', cascadeChains: [chain] })
    vi.mocked(runTier2Fanout).mockResolvedValue([chain])
    vi.mocked(callSynthesizer).mockResolvedValue({ headline: 'Fed 升息 2 碼，美股重挫' } as never)
    vi.mocked(assembleDailyBrief).mockImplementation(() => {
      throw new Error('stop-here')
    })
    const { p } = params()
    await expect(generateBrief({ ...p, market: { ...EMPTY_MARKET_CONTEXT, snapshotBlock: '- 聯邦資金利率目標區間上限：4.25%（2026-12-13、調整前 4%、2026-12-10 起調升 0.25 個百分點、即 1 碼）' } })).rejects.toThrow('stop-here')
    const synthInput = vi.mocked(callSynthesizer).mock.calls[0]?.[0].analystOutputs[0]
    expect(synthInput?.reasoning).toBe('Fed 升息。')
    expect(synthInput?.cascadeChains.map(c => c.mechanism)).toEqual(['Fed 升息推升資金成本', 'Fed 升息推升資金成本'])
    expect(vi.mocked(assembleDailyBrief).mock.calls[0]?.[0].synth.headline).toBe('Fed 升息，美股重挫')
  })

  describe('休市後第一個交易日的統整指示傳給 narrative-writer', () => {
    function stubFinalize(): void {
      vi.mocked(callSynthesizer).mockResolvedValue({} as never)
      vi.mocked(assembleDailyBrief).mockReturnValue({ headline: 'h', summary: 's', citations: [], affectedIndustries: [], cascadeChains: [] } as never)
      vi.mocked(callNarrativeWriter).mockResolvedValue({ narrative: null } as never)
      vi.mocked(tagChainForceGroups).mockResolvedValue([])
    }

    it('週一（09-14）帶上統整週末的 closureBlock', async () => {
      stubFinalize()
      const { p } = params()
      await generateBrief({ ...p, date: '2026-09-14' })
      expect(vi.mocked(callNarrativeWriter).mock.calls[0]?.[0].closureBlock).toContain('9/12（六）至 9/13（日）')
    })

    it('一般交易日（09-15）不帶 closureBlock', async () => {
      stubFinalize()
      const { p } = params()
      await generateBrief({ ...p, date: '2026-09-15' })
      expect(vi.mocked(callNarrativeWriter).mock.calls[0]?.[0].closureBlock ?? null).toBeNull()
    })
  })
})
