import { describe, expect, it } from 'vitest'
import { buildUpsertRows } from './news-rows.js'

const entry = (excerpt: string) => ({ externalId: 'a', title: 'Weekly Trade Focus: APEC', url: 'u', publishedAt: null, excerpt })

describe('buildUpsertRows 的 contentText', () => {
  // 抓正文失敗時這一列不會再被覆寫，contentText 就是後續 editor 與 narrative-writer 讀到的摘要。
  it('description 是 HTML 時存成純文字', () => {
    const [row] = buildUpsertRows([entry('<span id="pageTitle" class="field field--name-title">Weekly Trade Focus: APEC</span>\n<div><p>Every week, the USTR website will explore&nbsp;a new trade topic.</p></div>')], 1)
    expect(row?.contentText).toBe('Weekly Trade Focus: APEC\nEvery week, the USTR website will explore a new trade topic.')
  })

  it('剝完沒有內容時存 null', () => {
    const [row] = buildUpsertRows([entry('<p>&nbsp;</p>')], 1)
    expect(row?.contentText).toBeNull()
  })

  it('純文字 description 原樣存', () => {
    const plain = '中央社記者今天報導，\n台股收盤上漲 120 點。'
    const [row] = buildUpsertRows([entry(plain)], 1)
    expect(row?.contentText).toBe(plain)
  })
})
