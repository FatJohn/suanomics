// 單跑報告前的 ingest（不抓新聞，新聞由 news:refresh 抓）。本機驗證：`pnpm --filter @suanomics/pipeline run ingest:run -- --force`。
import process from 'node:process'
import { getDailyCostGate } from '../agents/cost-gate.js'
import { closeDb } from '../db/client.js'
import { runIngest } from './run.js'

async function main(): Promise<void> {
  const result = await runIngest({ force: process.argv.includes('--force') })
  if (result.status === 'skipped') {
    console.warn(`[ingest] ${result.date} 不是交易日，結束`)
    return
  }
  console.warn(JSON.stringify({
    date: result.date,
    selected: result.selected.length,
    failures: result.failures,
    llmCostUsd: Number(getDailyCostGate().totalUsd.toFixed(4)),
  }, null, 2))
  if (result.failures.length > 0)
    process.exitCode = 1
}

main()
  .catch((err: unknown) => {
    console.error('[ingest] failed:', err)
    process.exitCode = 1
  })
  .finally(() => closeDb())
