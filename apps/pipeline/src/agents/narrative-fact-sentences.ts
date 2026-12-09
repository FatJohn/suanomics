import type { Narrative } from '@suanomics/shared'
import { isRateGapPolicyInference } from '@suanomics/shared'
import { contradictsForeignFlow, foreignFlowFromSnapshot } from './narrative-flow-direction.js'
import { stripNarrativeSentencesBy } from './narrative-gap-sentences.js'

function stripOrThrow(n: Narrative, label: string, isBad: (sentence: string) => boolean): Narrative {
  const r = stripNarrativeSentencesBy(n, isBad)
  if (r.skipped.length > 0)
    throw new Error(`narrative ${label} sentence cannot be removed: ${r.skipped.join(' | ')}`)
  if (r.removed.length > 0)
    console.warn(`[narrative-writer] ${label} sentences removed=${r.removed.length}: ${r.removed.join(' | ')}`)
  return r.narrative
}

/**
 * 刪掉 narrative 裡與素材事實不符的句子（#240：從利差推出政策方向、外資前一筆方向寫反）。
 * 與缺口句不同，這類句子留著就是錯的事實，刪了會讓欄位短於 schema 下限時改為 throw，走既有的重試。
 * marketSnapshot 為 null 時不做外資檢查；週報傳 null，因為整週回顧的「前一日」不是快照的前一筆。
 */
export function stripNarrativeFactSentences(n: Narrative, marketSnapshot?: string | null): Narrative {
  const policyChecked = stripOrThrow(n, 'rate-gap policy', isRateGapPolicyInference)
  const flow = foreignFlowFromSnapshot(marketSnapshot)
  if (!flow)
    return policyChecked
  return stripOrThrow(policyChecked, 'foreign flow direction', s => contradictsForeignFlow(s, flow))
}
