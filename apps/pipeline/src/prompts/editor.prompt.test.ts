import { FORBIDDEN_PHRASES } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { ITEM_CATEGORIES, ITEM_CATEGORY_LABEL } from '../db/news-categories.js'
import { MAX_TITLE_ONLY_NEWS } from '../orchestrator/title-only-quota.js'
import { DATA_DATE_SECTION } from './data-reading.js'
import { EDITOR_SYSTEM_PROMPT } from './editor.prompt.js'

describe('editor system prompt', () => {
  it('砍掉 macro-first bias 字眼', () => {
    expect(EDITOR_SYSTEM_PROMPT).not.toContain('優先於新鮮度')
    expect(EDITOR_SYSTEM_PROMPT).not.toContain('總經影響面）優先')
  })

  it('含平衡選題 + 當日重點指示', () => {
    expect(EDITOR_SYSTEM_PROMPT).toContain('平衡')
    expect(EDITOR_SYSTEM_PROMPT).toContain('當日真正重點')
  })

  it('保留只能選候選 id 的防呆紀律', () => {
    expect(EDITOR_SYSTEM_PROMPT).toContain('不可虛構')
  })
})

describe('editor system prompt 6-way balance', () => {
  it('lists all 6 item category labels', () => {
    for (const label of ITEM_CATEGORIES.map(c => ITEM_CATEGORY_LABEL[c]))
      expect(EDITOR_SYSTEM_PROMPT).toContain(`[${label}]`)
  })
  it('帶入 shared 的 compliance 禁用語清單', () => {
    for (const phrase of FORBIDDEN_PHRASES)
      expect(EDITOR_SYSTEM_PROMPT).toContain(phrase)
  })
})

describe('editor system prompt 降半導體 over-rotation', () => {
  it('拔掉半導體預設優先字眼', () => {
    expect(EDITOR_SYSTEM_PROMPT).not.toContain('半導體對台灣投資人影響最直接、優先')
  })

  it('加入抗 over-rotation 與廣度指引', () => {
    expect(EDITOR_SYSTEM_PROMPT).toContain('勿因排序靠前就過度選半導體')
    expect(EDITOR_SYSTEM_PROMPT).toContain('不獨佔多數')
  })
})

describe('editor system prompt 職責3 valence + delta + resolve', () => {
  it('instructs valence discrimination, delta notes, and rare resolve', () => {
    expect(EDITOR_SYSTEM_PROMPT).toContain('support')
    expect(EDITOR_SYSTEM_PROMPT).toContain('challenge')
    expect(EDITOR_SYSTEM_PROMPT).toContain('extend')
    expect(EDITOR_SYSTEM_PROMPT).toContain('resolveStorylines')
    expect(EDITOR_SYSTEM_PROMPT).toMatch(/相對|新增|改變/) // delta 指令
  })
})

describe('editor system prompt dailyThesis', () => {
  it('指示產出可辯論的單句本日論點 thesis', () => {
    expect(EDITOR_SYSTEM_PROMPT).toContain('dailyThesis')
    expect(EDITOR_SYSTEM_PROMPT).toContain('可辯論')
  })
  it('保留 mainThemes 作為服務 thesis 的子角度', () => {
    expect(EDITOR_SYSTEM_PROMPT).toContain('mainThemes')
    expect(EDITOR_SYSTEM_PROMPT).toContain('當日真正重點')
    expect(EDITOR_SYSTEM_PROMPT).toContain('服務')
    expect(EDITOR_SYSTEM_PROMPT).toContain('子角度')
  })
})

describe('editor system prompt 只有標題新聞的名額', () => {
  it('寫明只有標題的候選最多選幾則，與程式上限同一個數字', () => {
    expect(EDITOR_SYSTEM_PROMPT).toContain(`標「只有標題、沒有內文」的候選最多選 ${MAX_TITLE_ONLY_NEWS} 則`)
  })
})

// #175：editor 定當日論點，論點引用快照數字時要守同一份資料日規則。
describe('editor system prompt 資料日規則', () => {
  it('含共用的資料日規則段落全文', () => {
    expect(EDITOR_SYSTEM_PROMPT).toContain(DATA_DATE_SECTION)
  })
})
