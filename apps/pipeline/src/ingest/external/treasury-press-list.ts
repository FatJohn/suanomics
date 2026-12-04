import type { ParsedEntry } from './rss-fetcher.js'
import { load } from 'cheerio'

/**
 * 美國財政部新聞稿列表頁（https://home.treasury.gov/news/press-releases）轉成與 RSS 同形的條目。
 * 財政部沒有 RSS，列表頁是伺服器端產生的 HTML；每則是 `[data-news-list]` 底下一個 div，
 * 含 `time[datetime]` 與 `h3.featured-stories__headline a`。列表頁不給摘要，excerpt 一律空字串。
 * 找不到列表容器時 throw：改版或錯誤頁若回空陣列，refresh 會記成「0 則、沒失敗」，連續失敗告警接不到。
 */
export function parseTreasuryPressList(html: string, pageUrl: string): ParsedEntry[] {
  const $ = load(html)
  const list = $('[data-news-list]')
  if (list.length === 0)
    throw new Error(`Treasury listing ${pageUrl}: [data-news-list] not found`)
  return list.children('div')
    .map((_, el): ParsedEntry | null => {
      const item = $(el)
      const anchor = item.find('h3.featured-stories__headline a').first()
      const title = anchor.text().trim()
      const href = anchor.attr('href')
      if (!title || !href)
        return null
      const url = new URL(href, pageUrl).toString()
      const published = new Date(item.find('time').attr('datetime') ?? '')
      return { externalId: url, title, url, publishedAt: Number.isNaN(published.getTime()) ? null : published, excerpt: '' }
    })
    .get()
    .filter((e): e is ParsedEntry => e !== null)
}
