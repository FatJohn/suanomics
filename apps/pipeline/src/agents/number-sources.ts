import type { SeriesAnchor } from '@suanomics/shared'
import { closeEnough, extractCheckedNumbers } from '@suanomics/shared'
import { z } from 'zod'
import { TWSE_SECTORS } from '../ingest/market-data/twse-sectors.js'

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
export interface SourceMaterial {
  text: string
  source: NumberSource | null
  // 模型寫過、已核對的文字（故事線）。
  byModel?: true
}

interface PoolEntry {
  value: number
  source: NumberSource | null
  // 序列點的值本身；同一行裡的漲跌、前值文字比它不精確，只在沒有精確命中時才用。
  exact: boolean
  // 模型以前寫的「162 區間」只能再當「162 區間」的出處，不能變成「收 162」的出處。
  levelOnly?: true
}

export interface SourcePool {
  entries: readonly PoolEntry[]
  // 素材裡出現過的日期，MM-DD。
  dates: ReadonlySet<string>
}

export interface SentenceCheck {
  unsourced: number[]
  sources: NumberSource[]
}

// extractCheckedNumbers 認 ISO 日期與中文日期，不認報告常見的 12/11、2026-11。
const SLASH_DATE = /(?<![\d.,/])\d{1,2}\/\d{1,2}(?![\d.,/])/g
const YEAR_MONTH = /(?<![\d.,])\d{4}-\d{2}(?![\d-])/g
// 「12-28」與「12-16 週」這種範圍同形，素材出現過那個日期、後面又接標點或日期用語時才當日期。
// 只列放行的寫法、不列單位：沒列到的照數字受檢，多刪一句的代價小於放行捏造的數字。
const DASH_PAIR = /(?<![\d.,/-])(?<!(?:[增減漲跌升降長約比]|[高低]於)(?:\s*[（(])?\s*)\d{2}-\d{2}(?=\s*(?:$|[，。；、！？：,;的]|收[盤高低漲跌在於報]|開[盤高低]|盤[前中後]|公布|發布|當[日天]|以來|[年月][增減]|月?營收|[台美]股|美[國債]|日圓[貶升]|加權|外資|[）)]\s*(?:$|[，。；、！？：,;）)的使為與和及仍較])))/g
// 名稱裡的數字不是資料。
const NAMED_NUMBER = /(?:標普|S&P|史坦普)\s*500/gi
// 「台積電（2330）」的股票代號。
const TICKER_IN_PARENS = /[（(]\d{4,6}[A-Z]?[）)]/g

function blank(text: string, re: RegExp): string {
  return text.replace(re, m => ' '.repeat(m.length))
}

function datesIn(text: string): string[] {
  const iso = [...text.matchAll(/(?<!\d)\d{4}-(\d{2}-\d{2})(?!\d)/g)].map(m => m[1] ?? '')
  const monthDay = [...text.matchAll(/(?<![\d.,/])(\d{1,2})(?:\/(\d{1,2})(?![\d.,/])|\s*月\s*(\d{1,2})\s*日)/g)].map(m => `${(m[1] ?? '').padStart(2, '0')}-${(m[2] ?? m[3] ?? '').padStart(2, '0')}`)
  return [...iso, ...monthDay]
}

const NO_DATES: ReadonlySet<string> = new Set()

function masked(text: string, dates: ReadonlySet<string>): string {
  const undated = text.replace(DASH_PAIR, m => dates.has(m) ? ' '.repeat(m.length) : m)
  return [SLASH_DATE, YEAR_MONTH, NAMED_NUMBER, TICKER_IN_PARENS].reduce(blank, undated)
}

export function checkedNumbers(text: string, dates: ReadonlySet<string> = NO_DATES): number[] {
  return extractCheckedNumbers(masked(text, dates), '').map(n => n.value)
}

// 「10.3 萬口」是素材 103,182 口換成以萬為單位的寫法。
function tenThousandsWritten(text: string, dates: ReadonlySet<string>): Set<number> {
  return new Set([...masked(text, dates).matchAll(/(?<![\d.,])(\d[\d,]*(?:\.\d+)?)\s*萬/g)].map(m => Number((m[1] ?? '').replace(/,/g, ''))))
}

// 「162 區間」「162 以上」是拿整數稱呼價位，不是報價。帶單位的（3 點以上）、範圍端點（150 至 162 區間）
// 不算；同一個數字在句中另有一般寫法時也不算，免得一般寫法跟著放寬。
const LEVEL = /(?<![\d.,\-‑−－])(?<!\d\s?(?:[億萬兆]?(?:[日美韓歐]?[元圓]|[點口])|[億萬兆%％])?\s?[-‑–—−－~～〜至到與和、/─]{1,2}\s?大?[約近]?\s?)\d+(?:,\d{3})*(?=\s*(?:區間|以上))/g

