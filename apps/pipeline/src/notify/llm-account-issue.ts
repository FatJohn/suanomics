// 早報因 LLM 帳務或認證錯誤失敗時開 GitHub issue（#248）：`node src/notify/llm-account-issue.ts`。
// 通知 job 不跑 pnpm install，直接用 Node 執行：本檔只能 import node: 模組，也不能用需要轉譯的 TypeScript 語法。
import process from 'node:process'

export interface NotifyParams {
  apiUrl: string
  repo: string
  owner: string
  token: string
  runUrl: string
}

/** 辨認同一種通知用，藏在 issue 內文裡；改掉之後認不出已開著的通知，會多開一張。 */
export const ISSUE_MARKER = '<!-- suanomics:llm-account-error -->'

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

async function findOpenNotice(p: NotifyParams): Promise<number | undefined> {
  const query = new URLSearchParams({ state: 'open', creator: 'github-actions[bot]', per_page: '100' })
  const issues = await github(p, 'GET', `issues?${query}`) as { number: number, body: string | null, pull_request?: object }[]
  // 這個端點也會列出 PR。
  return issues.find(i => i.pull_request === undefined && i.body?.includes(ISSUE_MARKER))?.number
}

// repo 是公開的，錯誤原文只留在 run log，這裡只放連結。
function issueBody(runUrl: string): string {
  return `${ISSUE_MARKER}
Daily Brief 因為 LLM 帳務或認證錯誤失敗：${runUrl}

抓新聞是另一個 workflow，不受影響。

1. 從上面的 run log 看錯誤訊息，檢查 \`ANTHROPIC_API_KEY\` 是否過期、額度是否用完、是否撞到 spend limit。
2. 修好後手動重跑 Daily Brief；漏掉的交易日用 \`date\` 輸入補跑。
3. 關閉這張 issue。開著的期間再失敗只會留言，不會另開一張。
`
}

export async function notifyLlmAccountError(p: NotifyParams): Promise<{ action: 'opened' | 'commented' }> {
  const existing = await findOpenNotice(p)
  if (existing !== undefined) {
    await github(p, 'POST', `issues/${existing}/comments`, { body: `又因為 LLM 帳務或認證錯誤失敗：${p.runUrl}` })
    return { action: 'commented' }
  }
  await github(p, 'POST', 'issues', { title: '早報因 LLM 帳務或認證錯誤失敗', body: issueBody(p.runUrl), assignees: [p.owner] })
  return { action: 'opened' }
}

function requiredEnv(name: string): string {
  const value = process.env[name]
  if (!value)
    throw new Error(`缺少環境變數 ${name}`)
  return value
}

async function main(): Promise<void> {
  const repo = requiredEnv('GITHUB_REPOSITORY')
  const result = await notifyLlmAccountError({
    apiUrl: requiredEnv('GITHUB_API_URL'),
    repo,
    owner: requiredEnv('GITHUB_REPOSITORY_OWNER'),
    token: requiredEnv('GITHUB_TOKEN'),
    runUrl: `${requiredEnv('GITHUB_SERVER_URL')}/${repo}/actions/runs/${requiredEnv('GITHUB_RUN_ID')}`,
  })
  console.warn(JSON.stringify({ event: 'llm_account_notice', ...result }))
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    console.error('[notify] failed:', err)
    process.exitCode = 1
  })
}
