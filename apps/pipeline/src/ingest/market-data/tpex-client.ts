import type { SeriesSpec } from './series-config.js'
import type { RawPoint } from './transform.js'
import { fetchSource, SOURCE_TIMEOUT_MS } from './fetch-source.js'
import { parseRocDate } from './twse-client.js'

const TPEX_OPENAPI_BASE = 'https://www.tpex.org.tw/openapi/v1'

/**
 * tpex_index（櫃買指數歷史資料、TPEx OpenAPI）→ 櫃買指數收盤點數。
 * 回物件陣列、當月逐日一列；`Date` 是西元 yyyymmdd（不是 TWSE OpenAPI 的民國 7 碼）、`Close` 無千分位。
 */
export function parseTpexIndex(body: unknown): RawPoint[] {
  if (!Array.isArray(body)) {
    console.warn(`tpex-client: tpex_index expected array body, got ${typeof body} — skip`)
    return []
  }
  return body.flatMap((r: { Date?: unknown, Close?: unknown }) => {
    const date = typeof r.Date === 'string' && /^\d{8}$/.test(r.Date) ? r.Date : ''
    const value = typeof r.Close === 'string' ? Number(r.Close) : Number.NaN
    return date && Number.isFinite(value)
      ? [{ date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`, value }]
      : []
  })
}

const GOLD_CODE = 'AU9901'

/**
 * tpex_gold_latest（黃金現貨當日行情、TPEx OpenAPI）→ 臺銀金 AU9901 的成交均價（新台幣，每台錢）。
 * 只給最新一個營業日；`Date` 是民國 7 碼。均價不是正數代表當天沒有成交，不給點。
 */
export function parseTpexGold(body: unknown): RawPoint[] {
  if (!Array.isArray(body)) {
    console.warn(`tpex-client: tpex_gold_latest expected array body, got ${typeof body} — skip`)
    return []
  }
  return body.flatMap((r: { 'Date'?: unknown, 'GoldCode'?: unknown, 'TradingAvg.'?: unknown }) => {
    if (r.GoldCode !== GOLD_CODE || typeof r.Date !== 'string' || !/^\d{7}$/.test(r.Date))
      return []
    const value = typeof r['TradingAvg.'] === 'string' ? Number(r['TradingAvg.']) : Number.NaN
    return Number.isFinite(value) && value > 0 ? [{ date: parseRocDate(r.Date), value }] : []
  })
}

const PARSERS: Record<string, (body: unknown) => RawPoint[]> = {
  '/tpex_index': parseTpexIndex,
  '/tpex_gold_latest': parseTpexGold,
}

/** 依 SeriesSpec 拉單一 TPEx OpenAPI 序列；`sourceCode` 是 OpenAPI base 之後的路徑。 */
export async function fetchTpexSeries(spec: SeriesSpec): Promise<RawPoint[]> {
  const body = await fetchSource(`${TPEX_OPENAPI_BASE}${spec.sourceCode}`, {
    label: `tpex-client: ${spec.sourceCode}`,
    timeoutMs: SOURCE_TIMEOUT_MS,
  })
  const parse = PARSERS[spec.sourceCode]
  if (!parse)
    throw new Error(`tpex-client: no parser for ${spec.sourceCode}`)
  return parse(body)
}
