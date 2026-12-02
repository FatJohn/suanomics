import { hasBodyBeyondTitle } from '@suanomics/shared'

export const MAX_TITLE_ONLY_NEWS = 3

interface QuotaNews { id: number, title: string, contentText: string | null }

export function isTitleOnlyNews(n: { title: string, contentText: string | null }): boolean {
  return !hasBodyBeyondTitle(n.title, n.contentText)
}

/**
 * 只有標題的新聞（判定用 `hasBodyBeyondTitle`，與分析階段相同）在選稿裡最多 `max` 則。
 * 超出的從 editor 排序的後面換掉，改補候選裡還沒選的有內文新聞，總則數不變；
 * 有內文的候選不夠換時，留著只有標題的新聞補位。
 */
export function capTitleOnlyNews<T extends QuotaNews>(picked: readonly T[], candidates: readonly T[], max = MAX_TITLE_ONLY_NEWS): T[] {
  const pickedIds = new Set(picked.map(n => n.id))
  const spare = candidates.filter(c => !pickedIds.has(c.id) && !isTitleOnlyNews(c))
  const excess = picked.filter(isTitleOnlyNews).slice(max)
  const swapCount = Math.min(excess.length, spare.length)
  const dropped = new Set(excess.slice(excess.length - swapCount).map(n => n.id))
  return [...picked.filter(n => !dropped.has(n.id)), ...spare.slice(0, swapCount)]
}
