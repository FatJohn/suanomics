import type { SeriesAnchor } from '@suanomics/shared'
import type { z } from 'zod'
import type { CitableSeries } from '../ingest/market-data/snapshot.js'
import type { LlmCallRecord } from './call-agent.js'
import type { AnalystOutput, CascadeChain, DecomposerOutput, RetrievedArticle } from './types.js'
import { ANALYST_TIER1_SYSTEM_PROMPT } from '../prompts/analyst-tier1.prompt.js'
import { ANALYST_TIER1_USER_TEXT } from '../prompts/analyst-tier1.user-content.js'
import { CLAIMS_PROMPT_SECTION, claimsEnabled, normalizeClaims, renderCitableSeriesSection } from './analyst-claims.js'
import { normalizeForAnalystSchema } from './analyst-shared.js'
import { callAgent } from './call-agent.js'
import { appendLeadTitlesSection } from './lead-titles-section.js'
import { appendMarketSnapshotSection } from './market-snapshot-section.js'
import { relativeDayLabel } from './relative-time.js'
import { AnalystTier1Response, AnalystTier1WithClaimsResponse } from './response-schemas.js'
import { AnalystOutputSchema } from './types.js'

function isHttpUrl(s: string): boolean {
  try {
    const { protocol } = new URL(s)
    return protocol === 'http:' || protocol === 'https:'
  }
  catch {
    return false
  }
}

export interface CallAnalystTier1Params {
  newsTitle: string
  newsText: string
  newsId?: string
  // 主新聞真 url：當作可引用來源（daily-brief 路徑帶入、single-news 路徑可不帶）
  newsUrl?: string
  // 來源條款只允許收標題：標題只點出事件，論據與引用來源只能來自 retrieved，主新聞網址不可引用。
  titleOnly?: boolean
  // 時間框架：主新聞發布時間（UTC ISO）+ 報告日 D（'YYYY-MM-DD'）。供標注相對時間。
  publishedAt?: string | null
  // 報告日（台北曆日）必填：它會流進 EvidenceClaim 的 asOf，
  // 從前這裡有個回退到台北當日的預設，讓 analyze 路徑安靜地把 asOf 綁到執行時刻。
  briefDate: string
  decomposed: DecomposerOutput
  retrieved: RetrievedArticle[]
  priorChains?: CascadeChain[]
  marketSnapshot?: string | null
  // 只列在線索區、沒有送分析的新聞標題；缺或空則略過
  leadTitles?: readonly string[]
  // 市場收盤時間框架 block（台股結構化錨）；orchestrator 注入、缺則略過
  marketCloseFraming?: string | null
  // 可掛 series evidenceRef 的序列（seriesId + asOf）。
  // 只在 ANALYST_CLAIMS_ENABLED=true 時進 prompt；缺或空則整段略過。
  citableSeries?: readonly CitableSeries[]
  // auto-attach 用的快照序列點（含前值、帶數值）。**不進 prompt**。
  // 缺或空則不補任何 ref——那等於整份量測的 grounding 靜默歸零，所以呼叫端一定要傳。
  seriesAnchors?: readonly SeriesAnchor[]
  onCallRecord?: (r: LlmCallRecord) => void
  maxFabricationRetries?: number
}

