import type { SeriesAnchor } from '@suanomics/shared'
import { closeEnough, extractCheckedNumbers } from '@suanomics/shared'
import { z } from 'zod'

/**
 * 報告與故事線裡的數字，在當天素材裡找不找得到出處（#264）。
 * 素材只收不是模型寫的東西：快照、行事曆、官方公告、新聞、檢索文章、引文，以及已帶出處的故事線。
 * 比對只看數值，不看語意與方向；日期不算數字。
 */

export const NumberSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('news'), url: z.string().min(1), title: z.string() }),
  z.object({ kind: z.literal('series'), seriesId: z.string().min(1), asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
])
export type NumberSource = z.infer<typeof NumberSourceSchema>

/** source 為 null：素材本身不是模型寫的，但沒有可記錄的網址或序列（行事曆、官方公告、程式產生的說明）。 */
export interface SourceMaterial { text: string, source: NumberSource | null }

interface PoolEntry {
  value: number
  source: NumberSource | null
  // 序列點的值本身；同一行裡的漲跌、前值文字比它不精確，只在沒有精確命中時才用。
  exact: boolean
}

export interface SourcePool { entries: readonly PoolEntry[] }

export interface SentenceCheck {
  unsourced: number[]
  sources: NumberSource[]
}

// extractCheckedNumbers 認 ISO 日期與中文日期，不認報告常見的 12/11、2026-11。
const SLASH_DATE = /(?<![\d.,/])\d{1,2}\/\d{1,2}(?![\d.,/])/g
const YEAR_MONTH = /(?<![\d.,])\d{4}-\d{2}(?![\d-])/g
// 名稱裡的數字不是資料。
const NAMED_NUMBER = /(?:標普|S&P|史坦普)\s*500/gi
// 「台積電（2330）」的股票代號。
const TICKER_IN_PARENS = /[（(]\d{4,6}[A-Z]?[）)]/g

function blank(text: string, re: RegExp): string {
  return text.replace(re, m => ' '.repeat(m.length))
}

function masked(text: string): string {
  return [SLASH_DATE, YEAR_MONTH, NAMED_NUMBER, TICKER_IN_PARENS].reduce(blank, text)
}

export function checkedNumbers(text: string): number[] {
  return extractCheckedNumbers(masked(text), '').map(n => n.value)
}

// 「10.3 萬口」是素材 103,182 口換成以萬為單位的寫法。
function tenThousandsWritten(text: string): Set<number> {
  return new Set([...masked(text).matchAll(/(?<![\d.,])(\d[\d,]*(?:\.\d+)?)\s*萬/g)].map(m => Number((m[1] ?? '').replace(/,/g, ''))))
}

// 模型常把素材的數字四捨五入到整數或一兩位小數；正負號由「下跌」「賣超」等字表達，只比絕對值。
function sameNumber(written: number, source: number): boolean {
  const w = Math.abs(written)
  const s = Math.abs(source)
  return closeEnough(w, s) || [0, 1, 2].some(d => Math.abs(Number(s.toFixed(d)) - w) < 1e-9)
}

export function buildSourcePool(materials: readonly SourceMaterial[], exact: readonly { value: number, source: NumberSource }[] = []): SourcePool {
  return {
    entries: [
      ...exact.map(e => ({ ...e, exact: true })),
      ...materials.flatMap(m => checkedNumbers(m.text).map(value => ({ value, source: m.source, exact: false }))),
    ],
  }
}

/** 在既有素材上再加一批（故事線沿用的舊進展）。 */
export function extendPool(pool: SourcePool, materials: readonly SourceMaterial[]): SourcePool {
  return { entries: [...pool.entries, ...buildSourcePool(materials).entries] }
}

/**
 * 快照逐行對回序列：「- 加權指數：…」那一行的數字出處是加權指數。序列點的值記自己的資料日，
 * 同一行的漲跌與幅度記該序列最新的資料日。對不回序列的行（跨市場訊號）照樣算素材，但不記出處。
 */
