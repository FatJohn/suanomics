import { randomUUID } from 'node:crypto'
import { inArray, like } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../../db/client.js'
import { getRelevanceCandidates, getUnclassifiedNewsItems, selectNewsForBrief, updateNewsItemCategories, updateNewsItemTopicTags } from '../../db/repos/news-repo.js'
import { newsItems, newsSources } from '../../db/schema.js'
import { candidateWindowDays } from './candidate-window.js'

// 真 DB：窗的邊界是 fetchedAt 與 timestamptz 的比較，fake 驗不出時區與含不含端點。
// 每日執行在台北 05:00（= 前一天 21:00 UTC），所以「上一個交易日那次執行」抓到的新聞
// fetchedAt 落在上一個交易日的前一天 21:00 UTC。
//
// ★ 清理前綴 `test-closure57-` 全 repo 唯一（挑之前 rg 過）。日期挑 2026-09，避開
//   news-repo.test.ts 用的「今天」與 2026-06 窗，免得互相算進對方的候選。
const PREFIX = 'test-closure57-'

async function cleanup(): Promise<void> {
  const db = getDb()
  const mine = await db.select({ id: newsSources.id }).from(newsSources).where(like(newsSources.slug, `${PREFIX}%`))
  if (mine.length > 0)
    await db.delete(newsItems).where(inArray(newsItems.sourceId, mine.map(r => r.id)))
  await db.delete(newsSources).where(like(newsSources.slug, `${PREFIX}%`))
}

async function seed(fetched: Record<string, string>): Promise<number> {
  const db = getDb()
  const [src] = await db.insert(newsSources).values({
    slug: `${PREFIX}src`,
    displayName: 'closure57',
    rssUrl: 'https://example.invalid/feed',
    isActive: true,
  }).returning({ id: newsSources.id })
  if (!src)
    throw new Error('seed source failed')
  await db.insert(newsItems).values(Object.entries(fetched).map(([title, at]) => ({
    sourceId: src.id,
    externalId: randomUUID(),
    title,
    url: `https://example.invalid/${randomUUID()}`,
    fetchedAt: new Date(at),
    contentSource: 'rss-excerpt' as const,
  })))
  return src.id
}

async function titlesInWindow(briefDate: string): Promise<string[]> {
  const rows = await getRelevanceCandidates(briefDate, candidateWindowDays(briefDate), 'fetched')
  return rows.filter(r => r.sourceSlug.startsWith(PREFIX)).map(r => r.title).sort()
}

describe('休市後第一個交易日的候選窗（real DB）', () => {
  beforeEach(cleanup)
  afterEach(cleanup)
  afterAll(async () => {
    await closeDb()
  })

  it('週五 → 週一（2026-09-14）：最舊到週五那次執行，最新到週一當天結束', async () => {
    await seed({
      'thu-run': '2026-09-09T21:00:00Z', // 週四那次執行，週五報告已涵蓋
      'oldest-edge': '2026-09-10T00:00:00Z', // 窗的下界本身
      'fri-run': '2026-09-10T21:00:00Z', // 上一個交易日（週五）那次執行
      'sat-noon': '2026-09-12T04:00:00Z', // 休市期間（日後若週末也抓新聞）
      'mon-run': '2026-09-13T21:00:00Z', // 本次執行
      'newest-edge': '2026-09-14T23:59:59.999Z', // 窗的上界本身
      'tue-late': '2026-09-15T00:00:00Z', // 報告日之後才抓到
    })
    expect(await titlesInWindow('2026-09-14')).toEqual(['fri-run', 'mon-run', 'newest-edge', 'oldest-edge', 'sat-noon'])
  })

  it('連假前 → 連假後（09-24 → 09-29）：涵蓋中秋到教師節整段', async () => {
    await seed({
      'wed-run': '2026-09-22T21:00:00Z', // 09-23 的執行，09-24 報告前一天
      'thu-run': '2026-09-23T21:00:00Z', // 上一個交易日（09-24）那次執行
      'holiday-mid': '2026-09-26T12:00:00Z',
      'tue-run': '2026-09-28T21:00:00Z',
      'wed-late': '2026-09-30T00:00:00Z',
    })
    expect(await titlesInWindow('2026-09-29')).toEqual(['holiday-mid', 'thu-run', 'tue-run'])
  })
})

interface Seed { title: string, publishedAt: string | null, fetchedAt: string }

