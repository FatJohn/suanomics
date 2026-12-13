import type { MissingMigration } from './schema-drift.js'
import { appendFile } from 'node:fs/promises'

/** step output 給通知 job 用，要先寫；回傳的 annotation 由呼叫端印到 stdout。 */
export async function reportMissingMigrations(missing: MissingMigration[], paths: { output: string | undefined, summary: string | undefined }): Promise<string> {
  const tags = missing.map(m => m.tag).join(', ')
  if (paths.output)
    await appendFile(paths.output, `missing_migrations=${tags}\n`)
  if (paths.summary) {
    const lines = missing.map(m => `- \`${m.tag}\`：缺 ${m.missing.join('、')}`)
    await appendFile(paths.summary, `## 資料庫少套用 migration\n\n${lines.join('\n')}\n\n套用步驟見 docs/operations/production-migration.md。\n`)
  }
  return `::error title=資料庫少套用 migration::${missing.map(m => `${m.tag}（缺 ${m.missing.join('、')}）`).join('；')}`
}
