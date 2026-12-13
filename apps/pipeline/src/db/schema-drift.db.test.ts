import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findMissingMigrations, MIGRATIONS_FOLDER, readDatabaseObjects, readMigrationHistory } from './schema-drift.js'

// 少套一支 migration 的狀態不能做在共用的測試資料庫上，另開一個。
const DB_NAME = 'r249_schema_drift'
const ROLE = 'r249_no_privileges'

describe('資料庫結構檢查', () => {
  const admin = postgres(process.env.DATABASE_URL ?? '', { max: 1, onnotice: () => {} })
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://localhost')
  url.pathname = `/${DB_NAME}`
  const client = postgres(url.href, { max: 1, onnotice: () => {} })
  const folder = mkdtempSync(join(tmpdir(), 'migrations-'))

  async function cleanup(): Promise<void> {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`)
    await admin.unsafe(`DROP ROLE IF EXISTS ${ROLE}`)
  }

  beforeAll(async () => {
    await cleanup()
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`)
    await admin.unsafe(`CREATE ROLE ${ROLE}`)
  })

  afterAll(async () => {
    await client.end()
    await cleanup()
    await admin.end()
    rmSync(folder, { recursive: true, force: true })
  })

  async function missingTags(): Promise<string[]> {
    return findMissingMigrations(readMigrationHistory(), await readDatabaseObjects(client)).map(m => m.tag)
  }

  it('少套 0022 時指出 0022，全部套用後沒有缺；沒有任何資料表權限的 role 也一樣', async () => {
    cpSync(MIGRATIONS_FOLDER, folder, { recursive: true })
    const journalPath = join(folder, 'meta/_journal.json')
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number }[] }
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter(e => e.idx < 22) }))
    await migrate(drizzle(client), { migrationsFolder: folder })

    // 之後新增的 migration 也會一起缺，只看第一支。
    await client.unsafe(`SET ROLE ${ROLE}`)
    expect((await missingTags())[0]).toBe('0022_market_data_gaps')

    await client.unsafe('RESET ROLE')
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER })
    await client.unsafe(`SET ROLE ${ROLE}`)
    expect(await missingTags()).toEqual([])
  })
})
