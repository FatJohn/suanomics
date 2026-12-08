import { checkCompliance } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { ANALYST_TIER1_SYSTEM_PROMPT } from './analyst-tier1.prompt.js'

describe('時間框架節', () => {
  it('含時間框架 + 禁止照抄 + 昨日', () => {
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('時間框架')
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('禁止照抄')
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('昨日')
  })

  it('含台股對照表規則 + 其他市場用發布時間', () => {
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('對照表')
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('台股')
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('發布時間')
  })
})

describe('analyst tier1 system prompt macro frames wiring', () => {
  it('includes the macro interpretation section header', () => {
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('## 總經數據解讀框架')
  })

  it('allows citing the primary news url, not only retrieve results', () => {
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('主新聞或上游 retrieve')
  })

  it('includes the core 3 macro frame names', () => {
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('通膨統計分類拆解')
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('油價供需結構')
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('央行房市口風與政策利率傳導')
  })

  it('still includes the distilled prompt content head and tail (not clobbered)', () => {
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain('Cascade（連動）') // head
    // tail：distilled body 最後一段 section heading；確保整段 body 沒被截斷
    expect(ANALYST_TIER1_SYSTEM_PROMPT).toContain(
      '# 合規鐵線（明文禁用詞、絕對不可出現在 mechanism / industry 任何欄位）',
    )
  })

  it('appends the macro section after the distilled body', () => {
    const distilledIdx = ANALYST_TIER1_SYSTEM_PROMPT.indexOf('Cascade（連動）')
    const macroIdx = ANALYST_TIER1_SYSTEM_PROMPT.indexOf('## 總經數據解讀框架')
    expect(distilledIdx).toBeGreaterThanOrEqual(0)
    expect(macroIdx).toBeGreaterThan(distilledIdx)
  })
})

// 這六條是「遇到某題目看哪些數字」的清單、不是思考脈絡，思考方法由 #234 另外帶入；防止被重新併回。
describe('yt-finance-live 2026-12-05 frames withdrawn, neutral terms kept', () => {
  it.each([
    '恐慌指數急跌後的「歷史報酬樣本可比性」檢查',
    '估值指標的「分子分母口徑」核對',
    '避險基金的「淨槓桿與總槓桿去化」判讀',
    'AI 資料中心的「建置與電力供給落差」框架',
    '供應鏈訂單的「長鞭效應」逐層比對',
    '外資買賣超的「20 日累計與日均」拆解',
  ])('no longer includes frame %s', (name) => {
    expect(ANALYST_TIER1_SYSTEM_PROMPT).not.toContain(name)
  })

  it('keeps the 16 distilled frames from before PR #230', () => {
    expect(ANALYST_TIER1_SYSTEM_PROMPT.match(/^### \[from: /gm)?.length).toBe(16)
  })

  it('lists the neutral term replacements in 用詞與可讀性', () => {
    const start = ANALYST_TIER1_SYSTEM_PROMPT.indexOf('## 用詞與可讀性')
    const section = ANALYST_TIER1_SYSTEM_PROMPT.slice(start, ANALYST_TIER1_SYSTEM_PROMPT.indexOf('\n## ', start + 1))
    const line = section.split('\n').find(l => l.includes('流動性收緊')) ?? ''
    for (const term of ['流動性收緊', '被動賣出', '追繳', '外資調節賣壓', '政策性承接', '錢荒', '流動性崩盤', '斷頭', '砍倉', '外資提款', '外資跑了', '國家隊護盤', '官方救市'])
      expect(line, term).toContain(`「${term}」`)
    expect(line).not.toContain('強制追繳')
    expect(checkCompliance(line)).toBeNull()
  })
})
