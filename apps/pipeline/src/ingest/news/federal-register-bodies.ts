import type { RawTextResult } from '../external/federal-register.js'

/**
 * 循序抓 Federal Register 全文。全文路徑有短窗限流（本機實測整批回 429、約 40 秒後恢復），
 * 所以逐則間隔、429 時照 Retry-After 等待重試；重試用完就停手，剩下的留給下一輪重抓。
 */

export interface BodyTarget { id: number, rawTextUrl: string | null }

export interface BodyDeps {
  fetchText: (url: string) => Promise<RawTextResult>
  store: (id: number, text: string) => Promise<void>
  sleep: (ms: number) => Promise<void>
}

// maxTotalWaitMs：一輪 429 等待的總預算。daily job 上限 60 分鐘，ingest 在報告的關鍵路徑上。
export interface BodyLimits { gapMs: number, defaultWaitMs: number, maxWaitMs: number, maxRetries: number, maxTotalWaitMs: number }

export interface BodyTally { stored: number, failed: number, empty: number, deferred: number }

export const FEDERAL_REGISTER_BODY_LIMITS: BodyLimits = { gapMs: 1000, defaultWaitMs: 30_000, maxWaitMs: 120_000, maxRetries: 2, maxTotalWaitMs: 300_000 }

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export async function fetchFederalRegisterBodies(targets: readonly BodyTarget[], deps: BodyDeps, limits: BodyLimits = FEDERAL_REGISTER_BODY_LIMITS): Promise<BodyTally> {
  const tally: BodyTally = { stored: 0, failed: 0, empty: 0, deferred: 0 }
  let fetched = false
  let waited = 0
  for (const [index, target] of targets.entries()) {
    if (target.rawTextUrl === null) {
      tally.empty += 1
      continue
    }
    if (fetched)
      await deps.sleep(limits.gapMs)
    fetched = true
    let retries = 0
    let result = await deps.fetchText(target.rawTextUrl)
    while (!result.ok && result.status === 429 && retries < limits.maxRetries) {
      const wait = Math.min(result.retryAfterMs ?? limits.defaultWaitMs, limits.maxWaitMs)
      if (waited + wait > limits.maxTotalWaitMs)
        break
      await deps.sleep(wait)
      waited += wait
      retries += 1
      result = await deps.fetchText(target.rawTextUrl)
    }
    if (!result.ok && result.status === 429) {
      tally.deferred = targets.length - index
      return tally
    }
    if (!result.ok) {
      tally.failed += 1
    }
    else if (result.text === null) {
      tally.empty += 1
    }
    else {
      await deps.store(target.id, result.text)
      tally.stored += 1
    }
  }
  return tally
}