async function seedPublished(items: readonly Seed[]): Promise<void> {
  const db = getDb()
  const sourceId = await seed({ placeholder: '2000-01-01T00:00:00Z' })
  await db.insert(newsItems).values(items.map(i => ({
    sourceId,
    externalId: randomUUID(),
    title: i.title,
    url: `https://example.invalid/${randomUUID()}`,
    publishedAt: i.publishedAt === null ? null : new Date(i.publishedAt),
    fetchedAt: new Date(i.fetchedAt),
    contentSource: 'rss-excerpt' as const,
  })))
}

// 補跑 2026-09-16（週三）：當天正常開跑是台北 05:00＝09-15 21:00 UTC。
// 全部在兩天後才抓到，模擬抓新聞中斷後補進來的情況。
const LATE_FETCH = '2026-09-18T01:00:00Z'
const BACKFILL: readonly Seed[] = [
  { title: 'too-old', publishedAt: '2026-09-13T23:59:59Z', fetchedAt: LATE_FETCH },
  { title: 'oldest-edge', publishedAt: '2026-09-14T00:00:00Z', fetchedAt: LATE_FETCH },
  { title: 'in-window', publishedAt: '2026-09-15T12:00:00Z', fetchedAt: LATE_FETCH },
  { title: 'date-only-previous-day', publishedAt: '2026-09-15T00:00:00Z', fetchedAt: LATE_FETCH },
  { title: 'just-before-run', publishedAt: '2026-09-15T20:59:59Z', fetchedAt: LATE_FETCH },
  { title: 'at-run', publishedAt: '2026-09-15T21:00:00Z', fetchedAt: LATE_FETCH },
  { title: 'date-only-report-day', publishedAt: '2026-09-16T00:00:00Z', fetchedAt: LATE_FETCH },
  { title: 'null-fetched-before-run', publishedAt: null, fetchedAt: '2026-09-15T14:00:00Z' },
  { title: 'null-fetched-late', publishedAt: null, fetchedAt: LATE_FETCH },
]
const BACKFILL_EXPECTED = ['date-only-previous-day', 'in-window', 'just-before-run', 'null-fetched-before-run', 'oldest-edge']

describe('補跑舊日期的候選窗（real DB）', () => {
  beforeEach(cleanup)
  afterEach(cleanup)

  it('以發布時間篩，上界是報告日台北 05:00；沒有發布時間的改看抓取時間', async () => {
    await seedPublished(BACKFILL)
    const rows = await getRelevanceCandidates('2026-09-16', 2, 'published')
    expect(rows.filter(r => r.sourceSlug.startsWith(PREFIX)).map(r => r.title).sort()).toEqual(BACKFILL_EXPECTED)
  })

  it('對照：同一批資料用抓取時間篩時，晚抓到的全部進不來', async () => {
    await seedPublished(BACKFILL)
    const rows = await getRelevanceCandidates('2026-09-16', 2, 'fetched')
    expect(rows.filter(r => r.sourceSlug.startsWith(PREFIX)).map(r => r.title)).toEqual(['null-fetched-before-run'])
  })

  it('editor 失敗時的備援選稿用同一個窗', async () => {
    await seedPublished(BACKFILL)
    const titles = (await selectNewsForBrief('2026-09-16', 'published')).map(n => n.title)
    expect(titles).toContain('just-before-run')
    expect(titles).not.toContain('at-run')
    expect(titles).not.toContain('date-only-report-day')
  })

  it('待分類清單與候選同窗，分類與 tag 都補完才離開清單', async () => {
    await seedPublished(BACKFILL)
    const mine = async (): Promise<{ id: number, title: string }[]> =>
      (await getUnclassifiedNewsItems('2026-09-16', 2, 'published')).filter(i => BACKFILL.some(b => b.title === i.title))
    const first = await mine()
    expect(first.map(i => i.title).sort()).toEqual(BACKFILL_EXPECTED)

    const [a, b, c] = first
    if (!a || !b || !c)
      throw new Error('待分類清單不足三則')
    await updateNewsItemCategories([{ id: a.id, category: 'macro' }, { id: b.id, category: 'macro' }])
    await updateNewsItemTopicTags([{ id: a.id, topicTags: [] }, { id: c.id, topicTags: [] }])
    const left = (await mine()).map(i => i.id)
    expect(left).not.toContain(a.id)
    expect(left).toEqual(expect.arrayContaining([b.id, c.id]))
  })
})
