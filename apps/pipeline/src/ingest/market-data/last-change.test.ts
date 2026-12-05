import { describe, expect, it } from 'vitest'
import { findLastChange } from './last-change.js'
import { SERIES_SPECS } from './series-config.js'
import { displayValueOf } from './snapshot.js'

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
    ], UPPER)).toEqual({ kind: 'changed', before: { date: '2026-11-01', value: 4 }, changedOn: '2026-12-03' })
  })

  it('資料範圍內值都一樣時回報未調整與資料起日', () => {
    expect(findLastChange([
      { date: '2026-12-03', value: 4 },
      { date: '2026-12-02', value: 4 },
      { date: '2026-11-24', value: 4 },
    ], UPPER)).toEqual({ kind: 'unchanged', since: '2026-11-24' })
  })

  it('只有一點時也是未調整，資料起日就是那一天', () => {
    expect(findLastChange([{ date: '2026-12-03', value: 4 }], UPPER)).toEqual({ kind: 'unchanged', since: '2026-12-03' })
  })

  it('沒有點時回 null', () => {
    expect(findLastChange([], UPPER)).toBeNull()
  })

  // 快照印的是四捨五入到 2 位的值；印出來一樣的兩個值不能被說成「調整」。
  it('顯示值相同的浮點雜訊不算調整', () => {
    expect(findLastChange([
      { date: '2026-12-03', value: 4.000001 },
      { date: '2026-12-02', value: 4 },
    ], UPPER)).toEqual({ kind: 'unchanged', since: '2026-12-02' })
  })
})
