import type { AddressInfo } from 'node:net'
import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { llmAccountNotice, openOrComment, schemaBehindNotice, staleNewsNotice } from './issue-notice.js'

interface Issue { number: number, state: string, user: { login: string }, title: string, body: string | null, assignees?: string[], comments: string[], pull_request?: object }

const BOT = 'github-actions[bot]'
const MARKER = '<!-- suanomics:llm-account-error -->'
let issues: Issue[]
let requests: { method: string, path: string, auth: string | undefined }[]
let failWith: number | null
let api: string
let close: () => void

// 照 REST 文件的形狀模擬 list／create／comment，用真 HTTP 驗網址、method 與篩選參數。
beforeEach(async () => {
  issues = []
  requests = []
  failWith = null
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x')
      requests.push({ method: req.method ?? '', path: url.pathname, auth: req.headers.authorization })
      const send = (status: number, body: unknown): void => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      if (failWith !== null)
        return send(failWith, { message: 'nope' })
      if (req.method === 'GET' && url.pathname === '/repos/o/r/issues') {
        const creator = url.searchParams.get('creator')
        const state = url.searchParams.get('state') ?? 'open'
        return send(200, issues.filter(i => i.state === state && (creator === null || i.user.login === creator)))
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString()) as { title: string, body: string, assignees: string[] }
      if (req.method === 'POST' && url.pathname === '/repos/o/r/issues') {
        const issue = { number: issues.length + 1, state: 'open', user: { login: BOT }, title: payload.title, body: payload.body, assignees: payload.assignees, comments: [] }
        issues.push(issue)
        return send(201, issue)
      }
      const target = issues.find(i => url.pathname === `/repos/o/r/issues/${i.number}/comments`)
      if (req.method !== 'POST' || !target)
        return send(404, { message: 'Not Found' })
      target.comments.push(payload.body)
      send(201, {})
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  close = () => server.close()
})
afterEach(() => close())

function notify(runId: string): Promise<unknown> {
  return openOrComment({ apiUrl: api, repo: 'o/r', owner: 'o', token: 't' }, llmAccountNotice(`https://github.com/o/r/actions/runs/${runId}`))
}

describe('openOrComment', () => {
  it('沒有開著的通知時開一張，指派 owner 並附 run 連結', async () => {
    await notify('1')
    expect(issues).toHaveLength(1)
    expect(issues[0]?.assignees).toEqual(['o'])
    expect(issues[0]?.body).toContain(MARKER)
    expect(issues[0]?.body).toContain('https://github.com/o/r/actions/runs/1')
    expect(requests.every(r => r.auth === 'Bearer t')).toBe(true)
  })

  it('主跑、備援、排程連續失敗三次只有一張，後兩次留言附各自的 run 連結', async () => {
    await notify('1')
    await notify('2')
    await notify('3')
    expect(issues).toHaveLength(1)
    expect(issues[0]?.comments).toEqual([
      expect.stringContaining('https://github.com/o/r/actions/runs/2'),
      expect.stringContaining('https://github.com/o/r/actions/runs/3'),
    ])
  })

  it('關閉後再失敗會開新的', async () => {
    await notify('1')
    for (const issue of issues)
      issue.state = 'closed'
    await notify('2')
    expect(issues).toHaveLength(2)
    expect(issues[0]?.comments).toEqual([])
  })

  it.each([
    ['別人開的同標記 issue', { user: { login: 'someone' }, body: MARKER }],
    ['bot 開的其他 issue', { user: { login: BOT }, body: '別的事' }],
    ['bot 開的空白 issue', { user: { login: BOT }, body: null }],
    ['bot 開的同標記 PR', { user: { login: BOT }, body: MARKER, pull_request: {} }],
  ])('%s不算，照樣開新的', async (_label, existing) => {
    issues.push({ number: 1, state: 'open', title: 'x', comments: [], ...existing })
    await notify('1')
    expect(issues).toHaveLength(2)
    expect(issues[0]?.comments).toEqual([])
  })

  it('api 失敗時丟錯，讓通知 job 變紅，不會接著開 issue', async () => {
    failWith = 403
    await expect(notify('1')).rejects.toThrow('403')
    expect(requests).toHaveLength(1)
  })

  it('資料庫結構落後的通知寫出缺哪幾支，與開著的帳務通知互不影響', async () => {
    const schemaBehind = (runId: string, missing: string): Promise<unknown> => openOrComment(
      { apiUrl: api, repo: 'o/r', owner: 'o', token: 't' },
      schemaBehindNotice(`https://github.com/o/r/actions/runs/${runId}`, missing, 'https://github.com/o/r'),
    )
    await notify('1')
    await schemaBehind('2', '0021_sec_filings')
    await schemaBehind('3', '0021_sec_filings, 0022_market_data_gaps')
    expect(issues).toHaveLength(2)
    expect(issues[0]?.comments).toEqual([])
    expect(issues[1]?.body).toContain('0021_sec_filings')
    expect(issues[1]?.body).toContain('https://github.com/o/r/actions/runs/2')
    expect(issues[1]?.body).toContain('https://github.com/o/r/blob/main/docs/operations/production-migration.md')
    expect(issues[1]?.comments).toEqual([expect.stringMatching(/0022_market_data_gaps[\s\S]*runs\/3/)])
  })

  it('新聞太舊的通知附早報 run 與最近一次抓新聞的時間，開著時再觸發只留言', async () => {
    const staleNews = (runId: string, lastFetch: string): Promise<unknown> => openOrComment(
      { apiUrl: api, repo: 'o/r', owner: 'o', token: 't' },
      staleNewsNotice(`https://github.com/o/r/actions/runs/${runId}`, lastFetch),
    )
    await notify('1')
    await staleNews('2', '2026-12-17 22:40（台北時間）')
    await staleNews('3', '2026-12-17 22:40（台北時間）')
    expect(issues).toHaveLength(2)
    expect(issues[0]?.comments).toEqual([])
    expect(issues[1]?.body).toContain('<!-- suanomics:stale-news -->')
    expect(issues[1]?.body).toContain('https://github.com/o/r/actions/runs/2')
    expect(issues[1]?.body).toContain('2026-12-17 22:40（台北時間）')
    expect(issues[1]?.comments).toEqual([expect.stringMatching(/2026-12-17 22:40[\s\S]*runs\/3/)])
  })
})
