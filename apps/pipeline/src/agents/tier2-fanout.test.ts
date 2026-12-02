import type { CascadeChain } from './types.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as analystMod from './analyst.js'
import { DailyCostLimitExceededError, LlmAccountError } from './cost-gate.js'
import * as retrieverMod from './retriever.js'
import { runTier2Fanout, stampTier1 } from './tier2-fanout.js'

vi.mock('./analyst.js')
vi.mock('./retriever.js')

describe('runTier2Fanout 只有標題的新聞', () => {
  beforeEach(() => vi.resetAllMocks())

  it('把 titleOnly 傳給 callAnalystTier2', async () => {
    vi.mocked(retrieverMod.retrieveArticles).mockResolvedValue([
      { id: '1', url: 'https://example.com/a', title: 't', contentSummary: null, entities: [], topicTags: [], fetchedAt: '2026-06-13' },
    ])
    vi.mocked(analystMod.callAnalystTier2).mockResolvedValue({ primaryImpact: 'p', cascadeChains: [], claims: [], reasoning: 'r' })
    const tier1 = stampTier1([{ industry: 'i', mechanism: 'm', affectedTickers: [], direction: 'neutral', citations: [], nextTierEntities: ['ASML'] } as CascadeChain])
    const aliases = { formToCanonical: new Map(), canonicalToAliases: new Map() }
    await runTier2Fanout({ news: { title: 'T', text: 'T', titleOnly: true }, tier1Chains: tier1, reportDate: '2026-06-12', aliases })
    await runTier2Fanout({ news: { title: 'T', text: 'B' }, tier1Chains: tier1, reportDate: '2026-06-12', aliases })
    expect(vi.mocked(analystMod.callAnalystTier2).mock.calls[0]?.[0].titleOnly).toBe(true)
    expect(vi.mocked(analystMod.callAnalystTier2).mock.calls[1]?.[0]).not.toHaveProperty('titleOnly')
  })
})

describe('runTier2Fanout 只有標題的新聞沒有文件引用的二階鏈', () => {
  beforeEach(() => vi.resetAllMocks())

  it('只有標題時擋掉沒有引用的二階鏈，有內文時照舊標成推測', async () => {
    vi.mocked(retrieverMod.retrieveArticles).mockResolvedValue([
      { id: '1', url: 'https://example.com/a', title: 't', contentSummary: null, entities: [], topicTags: [], fetchedAt: '2026-06-13' },
    ])
    const chain = (industry: string, urls: string[]) => ({ industry, mechanism: 'm', affectedTickers: [], direction: 'neutral' as const, citations: urls.map(url => ({ url, title: 't', quote: 'q' })) })
    vi.mocked(analystMod.callAnalystTier2).mockResolvedValue({ primaryImpact: 'p', claims: [], reasoning: 'r', cascadeChains: [chain('無引用', []), chain('有文件', ['https://example.com/a'])] })
    const tier1 = stampTier1([{ industry: 'i', mechanism: 'm', affectedTickers: [], direction: 'neutral', citations: [], nextTierEntities: ['ASML'] } as CascadeChain])
    const aliases = { formToCanonical: new Map(), canonicalToAliases: new Map() }
    const titleOnly = await runTier2Fanout({ news: { title: 'T', text: 'T', titleOnly: true }, tier1Chains: tier1, reportDate: '2026-06-12', aliases })
    const full = await runTier2Fanout({ news: { title: 'T', text: 'B' }, tier1Chains: tier1, reportDate: '2026-06-12', aliases })
    expect(titleOnly.map(c => c.industry)).toEqual(['有文件'])
    expect(full.map(c => [c.industry, c.speculative ?? false])).toEqual([['無引用', true], ['有文件', false]])
  })
})

describe('runTier2Fanout marketSnapshot pass-through', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('forwards marketSnapshot to callAnalystTier2', async () => {
    vi.mocked(retrieverMod.retrieveArticles).mockResolvedValue([
      { id: '1', url: 'https://example.com/a', title: 't', contentSummary: null, entities: [], topicTags: [], fetchedAt: '2026-06-13' },
    ])
    vi.mocked(analystMod.callAnalystTier2).mockResolvedValue({ primaryImpact: 'p', cascadeChains: [], claims: [], reasoning: 'r' })
    const tier1: CascadeChain[] = stampTier1([{
      industry: 'i',
      mechanism: 'm',
      affectedTickers: [],
      direction: 'neutral',
      citations: [],
      nextTierEntities: ['ASML'],
    } as CascadeChain])
    await runTier2Fanout({
      news: { title: 'T', text: 'B' },
      tier1Chains: tier1,
      reportDate: '2026-06-12',
      aliases: { formToCanonical: new Map(), canonicalToAliases: new Map() },
      marketSnapshot: '## 今日市場數據',
      onCallRecord: () => {},
    })
    expect(vi.mocked(analystMod.callAnalystTier2).mock.calls[0]?.[0]?.marketSnapshot).toBe('## 今日市場數據')
    // ★ 二階檢索窗的上界也錨在報告日。釘的是**值**不只是「有傳」——
    //   改成 `taipeiDateOf(new Date())` 時這行要紅，補產舊報告才不會靜默用今天的窗。
    expect(vi.mocked(retrieverMod.retrieveArticles).mock.calls[0]?.[0]?.reportDate).toBe('2026-06-12')
  })

  it('花費閘例外不被降級吞掉', async () => {
    vi.mocked(retrieverMod.retrieveArticles).mockResolvedValue([
      { id: '1', url: 'https://example.com/a', title: 't', contentSummary: null, entities: [], topicTags: [], fetchedAt: '2026-06-13' },
    ])
    vi.mocked(analystMod.callAnalystTier2).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    const tier1 = stampTier1([{ industry: 'i', mechanism: 'm', affectedTickers: [], direction: 'neutral', citations: [], nextTierEntities: ['台積電'] }])
    await expect(runTier2Fanout({ news: { title: 't', text: 'x' }, tier1Chains: tier1, reportDate: '2026-06-13' })).rejects.toBeInstanceOf(DailyCostLimitExceededError)
  })

  it('帳務錯誤同樣穿透：花費閘例外不被降級吞掉', async () => {
    vi.mocked(retrieverMod.retrieveArticles).mockResolvedValue([
      { id: '1', url: 'https://example.com/a', title: 't', contentSummary: null, entities: [], topicTags: [], fetchedAt: '2026-06-13' },
    ])
    vi.mocked(analystMod.callAnalystTier2).mockRejectedValue(new LlmAccountError('billing'))
    const tier1 = stampTier1([{ industry: 'i', mechanism: 'm', affectedTickers: [], direction: 'neutral', citations: [], nextTierEntities: ['台積電'] }])
    await expect(runTier2Fanout({ news: { title: 't', text: 'x' }, tier1Chains: tier1, reportDate: '2026-06-13' })).rejects.toBeInstanceOf(LlmAccountError)
  })
})
