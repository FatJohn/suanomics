import type { SeriesSpec } from '../ingest/market-data/series-config.js'
import { checkCompliance } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { SERIES_SPECS } from '../ingest/market-data/series-config.js'
import { buildSnapshotBlock } from '../ingest/market-data/snapshot.js'
import { ANALYST_TIER1_SYSTEM_PROMPT } from './analyst-tier1.prompt.js'
import { ANALYST_TIER2_SYSTEM_PROMPT } from './analyst-tier2.prompt.js'
import { EDITOR_SYSTEM_PROMPT } from './editor.prompt.js'
import { HISTORICAL_RETURN_CAVEAT_LINE, MARKET_READING_SECTION, NEUTRAL_TERMS_LINE, SECTOR_MOVE_LINE } from './market-reading.js'
import { NARRATIVE_WRITER_SYSTEM_PROMPT, NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT } from './narrative-writer.prompt.js'
import { PODCAST_WRITER_SYSTEM_PROMPT } from './podcast-writer.prompt.js'
import { SYNTHESIZER_SYSTEM_PROMPT } from './synthesizer.prompt.js'
import { COUNTERPOINT_PROMPT } from './viewpoints-debate.prompt.js'

const PROMPTS = [
  ['analyst-tier1', ANALYST_TIER1_SYSTEM_PROMPT],
  ['analyst-tier2', ANALYST_TIER2_SYSTEM_PROMPT],
  ['synthesizer', SYNTHESIZER_SYSTEM_PROMPT],
] as const

