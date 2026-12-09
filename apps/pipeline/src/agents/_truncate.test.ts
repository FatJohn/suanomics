import { describe, expect, it } from 'vitest'
import { clampString, truncateAtSentence, truncateString, truncateSummary } from './_truncate.js'

describe('clampString', () => {
  it('returns input unchanged when within max', () => {
    expect(clampString('abc', 10)).toBe('abc')
    expect(clampString('abc', 3)).toBe('abc')
  })
  it('truncates and adds ellipsis when over max', () => {
    expect(clampString('abcdef', 4)).toBe('abc…')
  })
  it('handles empty string', () => {
    expect(clampString('', 5)).toBe('')
  })
})

describe('truncateString', () => {
  it('returns string unchanged when under or equal to max', () => {
    expect(truncateString('hello', 10)).toBe('hello')
    expect(truncateString('1234567890', 10)).toBe('1234567890')
  })

  it('truncates to max-1 chars + ellipsis when over max', () => {
    const out = truncateString('123456', 5)
    expect(typeof out).toBe('string')
    expect((out as string).length).toBe(5)
    expect(out).toBe('1234…')
  })

  it('passes through non-string input unchanged', () => {
    expect(truncateString(42, 10)).toBe(42)
    expect(truncateString(null, 10)).toBe(null)
    expect(truncateString({ a: 1 }, 10)).toEqual({ a: 1 })
  })
})

describe('truncateAtSentence', () => {
  it('returns string unchanged when within max', () => {
    expect(truncateAtSentence('短句。', 10)).toBe('短句。')
    expect(truncateAtSentence('1234567890', 10)).toBe('1234567890')
  })

  it('truncates to last 。 within max, no ellipsis', () => {
    const out = truncateAtSentence('第一句。第二句很長很長很長', 8) as string
    expect(out).toBe('第一句。')
    expect(out).not.toContain('…')
  })

  it('truncates at ！ and ？ too', () => {
    expect(truncateAtSentence('問了嗎？接著還有很多字要被切掉', 6)).toBe('問了嗎？')
    expect(truncateAtSentence('很好！後面一長串字要被切掉啦', 4)).toBe('很好！')
  })

  it('includes trailing closing bracket after sentence ender', () => {
    const out = truncateAtSentence('他說「買進。」然後又講了一大串多餘的話', 7) as string
    expect(out).toBe('他說「買進。」')
  })

  it('keeps sentence ender exactly at max boundary', () => {
    expect(truncateAtSentence('一二三。尾', 4)).toBe('一二三。')
  })

  it('falls back to hard cut (no ellipsis) when no sentence boundary', () => {
    const out = truncateAtSentence('一二三四五六七八九十', 5) as string
    expect(out).toBe('一二三四五')
    expect(out).not.toContain('…')
  })

  it('falls back to hard cut when boundary earlier than minLen', () => {
    // 。在 index1（cut=2）但 minLen=5 → fallback slice(0,6)
    expect(truncateAtSentence('好。一二三四五六七八', 6, 5)).toBe('好。一二三四')
  })

  it('passes through non-string input unchanged', () => {
    expect(truncateAtSentence(42, 10)).toBe(42)
    expect(truncateAtSentence(null, 10)).toBe(null)
    expect(truncateAtSentence({ a: 1 }, 10)).toEqual({ a: 1 })
  })

  it('handles empty string', () => {
    expect(truncateAtSentence('', 5)).toBe('')
  })

  it('real overlong prose truncates to a complete sentence without 「…」', () => {
    const body = '第一段論述。'.repeat(120) // 720 字、每 6 字一句
    const out = truncateAtSentence(body, 600, 250) as string
    expect(out.length).toBeLessThanOrEqual(600)
    expect(out.length).toBeGreaterThanOrEqual(250)
    expect(out.endsWith('。')).toBe(true)
    expect(out).not.toContain('…')
  })
})

describe('truncateSummary', () => {
  const body = `${'甲'.repeat(80)}。`

  it('returns a summary within max unchanged, even if it ends on a lead-in', () => {
    const s = `${body}政策面有三則消息。`
    expect(truncateSummary(s, 100)).toBe(s)
  })

  it('drops a trailing 「有 N 則…」 lead-in left by truncation', () => {
    const s = `${body}政策面有三則消息。一是${'乙'.repeat(30)}。`
    expect(truncateSummary(s, 100)).toBe(body)
  })

  it('drops a trailing 「如下／以下」 lead-in left by truncation', () => {
    const s = `${body}重點整理如下。${'乙'.repeat(30)}。`
    expect(truncateSummary(s, 100)).toBe(body)
  })

  it('drops consecutive trailing lead-ins', () => {
    const s = `${body}以下分述。政策面有兩項變化。${'乙'.repeat(30)}。`
    expect(truncateSummary(s, 100)).toBe(body)
  })

  it('keeps a trailing sentence that only mentions a count with content', () => {
    const tail = '美國公布的三項數據都高於市場預期。'
    const s = `${body}${tail}${'乙'.repeat(30)}。`
    expect(truncateSummary(s, 100)).toBe(`${body}${tail}`)
  })

  it('keeps a trailing sentence where 以下 means below', () => {
    const tail = '台股跌幅收斂到1%以下。'
    const s = `${body}${tail}${'乙'.repeat(30)}。`
    expect(truncateSummary(s, 100)).toBe(`${body}${tail}`)
  })

  it.each([
    '外資賣超，有三大權值股重挫。',
    '美國有兩項數據超出預期。',
    '共有五個產業上漲。',
    '目前仍有兩項疑慮未解。',
    '外資連續賣超已有五個交易日。',
    '美國有十個州放假。',
    '通膨降至2%以下為聯準會所樂見。',
    '失業率維持在4%以下兩個月。',
    '指數守在兩萬點以下幾乎不可能。',
    '受惠標的以下三檔ETF：0050、0056、00878。',
  ])('keeps a content sentence that only looks like a lead-in: %s', (tail) => {
    const s = `${body}${tail}${'乙'.repeat(30)}。`
    expect(truncateSummary(s, body.length + tail.length + 10)).toBe(`${body}${tail}`)
  })

  it.each(['政策面有 3 則消息。', '政策面有３則消息。', '今天有三大重點。'])('drops lead-in variant: %s', (tail) => {
    const s = `${body}${tail}${'乙'.repeat(30)}。`
    expect(truncateSummary(s, 100)).toBe(body)
  })

  it('treats a closing quote after a sentence ender as part of the previous sentence', () => {
    const head = `${'甲'.repeat(70)}他說「降息。」`
    const s = `${head}政策面有三則消息。${'乙'.repeat(30)}。`
    expect(truncateSummary(s, 100)).toBe(head)
  })

  it('drops a lead-in that ends with a closing quote', () => {
    const s = `${body}「政策面有三則消息。」${'乙'.repeat(30)}。`
    expect(truncateSummary(s, 100)).toBe(body)
  })

  it('keeps the lead-in when it is the only sentence left', () => {
    const s = `政策面有三則消息。${'乙'.repeat(120)}。`
    expect(truncateSummary(s, 100)).toBe('政策面有三則消息。')
  })
})
