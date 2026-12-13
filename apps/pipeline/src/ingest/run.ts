import type { RelevanceCandidate } from '../db/repos/news-repo.js'
import process from 'node:process'
import { isTwseTradingDay, taipeiDateOf } from '@suanomics/shared'
import { CostGateError } from '../agents/cost-gate.js'
import { getRelevanceCandidates } from '../db/repos/news-repo.js'
import { refreshMarketData } from './market-data/refresh.js'
import { candidateBasis, candidateWindowDays, selectAcrossClosure } from './news/candidate-window.js'
import { classifyPendingNews } from './news/classify.js'
import { DEFAULT_SELECTION_TOTAL, parseCategoryFloors } from './news/selection.js'
import { ingestSec8k } from './sec/ingest-8k.js'
import { ingestEconCalendar, ingestMaterialAnnouncements, refreshTwseOpenapi } from './structured.js'

export type IngestResult
  = | { status: 'skipped', date: string }
    | { status: 'done', date: string, selected: RelevanceCandidate[], failures: string[] }

export async function runIngest(options: { now?: Date, date?: string, force?: boolean } = {}): Promise<IngestResult> {
  const now = options.now ?? new Date()
  const date = options.date ?? taipeiDateOf(now)
  if (!options.force && !isTwseTradingDay(date))
    return { status: 'skipped', date }

  const failures: string[] = []
  // 一個來源掛掉不該讓其餘資料也沒進庫；花費閘例外才要整批停。
  const attempt = async <T>(step: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run()
    }
    catch (err) {
      if (err instanceof CostGateError)
        throw err
      failures.push(step)
      console.error(`[ingest] ${step} failed:`, err)
      return null
    }
  }

  // 新聞由 news:refresh 另外排程抓進 DB（#248），這裡只讀 DB，不碰 feed。
  const basis = candidateBasis(date, taipeiDateOf(now))
  const classified = await attempt('classify-news', () => classifyPendingNews(date, basis))
  if (classified)
    console.warn(JSON.stringify({ event: 'news_classified', date, basis, ...classified }))
  const twse = await attempt('twse-openapi', refreshTwseOpenapi)
  const market = await attempt('market-data', () => refreshMarketData({ fredApiKey: process.env.FRED_API_KEY ?? '' }))
  if (market)
    console.warn(`[ingest] market-data ${market.pointsUpserted} points, failed series: ${market.failures.join(', ') || 'none'}`)

  // 休市後第一個交易日的窗往回涵蓋整段休市期間，選稿逐日分散，見 candidate-window.ts。
  const candidates = await getRelevanceCandidates(date, candidateWindowDays(date), basis)
  const selected = selectAcrossClosure(candidates, date, {
    total: DEFAULT_SELECTION_TOTAL,
    floors: parseCategoryFloors(process.env.NEWS_CATEGORY_FLOORS),
  })
  if (twse) {
    const texts = selected.map(c => `${c.title}\n${c.contentText ?? ''}`)
    const announcements = await attempt('material-announcements', () => ingestMaterialAnnouncements(texts, twse.companies, twse.topVolume))
    if (announcements)
      console.warn(`[ingest] material announcements fetched=${announcements.fetched} kept=${announcements.kept} inserted=${announcements.inserted}`)
  }
  await attempt('sec-8k', () => ingestSec8k(now))
  const calendar = await attempt('econ-calendar', () => ingestEconCalendar(now))
  if (calendar)
    console.warn(`[ingest] econ calendar manual=${calendar.manual} fed=${calendar.fed} upserted=${calendar.upserted}`)

  return { status: 'done', date, selected, failures }
}
