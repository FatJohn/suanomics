import type { LlmCallRecord } from '../agents/call-agent.js'
import { generateText, NoObjectGeneratedError, NoOutputGeneratedError, TypeValidationError } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DailyCostGate, DailyCostLimitExceededError, getDailyCostGate } from '../agents/cost-gate.js'
import { EditorResponse } from '../agents/response-schemas.js'
import { getRecentBriefSummaries, selectNewsForBrief } from '../db/repos/news-repo.js'
import { getOpenStorylines } from '../db/repos/storylines-repo.js'
import { EMPTY_MARKET_CONTEXT } from '../ingest/market-data/context.js'
import { selectNewsViaEditor } from './editor-stage.js'

// 只換掉 generateText：重試會不會繞過花費閘，要連 callAgent 一起跑才驗得到。
vi.mock('ai', async importOriginal => ({ ...await importOriginal<typeof import('ai')>(), generateText: vi.fn() }))
vi.mock('../agents/cost-gate.js', async importOriginal => ({ ...await importOriginal<typeof import('../agents/cost-gate.js')>(), getDailyCostGate: vi.fn() }))
vi.mock('../db/repos/news-repo.js')
vi.mock('../db/repos/storylines-repo.js')

const generate = vi.mocked(generateText)
const usage = { inputTokens: 1_000, outputTokens: 100, inputTokenDetails: { noCacheTokens: 1_000, cacheReadTokens: 0, cacheWriteTokens: 0 } }
const news = (id: number) => ({ id, title: `標題 ${id}`, url: `https://n.example/${id}`, contentText: '內文', category: 'macro' as const, publishedAt: null, fetchedAt: new Date(), sourceSlug: 's', topicTags: [] })
const params = { date: '2026-11-09', selected: [1, 2, 3].map(news), market: EMPTY_MARKET_CONTEXT, basis: 'published' as const }

const touch = (note: string) => ({ storylineId: 7, valence: 'extend', note })
const GOOD = { mainThemes: ['主軸'], dailyThesis: '第二次輸出的當日論點，長度合格', selectedNewsIds: [2, 1], storylineTouches: [touch('第二次的進展')], resolveStorylines: [], newStorylines: [] }
const TOO_LONG = { ...GOOD, dailyThesis: '論'.repeat(180), storylineTouches: [touch('第一次的進展')] }
const EMPTY = { ...GOOD, selectedNewsIds: [] }
const UNKNOWN_IDS = { ...GOOD, selectedNewsIds: [98, 99] }

const reply = (output: unknown) => generate.mockResolvedValueOnce({ output, usage } as never)
const promptOf = (call: number) => String(generate.mock.calls[call]?.[0].prompt)

