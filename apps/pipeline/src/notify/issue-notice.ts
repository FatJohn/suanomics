// 需要維護者處理的狀況開成 GitHub issue，已有開著的就留言（#248）：`node src/notify/issue-notice.ts <llm-account|schema-behind|stale-news>`。
// 通知 job 不跑 pnpm install，直接用 Node 執行：本檔只能 import node: 模組，也不能用需要轉譯的 TypeScript 語法。
import process from 'node:process'

export interface NotifyParams {
  apiUrl: string
  repo: string
  owner: string
  token: string
}

export interface Notice {
  /** 辨認同一種通知用，藏在 issue 內文裡；改掉之後認不出已開著的通知，會多開一張。 */
  marker: string
  title: string
  body: string
  comment: string
}

const TIMEOUT_MS = 30_000

async function github(p: NotifyParams, method: 'GET' | 'POST', path: string, body?: object): Promise<unknown> {
  const response = await fetch(`${p.apiUrl}/repos/${p.repo}/${path}`, {
    method,
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${p.token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'suanomics-notify',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: body ? JSON.stringify(body) : null,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok)
    throw new Error(`GitHub API ${method} ${path} 失敗：${response.status} ${await response.text()}`)
  return response.json()
}

async function findOpenNotice(p: NotifyParams, marker: string): Promise<number | undefined> {
  const query = new URLSearchParams({ state: 'open', creator: 'github-actions[bot]', per_page: '100' })
  const issues = await github(p, 'GET', `issues?${query}`) as { number: number, body: string | null, pull_request?: object }[]
  // 這個端點也會列出 PR。
  return issues.find(i => i.pull_request === undefined && i.body?.includes(marker))?.number
}

// repo 是公開的，錯誤原文只留在 run log，這裡只放連結。
export function llmAccountNotice(runUrl: string): Notice {
  return {
    marker: '<!-- suanomics:llm-account-error -->',
    title: '早報因 LLM 帳務或認證錯誤失敗',
    body: `Daily Brief 因為 LLM 帳務或認證錯誤失敗：${runUrl}

抓新聞是另一個 workflow，不受影響。

1. 從上面的 run log 看錯誤訊息，檢查 \`ANTHROPIC_API_KEY\` 是否過期、額度是否用完、是否撞到 spend limit。
2. 修好後手動重跑 Daily Brief；漏掉的交易日用 \`date\` 輸入補跑。
3. 關閉這張 issue。開著的期間再失敗只會留言，不會另開一張。
`,
    comment: `又因為 LLM 帳務或認證錯誤失敗：${runUrl}`,
  }
}

export function schemaBehindNotice(runUrl: string, missingMigrations: string, repoUrl: string): Notice {
  return {
    marker: '<!-- suanomics:schema-behind -->',
    title: 'production 資料庫少套用 migration',
    body: `\`main\` 的程式需要的資料表、欄位或索引，production 資料庫裡沒有。少套用的 migration：${missingMigrations}

發現的 run：${runUrl}

檢查不會擋下早報，但讀寫這些資料的步驟會失敗：輕則報告少內容，缺的是核心資料表或欄位時整份早報或抓新聞都會失敗。

1. 照 [對 production 套用 migration](${repoUrl}/blob/main/docs/operations/production-migration.md) 套用並確認。
2. 關閉這張 issue。開著的期間再檢查到只會留言，不會另開一張。
`,
    comment: `仍然少套用 migration：${missingMigrations}\n\n${runUrl}`,
  }
}

export function staleNewsNotice(runUrl: string, lastFetch: string): Notice {
  return {
    marker: '<!-- suanomics:stale-news -->',
    title: '早報開跑時新聞太舊，抓新聞可能停了',
    body: `Daily Brief 檢查到抓新聞超過 3 小時沒有成功（以台北 05:00 的正常開跑時間計），最近一次成功是 ${lastFetch}：${runUrl}

這項檢查不擋早報，但早報用的是這個時間以前抓到的新聞。

1. 到 Actions 看 News Refresh 最近的 run：有失敗就從 log 找原因；沒有 run 就檢查 Cloudflare Worker 的 Cron Trigger 與它用的 GitHub token。
2. 修好後手動跑一次 News Refresh。
3. 關閉這張 issue。開著的期間再檢查到只會留言，不會另開一張。
`,
    comment: `早報開跑時新聞仍然太舊，最近一次抓新聞成功是 ${lastFetch}：${runUrl}`,
  }
}

export async function openOrComment(p: NotifyParams, notice: Notice): Promise<{ action: 'opened' | 'commented' }> {
  const existing = await findOpenNotice(p, notice.marker)
  if (existing !== undefined) {
    await github(p, 'POST', `issues/${existing}/comments`, { body: notice.comment })
    return { action: 'commented' }
  }
  await github(p, 'POST', 'issues', { title: notice.title, body: `${notice.marker}\n${notice.body}`, assignees: [p.owner] })
  return { action: 'opened' }
}

function requiredEnv(name: string): string {
  const value = process.env[name]
  if (!value)
    throw new Error(`缺少環境變數 ${name}`)
  return value
}

function noticeFor(kind: string | undefined, runUrl: string, repoUrl: string): Notice {
  if (kind === 'llm-account')
    return llmAccountNotice(runUrl)
  if (kind === 'schema-behind')
    return schemaBehindNotice(runUrl, requiredEnv('MISSING_MIGRATIONS'), repoUrl)
  if (kind === 'stale-news')
    return staleNewsNotice(runUrl, requiredEnv('LAST_NEWS_FETCH'))
  throw new Error(`不認得的通知種類：${kind}`)
}

async function main(): Promise<void> {
  const repo = requiredEnv('GITHUB_REPOSITORY')
  const repoUrl = `${requiredEnv('GITHUB_SERVER_URL')}/${repo}`
  const kind = process.argv[2]
  const result = await openOrComment({
    apiUrl: requiredEnv('GITHUB_API_URL'),
    repo,
    owner: requiredEnv('GITHUB_REPOSITORY_OWNER'),
    token: requiredEnv('GITHUB_TOKEN'),
  }, noticeFor(kind, `${repoUrl}/actions/runs/${requiredEnv('GITHUB_RUN_ID')}`, repoUrl))
  console.warn(JSON.stringify({ event: 'issue_notice', kind, ...result }))
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    console.error('[notify] failed:', err)
    process.exitCode = 1
  })
}
