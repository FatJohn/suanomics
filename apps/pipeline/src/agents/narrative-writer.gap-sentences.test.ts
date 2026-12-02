import type { MarketBrief } from '@suanomics/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callAgent } from './call-agent.js'
import { callNarrativeWriter } from './narrative-writer.js'

vi.mock('./call-agent.js', async () => {
  const actual = await vi.importActual<typeof import('./call-agent.js')>('./call-agent.js')
  return { ...actual, callAgent: vi.fn() }
})

const URL_A = 'https://example.com/a'
const URL_B = 'https://example.com/b'
const BRIEF: MarketBrief = {
  headline: 'h',
  summary: 's',
  relatedNews: [],
  affectedIndustries: [],
  relatedETFs: [],
  reasoningChain: ['r1', 'r2'],
  citations: [
    { url: URL_A, title: 't', quote: 'q' },
    { url: URL_B, title: 't', quote: 'q' },
  ],
  disclaimer: '本分析僅供參考、非投資建議、實際投資請諮詢專業人士',
}
const PARAMS = {
  brief: BRIEF,
  analystOutputs: [{ newsId: 'n1', primaryImpact: 'p', reasoning: 'r', cascadeChains: [], claims: [] }],
  news: [{ id: 'n1', title: 't', url: 'https://news.example.com/1', text: 't', publishedAt: null, titleOnly: true }],
  citations: BRIEF.citations,
  briefDate: '2026-12-01',
}

const GAP = '兩則都只有標題，關稅細節與生效時點素材都沒有涵蓋。'
// 被刪的句子帶著「根據」引述：刪句後段落的出處仍以 section 的 citationUrls 為準，不跟著變。
const CITED_GAP = '根據路透報導，法案內容與時程同樣未揭露。'
const BODY_KEEP = '乙'.repeat(300)

beforeEach(() => {
  vi.mocked(callAgent).mockReset()
})

describe('callNarrativeWriter 缺口句', () => {
  it('詳解含缺口句時刪掉該句、不重試，段落與引用仍合 schema', async () => {
    vi.mocked(callAgent).mockResolvedValueOnce({
      intro: `${'甲'.repeat(150)}。${GAP}`,
      sections: [{ heading: '關稅', body: `${BODY_KEEP}。${CITED_GAP}${'丙'.repeat(10)}。`, relatedNewsIds: ['n1'], citationUrls: [URL_A, URL_B] }],
      outro: `${'丁'.repeat(150)}。`,
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await callNarrativeWriter(PARAMS)
    expect(callAgent).toHaveBeenCalledTimes(1)
    expect(result.audit.failed).toBe(false)
    const n = result.narrative
    expect(n?.intro).toBe(`${'甲'.repeat(150)}。`)
    expect(n?.sections[0]?.body).toBe(`${BODY_KEEP}。${'丙'.repeat(10)}。`)
    expect(n?.sections[0]?.citationUrls).toEqual([URL_A, URL_B])
    expect(JSON.stringify(n)).not.toMatch(/只有標題|未揭露|沒有涵蓋/)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('gap sentences removed=2'))
    warn.mockRestore()
  })

  it('刪句會讓段落短於 schema 下限時保留原段、不重試，narrative 不因此消失', async () => {
    const shortBody = `${'乙'.repeat(200)}。${'素材沒有涵蓋'.repeat(10)}。`
    vi.mocked(callAgent).mockResolvedValueOnce({
      intro: `${'甲'.repeat(150)}。`,
      sections: [{ heading: '關稅', body: shortBody, relatedNewsIds: ['n1'], citationUrls: [URL_A] }],
      outro: `${'丁'.repeat(150)}。`,
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await callNarrativeWriter(PARAMS)
    expect(callAgent).toHaveBeenCalledTimes(1)
    expect(result.narrative?.sections[0]?.body).toBe(shortBody)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('gap sentences kept (field would fall under schema min)=1'))
    warn.mockRestore()
  })
})
