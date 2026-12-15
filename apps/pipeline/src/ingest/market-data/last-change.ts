/**
 * 前值基準是「上次調整」的序列（`SeriesSpec.prevBasis === 'last-change'`）往回看幾個點。
 * refresh 從來源抓的筆數與快照從 DB 撈的筆數共用這個值：抓得比撈得淺，DB 裡就沒有可找的調整。
 * FRED 的目標區間是 7 天都有值的日頻，800 點約 2.2 年；更久沒調整時快照寫「資料範圍內未調整」，不會誤報。
 */
export const LAST_CHANGE_LOOKBACK = 800

interface Point { date: string, value: number }

export type LastChange
  // changedOn 是新值的生效日；調整前後兩點不是相鄰曆日（中間缺資料）時無法判斷，為 null。
  = | { kind: 'changed', before: Point, changedOn: string | null }
    | { kind: 'unchanged' }

const MS_PER_DAY = 86_400_000

/** points 最新在前。`shown` 是快照印出來的值（series-format 的 displayValueOf）：印出來一樣就不算調整。 */
export function findLastChange(points: Point[], shown: (value: number) => number): LastChange | null {
  const latest = points[0]
  if (!latest)
    return null
  const latestShown = shown(latest.value)
  const index = points.findIndex(p => shown(p.value) !== latestShown)
  const before = points[index]
  const first = points[index - 1]
  if (!before || !first)
    return { kind: 'unchanged' }
  const adjacent = Date.parse(first.date) - Date.parse(before.date) === MS_PER_DAY
  return { kind: 'changed', before, changedOn: adjacent ? first.date : null }
}
