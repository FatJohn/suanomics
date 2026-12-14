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
  briefDate: '2026-12-07',
  marketSnapshot: '- 外資買賣超：-412 億元（2026-12-04、前值 +344 億元、由買轉賣）',
}

// #240 情境一：12/7 影子報告 takeaway 原句。
const WRONG = '外資賣超412億元使前一日的賣壓收斂反轉。'
const RIGHT = '外資賣超412億元，前一筆買超344億元，由買轉賣。'
const BODY_KEEP = '乙'.repeat(300)

beforeEach(() => {
  vi.mocked(callAgent).mockReset()
})

describe('callNarrativeWriter 外資前一筆方向寫反（#240）', () => {
  it('刪掉方向寫反的句子、留下方向正確的句子、不重試', async () => {
    vi.mocked(callAgent).mockResolvedValueOnce({
      intro: `${'甲'.repeat(150)}。`,
      sections: [{ heading: '外資', takeaway: WRONG, body: `${BODY_KEEP}。${WRONG}${RIGHT}`, relatedNewsIds: ['n1'], citationUrls: [URL_A] }],
      outro: `${'丁'.repeat(150)}。`,
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await callNarrativeWriter(PARAMS)
    expect(callAgent).toHaveBeenCalledTimes(1)
    const s = result.narrative?.sections[0]
    expect(s?.takeaway).toBeNull()
    expect(s?.body).toBe(`${BODY_KEEP}。${RIGHT}`)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('foreign flow direction sentences removed=2'))
    warn.mockRestore()
  })

  it('沒有快照時不檢查', async () => {
    vi.mocked(callAgent).mockResolvedValueOnce({
      intro: `${'甲'.repeat(150)}。`,
      sections: [{ heading: '外資', takeaway: WRONG, body: `${BODY_KEEP}。`, relatedNewsIds: ['n1'], citationUrls: [URL_A] }],
      outro: `${'丁'.repeat(150)}。`,
    })
    const { marketSnapshot: _omit, ...noSnapshot } = PARAMS
    const result = await callNarrativeWriter(noSnapshot)
    expect(result.narrative?.sections[0]?.takeaway).toBe(WRONG)
  })

  // 週報回顧整週，句子裡的「前一日」「連續賣超」不一定是快照的前一筆。
  it('週報不檢查', async () => {
    vi.mocked(callAgent).mockResolvedValueOnce({
      intro: `${'甲'.repeat(150)}。`,
      sections: [{ heading: '外資', takeaway: WRONG, body: `${BODY_KEEP}。`, relatedNewsIds: ['n1'], citationUrls: [URL_A] }, { heading: '二', body: `${BODY_KEEP}。`, relatedNewsIds: ['n1'], citationUrls: [URL_A] }],
      outro: `${'丁'.repeat(150)}。`,
    })
    const result = await callNarrativeWriter({ ...PARAMS, reportKind: 'weekend' })
    expect(result.narrative?.sections[0]?.takeaway).toBe(WRONG)
  })
})

// #253：句子其餘部分是對的，只拿掉碼數，不刪整句、不重試。
describe('callNarrativeWriter 升息碼數與快照不符（#253）', () => {
  it('拿掉導言、結論與內文的碼數', async () => {
    vi.mocked(callAgent).mockResolvedValueOnce({
      intro: `Fed 升息 2 碼。${'甲'.repeat(150)}。`,
      sections: [{ heading: '利率', takeaway: 'Fed 升息 2 碼已落地。', body: `${BODY_KEEP}。Fed 升息 2 碼。`, relatedNewsIds: ['n1'], citationUrls: [URL_A] }],
      outro: `${'丁'.repeat(150)}。`,
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await callNarrativeWriter({ ...PARAMS, marketSnapshot: '- 聯邦資金利率目標區間上限：4.25%（2026-12-13、調整前 4%、2026-12-10 起調升 0.25 個百分點、即 1 碼）' })
    expect(callAgent).toHaveBeenCalledTimes(1)
    expect(result.narrative?.intro.startsWith('Fed 升息。')).toBe(true)
    expect(result.narrative?.sections[0]?.takeaway).toBe('Fed 升息已落地。')
    expect(result.narrative?.sections[0]?.body).toBe(`${BODY_KEEP}。Fed 升息。`)
    warn.mockRestore()
  })
})
