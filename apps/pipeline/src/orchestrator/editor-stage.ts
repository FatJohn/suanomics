import type { LlmCallRecord } from '../agents/call-agent.js'
import type { EditorStorylineState, SanitizedSelection } from '../agents/editor-output.js'
import type { CallEditorParams } from '../agents/editor.js'
import type { SourcedStorylineState } from '../agents/storyline-sources.js'
import type { CandidateBasis, RelevanceCandidate } from '../db/repos/news-repo.js'
import type { MarketContext } from '../ingest/market-data/context.js'
import { NoObjectGeneratedError, NoOutputGeneratedError } from 'ai'
import { z } from 'zod'
import { CostGateError } from '../agents/cost-gate.js'
import { sanitizeSelection, sanitizeStoryline, selectionShortageIssue } from '../agents/editor-output.js'
import { callEditor } from '../agents/editor.js'
import { buildMarketCloseFraming } from '../agents/market-close-framing.js'
import { buildMarketClosureBlock } from '../agents/market-closure.js'
import { dropWrongRateSteps } from '../agents/rate-steps.js'
import { marketSourcePool, newsMaterial } from '../agents/source-materials.js'
import { buildStorylineBlock, continuityHintFromEntries, entriesFromEditorResult } from '../agents/storyline-block.js'
import { sourceStorylineState } from '../agents/storyline-sources.js'
import { getRecentBriefSummaries, selectNewsForBrief } from '../db/repos/news-repo.js'
import { getOpenStorylines } from '../db/repos/storylines-repo.js'
import { EDITOR_USER_TEXT } from '../prompts/editor.user-content.js'
import { MARKET_CLOSE_FRAMING_USER_TEXT } from '../prompts/market-close-framing.user-content.js'
import { capTitleOnlyNews, isTitleOnlyNews } from './title-only-quota.js'

export interface BriefNews { id: number, title: string, url: string, text: string, publishedAt: string | null }

export interface EditorStageResult {
  news: BriefNews[]
  // 兩個 contract 分開帶：selection 決定選稿與 thesis、storyline 決定敘事線寫回。
  selection: SanitizedSelection | null
  storyline: SourcedStorylineState | null
  storylineBlock: string | null
  continuityHint: string | null
}

const RECENT_BRIEF_COUNT = 3
const EXCERPT_CHARS = 150
const MAX_EDITOR_ATTEMPTS = 2

function toBriefNews(c: RelevanceCandidate): BriefNews {
  return { id: c.id, title: c.title, url: c.url, text: c.contentText ?? c.title, publishedAt: c.publishedAt?.toISOString() ?? null }
}

interface SelectNewsParams {
  date: string
  selected: RelevanceCandidate[]
  market: MarketContext
  basis: CandidateBasis
  onCallRecord?: (r: LlmCallRecord) => void
}

interface EditorDecision { selection: SanitizedSelection | null, storyline: EditorStorylineState | null }

/** 錯誤代表模型的輸出不能用時回原因，其他錯誤回 null。 */
function unusableOutputIssues(err: unknown): string[] | null {
  if (NoObjectGeneratedError.isInstance(err)) {
    // 不符回應格式時 SDK 的 message 是固定字串，欄位在內層的 zod 錯誤裡。
    const root = err.cause instanceof Error ? err.cause.cause : undefined
    return root instanceof z.core.$ZodError
      ? root.issues.map(i => EDITOR_USER_TEXT.invalidField(i.path.join('.'), i.message))
      : [EDITOR_USER_TEXT.unparsable(err.message, err.finishReason)]
  }
  return NoOutputGeneratedError.isInstance(err) ? [EDITOR_USER_TEXT.unparsable(err.message, undefined)] : null
}

const hasStorylineChange = (st: EditorStorylineState): boolean => st.storylineTouches.length + st.resolveStorylines.length + st.newStorylines.length > 0

// 選稿不能用時帶著原因重試一次（#278）。API 錯誤與 timeout 不在這裡重試：callAgent 已處理過。
async function decideWithRetry(date: string, input: CallEditorParams, snapshot: string | null): Promise<EditorDecision> {
  const candidateIds = input.candidates.map(c => c.id)
  let storyline: EditorStorylineState | null = null
  let issues: string[] = []
  for (let attempt = 1; attempt <= MAX_EDITOR_ATTEMPTS; attempt++) {
    try {
      const parsed = dropWrongRateSteps(await callEditor(attempt > 1 ? { ...input, retryIssues: issues } : input), snapshot)
      if (parsed.schemaDroppedEntries > 0)
        console.warn(`[editor] storyline 層丟棄 ${parsed.schemaDroppedEntries} 筆不合 schema 的項目`)
      const selection = parsed.selection ? sanitizeSelection(parsed.selection, candidateIds) : null
      if (selection?.ok)
        return { selection, storyline: parsed.storyline }
      if (storyline === null || hasStorylineChange(parsed.storyline))
        storyline = parsed.storyline
      issues = parsed.selection ? [selectionShortageIssue(parsed.selection, candidateIds)] : parsed.selectionIssues
    }
    catch (err) {
      const outputIssues = unusableOutputIssues(err)
      if (outputIssues === null) {
        // 重試的呼叫失敗時，第一次輸出的故事線判斷仍要寫回。
        if (storyline === null || err instanceof CostGateError)
          throw err
        console.warn('[editor] 重試失敗：', err instanceof Error ? err.message : String(err))
        break
      }
      issues = outputIssues
    }
    console.warn(JSON.stringify({ event: 'editor_selection_unusable', date, attempt, issues }))
  }
  return { selection: null, storyline }
}