export async function callAnalystTier1(p: CallAnalystTier1Params): Promise<AnalystOutput> {
  const allowedUrls = new Set(p.retrieved.map(r => r.url))
  if (citesPrimaryNews(p))
    allowedUrls.add(p.newsUrl)
  const maxRetries = p.maxFabricationRetries ?? 3

  const wantClaims = claimsEnabled()
  const baseUserContent = formatUserContent(p, wantClaims)
  const systemPrompt = wantClaims
    ? `${ANALYST_TIER1_SYSTEM_PROMPT}\n\n${CLAIMS_PROMPT_SECTION}`
    : ANALYST_TIER1_SYSTEM_PROMPT
  const responseSchema: z.ZodType<unknown> = wantClaims ? AnalystTier1WithClaimsResponse : AnalystTier1Response
  let attempts = 0
  let feedback = ''

  // 我們需要在最後一次 call（若觸發 strip）的 record 上標記 fabricationStripped、
  // 因此 buffer 最後一筆 record 延遲到判斷完才 forward；前面的 record 直接 forward。
  let lastRecord: LlmCallRecord | null = null
  const flushLastRecord = (extras?: Partial<LlmCallRecord>) => {
    if (!lastRecord)
      return
    const enriched: LlmCallRecord = extras ? { ...lastRecord, ...extras } : lastRecord
    p.onCallRecord?.(enriched)
    lastRecord = null
  }
  const captureRecord = (r: LlmCallRecord) => {
    // 上一筆 record 還沒 flush（前一個 retry 的 record）→ 直接 forward 不變
    if (lastRecord)
      p.onCallRecord?.(lastRecord)
    lastRecord = r
  }

  while (attempts < maxRetries) {
    attempts++
    const userContent = feedback ? `${baseUserContent}\n\n${feedback}` : baseUserContent
    const raw = await callAgent('analyst-tier1', { systemPrompt, userContent }, responseSchema, {
      // GOTCHA: use conditional spread for optional fields (exactOptionalPropertyTypes)
      ...(p.newsId !== undefined ? { newsId: p.newsId } : {}),
      onCallRecord: captureRecord,
    })
    // claims 一律由 code 覆寫：關閉時強制空陣列、開啟時走 normalizeClaims。
    // 直接把 LLM 的原始 claims 餵進 schema 會讓一條壞 claim throw 掉整份分析——
    // 那正是這裡要避免的事。
    const normalized = normalizeForAnalystSchema(raw, allowedUrls)
    const rawClaims = raw && typeof raw === 'object' ? (raw as { claims?: unknown }).claims : undefined
    const parsed = AnalystOutputSchema.parse({
      ...(normalized as Record<string, unknown>),
      claims: wantClaims
        ? normalizeClaims(rawClaims, p.briefDate, p.seriesAnchors ?? [])
        : [],
    })
    if (parsed.newsId === undefined && p.newsId !== undefined)
      parsed.newsId = p.newsId
    if (p.titleOnly === true && p.newsUrl !== undefined)
      dropTitleGrounded(parsed, p.newsUrl)

    const fabricated = parsed.cascadeChains.flatMap(c =>
      c.citations.filter(cit => !allowedUrls.has(cit.url)).map(cit => cit.url),
    )
    if (fabricated.length === 0) {
      flushLastRecord()
      return keepDocumentGrounded(parsed, p)
    }
    if (attempts >= maxRetries) {
      // 最終 retry 仍有幻覺 url — strip fabricated 而非 throw、讓 analyzer 走 graceful degradation
      console.warn('[analyst-tier1] %d fabricated citations after %d retries, stripping', fabricated.length, maxRetries)
      flushLastRecord({ fabricationStripped: fabricated.length })
      return keepDocumentGrounded({
        ...parsed,
        cascadeChains: parsed.cascadeChains.map(c => ({
          ...c,
          citations: c.citations.filter(cit => allowedUrls.has(cit.url)),
        })),
      }, p)
    }
    feedback = ANALYST_TIER1_USER_TEXT.fabricationFeedback(fabricated, [...allowedUrls])
  }
  // unreachable but for ts
  throw new Error(`analyst-tier1: unreachable`)
}

function citesPrimaryNews(p: CallAnalystTier1Params): p is CallAnalystTier1Params & { newsUrl: string } {
  return p.newsUrl !== undefined && isHttpUrl(p.newsUrl) && p.titleOnly !== true
}

