import { describe, expect, it } from 'vitest'
import { isNewsStale } from './news-freshness.js'

const at = (taipei: string): Date => new Date(`${taipei}+08:00`)

describe('isNewsStale', () => {
  it('05:00 開跑、04:40 抓過不算舊', () => {
    expect(isNewsStale(at('2026-12-18T04:40:00'), '2026-12-18', at('2026-12-18T05:00:30'))).toBe(false)
  })

  it('04:40 沒跑成，最近一次是前一晚 22:40 時算舊', () => {
    expect(isNewsStale(at('2026-12-17T22:40:00'), '2026-12-18', at('2026-12-18T05:00:30'))).toBe(true)
  })

  it('門檻是 3 小時：剛好 3 小時不算舊，再早一秒算舊', () => {
    expect(isNewsStale(at('2026-12-18T02:00:00'), '2026-12-18', at('2026-12-18T05:00:00'))).toBe(false)
    expect(isNewsStale(at('2026-12-18T01:59:59'), '2026-12-18', at('2026-12-18T05:00:00'))).toBe(true)
  })

  // Actions 備援排程常到台北 09 到 13 點才跑，那時離 04:40 已超過 3 小時。
  it('05:00 之後才開跑的備援以 05:00 為準，04:40 抓過不算舊', () => {
    expect(isNewsStale(at('2026-12-18T04:40:00'), '2026-12-18', at('2026-12-18T11:30:00'))).toBe(false)
    expect(isNewsStale(at('2026-12-17T22:40:00'), '2026-12-18', at('2026-12-18T11:30:00'))).toBe(true)
  })

  it('05:00 之前手動跑以開跑時間為準', () => {
    expect(isNewsStale(at('2026-12-18T00:30:00'), '2026-12-18', at('2026-12-18T03:00:00'))).toBe(false)
    expect(isNewsStale(at('2026-12-17T23:59:00'), '2026-12-18', at('2026-12-18T03:00:00'))).toBe(true)
  })

  it('從來沒有抓新聞的紀錄算舊', () => {
    expect(isNewsStale(null, '2026-12-18', at('2026-12-18T05:00:00'))).toBe(true)
  })
})
