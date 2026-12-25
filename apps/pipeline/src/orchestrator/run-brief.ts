import type { BriefLead, EvidenceClaim, MarketBrief, Narrative } from '@suanomics/shared'
import type { AnalystOutput, DecomposerOutput, NewsItem, RetrievedArticle } from '../agents/types.js'
import type { MarketContext } from '../ingest/market-data/context.js'
import type { DailyProgress, RunStage } from './daily.js'
import type { BriefNews, EditorStageResult } from './editor-stage.js'
import { buildClaimLedger, hasBodyBeyondTitle } from '@suanomics/shared'
import { callAnalystTier1 } from '../agents/analyst.js'
import { tagChainForceGroups } from '../agents/chain-grouper.js'
import { renumberChainsAcrossNews } from '../agents/chain-ids.js'
import { DailyCostLimitExceededError, LlmAccountError } from '../agents/cost-gate.js'
import { callDecomposer } from '../agents/decomposer.js'
import { filterRelevantToEvent } from '../agents/event-relevance.js'
import { attachIndustryCitations } from '../agents/industry-citations.js'
import { buildMarketCloseFraming } from '../agents/market-close-framing.js'
import { buildMarketClosureBlock } from '../agents/market-closure.js'
import { callNarrativeWriter } from '../agents/narrative-writer.js'
import { dropWrongRateSteps } from '../agents/rate-steps.js'
import { retrieveForDecomposed } from '../agents/retrieve-for-decomposed.js'
import { briefSourceMaterials, marketSourcePool } from '../agents/source-materials.js'
import { callSynthesizer } from '../agents/synthesizer.js'
import { runTier2Fanout, stampTier1 } from '../agents/tier2-fanout.js'
import { runCounterpoints } from '../agents/viewpoints-debate.js'
import { assembleDailyBrief, isHttpUrl } from '../brief/assemble.js'
import { FANOUT, fanoutSettled } from './fanout.js'

const MIN_NEWS_FOR_BRIEF = 2

export interface GenerateBriefParams {
  date: string
  news: BriefNews[]
  market: MarketContext
  editor: EditorStageResult
  stage: RunStage
  progress: DailyProgress
  // A/B 的對照組（影子報告）關掉 corpus 檢索；預設開。
  retrieveCorpus?: boolean
  // 只有標題的新聞不當推論依據（#173）；預設開，影子報告的對照組關掉。
  titleOnlyRule?: boolean
}

interface Decomposed { news: NewsItem, decomposed: DecomposerOutput }

function toNewsItem(n: BriefNews, titleOnlyRule: boolean): NewsItem {
  // 判準與 corpus enrich、來源健康檢查同一支：text 沒有超出標題的資訊就是只有標題。
  const titleOnly = titleOnlyRule && !hasBodyBeyondTitle(n.title, n.text)
  return { ...n, id: String(n.id), ...(titleOnly ? { titleOnly: true } : {}) }
}

interface SplitLeads { analyzable: Decomposed[], retrieved: RetrievedArticle[][], leads: BriefLead[] }

// 只有標題、又沒檢索到相關文件的新聞沒有任何可當論據的素材，只列成線索，不送分析。
// 檢索到的若是這則新聞自己（corpus 也只存了標題），一樣不算文件，否則 analyst 拿到的可引用來源與擋下規則對不上。
function splitLeads(survived: Decomposed[], retrieved: RetrievedArticle[][]): SplitLeads {
  const out: SplitLeads = { analyzable: [], retrieved: [], leads: [] }
  survived.forEach((s, i) => {
    const titleOnly = s.news.titleOnly === true
    const all = retrieved[i] ?? []
    const candidates = titleOnly ? all.filter(d => d.url !== s.news.url) : all
    const docs = titleOnly ? filterRelevantToEvent(s.decomposed, candidates) : all
    if (docs.length < candidates.length)
      console.warn(`[brief] 只有標題的新聞 news=${s.news.id} 檢索 ${candidates.length} 份，與事件相關 ${docs.length} 份`)
    if (titleOnly && docs.length === 0) {
      if (isHttpUrl(s.news.url))
        out.leads.push({ title: s.news.title, url: s.news.url })
      else
        console.warn(`[brief] 只有標題的新聞 news=${s.news.id} 沒有文件、網址不是 http(s)，不分析也不列線索`)
      return
    }
    out.analyzable.push(s)
    out.retrieved.push(docs)
  })
  return out
}

function reasonText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

// 逐則累積，花費閘中途觸發時已付費的結果才不會隨整階段失敗遺失。同則重寫時取代舊值。
function recordAnalyst(progress: DailyProgress, output: AnalystOutput): void {
  progress.analystOutputs = [...(progress.analystOutputs ?? []).filter(a => a.newsId !== output.newsId), output]
}

