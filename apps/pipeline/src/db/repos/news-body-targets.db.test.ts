import { inArray, like } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../client.js'
import { newsItems, newsSources } from '../schema.js'
import { getNewsItemsWithoutBody } from './news-repo.js'

const SLUG = 'fr182-body-targets'

async function cleanup() {
  const db = getDb()
  const sources = await db.select({ id: newsSources.id }).from(newsSources).where(like(newsSources.slug, 'fr182-%'))
  if (sources.length > 0)
    await db.delete(newsItems).where(inArray(newsItems.sourceId, sources.map(s => s.id)))
  await db.delete(newsSources).where(like(newsSources.slug, 'fr182-%'))
}

beforeEach(cleanup)
afterAll(async () => {
  await cleanup()
  await closeDb()
})

describe('getNewsItemsWithoutBody', () => {
  it('只回這個來源、指定 external id 裡還沒抓到正文的列', async () => {
    const db = getDb()
    const [src, other] = await db.insert(newsSources).values([
      { slug: SLUG, displayName: 'x', rssUrl: 'https://example.invalid/fr182' },
      { slug: `${SLUG}-other`, displayName: 'y', rssUrl: 'https://example.invalid/fr182-other' },
    ]).returning({ id: newsSources.id })
    if (!src || !other)
      throw new Error('insert news_sources failed')
    const base = { title: 't', url: 'https://example.invalid/a', contentText: null }
    await db.insert(newsItems).values([
      { ...base, sourceId: src.id, externalId: 'excerpt-only', contentSource: 'rss-excerpt' },
      { ...base, sourceId: src.id, externalId: 'scraped', contentSource: 'scrape' },
      { ...base, sourceId: src.id, externalId: 'out-of-window', contentSource: 'rss-excerpt' },
      { ...base, sourceId: other.id, externalId: 'excerpt-only', contentSource: 'rss-excerpt' },
    ])
    const rows = await getNewsItemsWithoutBody(src.id, ['excerpt-only', 'scraped'])
    expect(rows.map(r => r.externalId)).toEqual(['excerpt-only'])
  })

  it('external id 清單是空的就不查', async () => {
    expect(await getNewsItemsWithoutBody(1, [])).toEqual([])
  })
})
