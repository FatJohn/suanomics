import type { Narrative } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { stripGapSentences, stripNarrativeGapSentences } from './narrative-gap-sentences.js'

// 2026-12-01 影子報告詳解第 2、3 段實際出現的句子（#190 背景）。
const SHADOW_GAP_SENTENCES = [
  '兩則都只有標題，關稅細節與生效時點素材都沒有涵蓋。',
  '法案內容與時程同樣未揭露。',
  '至於對供應鏈的影響，資料未涵蓋。',
]

describe('stripGapSentences', () => {
  it.each(SHADOW_GAP_SENTENCES)('刪掉交代素材缺口的句子：%s', (gap) => {
    const text = `美國宣布對中國半導體設備加徵關稅。${gap}台積電美國廠的設備採購可能因此改道。`
    const { text: out, removed } = stripGapSentences(text)
    expect(removed).toEqual([gap])
    expect(out).toBe('美國宣布對中國半導體設備加徵關稅。台積電美國廠的設備採購可能因此改道。')
  })

  it.each([
    '只有標題的報導指出，日圓走貶。',
    '目前僅見標題，尚待確認。',
    '報導並未提及出口金額。',
    '內文沒有交代生效日期。',
    '原文未說明細節。',
  ])('其他同類句型也擋：%s', (gap) => {
    expect(stripGapSentences(gap).removed).toEqual([gap])
  })

  it.each([
    '聯準會維持利率不變，市場預期年底前降息一碼。',
    '標題寫著「出口管制升級」，但影響集中在人形機器人供應鏈。',
    '公司未公布第四季財測，法說會訂在下週。',
    '根據路透報導，美國商務部將擴大實體清單。',
    '台股加權指數收在 23,000 點，外資賣超 120 億元。',
  ])('正常句子不擋：%s', (ok) => {
    expect(stripGapSentences(ok)).toEqual({ text: ok, removed: [] })
  })

  it('句尾收尾符號跟著被刪的句子走，不留在下一句開頭', () => {
    const { text, removed } = stripGapSentences('甲。「素材未涵蓋。」乙。')
    expect(removed).toEqual(['「素材未涵蓋。」'])
    expect(text).toBe('甲。乙。')
  })

  it('沒有句末標點的最後一句也會檢查', () => {
    expect(stripGapSentences('甲。資料未涵蓋').text).toBe('甲。')
  })
})

const URL_A = 'https://example.com/a'
const BASE: Narrative = {
  intro: `今日主軸是關稅。${'甲'.repeat(150)}。只有標題，細節素材沒有涵蓋。`,
  sections: [
    {
      heading: '關稅',
      takeaway: '資料未涵蓋生效時點。',
      body: `${'乙'.repeat(300)}。法案內容與時程同樣未揭露。${'丙'.repeat(20)}。`,
      relatedNewsIds: ['n1'],
      claimIds: ['c1'],
      citationUrls: [URL_A],
    },
  ],
  outro: `${'丁'.repeat(150)}。`,
}

describe('stripNarrativeGapSentences', () => {
  it('掃 intro、body、takeaway、outro，回報刪掉幾句', () => {
    const { narrative, removed } = stripNarrativeGapSentences(BASE)
    expect(removed).toEqual(['只有標題，細節素材沒有涵蓋。', '資料未涵蓋生效時點。', '法案內容與時程同樣未揭露。'])
    expect(narrative.intro).toBe(`今日主軸是關稅。${'甲'.repeat(150)}。`)
    expect(narrative.sections[0]?.body).toBe(`${'乙'.repeat(300)}。${'丙'.repeat(20)}。`)
    expect(narrative.outro).toBe(BASE.outro)
  })

  it('takeaway 整句是缺口句時改成 null（schema 允許 null，版面承受得了）', () => {
    expect(stripNarrativeGapSentences(BASE).narrative.sections[0]?.takeaway).toBeNull()
  })

  it('刪句不動 section 的 citationUrls、claimIds、relatedNewsIds 與 heading', () => {
    const s = stripNarrativeGapSentences(BASE).narrative.sections[0]
    expect(s?.citationUrls).toEqual([URL_A])
    expect(s?.claimIds).toEqual(['c1'])
    expect(s?.relatedNewsIds).toEqual(['n1'])
    expect(s?.heading).toBe('關稅')
  })
})
