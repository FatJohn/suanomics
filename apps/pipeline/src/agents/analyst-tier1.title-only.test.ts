import type { CallAnalystTier1Params } from './analyst-tier1.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callAnalystTier1 } from './analyst-tier1.js'
import * as wrapper from './call-agent.js'

vi.mock('./call-agent.js')
vi.mock('../prompts/analyst-tier1.prompt.js', () => ({
  ANALYST_TIER1_SYSTEM_PROMPT: 'TEST_ANALYST_TIER1_SYSTEM_PROMPT',
}))

// 來源條款只允許收標題的新聞：標題只用來點出事件，論據與引用來源只能來自檢索到的文件。
const TITLE = '繼稀土後中國再祭出口管制！這次輪到出貨占全球97%的人形機器人產業'
const NEWS_URL = 'https://news.example.com/robot-export'
const DOC_URL = 'https://doc.example.com/export-control-notice'

const PARAMS: CallAnalystTier1Params = {
  newsTitle: TITLE,
  newsText: TITLE,
  newsId: 'n1',
  newsUrl: NEWS_URL,
  titleOnly: true,
  publishedAt: '2026-11-30T06:00:00Z',
  briefDate: '2026-12-01',
  decomposed: {
    primaryEntity: { name: '中國商務部', kind: 'government' },
    topicTags: ['出口管制'],
    cascadeHypotheses: [{ industry: '機器人', mechanism: '出口管制限縮供給', retrieveQuery: { days: 7 } }],
  },
  retrieved: [
    { id: 'd1', url: DOC_URL, title: '出口管制公告', contentSummary: '自 12 月 29 日起管制部分足式機器人、零組件與軟體出口', entities: [], topicTags: [], fetchedAt: '2026-11-30' },
  ],
}

function chain(url: string, industry = '機器人') {
  return { industry, mechanism: 'm', affectedTickers: [], direction: 'negative', citations: [{ url, title: 't', quote: 'q' }] }
}

describe('callAnalystTier1 只有標題的新聞', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    delete process.env.ANALYST_CLAIMS_ENABLED
  })

  it('user content 標明只有標題、論據只能來自所附文件，主新聞網址不列為可引用來源', async () => {
    vi.mocked(wrapper.callAgent).mockResolvedValue({ primaryImpact: 'x', cascadeChains: [], reasoning: 'r' })
    await callAnalystTier1(PARAMS)
    const userContent = vi.mocked(wrapper.callAgent).mock.calls[0]?.[1].userContent ?? ''
    expect(userContent).not.toContain(NEWS_URL)
    expect(userContent).toMatchSnapshot()
  })

  it('引用主新聞網址的連動鏈被擋下，引用所附文件的照常保留', async () => {
    vi.mocked(wrapper.callAgent).mockResolvedValue({
      primaryImpact: 'x',
      reasoning: 'r',
      cascadeChains: [chain(NEWS_URL, '標題鏈'), chain(DOC_URL, '文件鏈')],
    })
    const out = await callAnalystTier1(PARAMS)
    expect(out.cascadeChains.map(c => c.industry)).toEqual(['文件鏈'])
    expect(out.cascadeChains.flatMap(c => c.citations.map(cit => cit.url))).toEqual([DOC_URL])
  })

  it('沒有任何引用的連動鏈被擋下：撐得起的只有所附文件', async () => {
    vi.mocked(wrapper.callAgent).mockResolvedValue({
      primaryImpact: 'x',
      reasoning: 'r',
      cascadeChains: [{ ...chain(DOC_URL, '無引用鏈'), citations: [] }, chain(DOC_URL, '文件鏈')],
    })
    const out = await callAnalystTier1(PARAMS)
    expect(out.cascadeChains.map(c => c.industry)).toEqual(['文件鏈'])
  })

  it('引用主新聞網址的變形（剝掉幻覺引用後沒剩文件引用）時整條擋下', async () => {
    vi.mocked(wrapper.callAgent).mockResolvedValue({
      primaryImpact: 'x',
      reasoning: 'r',
      cascadeChains: [chain(`${NEWS_URL}/`, '變形網址鏈'), chain(DOC_URL, '文件鏈')],
    })
    const out = await callAnalystTier1({ ...PARAMS, maxFabricationRetries: 1 })
    expect(out.cascadeChains.map(c => c.industry)).toEqual(['文件鏈'])
  })

  it('claim 的引用指向主新聞網址時整條丟掉', async () => {
    process.env.ANALYST_CLAIMS_ENABLED = 'true'
    vi.mocked(wrapper.callAgent).mockResolvedValue({
      primaryImpact: 'x',
      reasoning: 'r',
      cascadeChains: [],
      claims: [
        { kind: 'fact', claimType: 'dated-event', claim: '標題說的事', evidenceRefs: [{ kind: 'citation', url: NEWS_URL }] },
        { kind: 'fact', claimType: 'dated-event', claim: '12 月 29 日起管制', evidenceRefs: [{ kind: 'citation', url: DOC_URL }] },
      ],
    })
    const out = await callAnalystTier1(PARAMS)
    expect(out.claims.map(c => c.claim)).toEqual(['12 月 29 日起管制'])
  })

  it('有內文的新聞仍可引用主新聞網址', async () => {
    vi.mocked(wrapper.callAgent).mockResolvedValue({ primaryImpact: 'x', reasoning: 'r', cascadeChains: [chain(NEWS_URL)] })
    const out = await callAnalystTier1({ ...PARAMS, newsText: '商務部宣布自 12 月 29 日起管制足式機器人出口。', titleOnly: false })
    expect(out.cascadeChains.flatMap(c => c.citations.map(cit => cit.url))).toEqual([NEWS_URL])
  })
})
