import { describe, expect, it } from 'vitest'
import { capTitleOnlyNews, MAX_TITLE_ONLY_NEWS } from './title-only-quota.js'

function news(id: number, body: boolean) {
  return { id, title: `第 ${id} 則標題`, contentText: body ? `第 ${id} 則標題。內文交代事件經過與相關數字。` : null }
}
const T = (id: number) => news(id, false)
const B = (id: number) => news(id, true)
const ids = (xs: { id: number }[]) => xs.map(x => x.id)

describe('capTitleOnlyNews', () => {
  it('上限是 3 則', () => {
    expect(MAX_TITLE_ONLY_NEWS).toBe(3)
  })

  it('有內文的候選足夠時，只有標題的則數不超過上限，總則數不變', () => {
    const picked = [T(1), T(2), B(3), T(4), T(5), T(6), B(7), T(8)]
    const candidates = [...picked, B(9), B(10), B(11), B(12)]
    const out = capTitleOnlyNews(picked, candidates)
    expect(out).toHaveLength(8)
    expect(out.filter(n => n.contentText === null)).toHaveLength(3)
  })

  it('保留 editor 排在前面的只有標題新聞，換掉排在後面的，補上的有內文新聞照候選順序接在最後', () => {
    const picked = [T(1), T(2), B(3), T(4), T(5), T(6), B(7), T(8)]
    const candidates = [B(20), ...picked, B(21), B(22)]
    expect(ids(capTitleOnlyNews(picked, candidates))).toEqual([1, 2, 3, 4, 7, 20, 21, 22])
  })

  it('有內文的候選不足時，用只有標題的新聞補位，總則數不變', () => {
    const picked = [T(1), T(2), T(3), T(4), T(5), T(6)]
    const candidates = [...picked, B(7)]
    const out = capTitleOnlyNews(picked, candidates)
    expect(ids(out)).toEqual([1, 2, 3, 4, 5, 7])
    expect(out).toHaveLength(6)
  })

  it('沒有可換的有內文候選時原樣回傳', () => {
    const picked = [T(1), T(2), T(3), T(4), T(5)]
    expect(ids(capTitleOnlyNews(picked, [...picked, T(6)]))).toEqual([1, 2, 3, 4, 5])
  })

  it('只有標題的則數在上限內時不動，只有標題的新聞仍可入選', () => {
    const picked = [T(1), B(2), T(3), T(4), B(5)]
    expect(ids(capTitleOnlyNews(picked, [...picked, B(6)]))).toEqual([1, 2, 3, 4, 5])
  })

  it('只有標題的判定與 #173 相同：內文只是重述標題也算只有標題', () => {
    const restated = (id: number) => ({ id, title: `第 ${id} 則標題`, contentText: `第 ${id} 則標題` })
    const picked = [restated(1), restated(2), restated(3), restated(4)]
    expect(ids(capTitleOnlyNews(picked, [...picked, B(5)]))).toEqual([1, 2, 3, 5])
  })
})
