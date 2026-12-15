import type { Narrative } from '@suanomics/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stripUnsourcedNumberSentences } from './narrative-number-sources.js'
import { buildSourcePool } from './number-sources.js'

const POOL = buildSourcePool([{ text: '加權指數：37,028 點（2026-12-14、前值 36,814 點、+214 點 / +0.58%）', source: { kind: 'series', seriesId: 'taiex-close', asOf: '2026-12-14' } }])
const CTX = { date: '2026-12-15', attempt: 1 }
const SOURCED = '12/14 加權指數上漲 0.58% 至 37,028 點。'
const UNSOURCED = '前一個交易日加權指數單日下跌 5.31%、單週跌幅 10.13%。'
const FILL = '甲'.repeat(260)

function narrative(over: Partial<Narrative['sections'][number]> = {}, intro = `${'乙'.repeat(130)}。`): Narrative {
  return {
    intro,
    sections: [{ heading: '台股', takeaway: null, body: `${FILL}。${SOURCED}`, relatedNewsIds: [], claimIds: [], citationUrls: ['https://example.com/a'], ...over }],
    outro: `${'丙'.repeat(130)}。`,
  }
}

const logs: string[] = []
afterEach(() => {
  logs.length = 0
  vi.restoreAllMocks()
})
function captureWarn(): void {
  vi.spyOn(console, 'warn').mockImplementation((m: unknown) => {
    logs.push(String(m))
  })
}

describe('stripUnsourcedNumberSentences', () => {
  it('數字都有來源的句子不刪，也不印 log', () => {
    captureWarn()
    const n = narrative()
    expect(stripUnsourcedNumberSentences(n, POOL, CTX)).toEqual(n)
    expect(logs).toEqual([])
  })

  it('刪掉數字沒有來源的句子，留下有來源的句子，並印出可統計的 JSON', () => {
    captureWarn()
    const out = stripUnsourcedNumberSentences(narrative({ body: `${FILL}。${UNSOURCED}${SOURCED}` }), POOL, CTX)
    expect(out.sections[0]?.body).toBe(`${FILL}。${SOURCED}`)
    expect(JSON.parse(logs[0] ?? '')).toEqual({
      event: 'narrative_unsourced_numbers',
      date: '2026-12-15',
      attempt: 1,
      retry: false,
      removed: [{ field: 'narrative', sentence: UNSOURCED, numbers: [5.31, 10.13] }],
      tooShort: [],
      headings: [],
    })
  })

  it('刪句後段落短於長度下限時丟錯，交給重試，不發佈殘缺段落', () => {
    captureWarn()
    const n = narrative({ body: `${'甲'.repeat(240)}。${UNSOURCED}` })
    expect(() => stripUnsourcedNumberSentences(n, POOL, CTX)).toThrow(/unsourced numbers cannot be removed/)
    expect(JSON.parse(logs[0] ?? '')).toMatchObject({ retry: true, tooShort: [{ sentence: UNSOURCED, numbers: [5.31, 10.13] }] })
  })

  it('intro 刪句後短於下限也丟錯', () => {
    captureWarn()
    expect(() => stripUnsourcedNumberSentences(narrative({}, `${'乙'.repeat(110)}。${UNSOURCED}`), POOL, CTX)).toThrow()
  })

  it('小標有沒來源的數字時丟錯重試', () => {
    captureWarn()
    expect(() => stripUnsourcedNumberSentences(narrative({ heading: '台股單週跌 10.13%' }), POOL, CTX)).toThrow()
    expect(JSON.parse(logs[0] ?? '')).toMatchObject({ retry: true, headings: [{ field: 'sections.0.heading', numbers: [10.13] }] })
  })
})
