import type { MarketBrief } from '@suanomics/shared'
import type { DailyCostGate } from '../agents/cost-gate.js'
import type { AnalystOutput, DecomposerOutput } from '../agents/types.js'
import type { RelevanceCandidate } from '../db/repos/news-repo.js'
import type { MarketContext } from '../ingest/market-data/context.js'
import type { EditorStageResult } from './editor-stage.js'
import type { GenerateBriefParams } from './run-brief.js'
import { DailyCostLimitExceededError } from '../agents/cost-gate.js'
import { checkNewsFreshness } from './news-freshness.js'

const STAGE_NAMES = ['ingest', 'market-context', 'editor', 'decompose', 'retrieve', 'analyst', 'synthesize', 'finalize', 'persist'] as const

export type StageName = typeof STAGE_NAMES[number]

export type RunStage = <T>(name: StageName, run: () => Promise<T>) => Promise<T>

export type DailyLogEvent
  = | { event: 'stage_start', stage: StageName }
    | { event: 'stage_end', stage: StageName, ok: boolean, durationMs: number, calls: number, usd: number }
    | { event: 'storylines_failed', message: string }
    | { event: 'storylines_new_skipped', date: string, count: number }
    | { event: 'run_end', date: string, status: DailyResult['status'], calls: number, usd: number }
    | { event: 'non_trading_classify', date: string, pending: number, categorized: number, tagged: number, calls: number, usd: number }
    | { event: 'news_freshness_failed', message: string }
    | { event: 'news_stale', lastFetchedAt: string | null }

/** complete 時與 brief 一起存下的 generateBrief 輸入，影子報告拿它重跑。storyline 是寫回用的，重跑不需要。 */
export interface BriefRunInputs {
  version: 1
  editor: Omit<EditorStageResult, 'storyline'>
  market: MarketContext
}

/** 花費閘觸發時寫進 `daily_briefs.progress` 的內容，讓已花錢的產出不會遺失。 */
export interface DailyProgress {
  completedStages: StageName[]
  failedStage?: StageName
  editor?: EditorStageResult
  decomposed?: { newsId: string, decomposed: DecomposerOutput }[]
  // tier2 尚未完成的新聞，這裡只有 tier1 的 chains。
  analystOutputs?: AnalystOutput[]
  brief?: MarketBrief
  // finalize 各呼叫已成功的結果。
  finalize?: { counterpoints?: unknown, narrative?: unknown, groupedChains?: unknown, industries?: unknown }
}

export type DailyResult
  = | { status: 'skipped', reason: 'non-trading-day' | 'already-exists', date: string }
    | { status: 'skipped', reason: 'incomplete-exists', date: string, failedStage: StageName | null }
    | { status: 'complete', date: string, briefId: number }
    | { status: 'incomplete', date: string, failedStage: StageName }

export interface DailyDeps {
  gate: Pick<DailyCostGate, 'totalUsd' | 'callCount' | 'setReportDate'>
  log: (event: DailyLogEvent) => void
  isTradingDay: (date: string) => boolean
  findExistingBrief: (date: string) => Promise<{ status: string, progress?: unknown } | null>
  // 補上候選窗內還沒分類的新聞；抓新聞是另一個 workflow（#248）。
  classifyNews: (date: string) => Promise<{ pending: number, categorized: number, tagged: number }>
  // 台北今天的日期。
  today: () => string
  hasCompleteBriefOnOrAfter: (date: string) => Promise<boolean>
  ingest: (date: string) => Promise<RelevanceCandidate[]>
  loadMarket: (date: string) => Promise<MarketContext>
  selectNews: (date: string, selected: RelevanceCandidate[], market: MarketContext) => Promise<EditorStageResult>
  generateBrief: (p: GenerateBriefParams) => Promise<MarketBrief>
  saveBrief: (date: string, newsIds: number[], summary: string, brief: MarketBrief, runInputs: BriefRunInputs) => Promise<number>
  saveIncompleteBrief: (date: string, newsIds: number[], progress: DailyProgress) => Promise<void>
  applyStorylines: (date: string, storyline: NonNullable<EditorStageResult['storyline']>) => Promise<void>
  now: () => Date
  // 最近一次有來源抓成功的時間；沒有新文章時 news_items 不會變，不能拿來判斷（#251）。
  lastNewsFetchAt: () => Promise<Date | null>
  reportStaleNews: (lastFetchedAt: Date | null) => Promise<void>
}

function roundUsd(usd: number): number {
  return Number(usd.toFixed(6))
}

