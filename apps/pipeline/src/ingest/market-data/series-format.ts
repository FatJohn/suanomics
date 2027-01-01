import type { SeriesSpec } from './series-config.js'
import { TWSE_SECTORS } from './twse-sectors.js'

// toFixed(2) 後去尾零：4.32 → '4.32'、3.10 → '3.1'、3.00 → '3'。
export function trimTrailingZeros(s: string): string {
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

function withThousands(intStr: string): string {
  // 千分位只處理整數部分、符號另行拼接。
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * 快照 block 實際印出來的**數值**（四捨五入之後）。
 *
 * 為什麼要單獨存在：block 對「點／億元／千人／口／張」走 `Math.round`，費半原值
 * `10447.49` 印成 `10,447 點`。模型只看得到後者，照抄天經地義，但 D4 的容差是
 * `max(0.01, |b|×1e-6)`——一個完全誠實照抄的模型必然不及格。
 * 稽核要比對的是「模型實際被給的那些表示法」，所以顯示值必須能被 code 取得。
 *
 * 它與 {@link formatSeriesValue} 的關係由**守衛測試**釘住：「從 formatter 輸出解析回來的數
 * === 本函式回傳值」，對 SERIES_SPECS 每一種 unit 都驗。單側改壞會讓該測試變紅（實測過）。
 *
 * 注意 formatter 並非每一支都呼叫本函式：`%`／`元`／`美元`／`億股` 四支直接用 `value`
 * 格式化，因為 `Number((-0.004).toFixed(2))` 是 `-0` 而 `(-0).toFixed(2)` 回 `"0.00"`，
 * 走 `shown` 會把既有的 `-0%` 顯示變成 `0%`（踩得到 us-yield-spread-10y2y、us-10y-real-rate）。
 * 兩者數值恆等，差別只在 `-0` 的字面——守衛測試對 `-0` 正規化，故那一格是它的盲點。
 */
export function displayValueOf(value: number, spec: SeriesSpec): number {
  switch (spec.unit) {
    case '%':
    case '元':
    case '美元':
    case '億股':
      return Number(value.toFixed(2))
    case '點':
    case '億元':
    case '千人':
    case '口':
    case '張':
      return Math.round(value)
  }
}

// 數字格式由 unit 決定（exhaustive switch）、正負號由 spec.kind 決定：
// - % / 元 / 美元：小數 2 位、去尾零、無千分位、無正號
// - 點 / 億元 / 千人 / 口 / 張：千分位、0 位小數；kind === 'flow' 才帶正負號
// 正負號不可由 unit 推：「億元」同時被 flow（三大法人買賣超）與 level（融資餘額）使用，
// 用 unit 判必然錯一邊——存量標成 +2,825 億元會被讀成「增加 2,825 億」。
export function formatSeriesValue(value: number, spec: SeriesSpec): string {
  const shown = displayValueOf(value, spec)
  switch (spec.unit) {
    case '%':
    case '元':
    case '美元': {
      // 這三種 unit 目前全是 level（殖利率、匯率、油價），負值自然帶負號、不需正號。
      // 仍照 kind 加正號是為了讓「標了 flow 就會顯示方向」這條規則在所有 unit 一致——
      // 否則日後新增 %-unit 的 flow 序列（例如某種變動幅度）會標了卻不生效。
      const sign = value >= 0 && spec.kind === 'flow' ? '+' : ''
      // 這裡刻意用 `value` 而非 `shown`：`Number((-0.004).toFixed(2))` 是 `-0`，
      // 而 `(-0).toFixed(2)` 回 `"0.00"`——改用 shown 會把 main 印的 `-0%` 變成 `0%`。
      // 那是**顯示行為改動**（踩得到的序列：us-yield-spread-10y2y、us-10y-real-rate），
      // 而這次改動承諾 fmt 一個字元都不改。兩者數值相同（-0 === 0），單一真相不受影響。
      return `${sign}${trimTrailingZeros(value.toFixed(2))}${spec.unit}`
    }
    case '點':
    case '億元':
    case '千人':
    case '口':
    case '張': {
      // 負號一律保留（不論 kind）；正號只有 flow 才加。早期版本在 level 走
      // `sign='' + Math.abs()`，會把負值靜默寫成正的——今日的 level 序列都不會為負
      // 所以沒出事，但那是資料湊巧、不是設計。
      const sign = shown < 0 ? '-' : (spec.kind === 'flow' ? '+' : '')
      // 點 / 億元 / 千人 / 口 / 張：數字與單位間留一個半形空白（對齊 spec 範例「23,150 點」）。
      return `${sign}${withThousands(String(Math.abs(shown)))} ${spec.unit}`
    }
    case '億股': {
      // 借券賣出餘額：億股尺度、2 位小數（去尾零）+ 千分位 + 半形空白、無正負號（存量）
      // 同上，用 value 保住 `-0` 的既有顯示。
      const fixed = value.toFixed(2)
      const dot = fixed.indexOf('.')
      const withSep = `${withThousands(fixed.slice(0, dot))}${fixed.slice(dot)}`
      return `${trimTrailingZeros(withSep)} ${spec.unit}`
    }
  }
}

// 流量序列（值本身帶方向）的 delta 措辭；存量（融資餘額）不在此、走差值規則。
// 「哪些序列是 flow」由 SeriesSpec.kind 認定、本表只負責措辭：新增 flow 序列時漏補措辭
// 會退化成省略 delta 描述（既有 null 路徑），而不是被誤當水準值。一致性由守衛測試釘住。
export const FLOW_PHRASES: Record<string, { posCont: string, negCont: string, toPos: string, toNeg: string }> = {
  'taiex-institutional-net': { posCont: '連續買超', negCont: '連續賣超', toPos: '由賣轉買', toNeg: '由買轉賣' },
  'taiex-foreign-net': { posCont: '連續買超', negCont: '連續賣超', toPos: '由賣轉買', toNeg: '由買轉賣' },
  'taiex-trust-net': { posCont: '連續買超', negCont: '連續賣超', toPos: '由賣轉買', toNeg: '由買轉賣' },
  'taiex-dealer-net': { posCont: '連續買超', negCont: '連續賣超', toPos: '由賣轉買', toNeg: '由買轉賣' },
  'us-nonfarm-payrolls': { posCont: '連續增加', negCont: '連續減少', toPos: '由減轉增', toNeg: '由增轉減' },
  'foreign-taifex-net': { posCont: '持續淨多', negCont: '持續淨空', toPos: '由淨空轉淨多', toNeg: '由淨多轉淨空' },
  ...Object.fromEntries(TWSE_SECTORS.map(s => [s.seriesId, { posCont: '連續上漲', negCont: '連續下跌', toPos: '由跌轉漲', toNeg: '由漲轉跌' }])),
}

// 變化描述由 formatter 算好、analyst 照抄即可、維持「不得推算」防幻覺紀律。
// 回 null 表示省略（流量含 0 的邊界、語意模糊不硬給）。
export function formatDelta(spec: SeriesSpec, latest: number, prev: number, prevWord: string): string | null {
  if (spec.kind === 'flow') {
    const flow = FLOW_PHRASES[spec.seriesId]
    if (!flow)
      return null
    if (latest > 0 && prev > 0)
      return flow.posCont
    if (latest < 0 && prev < 0)
      return flow.negCont
    if (latest > 0 && prev < 0)
      return flow.toPos
    if (latest < 0 && prev > 0)
      return flow.toNeg
    return null
  }
  if (spec.unit === '%') {
    const d = latest - prev
    const abs = trimTrailingZeros(Math.abs(d).toFixed(2))
    if (abs === '0')
      return `與${prevWord}持平`
    return `較${prevWord} ${d > 0 ? '+' : '-'}${abs} 個百分點`
  }
  // 水準值（點 / 元 / 美元 / 存量億元 / 千人 / 口 / 億股 / 張）：差值 + 變動%
  const d = latest - prev
  const sign = d >= 0 ? '+' : '-'
  // 元/美元/億股 帶 2 位小數（去尾零）；元/美元 數字與單位間無空白、其餘（點/億元/千人/口/億股）有半形空白
  const decimalUnit = spec.unit === '元' || spec.unit === '美元' || spec.unit === '億股'
  const noSpaceUnit = spec.unit === '元' || spec.unit === '美元'
  const absStr = decimalUnit
    ? trimTrailingZeros(Math.abs(d).toFixed(2))
    : withThousands(String(Math.round(Math.abs(d))))
  if (absStr === '0')
    return `與${prevWord}持平`
  const diffPart = noSpaceUnit ? `${sign}${absStr}${spec.unit}` : `${sign}${absStr} ${spec.unit}`
  if (prev === 0)
    return diffPart
  const pct = trimTrailingZeros((Math.abs(d) / Math.abs(prev) * 100).toFixed(2))
  return `${diffPart} / ${sign}${pct}%`
}
