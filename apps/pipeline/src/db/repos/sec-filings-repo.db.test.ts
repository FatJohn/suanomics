import { like } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../client.js'
import { secFilings } from '../schema.js'
import { insertSec8kFilings } from './sec-filings-repo.js'

const PREFIX = 'r184-sec-'

async function cleanup(): Promise<void> {
  await getDb().delete(secFilings).where(like(secFilings.accessionNumber, `${PREFIX}%`))
}

const filing = {
  cik: '1045810',
  companyName: 'NVIDIA CORP',
  accessionNumber: `${PREFIX}0001045810-26-000101`,
  form: '8-K',
  items: ['2.02', '9.01'],
  filingDate: '2026-12-03',
  acceptedAt: new Date('2026-12-03T16:05:12.000Z'),
  title: '8-K - NVIDIA CORP',
  url: 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000101/nvda-20261202.htm',
}

describe('sec-filings-repo', () => {
  beforeEach(cleanup)
  afterAll(async () => {
    await cleanup()
    await closeDb()
  })

  it('同一份申報重跑不重複，申報項目原樣存回', async () => {
    expect(await insertSec8kFilings([filing])).toBe(1)
    expect(await insertSec8kFilings([filing])).toBe(0)
    const rows = await getDb().select().from(secFilings).where(like(secFilings.accessionNumber, `${PREFIX}%`))
    expect(rows.map(r => r.items)).toEqual([['2.02', '9.01']])
  })
})
