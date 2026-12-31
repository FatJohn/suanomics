import type { Storyline, StorylineUpdate } from '../db/repos/storylines-repo.js'
import type { EditorStorylineState } from './editor-output.js'
import type { NumberSource, SourceMaterial, SourcePool } from './number-sources.js'
import { sentencesOf } from './narrative-gap-sentences.js'
import { checkedNumbers, checkSentence, dedupeSources, extendPool } from './number-sources.js'

/**
 * 故事線寫入前的出處檢查（#264）：editor 寫的 note 與新線 thesis，只留數字對得上素材的句子，並記下出處。
 * 沿用舊進展的數字時繼承那筆的出處；舊進展本身沒核對過（沒有 sources 欄位）就不能當出處。
 * 刪完變空的那筆不寫。寫回資料庫與餵給下游的是同一份結果。
 */

type Touch = EditorStorylineState['storylineTouches'][number]
type Resolve = EditorStorylineState['resolveStorylines'][number]
type NewLine = EditorStorylineState['newStorylines'][number]

export interface SourcedStorylineState {
  storylineTouches: (Touch & { sources: NumberSource[] })[]
  resolveStorylines: (Resolve & { sources: NumberSource[] })[]
  newStorylines: (NewLine & { thesisSources: NumberSource[] })[]
}

interface RemovedSentence { storyline: number | string, field: 'note' | 'thesis', sentence: string, numbers: number[] }

interface Filtered { text: string, sources: NumberSource[] }

function filterText(text: string, pool: SourcePool, storyline: number | string, field: RemovedSentence['field'], removed: RemovedSentence[]): Filtered {
  const kept: string[] = []
  const sources: NumberSource[] = []
  for (const sentence of sentencesOf(text)) {
    const r = checkSentence(sentence, pool)
    if (r.unsourced.length > 0) {
      removed.push({ storyline, field, sentence: sentence.trim(), numbers: r.unsourced })
      continue
    }
    kept.push(sentence)
    sources.push(...r.sources)
  }
  return { text: kept.join('').trim(), sources: dedupeSources(sources) }
}

function materialsOf(text: string, sources: readonly NumberSource[]): SourceMaterial[] {
  return sources.length === 0 ? [{ text, source: null, byModel: true }] : sources.map(source => ({ text, source, byModel: true }))
}

/** 這條線已核對過的舊內容，數字可以沿用。 */
function verifiedMaterials(line: Storyline | undefined): SourceMaterial[] {
  if (!line)
    return []
  const updates = line.updates.filter((u): u is StorylineUpdate & { sources: NumberSource[] } => u.sources !== undefined)
  return [
    ...updates.flatMap(u => materialsOf(u.note, u.sources)),
    ...(line.thesisSources ? materialsOf(line.thesis, line.thesisSources) : []),
  ]
}

export function sourceStorylineState(st: EditorStorylineState, openLines: readonly Storyline[], pool: SourcePool, date: string): SourcedStorylineState {
  const removed: RemovedSentence[] = []
  const dropped: (number | string)[] = []
  const byId = new Map(openLines.map(l => [l.id, l]))
  const sourceNote = <T extends { storylineId: number, note: string }>(item: T): (T & { sources: NumberSource[] })[] => {
    const f = filterText(item.note, extendPool(pool, verifiedMaterials(byId.get(item.storylineId))), item.storylineId, 'note', removed)
    if (f.text === '') {
      dropped.push(item.storylineId)
      return []
    }
    return [{ ...item, note: f.text, sources: f.sources }]
  }
  const out: SourcedStorylineState = {
    storylineTouches: st.storylineTouches.flatMap(sourceNote),
    resolveStorylines: st.resolveStorylines.flatMap(sourceNote),
    newStorylines: st.newStorylines.flatMap((n) => {
      const f = filterText(n.thesis, pool, n.title, 'thesis', removed)
      if (f.text === '') {
        dropped.push(n.title)
        return []
      }
      return [{ ...n, thesis: f.text, thesisSources: f.sources }]
    }),
  }
  if (removed.length > 0)
    console.warn(JSON.stringify({ event: 'storyline_unsourced_numbers', date, retry: false, removed, dropped }))
  return out
}

/**
 * 出處檢查上線前寫的舊內容（沒有 sources／thesisSources）不知道數字從哪來：餵給下游前拿掉帶數字的句子。
 * 拿掉後變空就回空字串，由呼叫端決定要不要印。
 */
export function withoutUnverifiedNumbers(text: string, verified: boolean): string {
  if (verified)
    return text
  return sentencesOf(text).filter(s => checkedNumbers(s).length === 0).join('').trim()
}
