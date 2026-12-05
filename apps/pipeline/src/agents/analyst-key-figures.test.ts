import type { RetrievedArticle } from './types.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TWSE_EXPORT_BODY, TWSE_EXPORT_SUMMARY } from './__fixtures__/twse-export-press-release.js'
import { callAnalystTier1 } from './analyst-tier1.js'
import { callAnalystTier2 } from './analyst-tier2.js'
import * as wrapper from './call-agent.js'
import { keyFiguresFor } from './key-figures.js'

vi.mock('./call-agent.js')

const VALID_LLM_OUT = { primaryImpact: 'x', cascadeChains: [], reasoning: 'r' }

// 與 retriever 回傳同形：證交所出口新聞稿，摘要只有總出口，產品別數字由 keyFiguresFor 從正文補。
const TWSE_DOC: RetrievedArticle = {
  id: 'twse-1',
  url: 'https://www.twse.com.tw/zh/about/news/news/content.html?abc',
  title: '國際AI投資前景正向 臺灣產業成長動能延續',
  contentSummary: TWSE_EXPORT_SUMMARY,
  keyFigures: keyFiguresFor('twse-announcements', TWSE_EXPORT_BODY, TWSE_EXPORT_SUMMARY),
  entities: [],
  topicTags: [],
  fetchedAt: '2026-11-18T21:01:41.959Z',
}

function userContent(): string {
  return String(vi.mocked(wrapper.callAgent).mock.calls[0]?.[1]?.userContent ?? '')
}

function expectProductYoy(content: string): void {
  expect(content).toContain('資通與視聽產品')
  expect(content).toContain('72.9%')
}

describe('analyst 素材含 corpus 正文的產品別年增率（#212）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(wrapper.callAgent).mockResolvedValue(VALID_LLM_OUT)
  })

  it('tier1 的可引用來源', async () => {
    await callAnalystTier1({
      newsTitle: '輝達高層人事異動',
      newsText: '輝達宣布高層人事調整。',
      briefDate: '2026-12-01',
      decomposed: {
        primaryEntity: { name: '輝達', kind: 'company' },
        topicTags: ['AI'],
        cascadeHypotheses: [{ industry: 'AI 伺服器', mechanism: '需求預期', retrieveQuery: { days: 7 } }],
      },
      retrieved: [TWSE_DOC],
    })
    expectProductYoy(userContent())
  })

  it('tier2 的 retriever 素材', async () => {
    await callAnalystTier2({
      newsTitle: '輝達高層人事異動',
      newsText: '輝達宣布高層人事調整。',
      parentChain: { chainId: 't1-0', industry: 'AI 伺服器', mechanism: '需求預期', nextTierEntities: ['廣達'] },
      retrieved: [TWSE_DOC],
    })
    expectProductYoy(userContent())
  })
})
