import { z } from 'zod'

/** 證管會 EDGAR 的 8-K 申報：解析 submissions API 回應、驗 User-Agent、組 URL。 */

export const SEC_SUBMISSIONS_BASE = 'https://data.sec.gov/submissions/'
const ARCHIVES_BASE = 'https://www.sec.gov/Archives/edgar/data/'
const FORM_8K = '8-K'

export interface Sec8kFiling {
  cik: string
  companyName: string
  accessionNumber: string
  form: string
  items: string[]
  filingDate: string
  acceptedAt: Date
  title: string
  url: string
}

const SubmissionsSchema = z.object({
  cik: z.string(),
  name: z.string(),
  filings: z.object({
    recent: z.object({
      accessionNumber: z.array(z.string()),
      filingDate: z.array(z.string()),
      acceptanceDateTime: z.array(z.string()),
      form: z.array(z.string()),
      items: z.array(z.string()),
      primaryDocument: z.array(z.string()),
    }),
  }),
})

const stripCik = (cik: string): string => cik.replace(/^0+/, '')

export function submissionsUrl(cik: string): string {
  return `${SEC_SUBMISSIONS_BASE}CIK${stripCik(cik).padStart(10, '0')}.json`
}

export function filingUrl(cik: string, accessionNumber: string, primaryDocument: string): string {
  return `${ARCHIVES_BASE}${stripCik(cik)}/${accessionNumber.replaceAll('-', '')}/${primaryDocument}`
}

/**
 * 證管會要求自動化工具在 User-Agent 宣告名稱與聯絡 email，沒宣告回 403。
 * 缺值時丟錯而不是退回預設 UA：用未宣告的 UA 打過去只會換到 403，還可能被封鎖 IP。
 */
export function assertSecUserAgent(raw: string | undefined): string {
  const value = raw?.trim() ?? ''
  const split = value.lastIndexOf(' ')
  const name = value.slice(0, Math.max(split, 0)).trim()
  const email = value.slice(split + 1)
  if (name === '' || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email))
    throw new Error('SEC_USER_AGENT 要是「名稱 聯絡email」，例如 `suanomics ops@example.com`')
  return value
}

/**
 * 從一家公司的 submissions 回應挑出 `since`（YYYY-MM-DD，含）之後申報的 8-K。
 * 回應的 CIK 不在 `allowedCiks` 時整份丟掉；沒有申報項目編號或主文件的申報略過。
 */
export function parse8kFilings(body: unknown, allowedCiks: ReadonlySet<string>, since: string): Sec8kFiling[] {
  const parsed = SubmissionsSchema.parse(body)
  const allowed = new Set([...allowedCiks].map(stripCik))
  const cik = stripCik(parsed.cik)
  if (!allowed.has(cik))
    return []
  const r = parsed.filings.recent
  const filings: Sec8kFiling[] = []
  r.form.forEach((form, i) => {
    const filingDate = r.filingDate[i] ?? ''
    const items = (r.items[i] ?? '').split(',').map(s => s.trim()).filter(Boolean)
    const accessionNumber = r.accessionNumber[i]
    const acceptedAt = new Date(r.acceptanceDateTime[i] ?? '')
    const primaryDocument = r.primaryDocument[i] ?? ''
    if (form !== FORM_8K || filingDate < since || items.length === 0 || accessionNumber === undefined || primaryDocument === '' || Number.isNaN(acceptedAt.getTime()))
      return
    filings.push({
      cik,
      companyName: parsed.name,
      accessionNumber,
      form,
      items,
      filingDate,
      acceptedAt,
      title: `${form} - ${parsed.name}`,
      url: filingUrl(cik, accessionNumber, primaryDocument),
    })
  })
  return filings
}