// 以標題為依據的鏈與 claim 整條擋掉，不只剝 citation：剝掉後鏈仍以標題推論的內容進報告。
// 在幻覺檢查前做，不為此花重試。
function dropTitleGrounded(parsed: AnalystOutput, newsUrl: string): void {
  parsed.cascadeChains = parsed.cascadeChains.filter(c => !c.citations.some(cit => cit.url === newsUrl))
  parsed.claims = parsed.claims.filter(c => !c.evidenceRefs.some(r => r.kind === 'citation' && r.url === newsUrl))
}

// 只有標題時，引用全被剝光或本來就沒引用的鏈只剩標題能撐，一樣擋掉。走到這裡時 citations 都在 retrieved 裡。
function keepDocumentGrounded(out: AnalystOutput, p: CallAnalystTier1Params): AnalystOutput {
  return p.titleOnly === true ? { ...out, cascadeChains: out.cascadeChains.filter(c => c.citations.length > 0) } : out
}

function formatUserContent(p: CallAnalystTier1Params, wantClaims: boolean): string {
  const lines: string[] = []
  lines.push(ANALYST_TIER1_USER_TEXT.mainNewsHeading)
  lines.push(ANALYST_TIER1_USER_TEXT.newsTitleHeading(p.newsTitle))
  const label = relativeDayLabel(p.publishedAt, p.briefDate)
  if (label)
    lines.push(ANALYST_TIER1_USER_TEXT.publishedAtHeading(label))
  lines.push(p.titleOnly === true ? ANALYST_TIER1_USER_TEXT.titleOnlyBodyHeading : ANALYST_TIER1_USER_TEXT.newsBodyHeading(p.newsText))
  lines.push('')
  lines.push(ANALYST_TIER1_USER_TEXT.decomposerResultHeading)
  lines.push(`primaryEntity: ${JSON.stringify(p.decomposed.primaryEntity)}`)
  lines.push(`topicTags: ${p.decomposed.topicTags.join(', ')}`)
  lines.push(`cascadeHypotheses:`)
  for (const h of p.decomposed.cascadeHypotheses) {
    lines.push(`  - industry: ${h.industry}`)
    lines.push(`    mechanism: ${h.mechanism}`)
  }
  lines.push('')
  const citable: { url: string, title: string, summary?: string | null, keyFigures?: string[] }[] = []
  if (citesPrimaryNews(p))
    citable.push({ url: p.newsUrl, title: p.newsTitle, summary: ANALYST_TIER1_USER_TEXT.primaryNewsCitableSummary })
  for (const r of p.retrieved)
    citable.push({ url: r.url, title: r.title, summary: r.contentSummary, ...(r.keyFigures ? { keyFigures: r.keyFigures } : {}) })

  if (citable.length === 0) {
    lines.push(ANALYST_TIER1_USER_TEXT.noCitableSourcesHeading)
    lines.push(ANALYST_TIER1_USER_TEXT.noCitableSourcesNote)
  }
  else {
    lines.push(ANALYST_TIER1_USER_TEXT.citableSourcesHeading)
    for (const c of citable) {
      lines.push(`- url: ${c.url}`)
      lines.push(`  title: ${c.title}`)
      if (c.summary)
        lines.push(`  summary: ${c.summary}`)
      if (c.keyFigures)
        lines.push(`  正文年增率原句（同屬此 url，可引用）: ${c.keyFigures.join('')}`)
    }
  }
  if (p.priorChains && p.priorChains.length > 0) {
    lines.push('')
    lines.push(ANALYST_TIER1_USER_TEXT.priorChainsHeading)
    for (const c of p.priorChains.slice(0, 8)) {
      lines.push(`- ${c.industry}: ${c.mechanism}`)
    }
  }
  if (p.marketCloseFraming) {
    lines.push('')
    lines.push(p.marketCloseFraming)
  }
  appendMarketSnapshotSection(lines, p.marketSnapshot)
  appendLeadTitlesSection(lines, p.leadTitles)
  if (wantClaims)
    renderCitableSeriesSection(lines, p.citableSeries ?? [])
  return lines.join('\n')
}