async function decomposeNews(news: NewsItem[], progress: DailyProgress): Promise<Decomposed[]> {
  const settled = await fanoutSettled(news, FANOUT.decomposer, async (n) => {
    const decomposed = await callDecomposer({ newsTitle: n.title, newsText: n.text, newsId: n.id })
    progress.decomposed = [...(progress.decomposed ?? []), { newsId: n.id, decomposed }]
    return decomposed
  })
  const survived: Decomposed[] = []
  settled.forEach((res, i) => {
    const item = news[i]
    if (item && res.status === 'fulfilled')
      survived.push({ news: item, decomposed: res.value })
    else if (res.status === 'rejected')
      console.warn(`[brief] decomposer 失敗 news=${item?.id}：${reasonText(res.reason)}`)
  })
  if (survived.length < MIN_NEWS_FOR_BRIEF)
    throw new Error(`decomposer 存活新聞不足（${survived.length} < ${MIN_NEWS_FOR_BRIEF}）`)
  return survived
}

async function retrieveCorpusDocs(survived: Decomposed[], date: string, enabled: boolean): Promise<Awaited<ReturnType<typeof retrieveForDecomposed>>[]> {
  if (!enabled)
    return survived.map(() => [])
  const settled = await fanoutSettled(survived, FANOUT.retrieve, s => retrieveForDecomposed(s.decomposed, date))
  return settled.map(r => (r.status === 'fulfilled' ? r.value : []))
}

async function analyzeNews(
  items: Decomposed[],
  retrieved: Awaited<ReturnType<typeof retrieveForDecomposed>>[],
  date: string,
  market: MarketContext,
  marketCloseFraming: string | null,
  progress: DailyProgress,
  retrieveCorpus: boolean,
  leadTitles: string[],
): Promise<AnalystOutput[]> {
  const settled = await fanoutSettled(items, FANOUT.tier1, async ({ news, decomposed }, i) => {
    const tier1 = dropWrongRateSteps(await callAnalystTier1({
      newsTitle: news.title,
      newsText: news.text,
      newsId: news.id,
      newsUrl: news.url,
      ...(news.titleOnly === true ? { titleOnly: true } : {}),
      publishedAt: news.publishedAt,
      briefDate: date,
      decomposed,
      retrieved: retrieved[i] ?? [],
      marketSnapshot: market.snapshotBlock,
      leadTitles,
      marketCloseFraming,
      citableSeries: market.citableSeries,
      seriesAnchors: market.seriesAnchors,
    }), market.snapshotBlock)
    const tier1Chains = stampTier1(tier1.cascadeChains)
    recordAnalyst(progress, { ...tier1, cascadeChains: tier1Chains, newsId: news.id })
    // tier2 的素材全靠 corpus 檢索，關掉 corpus 時整段不跑，否則對照組仍帶 corpus 產的鏈。
    const tier2Chains = !retrieveCorpus ? [] : dropWrongRateSteps(await runTier2Fanout({ news: { title: news.title, text: news.text, id: news.id, ...(news.titleOnly === true ? { titleOnly: true } : {}) }, tier1Chains, reportDate: date, marketSnapshot: market.snapshotBlock, leadTitles }), market.snapshotBlock)
    const output = { ...tier1, cascadeChains: [...tier1Chains, ...tier2Chains] }
    recordAnalyst(progress, { ...output, newsId: news.id })
    return output
  })
  const outputs: AnalystOutput[] = []
  settled.forEach((res, i) => {
    const newsId = items[i]?.news.id ?? ''
    if (res.status === 'fulfilled')
      // LLM 可能回不同 id，強制對齊才能讓 relatedNews 依 id 解析得到。
      outputs.push({ ...res.value, newsId })
    else
      console.warn(`[brief] analyst 失敗 news=${newsId}：${reasonText(res.reason)}`)
  })
  if (outputs.length < MIN_NEWS_FOR_BRIEF)
    throw new Error(`analyst 產出不足（${outputs.length} < ${MIN_NEWS_FOR_BRIEF}）`)
  return renumberChainsAcrossNews(outputs)
}

// 不用 Promise.all：它在第一個 reject 就返回，其餘 LLM 呼叫會在 run 收尾後繼續計費且不進統計。
async function settleFinalize<A, B>(calls: [Promise<A>, Promise<B>]): Promise<[A, B]> {
  const results = await Promise.allSettled(calls)
  const rejected = results.filter(r => r.status === 'rejected').map(r => r.reason as unknown)
  const firstError = rejected.find(e => e instanceof LlmAccountError) ?? rejected.find(e => e instanceof DailyCostLimitExceededError) ?? rejected[0]
  if (rejected.length > 0)
    throw firstError
  return Promise.all(calls)
}

// 撐不起一段的新聞不寫進詳解（#282），改列線索，讀者才看得到選了它。文章沒產出時無從判斷，不列。
// 有段落既沒標新聞也沒標 claim 時同樣不列：硬列會把寫過的新聞說成沒寫。
function unplacedNews(analyzable: Decomposed[], narrative: Narrative | null, claims: readonly EvidenceClaim[]): BriefLead[] {
  if (!narrative || narrative.sections.some(s => s.relatedNewsIds.length === 0 && s.claimIds.length === 0))
    return []
  // citationUrls 每段只留 3 個，被截掉的來源要從 claim 找回來。
  const claimUrls = new Map(claims.map(c => [c.id, c.evidenceRefs.flatMap(ref => ref.kind === 'citation' ? [ref.url] : [])] as const))
  const placed = new Set(narrative.sections.flatMap(s => [...s.relatedNewsIds, ...s.citationUrls, ...s.claimIds.flatMap(id => claimUrls.get(id) ?? [])]))
  return analyzable
    .filter(({ news }) => !placed.has(news.id) && !placed.has(news.url) && isHttpUrl(news.url))
    .map(({ news }) => ({ title: news.title, url: news.url }))
}

