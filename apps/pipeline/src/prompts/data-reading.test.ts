import { checkCompliance } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { BACKGROUND_ONLY_LABEL, isBackgroundOnly, SERIES_SPECS } from '../ingest/market-data/series-config.js'
import { ANALYST_TIER1_SYSTEM_PROMPT } from './analyst-tier1.prompt.js'
import { ANALYST_TIER2_SYSTEM_PROMPT } from './analyst-tier2.prompt.js'
import { BACKGROUND_ONLY_SECTION } from './data-reading.js'
import { EDITOR_SYSTEM_PROMPT } from './editor.prompt.js'
import { NARRATIVE_WRITER_SYSTEM_PROMPT, NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT } from './narrative-writer.prompt.js'
import { PODCAST_WRITER_SYSTEM_PROMPT } from './podcast-writer.prompt.js'
import { SYNTHESIZER_SYSTEM_PROMPT } from './synthesizer.prompt.js'
import { NET_READ_PROMPT, RISK_PROMPT, SUPPORT_PROMPT } from './viewpoints-debate.prompt.js'

// #122：會把快照數字寫成因果句或利率判讀的 agent 都要帶這兩條規則。
const PROMPTS = [
  ['analyst-tier1', ANALYST_TIER1_SYSTEM_PROMPT],
  ['analyst-tier2', ANALYST_TIER2_SYSTEM_PROMPT],
  ['synthesizer', SYNTHESIZER_SYSTEM_PROMPT],
  ['narrative', NARRATIVE_WRITER_SYSTEM_PROMPT],
  ['narrative-weekend', NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT],
  ['support', SUPPORT_PROMPT],
  ['risk', RISK_PROMPT],
  ['net-read', NET_READ_PROMPT],
  ['podcast', PODCAST_WRITER_SYSTEM_PROMPT],
] as const

describe('資料日一致（#113 G5）', () => {
  it.each(PROMPTS)('%s 要求同一個因果句只用同一資料日的數字，或寫明各自的資料日', (_, prompt) => {
    expect(prompt).toContain('同一個因果句只放同一資料日的數字')
    expect(prompt).toContain('逐一寫出各自的資料日')
  })

  // 各 agent 的快照段落標題不同（市場數據參考／市場數據快照／市場數據），規則不能只點其中一個名字。
  it.each(PROMPTS)('%s 的規則涵蓋各種快照段落標題', (_, prompt) => {
    expect(prompt).toContain('「市場數據參考」「市場數據快照」「市場數據」')
  })

  it.each(PROMPTS)('%s 禁止用「同期」連起不同資料日的數字', (_, prompt) => {
    expect(prompt).toContain('不得用「同期」「同日」「同時」「當天」')
  })
})

// #175：11/30 主標用 11/27 台股外資賣超評價同日稍晚才開盤的美股。editor 定當日論點，也帶這段。
describe('同日跨市場先後（#175）', () => {
  it.each([...PROMPTS, ['editor', EDITOR_SYSTEM_PROMPT]] as const)('%s 不得用台股當日資料評價同日美股行情，改用下一個台股交易日', (_, prompt) => {
    expect(prompt).toContain('台股收盤早於同一日期的美股開盤')
    expect(prompt).toContain('不得用台股某日的收盤或法人買賣超去確認、否定或回應同一日期的美股行情')
    expect(prompt).toContain('用下一個台股交易日的資料，素材沒有就寫尚無可檢驗的資料')
  })
})

// #253：快照把生效日寫成「YYYY-MM-DD 起調升／調降」，規則要照同一種寫法分辨資料日與生效日。editor 定當日論點，也帶這段。
describe('目標區間的生效日與碼數（#253）', () => {
  it.each([...PROMPTS, ['editor', EDITOR_SYSTEM_PROMPT]] as const)('%s 把括號裡第一個日期當資料日，生效日只認「起」的日期', (_, prompt) => {
    expect(prompt).not.toContain('括號裡的日期是該區間生效的日子')
    expect(prompt).toContain('括號裡的第一個日期是資料日，不是生效日')
    expect(prompt).toContain('「YYYY-MM-DD 起調升」或「YYYY-MM-DD 起調降」的日期才是生效日')
    expect(prompt).toContain('照抄該行的「即 N 碼」')
  })
})

