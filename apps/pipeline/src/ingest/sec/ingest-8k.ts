import type { Sec8kFiling } from './edgar-8k.js'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { insertSec8kFilings } from '../../db/repos/sec-filings-repo.js'
import { fetchSource } from '../market-data/fetch-source.js'
import { assertSecUserAgent, parse8kFilings, submissionsUrl } from './edgar-8k.js'
import { SEC_8K_WATCHLIST } from './watchlist.js'

// 證管會公告的上限是每秒 10 次；留餘裕取 125ms 一次（每秒 8 次）。
export const MIN_REQUEST_INTERVAL_MS = 125
// submissions 只給申報日；休市連假後第一個交易日也要涵蓋到，往回抓 7 天，重複的靠 accession 去重。
// 從執行當下往回算、不從報告日：和 econ-calendar 一樣只反映執行當下，補跑舊日期不回補當時的申報。
const LOOKBACK_DAYS = 7

interface ThrottleDeps {
  fetchJson: (url: string) => Promise<unknown>
  sleep: (ms: number) => Promise<void>
  now: () => number
}

export async function fetchSubmissionsThrottled(
  ciks: readonly string[],
  deps: ThrottleDeps,
): Promise<{ responses: { cik: string, body: unknown }[], failed: { cik: string, error: string }[] }> {
  const responses: { cik: string, body: unknown }[] = []
  const failed: { cik: string, error: string }[] = []
  let last: number | null = null
  for (const cik of ciks) {
    if (last !== null) {
      const wait = last + MIN_REQUEST_INTERVAL_MS - deps.now()
      if (wait > 0)
        await deps.sleep(wait)
    }
    last = deps.now()
    try {
      responses.push({ cik, body: await deps.fetchJson(submissionsUrl(cik)) })
    }
    catch (err) {
      failed.push({ cik, error: err instanceof Error ? err.message : String(err) })
    }
  }
  return { responses, failed }
}

/** 成功的 CIK 先寫進 DB；有任何 CIK 失敗時寫完再丟錯，讓 ingest 把這一步算成失敗。 */
export async function ingestSec8k(now: Date): Promise<{ fetched: number, inserted: number }> {
  const ciks = SEC_8K_WATCHLIST.map(c => c.cik)
  const userAgent = assertSecUserAgent(process.env.SEC_USER_AGENT)
  const { responses, failed } = await fetchSubmissionsThrottled(ciks, {
    fetchJson: url => fetchSource(url, { label: `sec-8k: ${url}`, init: { headers: { 'user-agent': userAgent } } }),
    sleep: ms => delay(ms),
    now: () => Date.now(),
  })
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 864e5).toISOString().slice(0, 10)
  const allowed = new Set(ciks)
  const filings: Sec8kFiling[] = responses.flatMap(r => parse8kFilings(r.body, allowed, since))
  const inserted = await insertSec8kFilings(filings)
  console.warn(`[ingest] sec-8k ciks=${responses.length}/${ciks.length} fetched=${filings.length} inserted=${inserted}`)
  if (failed.length > 0)
    throw new Error(`sec-8k: ${failed.length}/${ciks.length} 個 CIK 失敗（${failed.map(f => f.cik).join(', ')}），第一個：${failed[0]?.error ?? ''}`)
  return { fetched: filings.length, inserted }
}
