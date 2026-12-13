import type { CandidateBasis } from '../../db/repos/news-repo.js'
import { CostGateError } from '../../agents/cost-gate.js'
import { callNewsCategorizer } from '../../agents/news-categorizer.js'
import { callNewsTagger } from '../../agents/news-tagger.js'
import { getUnclassifiedNewsItems, updateNewsItemCategories, updateNewsItemTopicTags } from '../../db/repos/news-repo.js'
import { candidateWindowDays } from './candidate-window.js'

export const BATCH_SIZE = 15

interface LlmItem { id: number, title: string, excerpt: string }

// prompt 只帶前 150 字，聯邦公報全文的這一段全是版頭，要從 SUMMARY 開始才有內容。
export function classificationExcerpt(contentText: string | null): string {
  const text = contentText ?? ''
  if (!text.startsWith('[Federal Register Volume'))
    return text
  const summary = /^SUMMARY:\s*/m.exec(text)
  return summary ? text.slice(summary.index + summary[0].length) : text
}

/** 每批各自寫回：失敗的批次留在待分類清單，下一次再處理，不拖累已付費的結果。 */
async function storeInBatches(step: string, items: readonly LlmItem[], store: (batch: LlmItem[]) => Promise<number>): Promise<number> {
  let stored = 0
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE)
    try {
      stored += await store(batch)
    }
    catch (err) {
      if (err instanceof CostGateError)
        throw err
      console.warn(`[classify] ${step} 失敗，${batch.length} 則留到下一次：`, err)
    }
  }
  return stored
}

/** 補上報告日候選窗內還沒分類或還沒標 topic tag 的新聞。窗外的不會入選，不花錢分類。 */
export async function classifyPendingNews(date: string, basis: CandidateBasis): Promise<{ pending: number, categorized: number, tagged: number }> {
  const pending = (await getUnclassifiedNewsItems(date, candidateWindowDays(date), basis))
    .map(i => ({ id: i.id, title: i.title, excerpt: classificationExcerpt(i.contentText), category: i.category, taggedAt: i.taggedAt }))
  const categorized = await storeInBatches('categorize', pending.filter(i => i.category === null), async (batch) => {
    const results = await callNewsCategorizer(batch)
    await updateNewsItemCategories(results)
    return results.length
  })
  const tagged = await storeInBatches('tag', pending.filter(i => i.taggedAt === null), async (batch) => {
    const tagsById = new Map((await callNewsTagger(batch)).map(r => [r.id, r.tags]))
    // LLM 沒回的也寫空陣列，tagged_at 才會設上，不會每次重標。
    await updateNewsItemTopicTags(batch.map(i => ({ id: i.id, topicTags: tagsById.get(i.id) ?? [] })))
    return batch.length
  })
  return { pending: pending.length, categorized, tagged }
}
