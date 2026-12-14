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
function chain(forceGroup: string | null | undefined, citations: ReturnType<typeof cite>[], mechanism = 'm'): CascadeChain {
  return { industry: 'i', mechanism, affectedTickers: [], direction: 'negative', citations, ...(forceGroup === undefined ? {} : { forceGroup }) }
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

  // 摘錄只有一小段，理由用到的數字常在別條鏈的摘錄，或只寫在引用它的論述裡。
  it('候選帶上其他產業的鏈對同一來源的摘錄，以及本產業引用它的論述', async () => {
    once({ results: [] })
    await attachIndustryCitations({
      industries: [industry('半導體業')],
      chains: [chain('半導體業', [cite('a', '本產業摘錄')], '出口年增 72.9%'), chain('航運業', [cite('a', '別處摘錄'), cite('b')], '運費上升')],
      citations: CITATIONS,
    })
    expect(sent()).toContain('本產業摘錄')
    expect(sent()).toContain('別處摘錄')
    expect(sent()).toContain('出口年增 72.9%')
    expect(sent()).not.toMatch(/運費上升|標題 b/)
  })

  // 重放 12-08 的報告時，摘錄明明有理由寫的 72.9%，模型三次有一次判成沒用到。
  it('理由與摘錄有同一個帶小數的數字時，模型漏判也算有用到', async () => {
    once({ results: [{ industry: '半導體業', sources: [] }] })
    const out = await attachIndustryCitations({
      industries: [industry('半導體業', '出口年增72.9%，撥補1,809.35億元。')],
      chains: [chain('半導體業', [cite('a', '年增 72.9%'), cite('b', '共1809.35億元')])],
      citations: CITATIONS,
    })
    expect(out[0]?.citationUrls).toEqual(['https://e.com/a', 'https://e.com/b'])
  })

  it.each([
    ['整數與日期', '2026 年 12/11 下跌 1,121 點', '2026 年 12/11 報 1,121 點'],
    ['只有兩位的小數', '利率升 0.5 個百分點、殖利率 5.1%', '上調 0.5%，利率 5.1%'],
    ['數字只是另一個數字的一部分', '年增 72.9%', '指數 172.95 點、占 72.91%'],
  ])('巧合相同的數字不算：%s', async (_, reasoning, quote) => {
    once({ results: [] })
    const out = await attachIndustryCitations({ industries: [industry('半導體業', reasoning)], chains: [chain('半導體業', [cite('a', quote)])], citations: CITATIONS })
    expect(out[0]?.citationUrls).toEqual([])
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
