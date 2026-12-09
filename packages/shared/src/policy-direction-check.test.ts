import { describe, expect, it } from 'vitest'
import { isRateGapPolicyInference } from './policy-direction-check.js'

describe('isRateGapPolicyInference（#240）', () => {
  // 12/7 影子報告連動鏈的寫法（issue #240 情境二；影子原檔已不在，依 issue 描述重建）。
  it.each([
    '美國聯邦資金利率目標區間與美債 2 年期殖利率期限與資料日不同，兩者相減差距 0.86 個百分點，與政策利率走高的預期方向一致。',
    '與政策利率走高的預期方向一致。',
    '與政策利率走低的預期方向一致。',
    '美債 2 年期殖利率高於聯邦資金利率目標區間上限，暗示升息機率仍在。',
    '2 年期殖利率低於目標區間下限，指向政策利率可能下調。',
  ])('擋下從殖利率與政策利率差距推出的方向：%s', (sentence) => {
    expect(isRateGapPolicyInference(sentence)).toBe(true)
  })

  it.each([
    // 只描述水準
    '美債 2 年期殖利率 4.12%（12/4），聯邦資金利率目標區間 3.50%–3.75%（10/30）。',
    '2 年期殖利率走高至 4.2%，目標區間維持 3.50%–3.75%。',
    // 方向來自期貨、FedWatch 或央行決議
    'FedWatch 顯示 12 月降息機率升至 70%。',
    '美債 2 年期殖利率回落，利率期貨顯示 12 月降息機率升至 70%，聯邦資金利率目標區間仍為 3.50%–3.75%。',
    'Fed 決議降息一碼，聯邦資金利率目標區間降至 3.50%–3.75%，2 年期殖利率隨之回落。',
    // 沒有 2 年期殖利率的政策利率句
    'Fed 維持政策利率不變，市場關注下次會議。',
    // 曲線利差不是政策方向
    '10Y-2Y 利差擴大至 0.6 個百分點，殖利率曲線趨陡。',
  ])('不誤擋：%s', (sentence) => {
    expect(isRateGapPolicyInference(sentence)).toBe(false)
  })
})
