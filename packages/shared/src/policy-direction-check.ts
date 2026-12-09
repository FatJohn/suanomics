// 從美債 2 年期殖利率與政策利率的差距推出政策方向的句子（#240）。#174 曾在 prompt 教模型寫
// 「與政策利率走高的預期方向一致」，12/7 影子報告照寫，被判為沒有來源的方向推論；prompt 撤掉後
// 模板句仍可能被寫出，所以讀者面再用程式刪句。只並列水準、講 Fed 已做的動作或官員談話、方向來自利率期貨或 FedWatch 的句子不擋。

/** #174 教出來的模板句，不論前後文一律擋。 */
const TEMPLATE_PHRASE = /政策利率(?:走[高低]|上升|下降)的預期方向/

// 左右邊界排除「12 年期」「2022 年期間」「2YoY」。
const TWO_YEAR_YIELD = /(?<![\d.])(?:2|兩)\s*年期(?!間)|(?<![\dA-Z])2Y(?![A-Z])/i
const POLICY_RATE = /聯邦資金利率|目標區間|政策利率/
// 要有兩者的比較，才是從差距推出方向；只並列兩個水準、再談 Fed 已做的動作或官員談話不算。
const GAP = /高於|低於|高出|低出|差距|相差|相減|落差|利差/
const POLICY_DIRECTION = /升息|降息|(?:政策利率|利率路徑|聯邦資金利率)[^，。；]{0,6}(?:走高|走低|上升|下降|上調|下調|調升|調降)/
const NEGATED = /不判讀|不判斷|不推論|無法判讀|不代表|沒有[^，。；]{0,6}依據/
const SOURCED_DIRECTION = /FedWatch|利率期貨|聯邦資金利率期貨/i

/** 這一句是否從 2 年期殖利率與政策利率的差距推出政策方向。寧可漏抓，也不刪掉正確的句子。 */
export function isRateGapPolicyInference(sentence: string): boolean {
  if (TEMPLATE_PHRASE.test(sentence))
    return true
  return TWO_YEAR_YIELD.test(sentence)
    && POLICY_RATE.test(sentence)
    && GAP.test(sentence)
    && POLICY_DIRECTION.test(sentence)
    && !NEGATED.test(sentence)
    && !SOURCED_DIRECTION.test(sentence)
}
