/**
 * 從 corpus 正文挑出含年增／年減百分比的句子，補進 analyst 的素材。
 *
 * analyst 看到的 corpus 文件只有 LLM 寫的 80–120 字摘要，統計型新聞稿的分項數字會在
 * 那一層掉光（#212：證交所新聞稿的資通與視聽產品出口年增 72.9% 在正文裡、摘要只留總出口
 * 58.9%）。這裡用確定性規則從正文原句補回來，不再多一次 LLM 呼叫，也不必重跑既有摘要。
 */

/**
 * 哪些來源要抽。只收證交所公告：它的正文是 PDF 抽字、長度有限、句子以句號收尾，
 * 這套規則是對著它驗過的；要加來源時先看那個來源的正文長相再加。
 */
const KEY_FIGURE_SOURCE_SLUGS: ReadonlySet<string> = new Set(['twse-announcements'])

const MAX_SENTENCES = 5
// 沒有句號切開的超長片段多半是 PDF 表格抽字，整段塞進 prompt 只是雜訊。
const MAX_SENTENCE_CHARS = 300

const PERCENT_RE = /(\d+(?:\.\d+)?)\s*[%％]/g
// 「年增／年減」要在同一子句內接到百分比，才排得掉「今年增加」「去年減少」這類詞。
const YOY_RE = /年[增減][^，。；！？]{0,10}?\d+(?:\.\d+)?\s*[%％]/

// 比數值不比字串：摘要寫 58.9%、正文寫 58.90% 是同一個數字。
function percentsOf(s: string): number[] {
  return [...s.matchAll(PERCENT_RE)].map(m => Number(m[1]))
}

export function extractYoyFigureSentences(body: string | null, summary: string | null): string[] {
  if (!body)
    return []
  const known = new Set(percentsOf(summary ?? ''))
  const text = body
    .replace(/(^|\s)頁\s*\d+(?=\s)/g, ' ')
    .replace(/\s+/g, ' ')
  const out: string[] = []
  for (const raw of text.split(/(?<=[。！？])/)) {
    const s = raw.trim()
    if (s.length === 0 || s.length > MAX_SENTENCE_CHARS || !YOY_RE.test(s))
      continue
    if (percentsOf(s).every(p => known.has(p)))
      continue
    out.push(s)
    if (out.length >= MAX_SENTENCES)
      break
  }
  return out
}

export function keyFiguresFor(slug: string, rawExcerpt: string | null, summary: string | null): string[] {
  return KEY_FIGURE_SOURCE_SLUGS.has(slug) ? extractYoyFigureSentences(rawExcerpt, summary) : []
}
