import { describe, expect, it } from 'vitest'
import { findLastChange, LAST_CHANGE_LOOKBACK } from './last-change.js'
import { SERIES_SPECS } from './series-config.js'
import { displayValueOf } from './series-format.js'

function spec(id: string) {
  const s = SERIES_SPECS.find(x => x.seriesId === id)
  if (!s)
    throw new Error(id)
  return s
}
const upper = spec('us-fed-target-upper')
const UPPER = (v: number) => displayValueOf(v, upper)

describe('findLastChange', () => {
  it('回傳調整前的最後一點與新值的生效日', () => {
    expect(findLastChange([
      { date: '2026-12-03', value: 4 },
      { date: '2026-12-02', value: 4 },
      { date: '2026-09-17', value: 4 },
      { date: '2026-09-16', value: 4.25 },
      { date: '2026-09-15', value: 4.25 },
    ], UPPER)).toEqual({ kind: 'changed', before: { date: '2026-09-16', value: 4.25 }, changedOn: '2026-09-17' })
  })

  it('只看最近一次調整，不管更早的調整', () => {
    expect(findLastChange([
      { date: '2026-12-03', value: 3.75 },
      { date: '2026-11-01', value: 4 },
      { date: '2026-09-17', value: 4 },
      { date: '2026-09-16', value: 4.25 },
    ], UPPER)).toEqual({ kind: 'changed', before: { date: '2026-11-01', value: 4 }, changedOn: null })
  })

  // 調整落在缺資料的日子之間時，新值的第一筆不一定是生效日。
  it('調整前後兩點不是相鄰曆日時，不給生效日', () => {
    expect(findLastChange([
      { date: '2026-12-13', value: 4.25 },
      { date: '2026-12-11', value: 4.25 },
      { date: '2026-12-09', value: 4 },
    ], UPPER)).toEqual({ kind: 'changed', before: { date: '2026-12-09', value: 4 }, changedOn: null })
  })

  it('跨月的相鄰曆日照樣給生效日', () => {
    expect(findLastChange([
      { date: '2026-02-01', value: 4.25 },
      { date: '2026-01-31', value: 4 },
    ], UPPER)).toEqual({ kind: 'changed', before: { date: '2026-01-31', value: 4 }, changedOn: '2026-02-01' })
  })

  it('資料範圍內值都一樣時回報未調整', () => {
    expect(findLastChange([
      { date: '2026-12-03', value: 4 },
      { date: '2026-12-02', value: 4 },
      { date: '2026-11-24', value: 4 },
    ], UPPER)).toEqual({ kind: 'unchanged' })
  })

  it('只有一點時也是未調整', () => {
    expect(findLastChange([{ date: '2026-12-03', value: 4 }], UPPER)).toEqual({ kind: 'unchanged' })
  })

  it('沒有點時回 null', () => {
    expect(findLastChange([], UPPER)).toBeNull()
  })

  // 快照印的是四捨五入到 2 位的值；印出來一樣的兩個值不能被說成「調整」。
  it('顯示值相同的浮點雜訊不算調整', () => {
    expect(findLastChange([
      { date: '2026-12-03', value: 4.000001 },
      { date: '2026-12-02', value: 4 },
    ], UPPER)).toEqual({ kind: 'unchanged' })
  })

  // 回看太淺時多數日子只會印「資料範圍內未調整」，修正悄悄失效；至少要蓋到兩年的日頻點。
  it('回看深度至少涵蓋兩年的日頻點', () => {
    expect(LAST_CHANGE_LOOKBACK).toBeGreaterThanOrEqual(730)
  })
})
