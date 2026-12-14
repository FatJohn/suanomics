import type { SeriesSpec } from './series-config.js'
import type { RawPoint } from './transform.js'
import { Buffer } from 'node:buffer'
import { previousTradingDay, taipeiDateOf } from '@suanomics/shared'
import { fetchSource } from './fetch-source.js'

const TAIFEX_URL = 'https://www.taifex.com.tw/cht/3/futContractsDateDown'
const MS_PER_DAY = 86_400_000
const QUERY_WINDOW_DAYS = 14
// 當日未平倉約台北 16:15 公布，留 15 分鐘餘裕：16:30 起才把當日算進查詢區間。
const MS_FROM_SETTLEMENT_TO_MIDNIGHT = 7.5 * 3_600_000
// 期交所的錯誤頁約 600 字元，訊息在最後的 alert 裡，截太短會只剩 DOCTYPE。
const ERROR_BODY_CHARS = 600

// 用標頭名稱定位欄位（非寫死序號、防 TAIFEX 調欄序 silent break）。
const COL_DATE = '日期'
const COL_PRODUCT = '商品名稱'
const COL_IDENTITY = '身份別'
const COL_NET_OI = '多空未平倉口數淨額'
const COL_LONG_OI = '多方未平倉口數'
const COL_SHORT_OI = '空方未平倉口數'
const TARGET_PRODUCT = '臺股期貨'
// TAIFEX 官方分類「外資及陸資」＝外資+陸資合計、無法拆純外資；displayName 用業界簡稱「外資台指期淨部位」。
const TARGET_IDENTITY = '外資及陸資'

// TAIFEX 日期 YYYY/MM/DD → ISO YYYY-MM-DD
function toIsoDate(raw: string): string {
  return raw.trim().replace(/\//g, '-')
}

// 成功的 CSV body 以「日期,」開頭；查無資料與查詢錯誤都回 HTML。
// 篩臺股期貨/外資及陸資、取多空未平倉口數淨額。非 CSV 或欄名缺失 → 回 []，由 fetchTaifexSeries 判成失敗。
export function parseTaifexContracts(csvText: string): RawPoint[] {
  const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0)
  const header = lines[0]
  if (!header || !header.startsWith(COL_DATE))
    return []
  const cols = header.split(',')
  const iDate = cols.indexOf(COL_DATE)
  const iProduct = cols.indexOf(COL_PRODUCT)
  const iIdentity = cols.indexOf(COL_IDENTITY)
  const iNet = cols.indexOf(COL_NET_OI)
  const iLongOi = cols.indexOf(COL_LONG_OI)
  const iShortOi = cols.indexOf(COL_SHORT_OI)
  if (iDate < 0 || iProduct < 0 || iIdentity < 0 || iNet < 0)
    return []
  return lines.slice(1).flatMap((line) => {
    const c = line.split(',')
    if (c[iProduct]?.trim() !== TARGET_PRODUCT || c[iIdentity]?.trim() !== TARGET_IDENTITY)
      return []
    // 盤中（約 16:15 結算揭露前）未平倉尚未揭露、多空未平倉口數會皆為 0；
    // 已結算交易日這兩腿必非 0（台指期永遠有未平倉部位），故此過濾不會誤刪真實資料。
    if (iLongOi >= 0 && iShortOi >= 0) {
      const longOi = Number((c[iLongOi] ?? '').replace(/,/g, ''))
      const shortOi = Number((c[iShortOi] ?? '').replace(/,/g, ''))
      if (longOi === 0 && shortOi === 0)
        return []
    }
    const date = toIsoDate(c[iDate] ?? '')
    const value = Number((c[iNet] ?? '').replace(/,/g, ''))
    return date && Number.isFinite(value) ? [{ date, value }] : []
  })
}

// 結束日晚於最新資料日時，期交所回「日期時間錯誤」網頁、一筆都不給（#254：週一早上查到週日），
// 所以結束日取最近一個已公布未平倉的交易日。
// 起訖格式是期交所要的 YYYY/MM/DD。
function queryWindow(now: Date): { start: string, end: string } {
  const end = previousTradingDay(taipeiDateOf(new Date(now.getTime() + MS_FROM_SETTLEMENT_TO_MIDNIGHT)), 'tw')
  const start = new Date(Date.parse(end) - QUERY_WINDOW_DAYS * MS_PER_DAY).toISOString().slice(0, 10)
  return { start: start.replaceAll('-', '/'), end: end.replaceAll('-', '/') }
}

/**
 * 抓單一 TAIFEX 契約序列（POST + 解碼 + parse）。
 * - sourceCode = commodityId（台指期 TXF）
 * - 查結束日往回 QUERY_WINDOW_DAYS 天（回窗內所有交易日；snapshot 取最新+前值算 delta）
 * - CSV 是 MS950、錯誤頁是 UTF-8，依回應的 charset 解碼，錯誤訊息才讀得懂
 * - 逾時與非 200 的轉譯走共用的 `fetchSource`
 * - 區間必含交易日，所以解析出 0 筆一律 throw（caller 計入 failures）；休市表沒列的臨時休市
 *   （如颱風）會讓結束日晚於最新資料日，隔天也列入失敗，前一交易日的值通常已在前一次執行寫入
 */
export async function fetchTaifexSeries(spec: SeriesSpec, now: Date = new Date(), timeoutMs = 15_000): Promise<RawPoint[]> {
  const { start, end } = queryWindow(now)
  const body = `queryStartDate=${start}&queryEndDate=${end}&commodityId=${encodeURIComponent(spec.sourceCode)}`
  const label = `taifex-client: ${spec.sourceCode}`
  const { contentType, text } = await fetchSource(TAIFEX_URL, {
    label,
    timeoutMs,
    init: {
      method: 'POST',
      headers: { 'User-Agent': 'Mozilla/5.0', 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    },
    decode: async (res) => {
      const contentType = res.headers.get('content-type') ?? ''
      const encoding = /charset=utf-8/i.test(contentType) ? 'utf-8' : 'big5'
      return { contentType, text: new TextDecoder(encoding).decode(Buffer.from(await res.arrayBuffer())) }
    },
  })
  const points = parseTaifexContracts(text)
  if (points.length === 0)
    throw new Error(`${label} ${start}~${end} 解析出 0 筆，content-type=${contentType}，內容開頭：${text.replace(/\s+/g, ' ').trim().slice(0, ERROR_BODY_CHARS)}`)
  return points
}
