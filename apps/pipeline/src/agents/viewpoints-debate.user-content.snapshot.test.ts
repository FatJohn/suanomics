import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as wrapper from './call-agent.js'
import { runCounterpoints } from './viewpoints-debate.js'

vi.mock('./call-agent.js')

const PARAMS = {
  thesis: '今日主線由 AI 算力與利率拉鋸主導',
  headline: 'AI 資本支出加速、利率預期分歧',
  summary: '半導體資本支出上修、市場對降息時點看法分歧',
  marketSnapshot: null,
  cascadeChains: [],
}

const llm = vi.mocked(wrapper.callAgent)

describe('viewpoints-debate user content snapshot', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    llm.mockResolvedValue({ points: ['反證一'] } as never)
  })

  it('有 claim ledger', async () => {
    await runCounterpoints({ ...PARAMS, claimLedger: [{ id: 'c18', kind: 'fact', claimType: 'named-number', claim: '2026年8月11日費城半導體指數收於12,098點。', evidenceRefs: [], asOf: '2026-08-11', checks: [] }] })
    expect(llm.mock.calls[0]?.[1]?.userContent).toMatchSnapshot()
  })

  it('沒有 claim ledger', async () => {
    await runCounterpoints(PARAMS)
    expect(llm.mock.calls[0]?.[1]?.userContent).toMatchSnapshot()
  })
})
