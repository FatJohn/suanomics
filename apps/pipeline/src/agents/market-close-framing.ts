import { HOLIDAY_COVERAGE_END, HOLIDAY_COVERAGE_START, previousTradingDay } from '@suanomics/shared'
import { MARKET_CLOSE_FRAMING_USER_TEXT } from '../prompts/market-close-framing.user-content.js'
import { relativeDayLabel } from './relative-time.js'

function monthDay(date: string): string {
  const [, mm, dd] = date.split('-')
  return mm && dd ? `${Number(mm)}/${Number(dd)}` : date
}

// 休市表涵蓋窗外交易日曆不可信，寧可不判定（同 market-closure.ts 的取捨）。
// 不假設 #123 的加權指數備援已上線：只比對實際資料日與前一交易日。
function missingPreviousClose(taiexCloseDate: string, briefDate: string): string | null {
  if (briefDate > HOLIDAY_COVERAGE_END)
    return null
  const previous = previousTradingDay(briefDate, 'tw')
  if (previous < HOLIDAY_COVERAGE_START)
    return null
  return taiexCloseDate < previous ? previous : null
}

// 台股最近收盤錨：用 taiex-close 真實資料日對比報告日 D 算今/昨、餵 agent。
// 美股等境外市場不放此表（其新聞於盤後當下發布、publishedAt 已可靠）、
// 由 prompt 規則指向各新聞的「發布時間」標籤。
// 無法算台股錨（無資料 / 日期晚於 D）→ 回 ''、agent 退回 publishedAt 現狀、不破。
export function buildMarketCloseFraming(
  taiexCloseDate: string | null,
  briefDate: string,
  otherMarketsNote: string = MARKET_CLOSE_FRAMING_USER_TEXT.otherMarketsNote,
): string {
  if (!taiexCloseDate)
    return ''
  const label = relativeDayLabel(taiexCloseDate, briefDate)
  if (!label)
    return ''
  // taiex-close 日期為 TWSE 交易日（date-only）、直接取月/日顯示。
  const md = monthDay(taiexCloseDate)
  const missing = missingPreviousClose(taiexCloseDate, briefDate)
  return [
    MARKET_CLOSE_FRAMING_USER_TEXT.heading,
    MARKET_CLOSE_FRAMING_USER_TEXT.taiexCloseLine(label, md),
    ...(missing ? [MARKET_CLOSE_FRAMING_USER_TEXT.previousCloseMissingLine(monthDay(missing), md)] : []),
    otherMarketsNote,
  ].join('\n')
}
