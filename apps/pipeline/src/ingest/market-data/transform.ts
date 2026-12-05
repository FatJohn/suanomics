export interface RawPoint { date: string, value: number } // date: 'YYYY-MM-DD'

// yoy 的「12 個月前」以 (year-1, 同月) 比對、日取該月任一筆（FRED 月頻固定每月 1 日）。
// 之所以用「同月對照」而非「往回數 12 個現有點」：FRED 月頻可能缺月、
// 數點會錯位、用 year-month key 才能保證拿到真正去年同月的基準值。
function monthKey(date: string): string {
  return date.slice(0, 7)
}

function shiftYearKey(date: string): string {
  const y = Number(date.slice(0, 4)) - 1
  return `${y}${date.slice(4, 7)}`
}

export interface YoySkip { date: string, baseMonth: string, reason: 'missing-base' }

/**
 * 年增率換算，並回報因去年同月缺值而算不出來的月份。
 * 基期月早於輸入的最早月份時不算缺值：那只是抓取窗沒涵蓋到，不是來源沒有資料。
 */
export function transformYoy(points: RawPoint[]): { points: RawPoint[], skipped: YoySkip[] } {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date))
  const byMonth = new Map(sorted.map(p => [monthKey(p.date), p.value]))
  const firstMonth = sorted[0] ? monthKey(sorted[0].date) : ''
  const out: RawPoint[] = []
  const skipped: YoySkip[] = []
  for (const p of sorted) {
    const baseMonth = shiftYearKey(p.date)
    const prev = byMonth.get(baseMonth)
    if (prev === undefined) {
      if (baseMonth >= firstMonth)
        skipped.push({ date: p.date, baseMonth, reason: 'missing-base' })
      continue
    }
    // prev === 0 也跳過：避免除以零產生 Infinity/NaN。
    if (prev !== 0)
      out.push({ date: p.date, value: (p.value / prev - 1) * 100 })
  }
  return { points: out, skipped }
}

export function applyTransform(kind: 'level' | 'yoy' | 'mom-diff', points: RawPoint[]): RawPoint[] {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date))
  if (kind === 'level')
    return sorted
  if (kind === 'yoy')
    return transformYoy(sorted).points
  // mom-diff
  return sorted.flatMap((p, i) => {
    const prev = sorted[i - 1]
    return prev ? [{ date: p.date, value: p.value - prev.value }] : []
  })
}

export function applySpread(a: RawPoint[], b: RawPoint[]): RawPoint[] {
  const bByDate = new Map(b.map(p => [p.date, p.value]))
  return [...a]
    .sort((x, y) => x.date.localeCompare(y.date))
    .flatMap((p) => {
      const bv = bByDate.get(p.date)
      return bv === undefined ? [] : [{ date: p.date, value: p.value - bv }]
    })
}
