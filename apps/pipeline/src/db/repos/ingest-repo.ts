import type { CalendarEvent } from '@suanomics/shared'
import type { MaterialAnnouncement } from '../../ingest/market-data/material-announcements.js'
import { sql } from 'drizzle-orm'
import { getDb } from '../client.js'
import { econCalendarEvents, materialAnnouncements } from '../schema.js'

/** 回傳實際新增的筆數；同一則重訊重跑不重複。 */
export async function insertMaterialAnnouncements(rows: readonly MaterialAnnouncement[]): Promise<number> {
  if (rows.length === 0)
    return 0
  const inserted = await getDb().insert(materialAnnouncements).values([...rows]).onConflictDoNothing().returning({ id: materialAnnouncements.id })
  return inserted.length
}

export async function upsertEconCalendarEvents(events: readonly (CalendarEvent & { source: string })[]): Promise<number> {
  if (events.length === 0)
    return 0
  const unique = new Map(events.map(e => [`${e.date}|${e.title}`, e]))
  const rows = [...unique.values()].map(e => ({ date: e.date, title: e.title, region: e.region, importance: e.importance, source: e.source }))
  await getDb().insert(econCalendarEvents).values(rows).onConflictDoUpdate({
    target: [econCalendarEvents.date, econCalendarEvents.title],
    set: { region: sql`EXCLUDED.region`, importance: sql`EXCLUDED.importance`, source: sql`EXCLUDED.source`, fetchedAt: sql`now()` },
  })
  return rows.length
}
