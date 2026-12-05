import { describe, expect, it, vi } from 'vitest'
import { buildUpsertRows } from '../../db/repos/news-rows.js'

vi.mock('../../agents/call-agent.js', () => ({ callAgent: vi.fn(async () => ({ results: [] })) }))
vi.mock('../../db/repos/news-repo.js', () => ({ updateNewsItemCategories: vi.fn(), updateNewsItemTopicTags: vi.fn() }))

const { callAgent } = await import('../../agents/call-agent.js')
const { categorizeAndStore } = await import('./categorize.js')
const { tagAndStore } = await import('./tag.js')

// refresh 送進分類與標籤的是剛插入、還沒抓正文的列，contentText 就是 buildUpsertRows 存下的值。
describe('description 是 HTML 時送進分類與標籤 agent 的摘要', () => {
  const html = '<span id="pageTitle" class="field field--name-title field--type-string field--label-hidden">Weekly Trade Focus: APEC</span>\n\n            <div class="clearfix text-formatted field field--name-body"><p>Every week,&nbsp;the USTR website will explore a new trade topic &amp; data.</p></div>'
  const [row] = buildUpsertRows([{ externalId: 'a', title: 'Weekly Trade Focus: APEC', url: 'u', publishedAt: null, excerpt: html }], 1)
  const items = [{ id: 1, title: row?.title ?? '', contentText: row?.contentText ?? null }]

  it.each([
    ['news-categorizer', () => categorizeAndStore(items)],
    ['news-tagger', () => tagAndStore(items)],
  ])('%s 的 user content 不含標籤與 entity', async (agent, run) => {
    vi.mocked(callAgent).mockClear()
    await run()
    const call = vi.mocked(callAgent).mock.calls.find(c => c[0] === agent)
    const userContent = (call?.[1] as { userContent: string } | undefined)?.userContent ?? ''
    expect(userContent).toContain('Every week, the USTR website')
    expect(userContent).not.toMatch(/<|&nbsp;|&amp;/)
  })
})
