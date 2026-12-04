import type { Sec8kFiling } from '../../ingest/sec/edgar-8k.js'
import { getDb } from '../client.js'
import { secFilings } from '../schema.js'

export async function insertSec8kFilings(rows: readonly Sec8kFiling[]): Promise<number> {
  if (rows.length === 0)
    return 0
  const inserted = await getDb().insert(secFilings).values([...rows]).onConflictDoNothing().returning({ id: secFilings.id })
  return inserted.length
}
