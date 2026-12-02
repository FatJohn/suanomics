import type { Narrative } from '@suanomics/shared'

// 交代素材缺口的句型（#190）：讀者看不到我們的素材，「只有標題」「素材沒有涵蓋」對讀者
// 沒有資訊，只暴露 pipeline 內部狀態。user content 已要求不要這樣寫，2026-12-01 影子報告
// 模型仍照寫，所以改成程式檢查。擋下後刪句、不重試，維護者 2026-12-02 決定（不多花 LLM 費用）。
const GAP_SENTENCE_PATTERNS: readonly RegExp[] = [
  /[只僅](?:[有見剩]|看到)(?:新聞)?標題/,
  /(?:素材|資料|報導|內文|原文|新聞|來源)(?:中|裡)?[都皆均並也]?(?:同樣)?(?:沒有|沒|未|並未|尚未)(?:涵蓋|提及|提到|交代|說明|揭露)/,
  /未揭露/,
]

// 句子含句末標點與其後的收尾符號；最後一句可以沒有句末標點。
const SENTENCE = /[^。！？\n]+(?:[。！？]+[」』）"]*)?|\n/g

function isGapSentence(sentence: string): boolean {
  return GAP_SENTENCE_PATTERNS.some(p => p.test(sentence))
}

export function stripGapSentences(text: string): { text: string, removed: string[] } {
  const removed: string[] = []
  const kept = (text.match(SENTENCE) ?? []).filter((s) => {
    if (!isGapSentence(s))
      return true
    removed.push(s.trim())
    return false
  })
  return removed.length === 0 ? { text, removed } : { text: kept.join('').trim(), removed }
}

/**
 * 刪掉 narrative 讀者面文字裡交代素材缺口的句子。只動句子：citationUrls、claimIds、
 * relatedNewsIds 是 section 層級、內文沒有行內引用標號，刪句不會留下懸空引用，所以照留。
 * 刪完是否仍合 schema 下限由呼叫端 re-parse 判定。
 */
export function stripNarrativeGapSentences(n: Narrative): { narrative: Narrative, removed: string[] } {
  const removed: string[] = []
  const strip = (s: string): string => {
    const r = stripGapSentences(s)
    removed.push(...r.removed)
    return r.text
  }
  const intro = strip(n.intro)
  const sections = n.sections.map((s) => {
    const takeaway = s.takeaway === null ? null : strip(s.takeaway)
    return { ...s, takeaway: takeaway === '' ? null : takeaway, body: strip(s.body) }
  })
  const outro = strip(n.outro)
  return { narrative: { intro, sections, outro }, removed }
}
