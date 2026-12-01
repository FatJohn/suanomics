import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callAnalystTier2 } from './analyst-tier2.js'
import * as wrapper from './call-agent.js'

vi.mock('./call-agent.js')

const TITLE = '繼稀土後中國再祭出口管制！這次輪到出貨占全球97%的人形機器人產業'
const PARAMS = {
  newsTitle: TITLE,
  newsText: TITLE,
  parentChain: { chainId: 't1-0', industry: '機器人', mechanism: 'm', nextTierEntities: ['減速機'] },
  retrieved: [{ id: 'd', url: 'https://doc.example.com/a', title: '公告', contentSummary: '12 月 29 日起管制', entities: [], topicTags: [], fetchedAt: '2026-11-30' }],
}

// 來源條款只允許收標題：二階分析也不能把標題當內文。
describe('callAnalystTier2 只有標題的新聞', () => {
  beforeEach(() => vi.resetAllMocks())

  it('內文段改標明只有標題，不把標題當內文', async () => {
    vi.mocked(wrapper.callAgent).mockResolvedValue({ primaryImpact: 'x', reasoning: 'r', cascadeChains: [] })
    await callAnalystTier2({ ...PARAMS, titleOnly: true })
    const uc = vi.mocked(wrapper.callAgent).mock.calls[0]?.[1].userContent ?? ''
    expect(uc).not.toContain(`## 內文:\n${TITLE}`)
    expect(uc).toContain('只有標題')
  })

  it('有內文時照舊', async () => {
    vi.mocked(wrapper.callAgent).mockResolvedValue({ primaryImpact: 'x', reasoning: 'r', cascadeChains: [] })
    await callAnalystTier2({ ...PARAMS, newsText: '內文' })
    expect(vi.mocked(wrapper.callAgent).mock.calls[0]?.[1].userContent ?? '').toContain('## 內文:\n內文')
  })
})
