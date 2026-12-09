import type { Narrative } from '@suanomics/shared'
import { isRateGapPolicyInference } from '@suanomics/shared'
import { stripNarrativeSentencesBy } from './narrative-gap-sentences.js'

/**
 * 刪掉 narrative 裡與素材事實不符的句子（#240：從利差推出政策方向）。與缺口句不同，
 * 這類句子留著就是錯的事實，刪了會讓欄位短於 schema 下限時改為 throw，走既有的重試。
 */
export function stripNarrativeFactSentences(n: Narrative): Narrative {
  const policy = stripNarrativeSentencesBy(n, isRateGapPolicyInference)
  if (policy.skipped.length > 0)
    throw new Error(`narrative rate-gap policy sentence cannot be removed: ${policy.skipped.join(' | ')}`)
  if (policy.removed.length > 0)
    console.warn(`[narrative-writer] rate-gap policy sentences removed=${policy.removed.length}: ${policy.removed.join(' | ')}`)
  return policy.narrative
}
