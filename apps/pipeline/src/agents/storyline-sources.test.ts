import type { Storyline } from '../db/repos/storylines-repo.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { anchorValues, buildSourcePool, checkSentence, snapshotMaterials } from './number-sources.js'
import { briefSourceMaterials } from './source-materials.js'
import { sourceStorylineState, withoutUnverifiedNumbers } from './storyline-sources.js'

// 2026-12-11 報告當天快照的兩行（原文節錄）。
const SNAPSHOT_1211 = [
  '- 失業率：4%（2026-11、前月 4.1%、較前月 -0.1 個百分點）',
  '- 加權指數：38,880 點（2026-12-10、前值 38,633 點、+247 點 / +0.64%）',
  '- 外資買賣超：-83 億元（2026-12-10、前值 -107 億元、連續賣超）',
].join('\n')
const ANCHORS_1211 = [
  { seriesId: 'taiex-close', displayName: '加權指數', asOf: '2026-12-10', value: 38880.1, displayValue: 38880 },
  { seriesId: 'taiex-close', displayName: '加權指數', asOf: '2026-12-09', value: 38633.2, displayValue: 38633 },
  { seriesId: 'taiex-foreign-net', displayName: '外資買賣超', asOf: '2026-12-10', value: -83.2, displayValue: -83 },
]
const POOL_1211 = buildSourcePool(snapshotMaterials(SNAPSHOT_1211, ANCHORS_1211), anchorValues(ANCHORS_1211))
const NEWS = { kind: 'news', url: 'https://example.com/n', title: '台股開盤' } as const

function line(over: Partial<Storyline> = {}): Storyline {
  return { id: 7, title: '台股急跌後的修復路徑', thesis: '台股急跌後的修復路徑取決於外資賣壓。', status: 'open', entities: [], updates: [], lastTouchedBriefDate: '2026-12-10', ...over }
}

const logs: string[] = []
afterEach(() => {
  logs.length = 0
  vi.restoreAllMocks()
})
function captureWarn(): void {
  vi.spyOn(console, 'warn').mockImplementation((m: unknown) => {
    logs.push(String(m))
  })
}

