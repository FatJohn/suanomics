import type { CascadeChain, MarketBrief } from '@suanomics/shared'
import { INDUSTRY_CITATIONS_SYSTEM_PROMPT } from '../prompts/industry-citations.prompt.js'
import { INDUSTRY_CITATIONS_USER_TEXT } from '../prompts/industry-citations.user-content.js'
import { callAgent } from './call-agent.js'
import { CostGateError } from './cost-gate.js'
import { IndustryCitationsResponse } from './response-schemas.js'

type Industry = MarketBrief['affectedIndustries'][number]

interface Candidate { url: string, title: string, quotes: string[], mechanisms: string[] }
interface Target { industry: Industry, candidates: Candidate[] }

export interface AttachIndustryCitationsParams {
  industries: Industry[]
  /** 已由 chain-grouper 標上 forceGroup 的鏈。 */
  chains: CascadeChain[]
  citations: MarketBrief['citations']
}

function candidatesFor(name: string, p: AttachIndustryCitationsParams): Candidate[] {
  const titles = new Map(p.citations.map(c => [c.url, c.title]))
  const own = p.chains.filter(c => c.forceGroup === name)
  return [...new Set(own.flatMap(c => c.citations.map(cit => cit.url)))].flatMap((url) => {
    const title = titles.get(url)
    if (title === undefined)
      return []
    // 摘錄取所有鏈的：同一來源在別的產業常摘到另一段，理由用的數字可能在那裡。
    const quotes = new Set(p.chains.flatMap(c => c.citations).filter(cit => cit.url === url).map(cit => cit.quote))
    const mechanisms = new Set(own.filter(c => c.citations.some(cit => cit.url === url)).map(c => c.mechanism))
    return [{ url, title, quotes: [...quotes], mechanisms: [...mechanisms] }]
  })
}

// 至少三位數且帶小數的數字；整數、日期與 5.1% 這類短數字容易巧合相同，不採計。
function distinctiveNumbers(text: string): Set<string> {
  return new Set((text.match(/(?<![\d.,])\d[\d,]*\.\d+(?![\d.])/g) ?? [])
    .map(n => n.replaceAll(',', ''))
    .filter(n => n.length > 3))
}

// 模型偶爾漏判數字完全相同的來源，這裡補回。只看標題與摘錄：論述是分析寫的，不能證明數字出自這則來源。
function sharesNumber(reasoning: string, c: Candidate): boolean {
  const inSource = distinctiveNumbers([c.title, ...c.quotes].join('\n'))
  return [...distinctiveNumbers(reasoning)].some(n => inSource.has(n))
}

function buildUserContent(targets: Target[]): string {
  return targets.map(({ industry, candidates }) => [
    INDUSTRY_CITATIONS_USER_TEXT.industryHeading(industry.name),
    INDUSTRY_CITATIONS_USER_TEXT.reasoning(industry.reasoning),
    INDUSTRY_CITATIONS_USER_TEXT.sourcesHeading,
    ...candidates.flatMap((c, i) => [`${i + 1}. ${c.title}`, ...c.quotes.map(INDUSTRY_CITATIONS_USER_TEXT.quote), ...c.mechanisms.map(INDUSTRY_CITATIONS_USER_TEXT.mechanism)]),
  ].join('\n')).join('\n\n')
}

/**
 * 替每個產業的理由標上實際用到的來源（`citationUrls`）。
 *
 * 歸到同一產業的鏈會引用順帶提到或無關的新聞（#255），所以鏈的引用只當候選，由模型逐則核對。
 * 來源有英文新聞稿、理由是中文，字面比對不可靠。
 *
 * 這一步不阻擋 brief：失敗就不標 `citationUrls`，讀者面當成沒有出處，不退回未核對的候選。
 */
export async function attachIndustryCitations(p: AttachIndustryCitationsParams): Promise<Industry[]> {
  const targets = p.industries
    .filter(i => i.reasoning.trim() !== '')
    .map(industry => ({ industry, candidates: candidatesFor(industry.name, p) }))
    .filter(t => t.candidates.length > 0)

  const urlsByName = new Map<string, string[]>()
  if (targets.length > 0) {
    try {
      const { results } = await callAgent('industry-citations', { systemPrompt: INDUSTRY_CITATIONS_SYSTEM_PROMPT, userContent: buildUserContent(targets) }, IndustryCitationsResponse)
      for (const { industry, candidates } of targets) {
        const used = new Set(results.filter(r => r.industry === industry.name).flatMap(r => r.sources))
        urlsByName.set(industry.name, candidates.filter((c, i) => used.has(i + 1) || sharesNumber(industry.reasoning, c)).map(c => c.url))
      }
    }
    catch (err) {
      if (err instanceof CostGateError)
        throw err
      console.warn(`[industry-citations] 核對失敗，產業理由不附出處：${err instanceof Error ? err.message : String(err)}`)
      return p.industries
    }
  }
  return p.industries.map(i => ({ ...i, citationUrls: urlsByName.get(i.name) ?? [] }))
}
