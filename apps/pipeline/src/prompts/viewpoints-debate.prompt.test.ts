import type { EvidenceClaim } from '@suanomics/shared'
import { containsForbiddenPhrase, FORBIDDEN_PHRASES } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { FORBIDDEN_PHRASES_LINE } from './source-authority.js'
import { buildDebateMaterial, NET_READ_PROMPT, RISK_PROMPT, SUPPORT_PROMPT } from './viewpoints-debate.prompt.js'

describe('辯論 system prompt', () => {
  it.each([['support', SUPPORT_PROMPT], ['risk', RISK_PROMPT], ['net-read', NET_READ_PROMPT]])('%s 帶入 shared 的 compliance 禁用語清單', (_, prompt) => {
    for (const phrase of FORBIDDEN_PHRASES)
      expect(prompt).toContain(phrase)
  })

  // prompt 不另抄一份清單，也不拿禁用語當範例或反例：shared 清單更新時抄本不會跟著變，模型也會照範例寫。
  it.each([['support', SUPPORT_PROMPT], ['risk', RISK_PROMPT], ['net-read', NET_READ_PROMPT]])('%s 只在 shared 清單那一行出現禁用語', (_, prompt) => {
    const outsideList = prompt.replaceAll(FORBIDDEN_PHRASES_LINE, '')
    expect(prompt).toContain(FORBIDDEN_PHRASES_LINE)
    expect(containsForbiddenPhrase(outsideList)).toEqual({ hit: false })
    expect(outsideList).not.toContain('布局')
  })

  // 讀者要看得出每個論點在講哪一段
  it.each([['support', SUPPORT_PROMPT], ['risk', RISK_PROMPT]])('%s 要求每點標出依據的詳解段落或整體性', (_, prompt) => {
    expect(prompt).toContain('section')
    expect(prompt).toContain('詳解')
    expect(prompt).toContain('null')
  })
})

describe('net read prompt', () => {
  // 上限要低於 schema 的 360：模型對中文字數估得偏少，目標貼著上限就會超標。
  // 超長時從尾端截斷，結論放最後會先被切掉。
  it('要求結論放在最前面', () => {
    expect(NET_READ_PROMPT.indexOf('綜合後的淨讀')).toBeLessThan(NET_READ_PROMPT.indexOf('核心論點在什麼條件下成立'))
  })

  it('字數目標明確低於 schema 上限', () => {
    expect(NET_READ_PROMPT).toContain('目標 180-260 字')
    expect(NET_READ_PROMPT).toContain('絕對不可超過 300 字')
    expect(NET_READ_PROMPT).toContain('以完整句收尾')
  })
})

describe('buildDebateMaterial', () => {
  const base = {
    thesis: '今日主線由 AI 算力與利率拉鋸主導',
    headline: '台股權值續強',
    summary: '外資回補、半導體領漲',
    marketSnapshot: '加權指數 23000（+1.2%）',
    cascadeChains: [
      { industry: '半導體', mechanism: 'CoWoS 滿載', affectedTickers: ['2330'], direction: 'positive' as const, citations: [] },
    ],
  }
  it('收盤時間框架放在市場數據之前，沒給就不出現', () => {
    const out = buildDebateMaterial({ ...base, marketCloseFraming: '# 市場收盤時間框架\n- 缺資料提示' })
    expect(out).toContain('缺資料提示')
    expect(out.indexOf('# 市場收盤時間框架')).toBeLessThan(out.indexOf('# 市場數據'))
    expect(buildDebateMaterial(base)).not.toContain('# 市場收盤時間框架')
  })

  it('includes thesis, headline, summary', () => {
    const out = buildDebateMaterial(base)
    expect(out).toContain('今日主線由 AI 算力與利率拉鋸主導')
    expect(out).toContain('台股權值續強')
    expect(out).toContain('外資回補、半導體領漲')
  })
  it('includes market snapshot when present', () => {
    expect(buildDebateMaterial(base)).toContain('加權指數 23000')
  })
  it('omits market data block when snapshot null', () => {
    expect(buildDebateMaterial({ ...base, marketSnapshot: null })).not.toContain('# 市場數據')
  })
  it('renders cascade chain lines', () => {
    expect(buildDebateMaterial(base)).toContain('半導體｜CoWoS 滿載｜positive')
  })
  it('列出詳解段落的編號、小標、結論與內文', () => {
    const out = buildDebateMaterial({ ...base, sections: [{ heading: '小標甲', takeaway: '結論甲', body: '內文甲' }, { heading: '小標乙', takeaway: null, body: '內文乙' }] })
    expect(out).toContain('# 詳解段落')
    expect(out).toContain('[詳解 1] 小標甲')
    expect(out).toContain('結論甲')
    expect(out).toContain('內文甲')
    expect(out).toContain('[詳解 2] 小標乙')
  })
  it('沒有詳解段落時不出現該區塊', () => {
    expect(buildDebateMaterial(base)).not.toContain('# 詳解段落')
  })
  it('caps cascade chains at 20', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ industry: `ind${i}`, mechanism: 'm', affectedTickers: [], direction: 'neutral' as const, citations: [] }))
    const out = buildDebateMaterial({ ...base, cascadeChains: many })
    expect(out).toContain('ind0｜')
    expect(out).toContain('ind19｜')
    expect(out).not.toContain('ind20｜')
  })

  // 辯論 agent 原本看不到 claimLedger，於是反向數字（08-12 的費半 12,098、
  // 三大法人買超 280 億）躺在 ledger 裡沒進 riskPoints。
  describe('claim ledger', () => {
    const sox: EvidenceClaim = {
      id: 'c18',
      kind: 'fact',
      claimType: 'named-number',
      claim: '2026年8月11日費城半導體指數收於12,098點。',
      evidenceRefs: [{ kind: 'series', seriesId: 'us-sox', asOf: '2026-08-11' }],
      asOf: '2026-08-11',
      checks: ['D1'],
    }
    const netBuy: EvidenceClaim = {
      id: 'c12',
      kind: 'fact',
      claimType: 'named-number',
      claim: '昨日台股三大法人買超金額為280億元。',
      evidenceRefs: [{ kind: 'citation', url: 'https://example.com/a' }],
      asOf: '2026-08-11',
      checks: [],
    }
    const claims: EvidenceClaim[] = [sox, netBuy]

    it('renders ledger claims with id and text', () => {
      const out = buildDebateMaterial({ ...base, claimLedger: claims })
      expect(out).toContain('[c18]')
      expect(out).toContain('費城半導體指數收於12,098點')
      expect(out).toContain('[c12]')
      expect(out).toContain('買超金額為280億元')
    })

    it('renders every claim, uncapped — 反向事實可能落在任何一條，截斷會把它丟掉', () => {
      const many: EvidenceClaim[] = Array.from({ length: 45 }, (_, i) => ({
        ...sox,
        id: `c${i}`,
        claim: `第${i}條。`,
      }))
      const out = buildDebateMaterial({ ...base, claimLedger: many })
      expect(out).toContain('[c0]')
      expect(out).toContain('[c44]')
    })

    it('omits the ledger section entirely when no claims', () => {
      expect(buildDebateMaterial({ ...base, claimLedger: [] })).not.toContain('# 本日已核對的證據')
      expect(buildDebateMaterial(base)).not.toContain('# 本日已核對的證據')
    })
  })
})