export function snapshotMaterials(snapshotBlock: string | null, anchors: readonly SeriesAnchor[]): SourceMaterial[] {
  if (!snapshotBlock)
    return []
  return snapshotBlock.split('\n').map((line) => {
    const name = /^- (.+?)：/.exec(line)?.[1]
    const latest = anchors.filter(a => a.displayName === name).sort((a, b) => b.asOf.localeCompare(a.asOf))[0]
    // 行尾的來源網址（黃金現貨）不是數據，網址裡的 v1 不能讓報告裡的 1 都算有出處。
    return { text: line.replace(/https?:\/\/\S+/g, ''), source: latest ? { kind: 'series', seriesId: latest.seriesId, asOf: latest.asOf } : null }
  })
}

/** 快照序列點的精確值，配 {@link buildSourcePool} 的第二個參數用。 */
export function anchorValues(anchors: readonly SeriesAnchor[]): { value: number, source: NumberSource }[] {
  return anchors.flatMap((a) => {
    const source: NumberSource = { kind: 'series', seriesId: a.seriesId, asOf: a.asOf }
    return a.displayValue === undefined ? [{ value: a.value, source }] : [{ value: a.value, source }, { value: a.displayValue, source }]
  })
}

function directSources(value: number, pool: SourcePool, inTenThousands: boolean): (NumberSource | null)[] | null {
  const hits = pool.entries.filter(e => sameNumber(value, e.value) || (inTenThousands && sameNumber(value, e.value / 10_000)))
  if (hits.length === 0)
    return null
  const exact = hits.filter(e => e.exact)
  return (exact.length > 0 ? exact : hits).map(e => e.source)
}

// 同一句裡兩個有出處的數字算出來的差值、漲跌幅，以及「N 碼」換成的百分點，算有出處。
// 只限同一句：跨句任選兩個數字相減幾乎什麼都湊得出來。
function derivedSources(value: number, sentence: string, known: ReadonlyMap<number, (NumberSource | null)[]>): (NumberSource | null)[] | null {
  const operands = [...known.keys()]
  for (const a of operands) {
    if (/\d\s*碼/.test(sentence) && sameNumber(value, a * 0.25))
      return known.get(a) ?? []
    for (const b of operands) {
      if (a === b || b === 0)
        continue
      const diff = Math.abs(Math.abs(a) - Math.abs(b))
      const pct = (Math.abs(a) / Math.abs(b) - 1) * 100
      if (sameNumber(value, diff) || sameNumber(value, pct))
        return [...(known.get(a) ?? []), ...(known.get(b) ?? [])]
    }
  }
  return null
}

function sourceKey(s: NumberSource): string {
  return s.kind === 'news' ? `news:${s.url}` : `series:${s.seriesId}@${s.asOf}`
}

export function dedupeSources(sources: readonly (NumberSource | null)[]): NumberSource[] {
  const out = new Map<string, NumberSource>()
  for (const s of sources) {
    if (s && !out.has(sourceKey(s)))
      out.set(sourceKey(s), s)
  }
  return [...out.values()]
}

export function checkSentence(sentence: string, pool: SourcePool): SentenceCheck {
  const numbers = checkedNumbers(sentence)
  const tenThousands = tenThousandsWritten(sentence)
  const known = new Map<number, (NumberSource | null)[]>()
  for (const n of numbers) {
    const s = directSources(n, pool, tenThousands.has(Math.abs(n)))
    if (s)
      known.set(n, s)
  }
  const unsourced: number[] = []
  const sources: (NumberSource | null)[] = []
  for (const n of numbers) {
    const s = known.get(n) ?? derivedSources(n, sentence, known)
    if (s)
      sources.push(...s)
    else
      unsourced.push(n)
  }
  return { unsourced, sources: dedupeSources(sources) }
}
