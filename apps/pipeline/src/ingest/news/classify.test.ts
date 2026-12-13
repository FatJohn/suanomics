import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DailyCostLimitExceededError, LlmAccountError } from '../../agents/cost-gate.js'
import { callNewsCategorizer } from '../../agents/news-categorizer.js'
import { callNewsTagger } from '../../agents/news-tagger.js'
import { getUnclassifiedNewsItems, updateNewsItemCategories, updateNewsItemTopicTags } from '../../db/repos/news-repo.js'
import { BATCH_SIZE, classificationExcerpt, classifyPendingNews } from './classify.js'

vi.mock('../../agents/news-categorizer.js')
vi.mock('../../agents/news-tagger.js')
vi.mock('../../db/repos/news-repo.js')

const DATE = '2026-12-10'

function pending(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, title: `t${i + 1}`, contentText: `c${i + 1}`, category: null, taggedAt: null }))
}

describe('classifyPendingNews', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(callNewsCategorizer).mockImplementation(async items => items.map(i => ({ id: i.id, category: 'macro' })))
    vi.mocked(callNewsTagger).mockImplementation(async items => items.map(i => ({ id: i.id, tags: ['fed'] })))
  })

  it('只讀報告日候選窗內還沒分類的新聞', async () => {
    vi.mocked(getUnclassifiedNewsItems).mockResolvedValue([])
    expect(await classifyPendingNews(DATE, 'published')).toEqual({ pending: 0, categorized: 0, tagged: 0 })
    expect(getUnclassifiedNewsItems).toHaveBeenCalledWith(DATE, 2, 'published')
    expect(callNewsCategorizer).not.toHaveBeenCalled()
  })

  it('一批失敗時其餘批次照樣寫回，失敗的那批留給下一次', async () => {
    vi.mocked(getUnclassifiedNewsItems).mockResolvedValue(pending(BATCH_SIZE * 2 + 1))
    vi.mocked(callNewsCategorizer).mockRejectedValueOnce(new Error('overloaded'))
    vi.mocked(callNewsTagger).mockRejectedValueOnce(new Error('overloaded'))
    expect(await classifyPendingNews(DATE, 'fetched')).toEqual({ pending: BATCH_SIZE * 2 + 1, categorized: BATCH_SIZE + 1, tagged: BATCH_SIZE + 1 })
    const categorized = vi.mocked(updateNewsItemCategories).mock.calls.flatMap(c => c[0].map(u => u.id))
    const tagged = vi.mocked(updateNewsItemTopicTags).mock.calls.flatMap(c => c[0].map(u => u.id))
    expect(Math.min(...categorized)).toBe(BATCH_SIZE + 1)
    expect(Math.min(...tagged)).toBe(BATCH_SIZE + 1)
  })

  it('只補缺的那一半：已有分類的不重分類，已標 tag 的不重標', async () => {
    vi.mocked(getUnclassifiedNewsItems).mockResolvedValue([
      { id: 1, title: 't1', contentText: null, category: 'macro', taggedAt: null },
      { id: 2, title: 't2', contentText: null, category: null, taggedAt: new Date() },
    ])
    await classifyPendingNews(DATE, 'fetched')
    expect(vi.mocked(callNewsCategorizer).mock.calls.map(c => c[0].map(i => i.id))).toEqual([[2]])
    expect(vi.mocked(callNewsTagger).mock.calls.map(c => c[0].map(i => i.id))).toEqual([[1]])
  })

  it('lLM 漏回 tag 的新聞也寫成空陣列，不會每輪重標', async () => {
    vi.mocked(getUnclassifiedNewsItems).mockResolvedValue(pending(2))
    vi.mocked(callNewsTagger).mockResolvedValue([{ id: 1, tags: ['fed'] }])
    await classifyPendingNews(DATE, 'fetched')
    expect(updateNewsItemTopicTags).toHaveBeenCalledWith([{ id: 1, topicTags: ['fed'] }, { id: 2, topicTags: [] }])
  })

  it.each([new LlmAccountError('401'), new DailyCostLimitExceededError(1, 2)])('%s 往外丟，之前成功的批次已經寫回', async (error) => {
    vi.mocked(getUnclassifiedNewsItems).mockResolvedValue(pending(BATCH_SIZE + 1))
    vi.mocked(callNewsCategorizer).mockImplementationOnce(async items => items.map(i => ({ id: i.id, category: 'macro' }))).mockRejectedValueOnce(error)
    await expect(classifyPendingNews(DATE, 'fetched')).rejects.toBe(error)
    expect(vi.mocked(updateNewsItemCategories).mock.calls.map(c => c[0].length)).toEqual([BATCH_SIZE])
  })
})

describe('classificationExcerpt', () => {
  it('聯邦公報全文跳過版頭，從 SUMMARY 開始', () => {
    const text = '[Federal Register Volume 91, Number 238 (Monday, December 14, 2026)]\n[Notices]\n\nAGENCY: Bureau of Industry and Security.\n\nSUMMARY: This rule adds 12 entities.\n\nDATES: x'
    expect(classificationExcerpt(text)).toBe('This rule adds 12 entities.\n\nDATES: x')
  })

  it('聯邦公報沒有 SUMMARY 時原樣回傳', () => {
    const text = '[Federal Register Volume 91, Number 238]\n[Notices]\nbody'
    expect(classificationExcerpt(text)).toBe(text)
  })

  it('其他來源不動，內文碰巧有 SUMMARY 也一樣', () => {
    expect(classificationExcerpt('內文 SUMMARY: x')).toBe('內文 SUMMARY: x')
    expect(classificationExcerpt(null)).toBe('')
  })
})
