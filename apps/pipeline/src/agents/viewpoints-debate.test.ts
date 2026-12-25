import type { EvidenceClaim } from '@suanomics/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as wrapper from './call-agent.js'
import { DailyCostLimitExceededError, LlmAccountError } from './cost-gate.js'
import { buildSourcePool } from './number-sources.js'
import { runCounterpoints } from './viewpoints-debate.js'

vi.mock('./call-agent.js')

const PARAMS = {
  thesis: '今日主線由 AI 算力與利率拉鋸主導',
  headline: 'h',
  summary: 's',
  marketSnapshot: null,
  cascadeChains: [],
}

const llm = vi.mocked(wrapper.callAgent)
function mockPoints(...points: string[]) {
  llm.mockResolvedValueOnce({ points } as never)
}

describe('runCounterpoints', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('只呼叫一次 viewpoints-debate，依模型給的順序回傳反證', async () => {
    mockPoints('反證一', ' 反證二 ')
    expect(await runCounterpoints(PARAMS)).toEqual(['反證一', '反證二'])
    expect(llm.mock.calls.map(c => c[0])).toEqual(['viewpoints-debate'])
  })

  it('claim ledger 與收盤時間框架都進素材', async () => {
    mockPoints('反證一')
    const claim: EvidenceClaim = { id: 'c18', kind: 'fact', claimType: 'named-number', claim: '費城半導體指數收於12,098點。', evidenceRefs: [], asOf: '2026-08-11', checks: [] }
    await runCounterpoints({ ...PARAMS, claimLedger: [claim], marketCloseFraming: '前一交易日（11/25）的台股收盤缺資料' })
    const content = llm.mock.calls[0]?.[1]?.userContent
    expect(content).toContain('[c18]')
    expect(content).toContain('12,098')
    expect(content).toContain('前一交易日（11/25）的台股收盤缺資料')
  })

  it('只剩一則合格的反證也回傳', async () => {
    mockPoints('佈局科技股', '反證二')
    expect(await runCounterpoints(PARAMS)).toEqual(['反證二'])
  })

  // 2026-08-12 A/B 觀察到的真實產出，當時通過了 compliance gate 與 schema。
  it('亂碼的反證不交給寫文章的步驟', async () => {
    mockPoints('成由攥䍕挧攥萱刑甘成甥、嘐瀕外資售日買超台股達903.08億元。', '反證二')
    expect(await runCounterpoints(PARAMS)).toEqual(['反證二'])
  })

  it('超過 4 則時保留最強的前 4 則，先濾掉違規的再截', async () => {
    mockPoints('反證1', '佈局科技股', '反證2', '反證3', '反證4', '反證5')
    expect(await runCounterpoints(PARAMS)).toEqual(['反證1', '反證2', '反證3', '反證4'])
  })

  describe('數字出處', () => {
    const numberSources = buildSourcePool([{ text: '加權指數：37,028 點（+0.58%）', source: null }])

    it('數字對不上當天素材的反證整則丟掉並留下紀錄', async () => {
      mockPoints('加權指數單週下跌 10.13%，和反彈的判斷不符', '加權指數收在 37,028 點，和承壓的判斷不符')
      expect(await runCounterpoints({ ...PARAMS, numberSources })).toEqual(['加權指數收在 37,028 點，和承壓的判斷不符'])
      const logged = vi.mocked(console.warn).mock.calls.map(c => String(c[0])).find(s => s.includes('counterpoint_unsourced_numbers'))
      expect(JSON.parse(logged ?? '{}')).toMatchObject({ removed: [{ numbers: [10.13] }] })
    })

    // 差值只能由同一句的兩個數字算出；整則一起查會放行第二句憑空的 40。
    it('一則有兩句時逐句檢查', async () => {
      const pool = buildSourcePool([{ text: '外資買超 120 億元，投信買超 80 億元', source: null }])
      mockPoints('外資買超 120 億元、投信買超 80 億元。自營商賣超 40 億元。')
      expect(await runCounterpoints({ ...PARAMS, numberSources: pool })).toEqual([])
    })

    it('沒給素材時不檢查', async () => {
      mockPoints('加權指數單週下跌 10.13%')
      expect(await runCounterpoints(PARAMS)).toHaveLength(1)
    })
  })

  // #253
  it('升息碼數與快照不符時拿掉碼數', async () => {
    mockPoints('Fed 升息 2 碼推升資金成本')
    expect(await runCounterpoints({ ...PARAMS, marketSnapshot: '- 聯邦資金利率目標區間上限：4.25%（2026-12-13、調整前 4%、2026-12-10 起調升 0.25 個百分點、即 1 碼）' })).toEqual(['Fed 升息推升資金成本'])
  })

  it('反證全被濾掉時留下則數紀錄', async () => {
    mockPoints('佈局科技股')
    expect(await runCounterpoints(PARAMS)).toEqual([])
    expect(vi.mocked(console.warn).mock.calls.map(c => c[0])).toContain('{"event":"counterpoints","received":1,"kept":0}')
  })

  it('呼叫失敗時回空陣列，不往外丟', async () => {
    llm.mockRejectedValue(new Error('llm 500'))
    expect(await runCounterpoints(PARAMS)).toEqual([])
  })

  it.each([new DailyCostLimitExceededError(1, 2), new LlmAccountError('billing')])('花費閘與帳務錯誤往外丟：%s', async (err) => {
    llm.mockRejectedValue(err)
    await expect(runCounterpoints(PARAMS)).rejects.toBe(err)
  })
})
