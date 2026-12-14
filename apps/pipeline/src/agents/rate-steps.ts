// Fed 升降息碼數與快照不符的說法（#253）：12/11 報告的當日論點寫「Fed升息2碼已落地」，快照的調整幅度是 0.25 個百分點。
// 只拿掉碼數，不改寫成快照的碼數：決議隔天才生效，快照可能還停在上一次調整，換成那個數字也可能是錯的。
// 這時新聞寫對的碼數也會被拿掉：只憑快照分不出對錯（12/11 那句正是快照停在 12-09 時寫錯的），少一個數字好過寫錯。

export interface RateMove { hike: boolean, steps: number, dataDate: string, changedOn: string | null }

// snapshot.ts resolvePrev 的格式：「- 聯邦資金利率目標區間上限：4.25%（2026-12-13、調整前 4%、2026-12-10 起調升 0.25 個百分點、即 1 碼）」
const TARGET_ROW = /^- 聯邦資金利率目標區間上限：[^（\n]*（(\d{4}-\d{2}-\d{2})[^）\n]*?、(?:(\d{4}-\d{2}-\d{2}) 起)?(調升|調降) ([\d.]+) 個百分點/m

/** 從市場數據快照讀出目標區間最近一次調整；沒有這一行或範圍內沒有調整時回 null。 */
export function rateMoveFromSnapshot(snapshot: string | null | undefined): RateMove | null {
  const m = snapshot?.match(TARGET_ROW)
  if (!m?.[1] || !m[4])
    return null
  return { hike: m[3] === '調升', steps: Number(m[4]) / 0.25, dataDate: m[1], changedOn: m[2] ?? null }
}

// 用正面列舉判斷，不用排除清單：改寫後的字直接進報告、沒有人複核，「排除 2 碼升息」拿掉碼數會變成「排除升息」。
// 子句裡除了 Fed、時間、宣布這類字之外還有別的字，就不確定是在講這次已經做的調整，一律不動。
const FED = /(?:美國)?聯準會(?:（Fed）|\(Fed\))?|Fed(?!Watch)|FOMC/gi
const RATE = '(?:(?:聯邦資金|基準|政策)?利率(?:目標區間)?|目標區間)'
const COUNT = '(\\d+(?:\\.\\d+)?|[一二兩三四])\\s*碼'
const STEPS = new RegExp(
  `(升息|加息|降息|調升|調降|上調|下調|調高|調低|[升降])(\\s*${RATE})?(?:了|幅度)?[為達]?\\s*${COUNT}(?:（[^）]*(?:百分點|基點)[^）]*）)?`
  + `|\\s*${COUNT}的?(升息|降息)`,
  'g',
)
const PLAIN_WORDS = new RegExp(
  `[將把]\\s*${RATE}|利率決議|不過|隨著|由於|顯示|已經?|最終|正式|意外|如期|再度|一次|一口氣|[此這本]次|昨[夜晚日天]|今晨|凌晨|[本上]?[週周][一二三四五]|[本上][週周]`
  + `|一?如(?:市場)?預期|符合(?:市場)?預期|宣布|決議|決定|會議|會後|結果|公布|出爐|落幕|\\d{1,2}/\\d{1,2}|\\d{1,2}\\s*月(?:\\s*\\d{1,2}\\s*日)?|[\\s但而也則並在於]`,
  'g',
)
const PLAIN_TAIL = /^\s*(?:$|[也已]*(?:正式)?(?:落地|生效)|(?:符合|如|優於|高於|低於)預期$|[至到]\s*[\d.]+\s*%|後(?!.*[才會將再若可])|推升|壓抑|帶動|引發|衝擊|拖累)/
// 同一句前面出現過就不判：假設、預測、累計或回顧。
const OTHER_CONTEXT_BEFORE = /若(?!干)|如果|假[如設使]|要是|一旦|萬一|除非|只要|倘|(?<!(?:符合|如)(?:市場)?)預期|預測|估(?!值)|認為|點陣圖|情境|主張|機率|FedWatch|期貨|歷史|過去|回顧|當時|曾|以來|累計|[今去前明]年|20\d\d/i
const OTHER_CONTEXT_AFTER = /機率|可能|情境|[並而]非|不是|不會|尚未|(?<!(?:符合|如)(?:市場)?)預期|？|\?/
const MONTH = /(\d{1,2})(?:\/\d|\s*月)/g
const CHINESE_COUNT: Record<string, number> = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4 }

