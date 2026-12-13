// 抓新聞的進入點，不需要 LLM key：`pnpm --filter @suanomics/pipeline run news:refresh`。
import process from 'node:process'
import { taipeiDateOf } from '@suanomics/shared'
import { closeDb } from '../../db/client.js'
import { runNewsRefresh } from './refresh.js'
import { reportSourceFailures } from './report-source-failures.js'
import { appendSourceFailureSummary } from './source-failure-summary.js'

async function main(): Promise<void> {
  const date = taipeiDateOf(new Date())
  const news = await runNewsRefresh()
  // 要在會 throw 的步驟之前寫，否則 DB 錯誤會讓失敗來源整段不見。
  await appendSourceFailureSummary(process.env.GITHUB_STEP_SUMMARY, news.perSource)
  console.warn(JSON.stringify({ event: 'news_refresh', date, sources: news.sourcesProcessed, failed: news.perSource.filter(s => s.failed).map(s => s.slug), inserted: news.totalInserted }))
  await reportSourceFailures(date, news)
  // 單一來源失敗不算 run 失敗；一個都沒抓到（網路不通、沒有啟用的來源）要讓 Actions 變紅。
  if (news.sourcesFailed === news.sourcesProcessed)
    throw new Error(`${news.sourcesProcessed} 個來源全部失敗`)
}

main()
  .catch((err: unknown) => {
    console.error('[news-refresh] failed:', err)
    process.exitCode = 1
  })
  .finally(() => closeDb())
