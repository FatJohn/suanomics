import { describe, expect, it } from 'vitest'
import { TWSE_EXPORT_BODY, TWSE_EXPORT_SUMMARY } from './__fixtures__/twse-export-press-release.js'
import { extractYoyFigureSentences, keyFiguresFor } from './key-figures.js'

describe('extractYoyFigureSentences', () => {
  it('證交所出口新聞稿：產品別年增率的句子會被挑出來', () => {
    const out = extractYoyFigureSentences(TWSE_EXPORT_BODY, TWSE_EXPORT_SUMMARY)
    expect(out.some(s => s.includes('資通與視聽產品') && s.includes('72.9%'))).toBe(true)
  })

  it('百分比全都已在摘要裡的句子不重複列；只要有一個新數字就留', () => {
    // 合成句：52.40% 已在摘要
    const out = extractYoyFigureSentences(`${TWSE_EXPORT_BODY} 上市公司營收年增 52.40%。`, TWSE_EXPORT_SUMMARY)
    expect(out.some(s => s.includes('52.40%'))).toBe(false)
    // 58.9% 在摘要，但同句的 47.7% 不在
    expect(out.some(s => s.includes('47.7%'))).toBe(true)
  })

  it('不含年增／年減的百分比句（例如當日跌幅）不列', () => {
    // 不給摘要：6.03% 也在摘要裡，給了就變成去重濾掉的，驗不到年增這道閘
    const out = extractYoyFigureSentences(TWSE_EXPORT_BODY, null)
    expect(out.some(s => s.includes('6.03%'))).toBe(false)
  })

  it('頁碼標記（PDF 抽字留下的）與多餘空白會被清掉', () => {
    const out = extractYoyFigureSentences('頁 3 營收\n年減   12.5%。', null)
    expect(out).toEqual(['營收 年減 12.5%。'])
  })

  it('全形百分號也認', () => {
    expect(extractYoyFigureSentences('產品出口年增72.9％。', null)).toEqual(['產品出口年增72.9％。'])
    expect(extractYoyFigureSentences('出口年增 58.9%。', '出口年增58.9％')).toEqual([])
  })

  it('去重比數值，不比字串', () => {
    expect(extractYoyFigureSentences('出口年增 58.90%。', '出口年增58.9%')).toEqual([])
  })

  it('「年增」「年減」要接到百分比才算，今年增加、去年減少這類不算', () => {
    expect(extractYoyFigureSentences('前一年增加 3 家，市占 5.5%。', null)).toEqual([])
    expect(extractYoyFigureSentences('去年減少投資，毛利率 40%。', null)).toEqual([])
    expect(extractYoyFigureSentences('營收年增率為 12.3%。', null)).toEqual(['營收年增率為 12.3%。'])
  })

  it('正文是 null 或沒有符合的句子時回空陣列', () => {
    expect(extractYoyFigureSentences(null, 'x')).toEqual([])
    expect(extractYoyFigureSentences('今天天氣很好。', null)).toEqual([])
  })

  it('句數有上限，照正文順序取前面的', () => {
    const body = Array.from({ length: 9 }, (_, i) => `品項${i}年增 ${i + 1}.5%。`).join('')
    const out = extractYoyFigureSentences(body, null)
    expect(out).toHaveLength(5)
    expect(out[0]).toBe('品項0年增 1.5%。')
  })

  it('沒有句號切開的超長片段（PDF 表格）不列', () => {
    const table = `${'品項 年增 1.1% '.repeat(40)}。`
    expect(extractYoyFigureSentences(table, null)).toEqual([])
  })
})

describe('keyFiguresFor', () => {
  it('證交所公告才抽數字句', () => {
    expect(keyFiguresFor('twse-announcements', TWSE_EXPORT_BODY, TWSE_EXPORT_SUMMARY).length).toBeGreaterThan(0)
    expect(keyFiguresFor('some-news-feed', TWSE_EXPORT_BODY, TWSE_EXPORT_SUMMARY)).toEqual([])
  })
})