describe('利率路徑方向（#113 G3、#174、#240）', () => {
  it.each(PROMPTS)('%s 素材有方向依據時才先講利率路徑的下一步方向', (_, prompt) => {
    expect(prompt).toContain('素材有方向依據時，先講利率路徑的下一步是升息、降息還是按兵不動')
  })

  // #174：市場定價只能來自利率期貨或 FedWatch。
  it.each(PROMPTS)('%s 只把利率期貨或 FedWatch 機率寫成市場定價', (_, prompt) => {
    expect(prompt).not.toContain('代表市場預期政策利率上升')
    expect(prompt).not.toContain('Fed funds 利率')
    expect(prompt).toContain('只有利率期貨或 FedWatch 機率可以寫成「市場定價」「市場預期」')
  })

  // #240：12/7 影子報告照 #174 的利差門檻寫出「與政策利率走高的預期方向一致」，素材沒有這個判斷的來源。
  it.each(PROMPTS)('%s 不從殖利率與政策利率的差距判讀方向', (_, prompt) => {
    expect(prompt).not.toContain('預期方向一致')
    expect(prompt).not.toContain('0.25 個百分點')
    expect(prompt).not.toContain('用利差判讀')
    expect(prompt).toContain('只描述水準，不拿來判讀政策利率方向')
    expect(prompt).toContain('不把兩者相減成利差')
  })

  // FRED 的目標區間在決議隔天才換值（2026-09-16 決議、09-17 起 4.00），台北起跑時拿到的是決議前的區間。
  // editor 也要帶：會後隔天的快照仍是上一次調整，少了這條會照抄上一次的碼數與生效日（#253）。
  it.each([...PROMPTS, ['editor', EDITOR_SYSTEM_PROMPT]] as const)('%s 在目標區間資料日當天或之後有利率決議時不用快照的區間', (_, prompt) => {
    expect(prompt).toContain('素材顯示該日期當天或之後有利率決議時，快照的區間是決議前的水準')
    expect(prompt).toContain('新聞沒寫決議後的水準時，不把快照的區間寫成現行政策利率')
    expect(prompt).toContain('這時該行的生效日與碼數屬於上一次調整，不拿來描述這次決議')
  })

  // #113 的目的保留：依據指向升息或按兵不動時不得套降息框架；沒有依據時不寫框架也不寫方向。
  it.each(PROMPTS)('%s 依據指向升息或按兵不動時仍不得沿用降息框架', (_, prompt) => {
    expect(prompt).toContain('不得沿用降息框架')
    expect(prompt).toContain('素材沒有任何方向依據時，只描述利率水準，不寫升降息框架，也不寫政策利率的方向')
  })

  // 有效利率是月平均，決議後最多落後約六週；拿舊值當現行政策利率會寫錯水準。
  it.each(PROMPTS)('%s 在有效聯邦資金利率早於最近一次利率決議時改用目標區間或決議後的政策利率', (_, prompt) => {
    expect(prompt).toContain('有效聯邦資金利率是月平均')
    expect(prompt).toContain('以目標區間或決議後的政策利率為準')
  })
})

// #256：12/14 報告拿 12/8 的油價寫「能源成本沒有新增壓力」，同頁線索標題卻是油價重挫。editor 定當日論點，也帶這段。
describe('只當背景的序列與只有標題的新聞（#256）', () => {
  const ALL = [...PROMPTS, ['editor', EDITOR_SYSTEM_PROMPT]] as const

  it.each(ALL)('%s 帶同一份規則', (_, prompt) => {
    expect(prompt).toContain(BACKGROUND_ONLY_SECTION)
  })

  // 12/14 輸入用真 LLM 重現時，內文出現「WTI……只當背景，不據此判斷成本壓力」（#256）。
  it('不把這條規則的說明寫給讀者看', () => {
    expect(BACKGROUND_ONLY_SECTION).toContain('也不向讀者說明為什麼不拿它推論')
    expect(BACKGROUND_ONLY_SECTION).toContain('和該段內容沒有直接關係時，整個不提')
  })

  it('規則認快照行上的標記，不另列序列名稱', () => {
    expect(BACKGROUND_ONLY_SECTION).toContain(`標了「${BACKGROUND_ONLY_LABEL}」的行`)
    for (const s of SERIES_SPECS.filter(isBackgroundOnly))
      expect(BACKGROUND_ONLY_SECTION).not.toContain(s.displayName)
  })

  // #270：黃金現貨每天更新，但只涵蓋台灣時段，數字不是前一晚的行情。
  it('不只講每週發布，也不寫成前一晚的變動', () => {
    expect(BACKGROUND_ONLY_SECTION).toContain('只涵蓋台灣交易時段')
    expect(BACKGROUND_ONLY_SECTION).toContain('不寫成前一晚的變動')
  })

  it('不拿來推論現況，且不看落後幾天', () => {
    expect(BACKGROUND_ONLY_SECTION).toContain('不拿它推論今天或最近一個交易日的狀況')
    expect(BACKGROUND_ONLY_SECTION).toContain('不論資料日距今幾天，一律適用')
  })

  // 快照裡的油價就是只當背景的行，不能同時要求優先拿它佐證。
  it.each(ALL)('%s 不要求優先用快照的油價佐證', (_, prompt) => {
    expect(prompt).not.toMatch(/(?:優先以|優先用)「市場數據參考」[^\n]*油價/)
  })

  it('其他段落要求引用快照數字佐證時也不適用', () => {
    expect(BACKGROUND_ONLY_SECTION).toContain('其他段落要求解讀快照序列、或優先引用市場數據佐證時，這些行也不適用')
  })

  it('標題與數據方向相反時不寫矛盾的結論', () => {
    expect(BACKGROUND_ONLY_SECTION).toContain('方向和市場數據相反時，不寫出與標題矛盾的結論')
  })

  it('通過 shared 的合規檢查', () => {
    expect(checkCompliance(BACKGROUND_ONLY_SECTION)).toBeNull()
  })
})
