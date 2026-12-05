import { describe, expect, it } from 'vitest'
import { parseSourceFeed } from './feed-parse.js'

const RSS = `<?xml version="1.0"?><rss><channel><item><title>T</title><link>https://feed.example/a</link><guid>g1</guid></item></channel></rss>`
const LISTING = `<div data-news-list><div><time datetime=2026-12-03T14:50:00Z>d</time><h3 class=featured-stories__headline><a href=/news/press-releases/sb0703/>Readout</a></h3></div></div>`

describe('parseSourceFeed', () => {
  it('財政部新聞稿用列表頁解析，連結以列表頁網址補成絕對網址', () => {
    const entries = parseSourceFeed({ slug: 'treasury-press', rssUrl: 'https://home.treasury.gov/news/press-releases' }, LISTING)
    expect(entries.map(e => e.url)).toEqual(['https://home.treasury.gov/news/press-releases/sb0703/'])
  })

  it('其餘來源照 RSS 解析', () => {
    const entries = parseSourceFeed({ slug: 'fed-press', rssUrl: 'https://www.federalreserve.gov/feeds/press_all.xml' }, RSS)
    expect(entries.map(e => e.externalId)).toEqual(['g1'])
  })

  it('美國貿易代表署只收網址含 /press-releases/ 的項目，國家概況頁濾掉', () => {
    const item = (link: string): string => `<item><title>${link}</title><link>${link}</link><guid>${link}</guid></item>`
    const feed = `<?xml version="1.0"?><rss><channel>${item('https://ustr.gov/about/policy-offices/press-office/press-releases/2026/december/a')}${item('https://ustr.gov/countries-regions/europe-middle-east/europe/serbia')}</channel></rss>`
    const entries = parseSourceFeed({ slug: 'ustr-press', rssUrl: 'https://ustr.gov/rss.xml' }, feed)
    expect(entries.map(e => e.url)).toEqual(['https://ustr.gov/about/policy-offices/press-office/press-releases/2026/december/a'])
  })

  it('不在 SEED 的 slug 照 RSS 解析', () => {
    expect(parseSourceFeed({ slug: 'unknown', rssUrl: 'https://x.example/rss' }, RSS).map(e => e.externalId)).toEqual(['g1'])
  })
})
