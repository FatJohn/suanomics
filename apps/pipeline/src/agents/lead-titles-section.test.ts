import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callAnalystTier1 } from './analyst-tier1.js'
import { callAnalystTier2 } from './analyst-tier2.js'
import { callAgent } from './call-agent.js'
import { appendLeadTitlesSection } from './lead-titles-section.js'
import { callNarrativeWriter } from './narrative-writer.js'
import { callPodcastWriter } from './podcast-writer.js'
import { callSynthesizer } from './synthesizer.js'
import { runViewpointsDebate } from './viewpoints-debate.js'

vi.mock('./call-agent.js')

describe('appendLeadTitlesSection', () => {
  it('列出線索標題並說明用途', () => {
    const lines = ['# 既有內容']
    appendLeadTitlesSection(lines, ['半導體股走強、油價重挫逾 6%'])
    expect(lines).toEqual([
      '# 既有內容',
      '',
      '# 只有標題的新聞（只用來避免寫出與標題矛盾的結論；不當論據、不引用、不補細節）',
      '- 半導體股走強、油價重挫逾 6%',
    ])
  })

  it('沒有線索時不附加', () => {
    const lines = ['# 既有內容']
    appendLeadTitlesSection(lines, [])
    appendLeadTitlesSection(lines, undefined)
    expect(lines).toEqual(['# 既有內容'])
  })
})

describe('線索標題進到每個寫報告的 agent 的素材', () => {
  const leadTitles = ['油價重挫逾 6%']
  const brief = { headline: 'h', summary: 's', citations: [], reasoningChain: [], leads: [{ title: leadTitles[0], url: 'https://news.example.com/1' }] } as never

  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(callAgent).mockRejectedValue(new Error('只看送出的素材'))
  })

  it.each<[string, () => Promise<unknown>]>([
    ['analyst-tier1', () => callAnalystTier1({ newsTitle: 't', newsText: 'x', briefDate: '2026-12-14', decomposed: { primaryEntity: { name: 'n', kind: 'org' }, topicTags: [], cascadeHypotheses: [] }, retrieved: [], leadTitles })],
    ['analyst-tier2', () => callAnalystTier2({ newsTitle: 't', newsText: 'x', parentChain: { chainId: 'c', industry: 'i', mechanism: 'm', nextTierEntities: [] }, retrieved: [], leadTitles })],
    ['synthesizer', () => callSynthesizer({ analystOutputs: [], date: '2026-12-14', leadTitles })],
    ['narrative-writer', () => callNarrativeWriter({ brief, analystOutputs: [], news: [], citations: [], briefDate: '2026-12-14', leadTitles })],
    ['podcast-writer', () => callPodcastWriter({ briefDate: '2026-12-14', brief })],
    ['viewpoints-debate', () => runViewpointsDebate({ thesis: 't', headline: 'h', summary: 's', marketSnapshot: null, cascadeChains: [], leadTitles })],
  ])('%s', async (_, call) => {
    await call().catch(() => {})
    expect(vi.mocked(callAgent).mock.calls.length).toBeGreaterThan(0)
    for (const [, prompt] of vi.mocked(callAgent).mock.calls)
      expect(prompt.userContent).toContain('# 只有標題的新聞（只用來避免寫出與標題矛盾的結論；不當論據、不引用、不補細節）\n- 油價重挫逾 6%')
  })
})
