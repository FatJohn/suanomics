import type { DailyDeps } from './daily.js'

/** 維護者 2026-12-13 定的門檻（#251）：正常時最近一次約在 20 分鐘前，04:40 沒跑成時已隔 6 小時多。 */
const STALE_AFTER_MS = 3 * 60 * 60 * 1000

/** 早報正常在報告日台北 05:00 開跑；之後才跑的備援也以 05:00 為準，否則 04:40 抓過仍會誤報。 */
export function isNewsStale(lastFetchedAt: Date | null, reportDate: string, now: Date): boolean {
  if (lastFetchedAt === null)
    return true
  const scheduled = new Date(`${reportDate}T05:00:00+08:00`)
  const reference = now < scheduled ? now : scheduled
  return reference.getTime() - lastFetchedAt.getTime() > STALE_AFTER_MS
}

/** 只是通知，失敗時留 log 不擋早報。 */
export async function checkNewsFreshness(date: string, deps: Pick<DailyDeps, 'log' | 'now' | 'lastNewsFetchAt' | 'reportStaleNews'>): Promise<void> {
  try {
    const lastFetchedAt = await deps.lastNewsFetchAt()
    if (!isNewsStale(lastFetchedAt, date, deps.now()))
      return
    deps.log({ event: 'news_stale', lastFetchedAt: lastFetchedAt?.toISOString() ?? null })
    await deps.reportStaleNews(lastFetchedAt)
  }
  catch (err) {
    deps.log({ event: 'news_freshness_failed', message: err instanceof Error ? err.message : String(err) })
  }
}
