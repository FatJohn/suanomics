import { eq, like } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '../client.js'
import { sourceFetchResults } from '../schema.js'
import { getLastSuccessfulFetchAt, recordSourceFetchResults } from './source-fetch-repo.js'

const PREFIX = 'fresh251-'

async function cleanup(): Promise<void> {
  await getDb().delete(sourceFetchResults).where(like(sourceFetchResults.slug, `${PREFIX}%`))
}

describe('getLastSuccessfulFetchAt', () => {
  beforeEach(cleanup)
  afterAll(cleanup)

  // 抓新聞正常跑完但沒有新文章時 news_items 不會多一筆，只有這張表記得它跑過。
  it('抓新聞成功但沒有新文章也算有抓', async () => {
    const before = new Date()
    await recordSourceFetchResults('2096-04-01', [{ slug: `${PREFIX}ok`, failed: false, httpStatus: null }])
    const last = await getLastSuccessfulFetchAt()
    expect(last?.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000)
  })

  // 時間放在其他測試寫不到的未來，整張表取最大值時才分得出失敗列有沒有被算進去。
  it('只看成功的來源，失敗列再新也不算', async () => {
    await getDb().insert(sourceFetchResults).values([
      { runDate: '2196-04-01', slug: `${PREFIX}ok`, failed: false, httpStatus: null, recordedAt: new Date('2196-04-01T00:00:00Z') },
      { runDate: '2196-04-02', slug: `${PREFIX}down`, failed: true, httpStatus: 500, recordedAt: new Date('2196-04-02T00:00:00Z') },
    ])
    expect(await getLastSuccessfulFetchAt()).toEqual(new Date('2196-04-01T00:00:00Z'))
  })

  // 備援排程延到過午夜先抓成功，04:40 整輪失敗時不能把成功時間推到 04:40，否則 05:00 早報看不出新聞已舊。
  it('同一天稍早成功過，之後失敗的那輪不更新成功時間', async () => {
    const slug = `${PREFIX}later-down`
    await recordSourceFetchResults('2096-04-03', [{ slug, failed: false, httpStatus: null }])
    const earlier = new Date('2000-01-01T00:00:00Z')
    await getDb().update(sourceFetchResults).set({ recordedAt: earlier }).where(eq(sourceFetchResults.slug, slug))
    await recordSourceFetchResults('2096-04-03', [{ slug, failed: true, httpStatus: 503 }])
    const [row] = await getDb().select().from(sourceFetchResults).where(eq(sourceFetchResults.slug, slug))
    expect(row).toMatchObject({ failed: false, recordedAt: earlier })
  })
})