describe('sourceStorylineState', () => {
  it('2026-12-11 的 note：有來源的句子留下並記出處，「再跌 1,121 點至 37,758.85 點」那句不寫進去', () => {
    captureWarn()
    const note = '12/10加權38,880點、外資賣超83億元，連續賣超；12/11開盤再跌1,121點至37,758.85點，4萬點下方整理延長。'
    const out = sourceStorylineState({ storylineTouches: [{ storylineId: 7, valence: 'support', note }], resolveStorylines: [], newStorylines: [] }, [line()], POOL_1211, '2026-12-11')
    expect(out.storylineTouches).toEqual([{
      storylineId: 7,
      valence: 'support',
      note: '12/10加權38,880點、外資賣超83億元，連續賣超；',
      sources: [{ kind: 'series', seriesId: 'taiex-close', asOf: '2026-12-10' }, { kind: 'series', seriesId: 'taiex-foreign-net', asOf: '2026-12-10' }],
    }])
    expect(JSON.parse(logs[0] ?? '')).toEqual({
      event: 'storyline_unsourced_numbers',
      date: '2026-12-11',
      retry: false,
      removed: [{ storyline: 7, field: 'note', sentence: '12/11開盤再跌1,121點至37,758.85點，4萬點下方整理延長。', numbers: [1121, 37758.85] }],
      dropped: [],
    })
  })

  it('舊進展的「162 區間」不能當隔天「收 162」的出處', () => {
    captureWarn()
    const old = line({ updates: [{ date: '2026-12-29', valence: 'support', note: '日圓能否離開 162 區間。', sources: [NEWS] }] as unknown as Storyline['updates'] })
    const touch = (note: string) => sourceStorylineState({ storylineTouches: [{ storylineId: 7, valence: 'support', note }], resolveStorylines: [], newStorylines: [] }, [old], buildSourcePool([]), '2026-12-30').storylineTouches
    expect(touch('日圓收 162。')).toEqual([])
    expect(touch('日圓仍在 162 區間。')).toHaveLength(1)
  })

  it('餵給詳解的故事線區塊寫「162 區間」，不能當詳解「收 162」的出處', () => {
    const pool = buildSourcePool(briefSourceMaterials({ news: [], retrieved: [], citations: [], chains: [], leadTitles: [], storylineBlock: '日圓能否離開 162 區間。' }))
    expect(checkSentence('日圓收 162。', pool).unsourced).toEqual([162])
    expect(checkSentence('日圓仍在 162 區間。', pool).unsourced).toEqual([])
  })

  it('當天新聞有這個數字時，記下新聞網址當出處', () => {
    const pool = buildSourcePool([{ text: '台股開盤重挫 1,121 點，指數來到 37,758.85 點', source: NEWS }])
    const out = sourceStorylineState({ storylineTouches: [{ storylineId: 7, valence: 'support', note: '12/11開盤再跌1,121點至37,758.85點。' }], resolveStorylines: [], newStorylines: [] }, [line()], pool, '2026-12-11')
    expect(out.storylineTouches[0]?.sources).toEqual([NEWS])
  })

  it('整筆 note 都沒來源時不寫這筆，resolve 也一樣', () => {
    captureWarn()
    const note = '12/11加權-5.31%至36,814點、週跌10.13%。'
    const out = sourceStorylineState({
      storylineTouches: [{ storylineId: 7, valence: 'support', note }],
      resolveStorylines: [{ storylineId: 7, disposition: 'confirmed', note }],
      newStorylines: [],
    }, [line()], POOL_1211, '2026-12-14')
    expect(out.storylineTouches).toEqual([])
    expect(out.resolveStorylines).toEqual([])
    expect(JSON.parse(logs[0] ?? '')).toMatchObject({ dropped: [7, 7] })
  })

  it('沒有數字的 note 照寫，出處是空陣列', () => {
    const out = sourceStorylineState({ storylineTouches: [{ storylineId: 7, valence: 'extend', note: '賣壓暫緩，是否延續待後續確認。' }], resolveStorylines: [], newStorylines: [] }, [line()], POOL_1211, '2026-12-15')
    expect(out.storylineTouches[0]).toMatchObject({ note: '賣壓暫緩，是否延續待後續確認。', sources: [] })
  })

  it('沿用核對過的舊進展數字時繼承那筆的出處；沒核對過的舊進展不能當出處', () => {
    const verified = line({ updates: [{ briefDate: '2026-12-08', valence: 'support', note: '12/7加權-5.07%至38,886點。', sources: [{ kind: 'series', seriesId: 'taiex-close', asOf: '2026-12-07' }] }] })
    const legacy = line({ updates: [{ briefDate: '2026-12-08', valence: 'support', note: '12/7加權-5.07%至38,886點。' }] })
    const st = { storylineTouches: [{ storylineId: 7, valence: 'support' as const, note: '自12/7收在38,886點後持續走低。' }], resolveStorylines: [], newStorylines: [] }
    expect(sourceStorylineState(st, [verified], POOL_1211, '2026-12-11').storylineTouches[0]?.sources).toEqual([{ kind: 'series', seriesId: 'taiex-close', asOf: '2026-12-07' }])
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(sourceStorylineState(st, [legacy], POOL_1211, '2026-12-11').storylineTouches).toEqual([])
  })

  it('新線 thesis 的「自 49,968 點高點」沒來源時刪句，留下的記出處；全刪光就不建這條線', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = sourceStorylineState({
      storylineTouches: [],
      resolveStorylines: [],
      newStorylines: [
        { title: 'A', thesis: '台股自49,968點高點急跌。外資賣超83億元，賣壓未止。', entities: [] },
        { title: 'B', thesis: '台股自49,968點高點急跌。', entities: [] },
      ],
    }, [], POOL_1211, '2026-12-11')
    expect(out.newStorylines).toEqual([{ title: 'A', thesis: '外資賣超83億元，賣壓未止。', entities: [], thesisSources: [{ kind: 'series', seriesId: 'taiex-foreign-net', asOf: '2026-12-10' }] }])
  })

  it('清空後重新累積：沒有任何舊紀錄時照常產出', () => {
    const out = sourceStorylineState({ storylineTouches: [], resolveStorylines: [], newStorylines: [{ title: 'A', thesis: '外資連續賣超。', entities: [] }] }, [], buildSourcePool([]), '2026-12-16')
    expect(out.newStorylines).toEqual([{ title: 'A', thesis: '外資連續賣超。', entities: [], thesisSources: [] }])
  })
})

describe('withoutUnverifiedNumbers', () => {
  it('沒核對過的舊內容拿掉帶數字的句子，核對過的照留', () => {
    const thesis = '台股自49,968點高點一個月急跌逾萬點。修復取決於外資賣壓。'
    expect(withoutUnverifiedNumbers(thesis, false)).toBe('修復取決於外資賣壓。')
    expect(withoutUnverifiedNumbers(thesis, true)).toBe(thesis)
  })
})