describe('市場判讀檢查（#150）', () => {
  it.each(PROMPTS)('1. %s 要求先拆外資、投信、自營商並辨識 ETF 套利，不拿合計當方向證據（G2）', (_, prompt) => {
    expect(prompt).toContain('先分別看外資、投信、自營商')
    expect(prompt).toContain('ETF 溢折價')
    expect(prompt).toContain('不拿三大法人合計當方向證據')
  })

  // tier1 的 macro frame 要求直接引用「外資動向」；兩條規則要說清楚分工。
  it.each(PROMPTS)('1a. %s 說明引用「外資動向」時照原句，不改寫成只靠合計的結論', (_, prompt) => {
    expect(prompt).toContain('「外資動向」逐項寫出外資買賣超、外資台指期淨部位與前一筆的增減，再算好')
    expect(prompt).not.toContain('美元兌台幣的變化')
    expect(prompt).toContain('不改寫成只靠三大法人合計的結論')
  })

  // #172：期貨未平倉被寫成資金流向，淨空縮小也被歸到賣方。
  it.each(PROMPTS)('1f. %s 說明期貨未平倉是部位、可能是避險，不寫成資金流入或流出', (_, prompt) => {
    expect(prompt).toContain('也不改寫成資金流入或流出台股')
    expect(prompt).toContain('外資台指期淨部位是未平倉部位，不是資金進出，可能是替現股部位避險')
    expect(prompt).toContain('淨空減少不寫成賣壓增加')
  })

  // 快照沒有個股法人買賣超與 ETF 溢折價，沒有退路時模型會自己補標的或數字。
  it.each(PROMPTS)('1b. %s 缺哪種資料就略過對應的檢查', (_, prompt) => {
    expect(prompt).toContain('缺哪一種資料就略過對應的檢查，不自行補寫標的、溢折價或申贖數字')
  })

  // #154：舊寫法用「或」串三種資料當同一個前提，只有法人買賣超時也會要求檢查溢折價。
  const clauseWith = (marker: string): string => {
    const hits = MARKET_READING_SECTION.split(/[；。]/).filter(c => c.includes(marker))
    expect(hits).toHaveLength(1)
    return hits[0] ?? ''
  }

  it('1c. 溢折價偏離的檢查只以溢折價資料為前提，不因只有法人買賣超資料而打開', () => {
    const premiumCheck = clauseWith('溢折價是否明顯偏離')
    expect(premiumCheck).toContain('素材有 ETF 溢折價資料時')
    expect(premiumCheck).not.toContain('法人買賣超')
    expect(premiumCheck).not.toContain('申贖')
  })

  it('1d. 集中標的的檢查只以個股或族群法人買賣超為前提', () => {
    const concentration = clauseWith('賣超集中在哪些標的或族群')
    expect(concentration).toContain('素材有個股或族群的法人買賣超時')
    expect(concentration).not.toContain('溢折價')
    expect(concentration).not.toContain('申贖')
  })

  // 套利但書適用任何法人買賣超，不限外資淨賣超；觸發條件是素材顯示有這類活動，不是只要有申贖數字。
  it('1e. 套利資金的但書以素材顯示有套利活動為前提，不綁在外資淨賣超底下', () => {
    const arbitrage = clauseWith('不代表法人對基本面的判斷')
    expect(arbitrage).toContain('素材顯示有這類活動時')
    expect(arbitrage).not.toContain('外資淨賣超')
    expect(arbitrage).not.toContain('溢折價')
    const sentence = MARKET_READING_SECTION.split('。').find(s => s.includes('不代表法人對基本面的判斷'))
    expect(sentence).not.toContain('下列子檢查')
  })

  it.each(PROMPTS)('2. %s 把核心與總體通膨落差寫成政策利率下一步的定價，不寫成升息或降息的時點', (_, prompt) => {
    expect(prompt).toContain('核心通膨與總體通膨的落差')
    expect(prompt).toContain('影響市場對政策利率下一步（升息、降息或按兵不動）的定價')
    expect(prompt).toContain('不寫成升息或降息的時點')
  })

  it.each(PROMPTS)('3. %s 在利率判讀檢查市場定價與央行溝通是否一致', (_, prompt) => {
    expect(prompt).toContain('市場對後續會議的定價與央行溝通是否一致')
    expect(prompt).toContain('素材沒有會議定價或央行溝通內容時略過這項檢查')
  })

  it.each(PROMPTS)('4. %s 用熊市／牛市標籤前先寫基準期間（G1、G5）', (_, prompt) => {
    expect(prompt).toContain('用「熊市」「牛市」標籤前，先寫出基準高點或低點的日期')
  })

  // tier2 沒有術語建議段，只檢查原本就有術語清單的 tier1 與 synthesizer。
  it.each([PROMPTS[0], PROMPTS[2]])('5. %s 的術語建議含外資淨賣超等四個術語', (_, prompt) => {
    expect(prompt).toMatch(/下列精準術語在真正貼切時可用[^\n]*外資淨賣超、風險貼水、信用利差擴大、融資維持率警戒線調整/)
  })

  it.each(PROMPTS)('6. %s 說明融資維持率機制，且融資餘額要寫資料日（G5）', (_, prompt) => {
    expect(prompt).toContain('融資維持率')
    expect(prompt).toContain('融資餘額要寫資料日，不和其他日期的指數漲跌放進同一個因果句')
  })

  it.each(PROMPTS)('7. %s 只留一次性衝擊、所得消費背離、信用利差的檢查問題', (_, prompt) => {
    expect(prompt).toContain('關稅或能源價格衝擊被稱為一次性')
    expect(prompt).toContain('所得與消費的月增方向是否一致')
    expect(prompt).toContain('信用利差擴大來自個別公司還是整個產業')
  })
})

// #154：兩個 writer 與反證 agent 都收到含三大法人買賣超、融資餘額、美債殖利率的市場數據，
// writer 的「具名數字紀律」要求優先用外資買賣超與利率佐證，反證 agent 會拿法人買賣超當論據，都會自己寫出這些敘述。
describe('writer 與反證 agent 帶入同一份市場判讀檢查（#154）', () => {
  it.each([
    ['narrative-writer 日報', NARRATIVE_WRITER_SYSTEM_PROMPT],
    ['narrative-writer 週報', NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT],
    ['podcast-writer', PODCAST_WRITER_SYSTEM_PROMPT],
    ['反證', COUNTERPOINT_PROMPT],
  ])('%s', (_, prompt) => {
    expect(prompt).toContain(MARKET_READING_SECTION)
  })
})

describe('市場判讀檢查的新增文字（#150）', () => {
  const ADDED_TEXT = [MARKET_READING_SECTION, '外資淨賣超、風險貼水、信用利差擴大、融資維持率警戒線調整']

  it.each(ADDED_TEXT)('通過 shared 的禁用語與個股方向檢查：%s', (text) => {
    expect(checkCompliance(text)).toBeNull()
  })

  // 蒸餾原文的結論句（降息時點、可能下修、見頂、事後修復）不得帶進來。
  it('不含暗示後續方向的結論句', () => {
    expect(MARKET_READING_SECTION).not.toMatch(/降息框架|可能(?:下修|反彈|見頂|回落|修復)|見頂風險|較慢反映/)
  })
})

