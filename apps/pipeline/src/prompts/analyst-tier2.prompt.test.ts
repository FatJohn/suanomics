import { checkCompliance } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { ANALYST_TIER2_SYSTEM_PROMPT } from './analyst-tier2.prompt.js'

describe('aNALYST_TIER2_SYSTEM_PROMPT', () => {
  it('exports a non-trivial prompt string', () => {
    expect(typeof ANALYST_TIER2_SYSTEM_PROMPT).toBe('string')
    expect(ANALYST_TIER2_SYSTEM_PROMPT.length).toBeGreaterThan(200)
  })
  it('explicitly forbids nextTierEntities output', () => {
    expect(ANALYST_TIER2_SYSTEM_PROMPT).toContain('nextTierEntities')
    expect(ANALYST_TIER2_SYSTEM_PROMPT).toMatch(/不要|禁/)
  })
  it('requires mechanism to reference tier 1', () => {
    expect(ANALYST_TIER2_SYSTEM_PROMPT).toMatch(/tier 1|reference|引用/)
  })
  // #228：RATE_PATH_SECTION 禁止把利差寫成市場預期，合規段的替換寫法不能反過來推薦「預期」。
  describe('compliance replacement wording', () => {
    const start = ANALYST_TIER2_SYSTEM_PROMPT.indexOf('# 合規鐵線（明文禁用詞')
    const end = ANALYST_TIER2_SYSTEM_PROMPT.indexOf('\n# ', start + 1)
    const section = ANALYST_TIER2_SYSTEM_PROMPT.slice(start, end === -1 ? undefined : end)
    const replacements = section
      .slice(section.indexOf('替換寫法：'))
      .split('\n')
      .filter(line => line.startsWith('- '))
      .flatMap(line => [...line.matchAll(/「([^」]+)」/g)].flatMap(m => (m[1] ?? '').split(' / ')))

    it('does not offer 預期 as a replacement', () => {
      expect(start).toBeGreaterThan(-1)
      expect(replacements.length).toBeGreaterThan(0)
      for (const phrase of replacements)
        expect(phrase).not.toContain('預期')
    })

    it('offers replacements that pass the shared compliance check', () => {
      expect(replacements.length).toBeGreaterThan(0)
      for (const phrase of replacements)
        expect(checkCompliance(phrase), phrase).toBeNull()
    })
  })
})
