import type { ParsedEntry } from '../external/rss-fetcher.js'
import { SEED } from '../../db/seed.js'
import { parseRssXml } from '../external/rss-fetcher.js'
import { parseTreasuryPressList } from '../external/treasury-press-list.js'

/** 依 SEED 宣告的 feedFormat 解析來源回應；沒宣告的一律是 RSS。 */
export function parseSourceFeed(src: { slug: string, rssUrl: string }, body: string): ParsedEntry[] {
  const format = SEED.find(s => s.slug === src.slug)?.feedFormat
  return format === 'treasury-press-list' ? parseTreasuryPressList(body, src.rssUrl) : parseRssXml(body)
}
