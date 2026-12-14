import type { CascadeChain, MarketBrief } from '@suanomics/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as wrapper from './call-agent.js'
import { DailyCostLimitExceededError, LlmAccountError } from './cost-gate.js'
import { attachIndustryCitations } from './industry-citations.js'

vi.mock('./call-agent.js')

const llm = vi.mocked(wrapper.callAgent)
function once(value: unknown) {
  llm.mockResolvedValueOnce(value as never)
}
function sent(): string {
  return String(llm.mock.calls[0]?.[1]?.userContent ?? '')
}

type Industry = MarketBrief['affectedIndustries'][number]
const industry = (name: string, reasoning = `${name}的理由。`): Industry => ({ name, direction: 'negative', confidence: 'low', reasoning })
const cite = (id: string, quote = `${id} 的摘錄`) => ({ url: `https://e.com/${id}`, title: `標題 ${id}`, quote })
function chain(forceGroup: string | null | undefined, citations: ReturnType<typeof cite>[]): CascadeChain {
  return { industry: 'i', mechanism: 'm', affectedTickers: [], direction: 'negative', citations, ...(forceGroup === undefined ? {} : { forceGroup }) }
}
const CITATIONS = ['a', 'b', 'c'].map(id => cite(id))

describe('attachIndustryCitations', () => {
  beforeEach(() => {
    llm.mockReset()
  })

  it('只留模型判定理由有用到的來源，沒用到的不寫進 citationUrls', async () => {
    once({ results: [{ industry: '金融保險業', sources: [1] }] })
    const out = await attachIndustryCitations({ industries: [industry('金融保險業')], chains: [chain('金融保險業', [cite('a'), cite('b')])], citations: CITATIONS })
    expect(out[0]?.citationUrls).toEqual(['https://e.com/a'])
  })

  it('編號在每個產業各自從 1 起算，對回該產業自己的候選', async () => {
    once({ results: [{ industry: '航運業', sources: [1] }, { industry: '半導體業', sources: [2] }] })
    const out = await attachIndustryCitations({
      industries: [industry('半導體業'), industry('航運業')],
      chains: [chain('半導體業', [cite('a'), cite('b')]), chain('航運業', [cite('c')])],
      citations: CITATIONS,
    })
    expect(out.map(i => i.citationUrls)).toEqual([['https://e.com/b'], ['https://e.com/c']])
  })

  it('候選只取歸到該產業、且在報告引用清單裡的來源', async () => {
    once({ results: [] })
    await attachIndustryCitations({
      industries: [industry('半導體業')],
      chains: [chain('半導體業', [cite('a'), cite('unlisted')]), chain('航運業', [cite('b')]), chain(null, [cite('c')])],
      citations: CITATIONS,
    })
    expect(sent()).toContain('標題 a')
    expect(sent()).not.toMatch(/unlisted|標題 [bc]/)
  })

  it('同一來源被多條鏈引用時只列一次，帶上每條鏈各自的摘錄', async () => {
    once({ results: [{ industry: '半導體業', sources: [1, 1] }] })
    const out = await attachIndustryCitations({
      industries: [industry('半導體業')],
      chains: [chain('半導體業', [cite('a', '第一段')]), chain('半導體業', [cite('a', '第二段'), cite('a', '第一段')])],
      citations: CITATIONS,
    })
    expect(sent().match(/標題 a/g)).toHaveLength(1)
    expect(sent().match(/第一段/g)).toHaveLength(1)
    expect(sent()).toContain('第二段')
    expect(out[0]?.citationUrls).toEqual(['https://e.com/a'])
  })

  it('超出範圍的編號不採用；模型漏掉的產業視為沒有對應來源', async () => {
    once({ results: [{ industry: '半導體業', sources: [0, 9, 1.5] }, { industry: '不存在', sources: [1] }] })
    const out = await attachIndustryCitations({
      industries: [industry('半導體業'), industry('航運業')],
      chains: [chain('半導體業', [cite('a')]), chain('航運業', [cite('b')])],
      citations: CITATIONS,
    })
    expect(out.map(i => i.citationUrls)).toEqual([[], []])
  })

  it('沒有候選或理由空白的產業不送模型，直接標成沒有來源', async () => {
    const out = await attachIndustryCitations({
      industries: [industry('半導體業'), industry('航運業', ' ')],
      chains: [chain('航運業', [cite('a')])],
      citations: CITATIONS,
    })
    expect(llm).not.toHaveBeenCalled()
    expect(out.map(i => i.citationUrls)).toEqual([[], []])
  })

  it('llm 失敗時原樣回傳，不擋報告，也不退回未核對的來源', async () => {
    llm.mockRejectedValueOnce(new Error('boom'))
    const industries = [industry('半導體業')]
    expect(await attachIndustryCitations({ industries, chains: [chain('半導體業', [cite('a')])], citations: CITATIONS })).toEqual(industries)
  })

  it.each([new DailyCostLimitExceededError(1, 2), new LlmAccountError('billing')])('花費閘與帳務錯誤往外丟（%s）', async (err) => {
    llm.mockRejectedValueOnce(err)
    await expect(attachIndustryCitations({ industries: [industry('半導體業')], chains: [chain('半導體業', [cite('a')])], citations: CITATIONS })).rejects.toBe(err)
  })
})
