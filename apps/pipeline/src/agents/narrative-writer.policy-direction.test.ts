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

// #240 情境二：從 2 年期殖利率與政策利率差距推出方向（影子原檔已不在，依 issue 描述重建）。
const INFERENCE = '美債 2 年期殖利率與聯邦資金利率目標區間期限與資料日不同，相減差距 0.86 個百分點，與政策利率走高的預期方向一致。'
const BODY_KEEP = '乙'.repeat(300)

beforeEach(() => {
  vi.mocked(callAgent).mockReset()
})

describe('callNarrativeWriter 政策方向推論句（#240）', () => {
  it('刪掉從利差推出政策方向的句子、不重試', async () => {
    vi.mocked(callAgent).mockResolvedValueOnce({
      intro: `${'甲'.repeat(150)}。`,
      sections: [{ heading: '利率', takeaway: INFERENCE, body: `${BODY_KEEP}。${INFERENCE}`, relatedNewsIds: ['n1'], citationUrls: [URL_A] }],
      outro: `${'丁'.repeat(150)}。${INFERENCE}`,
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await callNarrativeWriter(PARAMS)
    expect(callAgent).toHaveBeenCalledTimes(1)
    const n = result.narrative
    expect(n?.sections[0]?.body).toBe(`${BODY_KEEP}。`)
    expect(n?.sections[0]?.takeaway).toBeNull()
    expect(n?.outro).toBe(`${'丁'.repeat(150)}。`)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('rate-gap policy sentences removed=3'))
    warn.mockRestore()
  })

  it('刪句會讓段落短於 schema 下限時改為重試，不留下錯的句子', async () => {
    const shortBody = `${'乙'.repeat(200)}。${INFERENCE}`
    const clean = {
      intro: `${'甲'.repeat(150)}。`,
      sections: [{ heading: '利率', body: `${BODY_KEEP}。`, relatedNewsIds: ['n1'], citationUrls: [URL_A] }],
      outro: `${'丁'.repeat(150)}。`,
    }
    vi.mocked(callAgent)
      .mockResolvedValueOnce({ ...clean, sections: [{ ...clean.sections[0], body: shortBody }] })
      .mockResolvedValueOnce(clean)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await callNarrativeWriter(PARAMS)
    expect(callAgent).toHaveBeenCalledTimes(2)
    expect(result.narrative?.sections[0]?.body).toBe(`${BODY_KEEP}。`)
    warn.mockRestore()
  })
})
