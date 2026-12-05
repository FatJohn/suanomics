import { checkCompliance, TWSE_LISTED_INDUSTRIES } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { SYNTHESIZER_SYSTEM_PROMPT } from './synthesizer.prompt.js'

describe('synthesizer system prompt', () => {
  it('lists every TWSE listed industry as the only allowed affectedIndustries names', () => {
    expect(SYNTHESIZER_SYSTEM_PROMPT).toContain('affectedIndustries')
    for (const name of TWSE_LISTED_INDUSTRIES)
      expect(SYNTHESIZER_SYSTEM_PROMPT).toContain(name)
  })

  it('tells affectedIndustries reasoning to prefer the industry-level figure over the aggregate one', () => {
    const start = SYNTHESIZER_SYSTEM_PROMPT.indexOf('# affectedIndustries')
    const end = SYNTHESIZER_SYSTEM_PROMPT.indexOf('\n# ', start + 1)
    const section = SYNTHESIZER_SYSTEM_PROMPT.slice(start, end)
    expect(section).toContain('優先用素材裡最貼近該產業的數字（產品別出口、產業別營收）')
    expect(section).toContain('素材只有總體數字時寫明它是總體數字，不當成該產業需求的直接證據')
  })
  // #208：利率路徑段禁止把利差寫成市場預期，合規段的替換寫法不能反過來推薦它。
  describe('compliance replacement wording', () => {
    const start = SYNTHESIZER_SYSTEM_PROMPT.indexOf('# 合規鐵線（明文禁用詞')
    const end = SYNTHESIZER_SYSTEM_PROMPT.indexOf('\n# ', start + 1)
    const section = SYNTHESIZER_SYSTEM_PROMPT.slice(start, end === -1 ? undefined : end)
    const replacements = section
      .slice(section.indexOf('替換寫法：'))
      .split('\n')
      .filter(line => line.startsWith('- '))
      .flatMap(line => [...line.matchAll(/「([^」]+)」/g)].flatMap(m => (m[1] ?? '').split(' / ')))

    it('does not offer 市場預期 as a replacement', () => {
      expect(start).toBeGreaterThan(-1)
      expect(section).not.toContain('市場預期')
    })

    it('offers replacements that pass the shared compliance check', () => {
      expect(replacements.length).toBeGreaterThan(0)
      for (const phrase of replacements)
        expect(checkCompliance(phrase), phrase).toBeNull()
    })
  })

  it('requires a caveat when citing historical return samples', () => {
    const start = SYNTHESIZER_SYSTEM_PROMPT.indexOf('## Red Flags')
    const section = SYNTHESIZER_SYSTEM_PROMPT.slice(start, SYNTHESIZER_SYSTEM_PROMPT.indexOf('\n## ', start + 1))
    expect(section).toContain('引用歷史統計樣本（例如某指標急跌後的歷史報酬）時，標明歷史報酬不代表未來表現')
  })

  it('lists the neutral term replacements in 用詞與可讀性', () => {
    const start = SYNTHESIZER_SYSTEM_PROMPT.indexOf('## 用詞與可讀性')
    const section = SYNTHESIZER_SYSTEM_PROMPT.slice(start, SYNTHESIZER_SYSTEM_PROMPT.indexOf('\n## ', start + 1))
    const line = section.split('\n').find(l => l.includes('流動性收緊')) ?? ''
    for (const term of ['流動性收緊', '被動賣出', '追繳', '外資調節賣壓', '政策性承接', '錢荒', '流動性崩盤', '斷頭', '砍倉', '外資提款', '外資跑了', '國家隊護盤', '官方救市'])
      expect(line, term).toContain(`「${term}」`)
    expect(line).not.toContain('強制追繳')
    expect(checkCompliance(line)).toBeNull()
  })
})