// editor 是加值層：失敗（LLM、sanitize 後選稿不足）都回退 recency，確保 brief 產得出來。
// 兩層獨立降級：選稿退回 recency 時，editor 對敘事線的判斷仍要寫回 DB。
export async function selectNewsViaEditor(p: SelectNewsParams): Promise<EditorStageResult> {
  let storyline: SourcedStorylineState | null = null
  try {
    // 空候選打 editor 只是白花一次呼叫，而且模型會在沒素材時硬編。
    if (p.selected.length === 0)
      throw new Error('沒有候選新聞')
    const [openLines, recentBriefs] = await Promise.all([
      getOpenStorylines(p.date),
      getRecentBriefSummaries(RECENT_BRIEF_COUNT, p.date),
    ])
    console.warn(JSON.stringify({ event: 'editor_input', date: p.date, candidates: p.selected.length, storylineIds: openLines.map(l => l.id), recentBriefDates: recentBriefs.map(b => b.briefDate) }))
    const closureBlock = buildMarketClosureBlock(p.date)
    const marketCloseFraming = buildMarketCloseFraming(p.market.taiexCloseDate, p.date, MARKET_CLOSE_FRAMING_USER_TEXT.editorOtherMarketsNote) || null
    const { selection: sel, storyline: decided } = await decideWithRetry(p.date, {
      candidates: p.selected.map(c => ({ id: c.id, title: c.title, excerpt: (c.contentText ?? '').slice(0, EXCERPT_CHARS), category: c.category, ...(isTitleOnlyNews(c) ? { titleOnly: true } : {}) })),
      storylines: openLines,
      recentBriefs,
      marketSnapshot: p.market.snapshotBlock,
      calendarBlock: p.market.calendarBlock,
      officialBlock: p.market.officialBlock,
      closureBlock,
      marketCloseFraming,
      ...(p.onCallRecord !== undefined ? { onCallRecord: p.onCallRecord } : {}),
    }, p.market.snapshotBlock)
    // 寫回資料庫與下面組 block 用同一份過濾結果（#264）；editor 看到的近三日報告是模型寫的，不算出處。
    const sources = marketSourcePool(p.market, [closureBlock, marketCloseFraming], p.selected.map(c => newsMaterial({ url: c.url, title: c.title, text: c.contentText })))
    if (decided)
      storyline = sourceStorylineState(sanitizeStoryline(decided, openLines.map(l => l.id)), openLines, sources, p.date)
    if (sel && storyline) {
      const entries = entriesFromEditorResult(storyline.storylineTouches, storyline.resolveStorylines, openLines, p.date)
      // 要照 editor 的順序：主軸新聞排前，下游鋪排依賴這個順序。
      const picked = sel.selectedNewsIds
        .map(id => p.selected.find(c => c.id === id))
        .filter((c): c is RelevanceCandidate => c !== undefined)
      const capped = capTitleOnlyNews(picked, p.selected)
      const dropped = picked.filter(c => !capped.includes(c)).map(c => c.id)
      if (dropped.length > 0)
        console.warn(JSON.stringify({ event: 'title_only_quota', date: p.date, dropped, added: capped.filter(c => !picked.includes(c)).map(c => c.id) }))
      const news = capped.map(toBriefNews)
      return { news, selection: sel, storyline, storylineBlock: buildStorylineBlock(entries), continuityHint: continuityHintFromEntries(entries) }
    }
    console.warn('[editor] 選稿不可用，退回 recency selection')
  }
  catch (err) {
    if (err instanceof CostGateError)
      throw err
    console.warn('[editor] 失敗，退回 recency selection：', err instanceof Error ? err.message : String(err))
  }
  const fallback = await selectNewsForBrief(p.date, p.basis)
  // storylineBlock／continuityHint 描述的是 editor 選的那批新聞，與 fallback 選稿對不上，不餵給 narrative。
  return { news: fallback.map(n => ({ ...n, publishedAt: n.publishedAt?.toISOString() ?? null })), selection: null, storyline, storylineBlock: null, continuityHint: null }
}
