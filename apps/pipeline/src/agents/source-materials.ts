import type { CascadeChain } from '@suanomics/shared'
import type { MarketContext } from '../ingest/market-data/context.js'
import type { SourceMaterial, SourcePool } from './number-sources.js'
import type { RetrievedArticle } from './types.js'
import { anchorValues, buildSourcePool, snapshotMaterials } from './number-sources.js'

// 哪些東西算數字的出處（#264）。不收近三日報告、analyst 的推理與 claim、synthesizer 的輸出：那些是模型寫的。

type MarketSources = Pick<MarketContext, 'snapshotBlock' | 'calendarBlock' | 'officialBlock' | 'seriesAnchors'>

export function newsMaterial(n: { url: string, title: string, text?: string | null }): SourceMaterial {
  return { text: `${n.title}\n${n.text ?? ''}`, source: { kind: 'news', url: n.url, title: n.title } }
}

/** 快照、行事曆、官方公告，加上程式產生的說明文字（休市統整、收盤時間框架）。 */
export function marketSourcePool(market: MarketSources, programTexts: readonly (string | null | undefined)[], materials: readonly SourceMaterial[]): SourcePool {
  return buildSourcePool([
    ...snapshotMaterials(market.snapshotBlock, market.seriesAnchors),
    { text: [market.calendarBlock, market.officialBlock, ...programTexts].filter(t => t).join('\n'), source: null },
    ...materials,
  ], anchorValues(market.seriesAnchors))
}

export interface BriefSourceInputs {
  news: readonly { url: string, title: string, text: string }[]
  retrieved: readonly (readonly RetrievedArticle[])[]
  citations: readonly { url: string, title: string, quote: string }[]
  chains: readonly CascadeChain[]
  leadTitles: readonly string[]
  // 已過濾成只剩有出處數字的故事線區塊。
  storylineBlock: string | null
}

/** narrative 階段的素材：當天新聞、檢索到的文章、引文（含各條連動鏈自己的引文）、線索標題與故事線區塊。 */
export function briefSourceMaterials(p: BriefSourceInputs): SourceMaterial[] {
  return [
    ...p.news.map(newsMaterial),
    ...p.retrieved.flat().map(a => newsMaterial({ url: a.url, title: a.title, text: [a.contentSummary, ...(a.keyFigures ?? [])].join('\n') })),
    ...[...p.citations, ...p.chains.flatMap(c => c.citations)].map(c => newsMaterial({ url: c.url, title: c.title, text: c.quote })),
    { text: p.leadTitles.join('\n'), source: null },
    { text: p.storylineBlock ?? '', source: null, byModel: true },
  ]
}
