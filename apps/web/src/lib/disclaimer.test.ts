import { describe, expect, it } from 'vitest'
import { SITE_DISCLAIMER } from './disclaimer'

// 頁尾是全站唯一一段免責聲明（PRODUCT.md〈合規〉），改文案時三件事都不能少。
describe('頁尾免責聲明', () => {
  it('涵蓋僅供參考、非投資建議、諮詢專業人士', () => {
    expect(SITE_DISCLAIMER).toContain('僅供參考')
    expect(SITE_DISCLAIMER).toContain('非投資建議')
    expect(SITE_DISCLAIMER).toContain('實際投資請諮詢專業人士')
  })
})
