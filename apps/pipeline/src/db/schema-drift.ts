import type { Sql } from 'postgres'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 找出資料庫少套用哪幾支 migration。比對的是實際的資料表、欄位、索引與唯一鍵，不讀 drizzle 的 migration 紀錄表：
 * production 的 pipeline role 讀不到那張表。只改 CHECK、欄位型別、資料或只做刪除的 migration 因此認不出來。
 */

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../migrations', import.meta.url))

export interface MigrationSnapshot {
  tag: string
  /** 套用到這支為止應該有的東西，例如 `table news_items`、`column news_items.title`、`index news_items.idx_news_items_published`。 */
  objects: ReadonlySet<string>
}

export interface MissingMigration {
  tag: string
  missing: string[]
}

interface DrizzleSnapshot {
  tables: Record<string, { name: string, columns: object, indexes: object, uniqueConstraints: object }>
}

export function readMigrationHistory(): MigrationSnapshot[] {
  const readMeta = (file: string): unknown => JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, 'meta', file), 'utf8'))
  const { entries } = readMeta('_journal.json') as { entries: { idx: number, tag: string }[] }
  return entries.map(({ idx, tag }) => {
    const { tables } = readMeta(`${String(idx).padStart(4, '0')}_snapshot.json`) as DrizzleSnapshot
    const objects = new Set<string>()
    for (const { name, columns, indexes, uniqueConstraints } of Object.values(tables)) {
      objects.add(`table ${name}`)
      for (const column of Object.keys(columns))
        objects.add(`column ${name}.${column}`)
      // 唯一鍵在 Postgres 裡是同名的索引。
      for (const index of [...Object.keys(indexes), ...Object.keys(uniqueConstraints)])
        objects.add(`index ${name}.${index}`)
    }
    return { tag, objects }
  })
}

// 用 pg_catalog：information_schema 只列目前 role 有權限的表，沒授權會被誤報成沒有這張表。
export async function readDatabaseObjects(client: Sql): Promise<Set<string>> {
  const rows = await client<{ object: string }[]>`
    WITH tables AS (
      SELECT oid, relname FROM pg_catalog.pg_class
      WHERE relnamespace = to_regnamespace('public') AND relkind = 'r'
    )
    SELECT 'table ' || relname AS object FROM tables
    UNION ALL
    SELECT 'column ' || t.relname || '.' || a.attname
      FROM tables t JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid
      WHERE a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'index ' || t.relname || '.' || c.relname
      FROM tables t JOIN pg_catalog.pg_index i ON i.indrelid = t.oid JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
  `
  return new Set(rows.map(r => r.object))
}

/** 每樣缺的東西算在最後一次把它加進來的那支 migration；順序同 migration。 */
export function findMissingMigrations(history: MigrationSnapshot[], actual: ReadonlySet<string>): MissingMigration[] {
  const addedBy = new Map<string, string>()
  let previous: ReadonlySet<string> = new Set()
  for (const { tag, objects } of history) {
    for (const object of objects) {
      if (!previous.has(object))
        addedBy.set(object, tag)
    }
    previous = objects
  }
  const missing = [...previous].filter(object => !actual.has(object) && !belongsToMissingTable(object, actual))
  return history
    .map(({ tag }) => ({ tag, missing: missing.filter(object => addedBy.get(object) === tag) }))
    .filter(m => m.missing.length > 0)
}

function belongsToMissingTable(object: string, actual: ReadonlySet<string>): boolean {
  const table = /^(?:column|index) ([^.]+)\./.exec(object)?.[1]
  return table !== undefined && !actual.has(`table ${table}`)
}
