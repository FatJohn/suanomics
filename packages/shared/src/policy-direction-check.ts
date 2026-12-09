// 從美債 2 年期殖利率與政策利率的差距推出政策方向的句子（#240）。#174 曾在 prompt 教模型寫
// 「與政策利率走高的預期方向一致」，12/7 影子報告照寫，被判為沒有來源的方向推論；prompt 撤掉後
// 模板句仍可能被寫出，所以讀者面再用程式刪句。方向來自期貨、FedWatch 或央行決議的句子不擋。

/** #174 教出來的模板句，不論前後文一律擋。 */
const TEMPLATE_PHRASE = /政策利率(?:走[高低]|上升|下降)的預期方向/

const TWO_YEAR_YIELD = /(?:2|兩)\s*年期|2Y/i
const POLICY_RATE = /聯邦資金利率|目標區間|政策利率/
// 只認明講的升降息或政策利率本身的走向，「殖利率走高」「目標區間維持」是描述水準，不算。
const POLICY_DIRECTION = /升息|降息|(?:政策利率|利率路徑|聯邦資金利率)[^，。；]{0,6}(?:走高|走低|上升|下降|上調|下調|調升|調降)/
const SOURCED_DIRECTION = /FedWatch|期貨|決議|聲明|宣布/i

/** 這一句是否從 2 年期殖利率與政策利率的差距推出政策方向。 */
export function isRateGapPolicyInference(sentence: string): boolean {
  if (TEMPLATE_PHRASE.test(sentence))
    return true
  return TWO_YEAR_YIELD.test(sentence)
    && POLICY_RATE.test(sentence)
    && POLICY_DIRECTION.test(sentence)
    && !SOURCED_DIRECTION.test(sentence)
}
