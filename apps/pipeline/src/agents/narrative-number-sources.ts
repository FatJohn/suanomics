import type { Narrative } from '@suanomics/shared'
import type { SourcePool } from './number-sources.js'
import { stripNarrativeSentencesBy } from './narrative-gap-sentences.js'
import { checkSentence } from './number-sources.js'

export interface UnsourcedNumberContext { date: string, attempt: number }

interface UnsourcedSentence { field: string, sentence: string, numbers: number[] }

/**
 * 刪掉詳解裡有數字對不上當天素材的句子（#264）。刪了會讓欄位短於 schema 下限，或小標本身有這種數字時
 * 改為 throw，走 narrative-writer 既有的重試；小標不是句子，刪不掉。
 * 每次都印一行 JSON（event: narrative_unsourced_numbers），之後要拿它統計刪了什麼、重試了幾次。
 */
export function stripUnsourcedNumberSentences(n: Narrative, pool: SourcePool, ctx: UnsourcedNumberContext): Narrative {
  const unsourcedOf = (sentence: string): number[] => checkSentence(sentence, pool).unsourced
  const headings: UnsourcedSentence[] = n.sections.flatMap((s, i) => {
    const numbers = unsourcedOf(s.heading)
    return numbers.length > 0 ? [{ field: `sections.${i}.heading`, sentence: s.heading, numbers }] : []
  })
  const r = stripNarrativeSentencesBy(n, s => unsourcedOf(s).length > 0)
  const describe = (sentence: string): UnsourcedSentence => ({ field: 'narrative', sentence, numbers: unsourcedOf(sentence) })
  const removed = r.removed.map(describe)
  const tooShort = r.skipped.map(describe)
  const retry = headings.length > 0 || tooShort.length > 0
  if (removed.length > 0 || retry)
    console.warn(JSON.stringify({ event: 'narrative_unsourced_numbers', date: ctx.date, attempt: ctx.attempt, retry, removed, tooShort, headings }))
  if (retry)
    throw new Error(`narrative unsourced numbers cannot be removed: ${[...headings, ...tooShort].map(s => s.sentence).join(' | ')}`)
  return r.narrative
}
