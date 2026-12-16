import type { Narrative } from '@suanomics/shared'
import { NarrativeSchema, NarrativeSectionSchema } from '@suanomics/shared'

// 交代素材缺口的句型：讀者看不到我們的素材，「只有標題」「素材沒有涵蓋」對讀者沒有資訊，
// 只暴露 pipeline 內部狀態。user content 已要求不要這樣寫，模型仍照寫，所以改成程式檢查；
// 擋下後刪句、不重試，因為重試要多花一次 LLM 費用。
// 主詞限 pipeline 內部的素材詞：「路透報導未提及…」「台積電未揭露客戶名稱」是新聞事實，不擋；
// 「未揭露」只擋放在子句尾、沒有受詞的被動用法（「法案內容同樣未揭露。」）。
const GAP_SENTENCE_PATTERNS: readonly RegExp[] = [
  /[只僅](?:[有見剩]|看到)(?:新聞)?標題/,
  /(?:素材|資料|內文|原文)(?:中|裡)?[都皆均並也]?(?:同樣)?(?:沒有|沒|未|並未|尚未)(?:涵蓋|提及|提到|交代|說明|揭露)/,
  /未揭露(?=[，。！？!?；、]|$)/,
]

// 句子含句末標點（分號也算，讓「缺口子句；實質子句」只刪前半）與其後的收尾符號；
// 最後一句可以沒有句末標點，換行後孤立的標點自成一段，重組時不會被丟掉。
// 半形句點不當句界：數字的小數點（2.43%）會被切開。
const SENTENCE = /[^。！？!?；\n]*[。！？!?；]+[」』）"]*|[^。！？!?；\n]+|\n/g

export function sentencesOf(text: string): string[] {
  return text.match(SENTENCE) ?? []
}

function isGapSentence(sentence: string): boolean {
  return GAP_SENTENCE_PATTERNS.some(p => p.test(sentence))
}

export function stripGapSentences(text: string): { text: string, removed: string[] } {
  return stripSentencesBy(text, isGapSentence)
}

export function stripSentencesBy(text: string, isBad: (sentence: string) => boolean): { text: string, removed: string[] } {
  const removed: string[] = []
  const kept = sentencesOf(text).filter((s) => {
    if (!isBad(s))
      return true
    removed.push(s.trim())
    return false
  })
  return removed.length === 0 ? { text, removed } : { text: kept.join('').trim(), removed }
}

export interface StripNarrativeGapResult {
  narrative: Narrative
  removed: string[]
  // 刪了會讓欄位短於 schema 下限而留著的缺口句。刪下去 re-parse 會失敗、走重試或整份 narrative
  // 變 null；留著只多一句讀者用不到的話，所以這種欄位保留原文。
  skipped: string[]
}

/** 刪掉 narrative 讀者面文字裡交代素材缺口的句子。 */
export function stripNarrativeGapSentences(n: Narrative): StripNarrativeGapResult {
  return stripNarrativeSentencesBy(n, isGapSentence)
}

/**
 * 刪掉 narrative 讀者面文字裡 isBad 判中的句子。只動句子：citationUrls、claimIds、
 * relatedNewsIds 是 section 層級、內文沒有行內引用標號，刪句不會留下懸空引用，所以照留。
 * 輸出的每個欄位長度不低於 schema 下限（輸入本來就合 schema 時）。
 */
export function stripNarrativeSentencesBy(n: Narrative, isBad: (sentence: string) => boolean): StripNarrativeGapResult {
  const removed: string[] = []
  const skipped: string[] = []
  const strip = (s: string, min: number): string => {
    const r = stripSentencesBy(s, isBad)
    if (r.removed.length > 0 && r.text.length < min) {
      skipped.push(...r.removed)
      return s
    }
    removed.push(...r.removed)
    return r.text
  }
  const intro = strip(n.intro, NarrativeSchema.shape.intro.minLength ?? 0)
  const sections = n.sections.map((s) => {
    const takeaway = s.takeaway === null ? null : strip(s.takeaway, 0)
    return { ...s, takeaway: takeaway === '' ? null : takeaway, body: strip(s.body, NarrativeSectionSchema.shape.body.minLength ?? 0) }
  })
  const outro = strip(n.outro, NarrativeSchema.shape.outro.minLength ?? 0)
  return { narrative: { intro, sections, outro }, removed, skipped }
}

export function warnGapSentences({ removed, skipped }: StripNarrativeGapResult): void {
  if (removed.length > 0)
    console.warn(`[narrative-writer] gap sentences removed=${removed.length}: ${removed.join(' | ')}`)
  if (skipped.length > 0)
    console.warn(`[narrative-writer] gap sentences kept (field would fall under schema min)=${skipped.length}: ${skipped.join(' | ')}`)
}
