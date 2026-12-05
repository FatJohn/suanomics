import type { ParsedEntry } from '../external/rss-fetcher.js'
import { SEED } from '../../db/seed.js'
import { parseRssXml } from '../external/rss-fetcher.js'
import { parseTreasuryPressList } from '../external/treasury-press-list.js'

/** 依 SEED 宣告的 feedFormat 解析來源回應；沒宣告的一律是 RSS。宣告了 entryUrlIncludes 的只留網址含該字串的項目。 */
export function parseSourceFeed(src: { slug: string, rssUrl: string }, body: string): ParsedEntry[] {
  const seed = SEED.find(s => s.slug === src.slug)
  const entries = seed?.feedFormat === 'treasury-press-list' ? parseTreasuryPressList(body, src.rssUrl) : parseRssXml(body)
  const mustInclude = seed?.entryUrlIncludes
  return mustInclude === undefined ? entries : entries.filter(e => e.url.includes(mustInclude))
}
