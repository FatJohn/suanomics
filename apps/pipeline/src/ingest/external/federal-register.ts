import type { ParsedEntry } from './rss-fetcher.js'
import { z } from 'zod'
import { NEWS_FETCH_USER_AGENT } from './scraper.js'

/**
 * Federal Register API（documents.json）來源：抓清單、轉成新聞列、把全文頁轉成純文字。
 * 要收哪些機關只寫在來源網址的 `conditions[agencies][]`；API 回的文件仍逐筆比對機關，
 * 確保其他機關的文件不收。
 */

export interface FederalRegisterEntry extends ParsedEntry {
  effectiveOn: string | null
  rawTextUrl: string | null
}

const API_HOST = 'www.federalregister.gov'
const API_PATH = '/api/v1/documents.json'
const AGENCY_PARAM = 'conditions[agencies][]'
const FIELDS = ['document_number', 'title', 'agencies', 'effective_on', 'publication_date', 'raw_text_url', 'html_url', 'abstract'] as const
// 14 天窗內財政部一個機關就可能上百則（含國稅局），API 上限 1000。
const PER_PAGE = 1000
const FETCH_TIMEOUT_MS = 15_000
// 正文會整段進 decomposer 與 analyst 的 prompt，沒有其他截斷。實測 Entity List 增列約 17,000 字，
// 帶關稅附表的公告可達數十萬字；上限要留住整份 Entity List 規則，又不讓單則吃掉每日預算。
export const RAW_TEXT_MAX_CHARS = 20_000

const DateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const DocumentSchema = z.object({
  document_number: z.string().min(1),
  title: z.string().min(1),
  agencies: z.array(z.object({ slug: z.string().nullable().optional() })),
  effective_on: DateString.nullable(),
  publication_date: DateString,
  raw_text_url: z.url().nullable(),
  html_url: z.url(),
  abstract: z.string().nullable(),
})

// 查無文件時 API 只回 count 與 description，沒有 results。
const ResponseSchema = z.object({ results: z.array(DocumentSchema).default([]) })

export function isFederalRegisterApiUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.host === API_HOST && u.pathname === API_PATH
  }
  catch {
    return false
  }
}

export function federalRegisterAgencies(sourceUrl: string): string[] {
  return new URL(sourceUrl).searchParams.getAll(AGENCY_PARAM)
}

export function buildFederalRegisterRequestUrl(sourceUrl: string, now: Date, windowHours: number): string {
  const url = new URL(sourceUrl)
  const since = new Date(now.getTime() - windowHours * 3_600_000).toISOString().slice(0, 10)
  url.searchParams.set('conditions[publication_date][gte]', since)
  url.searchParams.set('order', 'newest')
  url.searchParams.set('per_page', String(PER_PAGE))
  url.searchParams.delete('fields[]')
  for (const field of FIELDS)
    url.searchParams.append('fields[]', field)
  return url.toString()
}

export function parseFederalRegisterDocuments(json: unknown, allowedAgencies: readonly string[]): FederalRegisterEntry[] {
  const { results } = ResponseSchema.parse(json)
  return results
    .filter(d => d.agencies.some(a => a.slug != null && allowedAgencies.includes(a.slug)))
    .map(d => ({
      externalId: d.document_number,
      title: d.title.trim(),
      url: d.html_url,
      publishedAt: new Date(`${d.publication_date}T00:00:00Z`),
      excerpt: d.abstract?.trim() ?? '',
      effectiveOn: d.effective_on,
      rawTextUrl: d.raw_text_url,
    }))
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': '\'', '&nbsp;': ' ' }

/** 全文網址回的是把純文字包在 `<pre>` 裡的 HTML，內文夾著連結標籤與實體。 */
export function rawTextToPlain(html: string): string | null {
  const pre = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(html)?.[1]
  if (pre === undefined)
    return null
  const text = pre
    .replace(/<[^>]+>/g, '')
    .replaceAll('\u0000', '')
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, m => ENTITIES[m] ?? m)
    .trim()
    .slice(0, RAW_TEXT_MAX_CHARS)
  return text === '' ? null : text
}

export async function fetchFederalRegisterEntries(sourceUrl: string, now: Date, windowHours: number): Promise<FederalRegisterEntry[]> {
  const res = await fetch(buildFederalRegisterRequestUrl(sourceUrl, now, windowHours), {
    headers: { 'user-agent': NEWS_FETCH_USER_AGENT, 'accept': 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok)
    throw Object.assign(new Error(`Federal Register API HTTP ${res.status}`), { status: res.status })
  return parseFederalRegisterDocuments(await res.json(), federalRegisterAgencies(sourceUrl))
}

export type RawTextResult
  = | { ok: true, text: string | null }
    | { ok: false, status: number | null, retryAfterMs: number | null, detail: string }

/** Retry-After 可以是秒數或 HTTP 日期。 */
export function parseRetryAfterMs(header: string | null, now: Date): number | null {
  if (header === null)
    return null
  if (/^\d+$/.test(header.trim()))
    return Number(header.trim()) * 1000
  const at = Date.parse(header)
  return Number.isNaN(at) ? null : Math.max(0, at - now.getTime())
}

/** 抓全文網址並轉純文字；429 時帶回 Retry-After，讓呼叫端決定等多久。 */
export async function fetchRawText(url: string): Promise<RawTextResult> {
  try {
    const res = await fetch(url, { headers: { 'user-agent': NEWS_FETCH_USER_AGENT }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!res.ok)
      return { ok: false, status: res.status, retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after'), new Date()), detail: `HTTP ${res.status}` }
    return { ok: true, text: rawTextToPlain(await res.text()) }
  }
  catch (err) {
    return { ok: false, status: null, retryAfterMs: null, detail: err instanceof Error ? err.message : String(err) }
  }
}