// 寫讀者正文的 agent 直接讀新聞原文與 analyst 結果，中性用詞與歷史報酬提醒要跟到它們，不只放在 analyst 與 synthesizer。
describe('中性用詞與歷史報酬提醒的共用行', () => {
  const READER_FACING = [
    ['analyst-tier1', ANALYST_TIER1_SYSTEM_PROMPT],
    ['synthesizer', SYNTHESIZER_SYSTEM_PROMPT],
    ['narrative-writer', NARRATIVE_WRITER_SYSTEM_PROMPT],
    ['narrative-writer weekend', NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT],
    ['podcast-writer', PODCAST_WRITER_SYSTEM_PROMPT],
  ] as const

  it('兩行本身通過合規檢查', () => {
    expect(NEUTRAL_TERMS_LINE).toContain('「流動性收緊」')
    expect(HISTORICAL_RETURN_CAVEAT_LINE).toContain('歷史報酬不代表未來表現')
    expect(checkCompliance(NEUTRAL_TERMS_LINE)).toBeNull()
    expect(checkCompliance(HISTORICAL_RETURN_CAVEAT_LINE)).toBeNull()
  })

  it.each(READER_FACING)('%s 帶入中性用詞行', (_, prompt) => {
    expect(prompt).toContain(NEUTRAL_TERMS_LINE)
  })

  it.each(READER_FACING)('%s 帶入歷史報酬提醒行', (_, prompt) => {
    expect(prompt).toContain(HISTORICAL_RETURN_CAVEAT_LINE)
  })
})

// #240：12/7 影子報告把前一筆買超寫成「前一日的賣壓」，快照那一行明明寫著「由買轉賣」。
describe('法人買賣超前一筆方向（#240）', () => {
  it.each([
    ...PROMPTS,
    ['narrative', NARRATIVE_WRITER_SYSTEM_PROMPT],
    ['narrative-weekend', NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT],
    ['podcast', PODCAST_WRITER_SYSTEM_PROMPT],
    ['counterpoint', COUNTERPOINT_PROMPT],
  ] as const)('%s 要求前一筆方向照快照的前值正負與轉向標籤', (_, prompt) => {
    expect(prompt).toContain('寫法人買賣超前一筆的方向時，照市場數據段落該行的前值正負與轉向標籤（由買轉賣、由賣轉買、連續買超、連續賣超）')
    expect(prompt).toContain('前一筆是買超時不寫成賣壓或賣超收斂，前一筆是賣超時不寫成買盤')
  })
})

// #287：類股漲跌幅進了共用快照，讀快照的 agent 都要知道它只是價格結果。
describe('類股漲跌幅的讀法', () => {
  it.each([
    ...PROMPTS,
    ['editor', EDITOR_SYSTEM_PROMPT],
    ['narrative-writer', NARRATIVE_WRITER_SYSTEM_PROMPT],
    ['narrative-writer 週末', NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT],
    ['podcast-writer', PODCAST_WRITER_SYSTEM_PROMPT],
    ['viewpoints-debate', COUNTERPOINT_PROMPT],
  ] as const)('%s 帶入同一條規則', (_, prompt) => {
    expect(prompt).toContain(SECTOR_MOVE_LINE)
  })

  it('不當原因、不當買賣超、不當影響的證據，段落名與快照一致', () => {
    const block = buildSnapshotBlock([{ spec: SERIES_SPECS.find(s => s.section === 'taiwan-sector') as SeriesSpec, points: [{ date: '2026-12-16', value: 1 }] }], new Date('2026-12-17T05:10:00+08:00'), '2026-12-17')
    const heading = /^### (.+)$/m.exec(block ?? '')?.[1] ?? 'missing'
    expect(SECTOR_MOVE_LINE).toContain(`「${heading}」`)
    expect(SECTOR_MOVE_LINE).toContain('不寫成「外資賣超集中在某類股」')
    expect(SECTOR_MOVE_LINE).toContain('也不能反過來證明沒有影響')
  })
})
