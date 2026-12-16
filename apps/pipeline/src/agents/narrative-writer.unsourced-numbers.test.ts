import type { MarketBrief } from '@suanomics/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callAgent } from './call-agent.js'
import { callNarrativeWriter } from './narrative-writer.js'
import { buildSourcePool } from './number-sources.js'

vi.mock('./call-agent.js', async () => {
  const actual = await vi.importActual<typeof import('./call-agent.js')>('./call-agent.js')
  return { ...actual, callAgent: vi.fn() }
})

const URL_A = 'https://example.com/a'
const BRIEF: MarketBrief = {
  headline: 'h',
  summary: 's',
  relatedNews: [],
  affectedIndustries: [],
  relatedETFs: [],
  reasoningChain: ['r1', 'r2'],
  citations: [{ url: URL_A, title: 't', quote: 'q' }],
  disclaimer: '本分析僅供參考、非投資建議、實際投資請諮詢專業人士',
}
const PARAMS = {
  brief: BRIEF,
  analystOutputs: [],
  news: [],
  citations: BRIEF.citations,
  briefDate: '2026-12-15',
  numberSources: buildSourcePool([{ text: '加權指數：37,028 點（+0.58%）', source: { kind: 'series', seriesId: 'taiex-close', asOf: '2026-12-14' } }]),
}
const UNSOURCED = '加權指數單日下跌 5.31%、單週跌幅 10.13%。'
const SOURCED = '加權指數上漲 0.58% 至 37,028 點。'

function output(body: string) {
  return {
    intro: `${'乙'.repeat(130)}。`,
    sections: [{ heading: '台股', body, relatedNewsIds: [], citationUrls: [URL_A] }],
    outro: `${'丙'.repeat(130)}。`,
  }
}

beforeEach(() => {
  vi.mocked(callAgent).mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('callNarrativeWriter 數字出處', () => {
  it('刪句後段落仍夠長時只刪句、不重試', async () => {
    vi.mocked(callAgent).mockResolvedValueOnce(output(`${'甲'.repeat(260)}。${UNSOURCED}${SOURCED}`))
    const r = await callNarrativeWriter(PARAMS)
    expect(callAgent).toHaveBeenCalledTimes(1)
    expect(r.narrative?.sections[0]?.body).toBe(`${'甲'.repeat(260)}。${SOURCED}`)
  })

  it('刪句後段落短於下限時重新產生，發佈的是第二次的完整段落', async () => {
    vi.mocked(callAgent)
      .mockResolvedValueOnce(output(`${'甲'.repeat(240)}。${UNSOURCED}`))
      .mockResolvedValueOnce(output(`${'甲'.repeat(260)}。${SOURCED}`))
    const r = await callNarrativeWriter(PARAMS)
    expect(callAgent).toHaveBeenCalledTimes(2)
    expect(r.narrative?.sections[0]?.body).toBe(`${'甲'.repeat(260)}。${SOURCED}`)
  })

  it('兩次都刪不乾淨時不發佈詳解', async () => {
    vi.mocked(callAgent).mockResolvedValue(output(`${'甲'.repeat(240)}。${UNSOURCED}`))
    const r = await callNarrativeWriter(PARAMS)
    expect(r.narrative).toBeNull()
    expect(r.audit.failed).toBe(true)
  })

  it('沒給素材時不檢查（既有呼叫端行為不變）', async () => {
    const { numberSources: _omit, ...withoutPool } = PARAMS
    vi.mocked(callAgent).mockResolvedValueOnce(output(`${'甲'.repeat(240)}。${UNSOURCED}`))
    const r = await callNarrativeWriter(withoutPool)
    expect(r.narrative?.sections[0]?.body).toContain('10.13%')
  })
})
