/**
 * 前值基準是「上次調整」的序列（`SeriesSpec.prevBasis === 'last-change'`）往回看幾個點。
 * refresh 從來源抓的筆數與快照從 DB 撈的筆數共用這個值：抓得比撈得淺，DB 裡就沒有可找的調整。
 * FRED 的目標區間是 7 天都有值的日頻，800 點約 2.2 年；更久沒調整時快照寫「資料起日以來未調整」，不會誤報。
 */
export const LAST_CHANGE_LOOKBACK = 800

interface Point { date: string, value: number }

export type LastChange
  = | { kind: 'changed', before: Point, changedOn: string }
    | { kind: 'unchanged', since: string }

/** points 最新在前。`shown` 是快照印出來的值（snapshot 的 displayValueOf）：印出來一樣就不算調整。 */
export function findLastChange(points: Point[], shown: (value: number) => number): LastChange | null {
  const latest = points[0]
  if (!latest)
    return null
  const latestShown = shown(latest.value)
  let changedOn = latest.date
  for (const p of points.slice(1)) {
    if (shown(p.value) !== latestShown)
      return { kind: 'changed', before: p, changedOn }
    changedOn = p.date
  }
  return { kind: 'unchanged', since: changedOn }
}
