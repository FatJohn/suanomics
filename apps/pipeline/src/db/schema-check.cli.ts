// 檢查資料庫有沒有少套用 migration，少了就以 exit 1 結束：`pnpm --filter @suanomics/pipeline run db:check`。只讀不寫。
import process from 'node:process'
import postgres from 'postgres'
import { reportMissingMigrations } from './schema-check-report.js'
import { findMissingMigrations, readDatabaseObjects, readMigrationHistory } from './schema-drift.js'

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL
  if (!url)
    throw new Error('DATABASE_URL not set')
  const history = readMigrationHistory()
  const client = postgres(url, { max: 1 })
  try {
    const missing = findMissingMigrations(history, await readDatabaseObjects(client))
    if (missing.length === 0) {
      console.warn(`[db:check] 通過，資料庫符合 ${history.at(-1)?.tag}`)
      return
    }
    process.exitCode = 1
    const annotation = await reportMissingMigrations(missing, { output: process.env.GITHUB_OUTPUT, summary: process.env.GITHUB_STEP_SUMMARY })
    // workflow command 要寫到 stdout，runner 才會轉成 annotation。
    process.stdout.write(`${annotation}\n`)
  }
  finally {
    await client.end()
  }
}

main().catch((err: unknown) => {
  console.error('[db:check] failed:', err)
  process.exitCode = 1
})