export async function generateBrief(p: GenerateBriefParams): Promise<MarketBrief> {
  const { date, market, editor, stage, progress } = p
  const marketCloseFraming = buildMarketCloseFraming(market.taiexCloseDate, date)
  const titleOnlyRule = p.titleOnlyRule !== false
  const news: NewsItem[] = p.news.map(n => toNewsItem(n, titleOnlyRule))

  const survived = await stage('decompose', () => decomposeNews(news, progress))
  const { analyzable, retrieved, leads } = splitLeads(survived, await stage('retrieve', () => retrieveCorpusDocs(survived, date, p.retrieveCorpus !== false)))
  const leadTitles = leads.map(l => l.title)
  const analystOutputs = await stage('analyst', () => analyzeNews(analyzable, retrieved, date, market, marketCloseFraming, progress, p.retrieveCorpus !== false, leadTitles))
  progress.analystOutputs = analystOutputs

  const synth = dropWrongRateSteps(await stage('synthesize', () => callSynthesizer({
    analystOutputs,
    date,
    marketSnapshot: market.snapshotBlock,
    leadTitles,
    marketCloseFraming,
    continuityHint: editor.continuityHint,
  })), market.snapshotBlock)

  const mergedChains = analystOutputs.flatMap(a => a.cascadeChains)
  const claimLedger = buildClaimLedger(analystOutputs.map(a => a.claims))
  const assembled = assembleDailyBrief({
    synth,
    analystOutputs,
    selectedNewsById: new Map(analyzable.map(s => [s.news.id, { title: s.news.title, url: s.news.url }] as const)),
    cascadeChains: mergedChains,
    ...(editor.selection?.dailyThesis ? { dailyThesis: editor.selection.dailyThesis } : {}),
  })
  progress.brief = assembled
  const thesis = assembled.dailyThesis

  const finalized: NonNullable<DailyProgress['finalize']> = {}
  progress.finalize = finalized
  const [narrative, { groupedChains, industries }] = await stage('finalize', () => {
    const numberSources = marketSourcePool(market, [buildMarketClosureBlock(date), marketCloseFraming], briefSourceMaterials({
      news: p.news,
      retrieved,
      citations: assembled.citations,
      chains: mergedChains,
      leadTitles,
      storylineBlock: editor.storylineBlock,
    }))
    const writeNarrative = async () => {
      let counterpoints: string[] = []
      if (thesis) {
        counterpoints = await runCounterpoints({ thesis, headline: assembled.headline, summary: assembled.summary, marketSnapshot: market.snapshotBlock, leadTitles, marketCloseFraming, cascadeChains: mergedChains, claimLedger: claimLedger.claims, numberSources })
        finalized.counterpoints = counterpoints
      }
      const result = await callNarrativeWriter({
        brief: assembled,
        analystOutputs,
        news: analyzable.map(s => s.news),
        citations: assembled.citations,
        calendarBlock: market.calendarBlock,
        officialBlock: market.officialBlock,
        storylineBlock: editor.storylineBlock,
        briefDate: date,
        closureBlock: buildMarketClosureBlock(date),
        marketCloseFraming,
        marketSnapshot: market.snapshotBlock,
        leadTitles,
        claimLedger: claimLedger.claims,
        numberSources,
        counterpoints,
        ...(editor.selection?.mainThemes ? { mainThemes: editor.selection.mainThemes } : {}),
        ...(thesis ? { dailyThesis: thesis } : {}),
      })
      finalized.narrative = result
      return result
    }
    return settleFinalize([
      writeNarrative(),
      tagChainForceGroups({ chains: assembled.cascadeChains ?? [], forceNames: assembled.affectedIndustries.map(i => i.name) }).then(async (groupedChains) => {
        finalized.groupedChains = groupedChains
        const industries = await attachIndustryCitations({ industries: assembled.affectedIndustries, chains: groupedChains, citations: assembled.citations })
        finalized.industries = industries
        return { groupedChains, industries }
      }),
    ])
  })

  return {
    ...assembled,
    affectedIndustries: industries,
    cascadeChains: groupedChains,
    narrative: narrative.narrative ?? null,
    newsTitlesById: Object.fromEntries(analyzable.map(s => [s.news.id, s.news.title])),
    dataFreshness: market.dataFreshness,
    calendarEvents: market.calendarEvents,
    calendarCoverage: market.calendarCoverage,
    claimLedger: claimLedger.claims,
    ...(titleOnlyRule ? { leads: [...leads, ...unplacedNews(analyzable, narrative.narrative, claimLedger.claims)] } : {}),
  }
}
