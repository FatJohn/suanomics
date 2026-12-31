import type { MarketBrief } from '@suanomics/shared'
import type { CallNarrativeWriterParams } from './narrative-writer.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callAgent } from './call-agent.js'
import { callNarrativeWriter, formatUserContent } from './narrative-writer.js'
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
const PARAMS: CallNarrativeWriterParams = { brief: BRIEF, analystOutputs: [], news: [], citations: BRIEF.citations, briefDate: '2026-12-22' }
const HEADING = '## 反證素材'

// 各欄都貼著 schema 下限：全文 491 字，離舊指示的 1500 字下限很遠。
const SHORT_SINGLE = {
  intro: `${'乙'.repeat(119)}。`,
  sections: [{ heading: '外資現貨與期貨', takeaway: '結論。', body: `${'甲'.repeat(250)}。`, relatedNewsIds: [], citationUrls: [URL_A] }],
  outro: `${'丙'.repeat(119)}。`,
}

beforeEach(() => {
  vi.mocked(callAgent).mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('narrative-writer 的反證素材', () => {
  it('依強弱順序列進素材', () => {
    const out = formatUserContent({ ...PARAMS, counterpoints: ['指數連續收高', '匯率回穩'] }, false)
    expect(out).toContain(HEADING)
    expect(out.indexOf('1. 指數連續收高')).toBeGreaterThan(out.indexOf(HEADING))
    expect(out.indexOf('2. 匯率回穩')).toBeGreaterThan(out.indexOf('1. 指數連續收高'))
  })

  it.each([['沒給', undefined], ['空的', []]])('反證%s時不出現該節，文章照常產出', async (_, counterpoints) => {
    vi.mocked(callAgent).mockResolvedValueOnce(SHORT_SINGLE)
    const r = await callNarrativeWriter({ ...PARAMS, ...(counterpoints ? { counterpoints } : {}) })
    expect(vi.mocked(callAgent).mock.calls[0]?.[1].userContent).not.toContain(HEADING)
    expect(r.narrative).not.toBeNull()
  })

  it('文章改寫反證時寫出沒有出處的數字，該句照樣刪掉', async () => {
    const body = `${'甲'.repeat(250)}。不過加權指數單週上漲 10.13%。加權指數收在 37,028 點。`
    vi.mocked(callAgent).mockResolvedValueOnce({ ...SHORT_SINGLE, sections: [{ ...SHORT_SINGLE.sections[0], body }] })
    const r = await callNarrativeWriter({ ...PARAMS, counterpoints: ['加權指數收在 37,028 點'], numberSources: buildSourcePool([{ text: '加權指數：37,028 點', source: null }]) })
    expect(r.narrative?.sections[0]?.body).toBe(`${'甲'.repeat(250)}。加權指數收在 37,028 點。`)
  })
})

describe('只有一條主線的報告', () => {
  it('一段、全文不到 500 字，一次就通過、不重試', async () => {
    vi.mocked(callAgent).mockResolvedValueOnce(SHORT_SINGLE)
    const r = await callNarrativeWriter(PARAMS)
    expect(callAgent).toHaveBeenCalledTimes(1)
    expect(r.narrative?.sections).toHaveLength(1)
    expect(r.audit.failed).toBe(false)
  })
})
