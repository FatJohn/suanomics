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

// 2026-12-05 從財經直播 10 集蒸餾的框架與中性用詞。
describe('yt-finance-live 2026-12-05 frames and neutral terms', () => {
  const frameBlock = (name: string): string => {
    const start = ANALYST_TIER1_SYSTEM_PROMPT.indexOf(`### [from: yt-finance-live] ${name}`)
    if (start === -1)
      return ''
    const next = ANALYST_TIER1_SYSTEM_PROMPT.slice(start + 1).search(/\n(?:### |輸出 JSON)/)
    return ANALYST_TIER1_SYSTEM_PROMPT.slice(start, start + 1 + next)
  }
  const names = [
    '恐慌指數急跌後的「歷史報酬樣本可比性」檢查',
    '估值指標的「分子分母口徑」核對',
    '避險基金的「淨槓桿與總槓桿去化」判讀',
    'AI 資料中心的「建置與電力供給落差」框架',
    '供應鏈訂單的「長鞭效應」逐層比對',
    '外資買賣超的「20 日累計與日均」拆解',
  ]

  it.each(names)('includes frame %s with questions, passing the compliance check', (name) => {
    const block = frameBlock(name)
    expect(block).toContain('description: ')
    expect(block).toContain('questions:')
    expect(checkCompliance(block)).toBeNull()
  })

  it('keeps the 長鞭效應 frame free of figures, whose source is unknown', () => {
    const block = frameBlock('供應鏈訂單的「長鞭效應」逐層比對')
    expect(block).not.toBe('')
    expect(block).not.toMatch(/\d/)
  })

  it('tells the 歷史報酬 frame not to treat the sample as a basis for later moves', () => {
    const block = frameBlock('恐慌指數急跌後的「歷史報酬樣本可比性」檢查')
    expect(block).toContain('不當成後續走勢的依據')
    expect(block).toContain('同一句寫明歷史報酬不代表未來表現')
  })

  it('does not describe foreign selling as 提款', () => {
    const block = frameBlock('外資買賣超的「20 日累計與日均」拆解')
    expect(block).not.toBe('')
    expect(block).not.toContain('提款')
  })

  it('does not presume 投信 and 自營商 are net buyers', () => {
    const block = frameBlock('外資買賣超的「20 日累計與日均」拆解')
    expect(block).toContain('各自的買賣超方向與金額')
    expect(block).not.toContain('同期的買超金額')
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
