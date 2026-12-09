// Shared hard-cut truncation：撞 max 時切到 max-1 並補 '…'（省 1 字保語意連續）。
// 讀者面 prose 請改用 truncateAtSentence（句界截斷、不補「…」）；本函式用於 title /
// heading / prompt-input 素材那類「硬切無妨」的欄位。
export function clampString(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`
}

// clampString 的 unknown-safe 包裝：LLM schema-overflow 防禦、非 string 直接 pass-through。
export function truncateString(s: unknown, max: number): string | unknown {
  return typeof s === 'string' ? clampString(s, max) : s
}

// 讀者面 prose 句界截斷：取代 hard-cut（slice+「…」）。
// 截到 max 內最後一個完整句（。！？ 或其後緊跟的收尾符號）、不補符號。
// 找不到句界、或句界早於 minLen → fallback 硬切到 max（length ≤ max ≥ min、不 throw）。
const SENTENCE_ENDERS = new Set(['。', '！', '？'])
const TRAILING_CLOSERS = new Set(['」', '』', '）', '"'])

export function truncateAtSentence(s: unknown, max: number, minLen = 0): string | unknown {
  if (typeof s !== 'string')
    return s
  if (s.length <= max)
    return s
  let end = -1
  for (let i = max - 1; i >= 0; i--) {
    const ch = s[i]
    if (ch !== undefined && SENTENCE_ENDERS.has(ch)) {
      end = i
      break
    }
  }
  if (end >= 0) {
    let j = end
    while (j + 1 < max) {
      const next = s[j + 1]
      if (next === undefined || !TRAILING_CLOSERS.has(next))
        break
      j++
    }
    const cut = j + 1
    if (cut >= minLen)
      return s.slice(0, cut)
  }
  return s.slice(0, max)
}

// 摘要截斷專用（#239）：句界截斷可能剛好留下「政策面有三則消息。」這類導引句、把它要帶出的內容切掉。
// 只在真的截斷時才丟結尾導引句，未超限的摘要原樣回傳；全部都是導引句時保留，不回空字串。
// 只認整句都是導引的短句：「以下／下列」開頭、「如下」結尾，或「（主詞）有 N 則消息」這類量詞接列舉名詞就結束的句子；
// 「有兩項數據超出預期」「4%以下為…」是內容句，寬鬆比對會在截斷時把它們誤刪（#239 驗收實測）。
const LEAD_IN_PATTERNS = [
  /^(?:以下|下列)|如下[。！？]$/,
  /^[^，、：；。！？]{0,8}有\s*[0-9０１２３４５６７８９一二兩三四五六七八九十幾數]+\s*[則項個點件條]?大?(?:消息|新聞|重點|變化|面向|方面|層面|事件|訊號|因素|議題|主軸|主線|動向|發展|看點|觀察)[。！？]$/,
]

// 最後一句的範圍 [start, end)：end 不含句尾的收尾符號，start 跳過前一句句末後的收尾符號。
function lastSentenceRange(s: string): { start: number, end: number } {
  let end = s.length
  while (end > 0 && TRAILING_CLOSERS.has(s[end - 1] ?? ''))
    end--
  let start = 0
  for (let i = end - 2; i >= 0; i--) {
    if (SENTENCE_ENDERS.has(s[i] ?? '')) {
      start = i + 1
      break
    }
  }
  while (start < end && TRAILING_CLOSERS.has(s[start] ?? ''))
    start++
  return { start, end }
}

export function truncateSummary(s: string, max: number): string {
  if (s.length <= max)
    return s
  let out = truncateAtSentence(s, max) as string
  for (;;) {
    const { start, end } = lastSentenceRange(out)
    if (start === 0 || !LEAD_IN_PATTERNS.some(p => p.test(out.slice(start, end))))
      return out
    out = out.slice(0, start)
  }
}
