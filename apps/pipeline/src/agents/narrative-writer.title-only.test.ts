import type { MarketBrief } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { formatUserContent } from './narrative-writer.js'

const BRIEF: MarketBrief = {
  headline: 'h',
  summary: 's',
  relatedNews: [],
  affectedIndustries: [],
  relatedETFs: [],
  reasoningChain: ['r'],
  citations: [],
  disclaimer: '本分析僅供參考、非投資建議、實際投資請諮詢專業人士',
}
const TITLE = '繼稀土後中國再祭出口管制！這次輪到出貨占全球97%的人形機器人產業'
const analyst = { newsId: 'n1', primaryImpact: 'p', reasoning: 'r', cascadeChains: [], claims: [] }

// 只有標題的新聞送進 narrative 時，標題不能再被標成內文摘錄，否則模型又把標題當論據。
describe('narrative-writer 只有標題的新聞', () => {
  it('不把標題當 Text excerpt，改標明只有標題、論據以 analyst 結果與引用來源為準', () => {
    const out = formatUserContent({
      brief: BRIEF,
      analystOutputs: [analyst],
      news: [{ id: 'n1', title: TITLE, url: 'https://news.example.com/1', text: TITLE, publishedAt: null, titleOnly: true }],
      citations: [],
      briefDate: '2026-12-01',
    }, false)
    expect(out).not.toContain(`Text excerpt: ${TITLE}`)
    expect(out).toContain('只有標題')
  })

  it('有內文的新聞照舊帶 Text excerpt', () => {
    const out = formatUserContent({
      brief: BRIEF,
      analystOutputs: [analyst],
      news: [{ id: 'n1', title: 't', url: 'https://news.example.com/1', text: '內文', publishedAt: null }],
      citations: [],
      briefDate: '2026-12-01',
    }, false)
    expect(out).toContain('Text excerpt: 內文')
  })
})