describe('selectNewsViaEditor 選稿不能用時重試', () => {
  let logs: string[]
  const issueLogs = () => logs.filter(l => l.includes('editor_selection_unusable')).map(l => JSON.parse(l) as unknown)

  beforeEach(() => {
    vi.resetAllMocks()
    logs = []
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => void logs.push(args.join(' ')))
    vi.mocked(getDailyCostGate).mockReturnValue(new DailyCostGate(1))
    vi.mocked(getOpenStorylines).mockResolvedValue([{ id: 7, title: '線', thesis: '論點', status: 'open', entities: [], updates: [], thesisSources: [], lastTouchedBriefDate: null }])
    vi.mocked(getRecentBriefSummaries).mockResolvedValue([])
    vi.mocked(selectNewsForBrief).mockResolvedValue([{ id: 9, title: 'f', url: 'u', text: 'x', publishedAt: null }])
  })

  it.each([
    ['當日論點過長', TOO_LONG, 'dailyThesis 有 180 字，上限 150'],
    ['選稿為空', EMPTY, 'selectedNewsIds 有 0 個，下限 1'],
    ['編號都不在候選裡', UNKNOWN_IDS, 'selectedNewsIds 過濾後剩 0 則，下限 2；不在候選清單的編號：98、99'],
  ])('%s：記原因、把原因告訴模型，採用第二次的選稿與當日論點', async (_label, bad, issue) => {
    reply(bad)
    reply(GOOD)
    const records: LlmCallRecord[] = []
    const out = await selectNewsViaEditor({ ...params, onCallRecord: r => records.push(r) })
    expect(issueLogs()).toEqual([{ event: 'editor_selection_unusable', date: '2026-11-09', attempt: 1, issues: [issue] }])
    expect(promptOf(0)).not.toContain('上次輸出')
    expect(promptOf(1).startsWith(promptOf(0))).toBe(true)
    expect(promptOf(1)).toContain(`\n# 你上次輸出的選稿不能用\n- ${issue}\n`)
    expect(out.news.map(n => n.id)).toEqual([2, 1])
    expect(out.selection?.dailyThesis).toBe(GOOD.dailyThesis)
    expect(out.storyline?.storylineTouches.map(t => t.note)).toEqual(['第二次的進展'])
    expect(records).toHaveLength(2)
    expect(selectNewsForBrief).not.toHaveBeenCalled()
  })

  it('第一次就合格時只呼叫一次', async () => {
    reply(GOOD)
    expect((await selectNewsViaEditor(params)).selection?.ok).toBe(true)
    expect(generate).toHaveBeenCalledTimes(1)
    expect(issueLogs()).toEqual([])
  })

  it('兩次都不合格時退回依時間挑新聞，兩次的原因都留在紀錄，故事線照常寫回', async () => {
    reply(TOO_LONG)
    reply(UNKNOWN_IDS)
    const out = await selectNewsViaEditor(params)
    expect(generate).toHaveBeenCalledTimes(2)
    expect(issueLogs()).toHaveLength(2)
    expect(out).toMatchObject({ selection: null, storylineBlock: null, continuityHint: null })
    expect(out.news.map(n => n.id)).toEqual([9])
    expect(out.storyline?.storylineTouches.map(t => t.note)).toEqual(['第二次的進展'])
  })

  it('輸出解析不了也算不能用，記原因並重試', async () => {
    generate.mockRejectedValueOnce(new NoObjectGeneratedError({ message: 'could not parse', response: {} as never, usage: usage as never, finishReason: 'length' }))
    reply(GOOD)
    expect((await selectNewsViaEditor(params)).selection?.ok).toBe(true)
    expect(issueLogs()).toEqual([expect.objectContaining({ issues: ['輸出無法解析：could not parse（finishReason：length）'] })])
  })

  it('輸出不符回應格式時，原因寫出是哪個欄位', async () => {
    const value = { ...GOOD, dailyThesis: undefined, selectedNewsIds: '1,2' }
    const cause = TypeValidationError.wrap({ value, cause: EditorResponse.safeParse(value).error })
    generate.mockRejectedValueOnce(new NoObjectGeneratedError({ message: 'response did not match schema', cause, response: {} as never, usage: usage as never, finishReason: 'stop' }))
    reply(GOOD)
    await selectNewsViaEditor(params)
    expect(issueLogs()).toEqual([expect.objectContaining({ issues: [
      'dailyThesis 不合格：Invalid input: expected string, received undefined',
      'selectedNewsIds 不合格：Invalid input: expected array, received string',
    ] })])
  })

  it('模型沒有回任何文字時，記原因並重試', async () => {
    generate.mockResolvedValueOnce({
      usage,
      get output() {
        throw new NoOutputGeneratedError({ message: 'no output' })
      },
    } as never)
    reply(GOOD)
    expect((await selectNewsViaEditor(params)).selection?.ok).toBe(true)
    expect(issueLogs()).toEqual([expect.objectContaining({ issues: ['輸出無法解析：no output'] })])
  })

  it('兩次都不合格、第二次沒有故事線時，保留第一次的故事線', async () => {
    reply(TOO_LONG)
    reply({ ...TOO_LONG, storylineTouches: [] })
    expect((await selectNewsViaEditor(params)).storyline?.storylineTouches.map(t => t.note)).toEqual(['第一次的進展'])
  })

  it('重試那次呼叫失敗時退回依時間挑新聞，保留第一次的故事線', async () => {
    reply(TOO_LONG)
    generate.mockRejectedValueOnce(new Error('timeout'))
    const out = await selectNewsViaEditor(params)
    expect(out.news.map(n => n.id)).toEqual([9])
    expect(out.storyline?.storylineTouches.map(t => t.note)).toEqual(['第一次的進展'])
  })

  it('第一次就把花費推過上限時不再呼叫模型，例外往外丟', async () => {
    const gate = new DailyCostGate(0.000_001)
    vi.mocked(getDailyCostGate).mockReturnValue(gate)
    reply(TOO_LONG)
    reply(GOOD)
    await expect(selectNewsViaEditor(params)).rejects.toBeInstanceOf(DailyCostLimitExceededError)
    expect(generate).toHaveBeenCalledTimes(1)
    expect(gate.callCount).toBe(1)
    expect(selectNewsForBrief).not.toHaveBeenCalled()
  })
})