const isPlain = (text: string): boolean => text.replace(FED, '').replace(PLAIN_WORDS, '') === ''
const namesFed = (text: string): boolean => text.search(FED) >= 0

// 寫明的月份早於快照那次調整，講的是更早的調整。沒寫年份，取資料日以前最近的那個月；快照沒有生效日時無從比較，當作更早。
function namesEarlierMonth(text: string, move: RateMove): boolean {
  const year = Number(move.dataDate.slice(0, 4))
  const dataMonth = Number(move.dataDate.slice(5, 7))
  return [...text.matchAll(MONTH)].some((m) => {
    const month = Number(m[1])
    const ym = `${month > dataMonth ? year - 1 : year}-${String(month).padStart(2, '0')}`
    return move.changedOn === null || ym < move.changedOn.slice(0, 7)
  })
}

interface Clause { text: string, before: string, previous: string, next: string }

// 主詞可以在前一個子句：「聯準會決議出爐，調升 2 碼」。
function isThisMove(head: string, tail: string, c: Clause, move: RateMove): boolean {
  return isPlain(head)
    && (namesFed(head) || (namesFed(c.previous) && isPlain(c.previous)))
    && PLAIN_TAIL.test(tail)
    && !OTHER_CONTEXT_BEFORE.test(c.before)
    && !(tail.trim() === '' && OTHER_CONTEXT_AFTER.test(c.next))
    && !namesEarlierMonth(head, move)
}

function fixClause(c: Clause, move: RateMove): string {
  return c.text.replace(STEPS, (...args) => {
    const [match, verbBefore, rate, countAfter, countBefore, verbAfter, offset] = args as [string, string | undefined, string | undefined, string | undefined, string | undefined, string | undefined, number]
    const verb = verbBefore ?? verbAfter ?? ''
    const count = countAfter ?? countBefore ?? ''
    const steps = CHINESE_COUNT[count] ?? Number(count)
    if (/[升高加]|上調/.test(verb) !== move.hike || steps === move.steps)
      return match
    if (!isThisMove(c.text.slice(0, offset), c.text.slice(offset + match.length), c, move))
      return match
    return `${verb.length === 1 ? `${verb}息` : verb}${rate ?? ''}`
  })
}

function fixText(text: string, move: RateMove): string {
  // 奇數位是分隔符號。
  const parts = text.split(/([，,、：:；。！!？?\n])/)
  let sentenceStart = 0
  const fixed = parts.map((part, i) => {
    if (i % 2 === 1) {
      if (/[；。！!？?\n]/.test(part))
        sentenceStart = i + 1
      return part
    }
    const hasPrevious = i - 2 >= sentenceStart
    const endsSentence = /[；。！!？?\n]/.test(parts[i + 1] ?? '')
    return fixClause({
      text: part,
      before: parts.slice(sentenceStart, i).join(''),
      previous: hasPrevious ? parts[i - 2] ?? '' : '',
      next: endsSentence ? parts[i + 1] ?? '' : parts[i + 2] ?? '',
    }, move)
  }).join('')
  if (fixed !== text)
    console.warn(`[rate-steps] 碼數與快照的 ${move.steps} 碼不符，已拿掉：${text}`)
  return fixed
}

/**
 * 拿掉 LLM 產出裡與快照不符的 Fed 升降息碼數，走遍物件與陣列的所有字串。
 * `citations` 是引文與來源標題，要與原文一致，不動。寧可漏抓，也不改掉正確的句子。
 */
export function dropWrongRateSteps<T>(value: T, snapshot: string | null | undefined): T {
  const move = rateMoveFromSnapshot(snapshot)
  return move ? walk(value, move) as T : value
}

function walk(value: unknown, move: RateMove): unknown {
  if (typeof value === 'string')
    return fixText(value, move)
  if (Array.isArray(value))
    return value.map(v => walk(v, move))
  if (typeof value !== 'object' || value === null)
    return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'citations' ? v : walk(v, move)]))
}
