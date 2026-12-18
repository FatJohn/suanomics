import type { SourceFetchDay } from '../../ingest/news/source-failure-alert.js'
import { desc, eq, gte, max, sql } from 'drizzle-orm'
import { getDb } from '../client.js'
import { sourceFetchResults } from '../schema.js'

export interface SourceFetchInput { slug: string, failed: boolean, httpStatus: number | null }

// 一天抓多次，同日只留一列，有一輪成功就算成功：只看最後一輪的話，每晚固定維護的來源會被當成連續多天失敗。
export async function recordSourceFetchResults(runDate: string, results: readonly SourceFetchInput[]): Promise<void> {
  if (results.length === 0)
    return
  await getDb().insert(sourceFetchResults).values(results.map(r => ({ runDate, slug: r.slug, failed: r.failed, httpStatus: r.httpStatus }))).onConflictDoUpdate({
    target: [sourceFetchResults.runDate, sourceFetchResults.slug],
    set: {
      failed: sql`${sourceFetchResults.failed} and excluded.failed`,
      httpStatus: sql`case when ${sourceFetchResults.failed} and excluded.failed then excluded.http_status end`,
      recordedAt: sql`now()`,
    },
  })
}

export async function getSourceFetchHistory(since: string): Promise<Map<string, SourceFetchDay[]>> {
  const rows = await getDb().select().from(sourceFetchResults).where(gte(sourceFetchResults.runDate, since)).orderBy(desc(sourceFetchResults.runDate))
  const history = new Map<string, SourceFetchDay[]>()
  for (const row of rows) {
    const days = history.get(row.slug) ?? []
    days.push({ runDate: row.runDate, failed: row.failed, httpStatus: row.httpStatus })
    history.set(row.slug, days)
  }
  return history
}

// 抓新聞有一個來源成功的那輪，該來源的列一定是 failed = false 且 recorded_at 為當下，所以取最大值就是最近一次有抓成的時間。
// 例外：同一天稍早成功過的來源，之後整輪失敗時 recorded_at 也會被更新；最多把同一天內較早的成功當成較晚。
export async function getLastSuccessfulFetchAt(): Promise<Date | null> {
  const [row] = await getDb().select({ at: max(sourceFetchResults.recordedAt) }).from(sourceFetchResults).where(eq(sourceFetchResults.failed, false))
  return row?.at ?? null
}
