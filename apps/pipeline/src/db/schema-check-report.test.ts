import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { reportMissingMigrations } from './schema-check-report.js'

const MISSING = [
  { tag: '0021_sec_filings', missing: ['table sec_filings'] },
  { tag: '0022_market_data_gaps', missing: ['table market_data_gaps'] },
]

function files(): { output: string, summary: string } {
  const dir = mkdtempSync(join(tmpdir(), 'schema-check-'))
  const paths = { output: join(dir, 'out'), summary: join(dir, 'summary') }
  for (const path of Object.values(paths))
    writeFileSync(path, 'before\n')
  return paths
}

describe('reportMissingMigrations', () => {
  it('把缺的 migration 寫進 step output 與 job summary，回傳一行 error annotation', async () => {
    const paths = files()
    const annotation = await reportMissingMigrations(MISSING, paths)
    expect(readFileSync(paths.output, 'utf8')).toBe('before\nmissing_migrations=0021_sec_filings, 0022_market_data_gaps\n')
    const summary = readFileSync(paths.summary, 'utf8')
    expect(summary).toMatch(/^before\n/)
    expect(summary).toContain('0021_sec_filings')
    expect(summary).toContain('table market_data_gaps')
    expect(annotation).toMatch(/^::error title=[^:\n]+::[^\n]*0021_sec_filings[^\n]*0022_market_data_gaps[^\n]*$/)
  })

  it('不在 Actions 裡就只回傳 annotation', async () => {
    await expect(reportMissingMigrations(MISSING, { output: undefined, summary: undefined })).resolves.toContain('0022_market_data_gaps')
  })
})
