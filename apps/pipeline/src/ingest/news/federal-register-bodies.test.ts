import type { RawTextResult } from '../external/federal-register.js'
import { describe, expect, it, vi } from 'vitest'
import { FEDERAL_REGISTER_BODY_LIMITS, fetchFederalRegisterBodies, sleep } from './federal-register-bodies.js'

const LIMITS = { gapMs: 1000, defaultWaitMs: 30_000, maxWaitMs: 120_000, maxRetries: 2, maxTotalWaitMs: 300_000 }
const ok = (text: string | null): RawTextResult => ({ ok: true, text })
const status = (code: number, retryAfterMs: number | null = null): RawTextResult => ({ ok: false, status: code, retryAfterMs, detail: `HTTP ${code}` })

function deps(results: RawTextResult[]) {
  const queue = [...results]
  return {
    fetchText: vi.fn(async () => queue.shift() ?? ok('x')),
    store: vi.fn(async () => {}),
    sleep: vi.fn(async () => {}),
  }
}

describe('fetchFederalRegisterBodies', () => {
  it('逐則循序抓，每則之間間隔，抓到就寫入', async () => {
    const d = deps([ok('全文一'), ok('全文二')])
    const tally = await fetchFederalRegisterBodies([{ id: 1, rawTextUrl: 'u1' }, { id: 2, rawTextUrl: 'u2' }], d, LIMITS)
    expect(d.store.mock.calls).toEqual([[1, '全文一'], [2, '全文二']])
    expect(d.sleep.mock.calls).toEqual([[1000]])
    expect(tally).toEqual({ stored: 2, failed: 0, empty: 0, deferred: 0 })
  })

  it('沒有全文網址的不抓、算 empty；抽不出內文也算 empty；其他 HTTP 錯誤算 failed', async () => {
    const d = deps([ok(null), status(404)])
    const tally = await fetchFederalRegisterBodies([{ id: 1, rawTextUrl: null }, { id: 2, rawTextUrl: 'u2' }, { id: 3, rawTextUrl: 'u3' }], d, LIMITS)
    expect(d.fetchText.mock.calls).toEqual([['u2'], ['u3']])
    expect(tally).toEqual({ stored: 0, failed: 1, empty: 2, deferred: 0 })
  })

  it('429 時照 Retry-After 等待後重試同一則', async () => {
    const d = deps([status(429, 40_000), ok('全文')])
    const tally = await fetchFederalRegisterBodies([{ id: 1, rawTextUrl: 'u1' }], d, LIMITS)
    expect(d.sleep.mock.calls).toEqual([[40_000]])
    expect(d.fetchText.mock.calls).toEqual([['u1'], ['u1']])
    expect(tally).toEqual({ stored: 1, failed: 0, empty: 0, deferred: 0 })
  })

  it('沒有 Retry-After 用預設等待，過長的 Retry-After 截到上限', async () => {
    const d = deps([status(429), status(429, 900_000), ok('全文')])
    await fetchFederalRegisterBodies([{ id: 1, rawTextUrl: 'u1' }], d, LIMITS)
    expect(d.sleep.mock.calls).toEqual([[30_000], [120_000]])
  })

  it('重試用完仍 429 就停手，這一則與剩下的都留到下一輪', async () => {
    const d = deps([ok('全文一'), status(429), status(429), status(429)])
    const targets = [{ id: 1, rawTextUrl: 'u1' }, { id: 2, rawTextUrl: 'u2' }, { id: 3, rawTextUrl: 'u3' }, { id: 4, rawTextUrl: null }]
    const tally = await fetchFederalRegisterBodies(targets, d, LIMITS)
    expect(d.fetchText).toHaveBeenCalledTimes(4)
    expect(d.store.mock.calls).toEqual([[1, '全文一']])
    expect(tally).toEqual({ stored: 1, failed: 0, empty: 0, deferred: 3 })
  })
})

describe('fetchFederalRegisterBodies 的總等待預算', () => {
  it('429 等待累計超過預算就停手，避免拖垮 daily job（上限 60 分鐘）', async () => {
    const d = deps([status(429, 120_000), ok('一'), status(429, 120_000), ok('二'), status(429, 120_000), ok('三')])
    const targets = [{ id: 1, rawTextUrl: 'u1' }, { id: 2, rawTextUrl: 'u2' }, { id: 3, rawTextUrl: 'u3' }]
    const tally = await fetchFederalRegisterBodies(targets, d, { ...LIMITS, maxTotalWaitMs: 200_000 })
    expect(d.store.mock.calls).toEqual([[1, '一']])
    expect(tally).toEqual({ stored: 1, failed: 0, empty: 0, deferred: 2 })
  })
})

describe('fEDERAL_REGISTER_BODY_LIMITS', () => {
  it('正式環境的間隔、等待、重試次數與總預算', () => {
    expect(FEDERAL_REGISTER_BODY_LIMITS).toEqual({ gapMs: 1000, defaultWaitMs: 30_000, maxWaitMs: 120_000, maxRetries: 2, maxTotalWaitMs: 300_000 })
  })
})

describe('sleep', () => {
  it('真的等到指定毫秒才 resolve', async () => {
    vi.useFakeTimers()
    let done = false
    const p = sleep(1000).then(() => {
      done = true
    })
    await vi.advanceTimersByTimeAsync(999)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await p
    expect(done).toBe(true)
    vi.useRealTimers()
  })
})