export function createStageRunner(deps: Pick<DailyDeps, 'gate' | 'log'>, progress: DailyProgress): RunStage {
  return async (stage, run) => {
    const startedAt = Date.now()
    const callsBefore = deps.gate.callCount
    const usdBefore = deps.gate.totalUsd
    const end = (ok: boolean): void => deps.log({
      event: 'stage_end',
      stage,
      ok,
      durationMs: Date.now() - startedAt,
      calls: deps.gate.callCount - callsBefore,
      usd: roundUsd(deps.gate.totalUsd - usdBefore),
    })
    deps.log({ event: 'stage_start', stage })
    try {
      const result = await run()
      progress.completedStages.push(stage)
      end(true)
      return result
    }
    catch (err) {
      progress.failedStage = stage
      end(false)
      throw err
    }
  }
}

async function runStages(date: string, isRerun: boolean, deps: DailyDeps, progress: DailyProgress, stage: RunStage): Promise<number> {
  const selected = await stage('ingest', () => deps.ingest(date))
  const market = await stage('market-context', () => deps.loadMarket(date))
  const editor = await stage('editor', () => deps.selectNews(date, selected, market))
  progress.editor = editor
  if (editor.news.length === 0)
    throw new Error(`${date} 沒有可用的新聞`)

  const brief = await deps.generateBrief({ date, news: editor.news, market, editor, stage, progress })
  const newsIds = editor.news.map(n => n.id)
  const { storyline: _storyline, ...editorInputs } = editor
  const runInputs: BriefRunInputs = { version: 1, editor: editorInputs, market }
  const briefId = await stage('persist', () => deps.saveBrief(date, newsIds, `${brief.headline}\n\n${brief.summary}`, brief, runInputs))

  // 要在 brief 寫入之後：updates 的 briefDate 要對應已存在的 brief。寫回失敗下次 editor 會看到舊狀態自癒。
  if (editor.storyline) {
    try {
      // 新建沒有冪等鍵：重跑時 editor 換個標題就多一條線。touches 與 resolves 只保證同線同日不疊加，照常寫回。
      if (isRerun && editor.storyline.newStorylines.length > 0)
        deps.log({ event: 'storylines_new_skipped', date, count: editor.storyline.newStorylines.length })
      await deps.applyStorylines(date, isRerun ? { ...editor.storyline, newStorylines: [] } : editor.storyline)
    }
    catch (err) {
      deps.log({ event: 'storylines_failed', message: err instanceof Error ? err.message : String(err) })
    }
  }
  return briefId
}

function isStageName(value: unknown): value is StageName {
  return (STAGE_NAMES as readonly unknown[]).includes(value)
}

function failedStageOf(progress: unknown): StageName | null {
  if (typeof progress !== 'object' || progress === null || !('failedStage' in progress))
    return null
  return isStageName(progress.failedStage) ? progress.failedStage : null
}

export async function runDaily(options: { date: string, force: boolean }, deps: DailyDeps): Promise<DailyResult> {
  const { date, force } = options
  if (!deps.isTradingDay(date)) {
    // 舊的非交易日不會有報告，補分類沒有用處。
    if (date !== deps.today())
      return { status: 'skipped', reason: 'non-trading-day', date }
    // 休市期間每天先分類，不全部堆到下一個交易日；LLM 認證出錯也能提早發現。
    deps.gate.setReportDate(date)
    const classified = await deps.classifyNews(date)
    deps.log({ event: 'non_trading_classify', date, ...classified, calls: deps.gate.callCount, usd: roundUsd(deps.gate.totalUsd) })
    return { status: 'skipped', reason: 'non-trading-day', date }
  }
  if (!force) {
    const existing = await deps.findExistingBrief(date)
    // incomplete 表示已花到上限，當日總額剩下的不夠從頭跑完一份（#135），補跑要維護者看過後帶 --force。
    if (existing?.status === 'incomplete')
      return { status: 'skipped', reason: 'incomplete-exists', date, failedStage: failedStageOf(existing.progress) }
    if (existing)
      return { status: 'skipped', reason: 'already-exists', date }
  }

  // 補跑舊日期時新聞本來就不是當天抓的。放在報告階段之前，後面失敗時通知也已經送出。
  if (date === deps.today())
    await checkNewsFreshness(date, deps)

  deps.gate.setReportDate(date)
  // 要在寫入 brief 之前判定，否則每次都會看到自己剛寫的那份。
  const isRerun = await deps.hasCompleteBriefOnOrAfter(date)
  const progress: DailyProgress = { completedStages: [] }
  const finish = <T extends DailyResult>(result: T): T => {
    deps.log({ event: 'run_end', date, status: result.status, calls: deps.gate.callCount, usd: roundUsd(deps.gate.totalUsd) })
    return result
  }
  try {
    const briefId = await runStages(date, isRerun, deps, progress, createStageRunner(deps, progress))
    return finish({ status: 'complete', date, briefId })
  }
  catch (err) {
    if (!(err instanceof DailyCostLimitExceededError) || progress.failedStage === undefined)
      throw err
    await deps.saveIncompleteBrief(date, progress.editor?.news.map(n => n.id) ?? [], progress)
    return finish({ status: 'incomplete', date, failedStage: progress.failedStage })
  }
}