function levelsWritten(text: string, dates: ReadonlySet<string>): Set<number> {
  const s = masked(text, dates)
  const elsewhere = new Set(checkedNumbers(blank(s, LEVEL)).map(Math.abs))
  return new Set([...s.matchAll(LEVEL)].map(m => Number(m[0].replace(/,/g, ''))).filter(n => !elsewhere.has(n)))
}

function sourcesOf(hits: readonly PoolEntry[]): (NumberSource | null)[] | null {
  if (hits.length === 0)
    return null
  const exact = hits.filter(e => e.exact)
  return (exact.length > 0 ? exact : hits).map(e => e.source)
}

function levelSources(value: number, pool: SourcePool): (NumberSource | null)[] | null {
  return sourcesOf(pool.entries.filter(e => e.levelOnly ? e.value === value : !Number.isInteger(e.value) && Math.trunc(Math.abs(e.value)) === value))
}

// 模型常把素材的數字四捨五入到整數或一兩位小數；正負號由「下跌」「賣超」等字表達，只比絕對值。
function sameNumber(written: number, source: number): boolean {
  const w = Math.abs(written)
  const s = Math.abs(source)
  return closeEnough(w, s) || [0, 1, 2].some(d => Math.abs(Number(s.toFixed(d)) - w) < 1e-9)
}

function materialEntries(m: SourceMaterial, dates: ReadonlySet<string>): PoolEntry[] {
  const levels = m.byModel ? levelsWritten(m.text, dates) : new Set<number>()
  return checkedNumbers(m.text, dates).map(value => ({ value, source: m.source, exact: false, ...(levels.has(value) ? { levelOnly: true as const } : {}) }))
}

export function buildSourcePool(materials: readonly SourceMaterial[], exact: readonly { value: number, source: NumberSource }[] = []): SourcePool {
  return extendPool({ entries: exact.map(e => ({ ...e, exact: true })), dates: NO_DATES }, materials)
}

/** 在既有素材上再加一批（故事線沿用的舊進展）。 */
export function extendPool(pool: SourcePool, materials: readonly SourceMaterial[]): SourcePool {
  const dates = new Set([...pool.dates, ...materials.flatMap(m => datesIn(m.text))])
  return { entries: [...pool.entries, ...materials.flatMap(m => materialEntries(m, dates))], dates }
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
    return { text: line, source: latest ? { kind: 'series', seriesId: latest.seriesId, asOf: latest.asOf } : null }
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
  const hits = pool.entries.filter(e => !e.levelOnly && (sameNumber(value, e.value) || (inTenThousands && sameNumber(value, e.value / 10_000))))
  return sourcesOf(hits)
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

// 「半導體類股」「半導體股」「半導體、航運類股」都算寫到半導體類股；「半導體出口」不算。
const SECTOR_MENTIONS: ReadonlyMap<string, RegExp> = new Map(TWSE_SECTORS.map(s =>
  [s.seriesId, new RegExp(`(?:${s.names.join('|')})(?:[、與和及][\\u4E00-\\u9FFF]{1,10})*(?:類?股|類指數|族群)`)]))

// 類股漲跌幅多半是 0～5 的小百分比，又有二十多個；每句都拿來比對的話，捏造的小數字幾乎都撞得到一條，
// 新聞寫過的數字也會被改記成類股（#287）。所以只在句子寫到該類股時才算出處。
function poolFor(sentence: string, pool: SourcePool): SourcePool {
  return {
    ...pool,
    entries: pool.entries.filter((e) => {
      const mention = e.source?.kind === 'series' ? SECTOR_MENTIONS.get(e.source.seriesId) : undefined
      return mention === undefined || mention.test(sentence)
    }),
  }
}

export function checkSentence(sentence: string, fullPool: SourcePool): SentenceCheck {
  const pool = poolFor(sentence, fullPool)
  const numbers = checkedNumbers(sentence, pool.dates)
  const tenThousands = tenThousandsWritten(sentence, pool.dates)
  const levels = levelsWritten(sentence, pool.dates)
  const known = new Map<number, (NumberSource | null)[]>()
  for (const n of numbers) {
    const s = directSources(n, pool, tenThousands.has(Math.abs(n)))
    if (s)
      known.set(n, s)
  }
  const unsourced: number[] = []
  const sources: (NumberSource | null)[] = []
  for (const n of numbers) {
    const s = known.get(n) ?? derivedSources(n, sentence, known) ?? (levels.has(n) ? levelSources(n, pool) : null)
    if (s)
      sources.push(...s)
    else
      unsourced.push(n)
  }
  return { unsourced, sources: dedupeSources(sources) }
}
