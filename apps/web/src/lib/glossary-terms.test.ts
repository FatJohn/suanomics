import { checkCompliance, TW_STOCK_NAMES } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { redactBlockedSentences } from './compliance'
import { findTerms } from './glossary'
import { GLOSSARY } from './glossary-terms'

// 解釋是一小段插在句子裡的 popover，太長在手機上要捲動才讀得完。
const MAX_DEFINITION_CHARS = 90

describe('glossary 詞庫', () => {
  it('每條解釋都通過 compliance：pipeline 的判定與網站的刪句都不動它', () => {
    for (const { term, definition } of GLOSSARY) {
      expect(checkCompliance(definition), term).toBeNull()
      expect(redactBlockedSentences(definition), term).toBe(definition)
    }
  })

  it('術語名稱與解釋接在一起讀也通過 compliance', () => {
    for (const { term, definition } of GLOSSARY)
      expect(checkCompliance(`${term}${definition}`), term).toBeNull()
  })

  // 解釋在 HTML 裡緊接著 brief 原文：解釋裡的股名會和原文後面的方向詞湊成 ticker-direction。
  it('解釋不含個股名稱或股號', () => {
    for (const { term, definition } of GLOSSARY) {
      expect(TW_STOCK_NAMES.filter(name => definition.includes(name)), term).toEqual([])
      expect(definition, term).not.toMatch(/(?<!\d)\d{4,6}(?!\d)/)
    }
  })

  it('每個排除寫法都含有該術語的某個寫法，否則不會生效', () => {
    for (const { term, aliases, excludes = [] } of GLOSSARY) {
      for (const ex of excludes)
        expect([term, ...aliases].some(form => ex.includes(form)), `${term}：${ex}`).toBe(true)
    }
  })

  it('id 不重複，且只用小寫英數與連字號（會放進 HTML id）', () => {
    const ids = GLOSSARY.map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids)
      expect(id).toMatch(/^[a-z0-9-]+$/)
  })

  it('同一個寫法不會同時屬於兩個術語', () => {
    const forms = GLOSSARY.flatMap(e => [e.term, ...e.aliases])
    expect(new Set(forms).size).toBe(forms.length)
  })

  it('每條解釋非空、以句號結尾、不超過長度上限', () => {
    for (const { term, definition } of GLOSSARY) {
      expect(definition.length, term).toBeGreaterThan(0)
      expect(definition.length, term).toBeLessThanOrEqual(MAX_DEFINITION_CHARS)
      expect(definition.endsWith('。'), term).toBe(true)
    }
  })

  // #174：FEDFUNDS 是有效利率月平均，Fed 設定的是目標區間；詞條不能把兩者混為一談。
  it('有效聯邦資金利率詞條不把有效利率說成 Fed 設定的目標，並交代目標區間', () => {
    const entry = GLOSSARY.find(e => e.id === 'fed-funds')
    expect(entry?.term).toBe('有效聯邦資金利率')
    expect(entry?.definition).not.toContain('設定的政策利率目標')
    expect(entry?.definition).toContain('目標區間')
  })

  // 舊報告寫「Fed funds 利率」「聯邦基金利率」，別名拿掉的話這些報告的詞條連結會斷。
  it.each(['Fed funds 利率3.88%', 'Fed funds 維持不變', '聯邦基金利率走高', '有效聯邦資金利率（月平均）'])('「%s」仍連到同一個詞條', (text) => {
    expect(findTerms(text, GLOSSARY, new Set()).find(s => s.entry)?.entry?.id).toBe('fed-funds')
  })

  // #210：快照的目標區間上下限兩行（#174）與新聞常見的「聯邦基金利率目標區間」都要連到目標區間詞條，
  // 後者不能被拆成「聯邦基金利率」（有效利率）加另一個詞條。
  it.each(['聯邦資金利率目標區間上限：4%', '聯邦資金利率目標區間下限：3.75%', '聯邦基金利率目標區間維持在3.75%至4%', '聯邦基金利率區間不變'])('「%s」整段連到目標區間詞條', (text) => {
    const linked = findTerms(text, GLOSSARY, new Set()).filter(s => s.entry)
    expect(linked.map(s => s.entry?.id)).toEqual(['fed-target-range'])
  })

  it('目標區間詞條寫明是 Fed 設定的上下限，並和有效利率分開', () => {
    const definition = GLOSSARY.find(e => e.id === 'fed-target-range')?.definition ?? ''
    expect(definition).toContain('Fed')
    expect(definition).toContain('上限')
    expect(definition).toContain('下限')
    expect(definition).toContain('有效聯邦資金利率')
  })

  // 中文沒有詞邊界：單寫的「目標區間」也出現在通膨、匯率、殖利率曲線、公司財測，連過去會把它說成 Fed 的政策利率區間；
  // 同頁每個詞條只標第一次，誤標還會讓後面真正的 Fed 目標區間沒有連結。
  it.each(['央行的通膨目標區間', '日銀殖利率曲線目標區間', '新台幣匯率目標區間', '毛利率目標區間', '物價目標區間', 'Fed 維持目標區間不變'])('「%s」不連到目標區間詞條', (text) => {
    expect(findTerms(text, GLOSSARY, new Set()).some(s => s.entry?.id === 'fed-target-range')).toBe(false)
  })
})
