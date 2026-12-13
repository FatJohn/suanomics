import type { RunNewsRefreshResult } from './refresh.js'
import { getSourceFetchHistory, recordSourceFetchResults } from '../../db/repos/source-fetch-repo.js'
import { CONSECUTIVE_FAILURE_THRESHOLD, findConsecutiveFailures, formatSourceAlert } from './source-failure-alert.js'

// 歷史窗只要涵蓋門檻天數；來源可能中間幾天沒跑（週末），多抓一週。
const ALERT_HISTORY_DAYS = CONSECUTIVE_FAILURE_THRESHOLD + 7

export async function reportSourceFailures(date: string, news: RunNewsRefreshResult): Promise<void> {
  await recordSourceFetchResults(date, news.perSource.map(s => ({ slug: s.slug, failed: s.failed, httpStatus: s.httpStatus })))
  const since = new Date(Date.parse(`${date}T00:00:00Z`) - ALERT_HISTORY_DAYS * 864e5).toISOString().slice(0, 10)
  for (const alert of findConsecutiveFailures(await getSourceFetchHistory(since), CONSECUTIVE_FAILURE_THRESHOLD))
    console.warn(formatSourceAlert(alert))
}
