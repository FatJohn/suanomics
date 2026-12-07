import { checkCompliance } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { ANALYST_TIER1_SYSTEM_PROMPT } from './analyst-tier1.prompt.js'
import { ANALYST_TIER2_SYSTEM_PROMPT } from './analyst-tier2.prompt.js'
import { EDITOR_SYSTEM_PROMPT } from './editor.prompt.js'
import { NARRATIVE_WRITER_SYSTEM_PROMPT, NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT } from './narrative-writer.prompt.js'
import { PODCAST_WRITER_SYSTEM_PROMPT } from './podcast-writer.prompt.js'
import { SYNTHESIZER_SYSTEM_PROMPT } from './synthesizer.prompt.js'
import { SYNTHESIZER_USER_TEXT } from './synthesizer.user-content.js'
import { TREND_ATTRIBUTION_SECTION } from './trend-attribution.js'

// #223：11/30 主標「台股築底期追蹤」把新聞標題的走向說法當成報告自己的框架（#192）。
describe('轉述走向說法要標出處（#223）', () => {
  it.each([
    ['synthesizer', SYNTHESIZER_SYSTEM_PROMPT],
    ['narrative-writer 日報', NARRATIVE_WRITER_SYSTEM_PROMPT],
    ['narrative-writer 週報', NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT],
    // #231：本日論點、敘事線標題、連動鏈與 podcast 標題也會把走向說法帶進報告。
    ['editor', EDITOR_SYSTEM_PROMPT],
    ['analyst tier1', ANALYST_TIER1_SYSTEM_PROMPT],
    ['analyst tier2', ANALYST_TIER2_SYSTEM_PROMPT],
    ['podcast-writer', PODCAST_WRITER_SYSTEM_PROMPT],
  ])('%s 的 system prompt 帶入規則', (_, prompt) => {
    expect(prompt).toContain(TREND_ATTRIBUTION_SECTION)
  })

  it('規則要求寫明出處，且不當成主標、小標或論點的框架', () => {
    expect(TREND_ATTRIBUTION_SECTION).toContain('寫明是誰說的')
    expect(TREND_ATTRIBUTION_SECTION).toContain('主標、小標')
    expect(TREND_ATTRIBUTION_SECTION).toContain('論點')
  })

  // 欄位名要用該 agent prompt 自己的叫法，模型才對得上；扣掉共用段再找，避免規則段自己湊成命中。
  it.each([
    ['editor', EDITOR_SYSTEM_PROMPT, '本日論點'],
    ['editor', EDITOR_SYSTEM_PROMPT, '今日主軸'],
    ['editor', EDITOR_SYSTEM_PROMPT, 'newStorylines'],
    ['podcast-writer', PODCAST_WRITER_SYSTEM_PROMPT, 'headline'],
    ['podcast-writer', PODCAST_WRITER_SYSTEM_PROMPT, 'actTitle'],
  ])('%s 的「%s」列為不採用走向說法的欄位（#231）', (_, prompt, field) => {
    expect(TREND_ATTRIBUTION_SECTION).toContain(field)
    expect(prompt.replace(TREND_ATTRIBUTION_SECTION, '')).toContain(field)
  })

  it('newStorylines 的敘事線論點也列為不採用走向說法的欄位（#231）', () => {
    expect(TREND_ATTRIBUTION_SECTION).toContain('newStorylines 的敘事線標題與論點')
  })

  it('連動鏈與講稿都不把走向說法當成已確立的階段推論（#231）', () => {
    expect(TREND_ATTRIBUTION_SECTION).toMatch(/連動鏈、講稿或正文裡把它當成已確立的階段來推論/)
    expect(TREND_ATTRIBUTION_SECTION).toContain('「美股反彈→決定築底型態能否成立」')
  })

  it('標題放不下出處時不採用這類說法（#231）', () => {
    expect(TREND_ATTRIBUTION_SECTION).toContain('標題欄位寫不下出處時')
    expect(TREND_ATTRIBUTION_SECTION).toContain('不採用這類說法')
  })

  it('附不行與可以的對照例', () => {
    expect(TREND_ATTRIBUTION_SECTION).toContain('不行：「台股築底期追蹤」')
    expect(TREND_ATTRIBUTION_SECTION).toContain('可以：「媒體稱台股進入築底期」')
  })

  it('規則文字與大盤層級的對照例通過 shared 合規檢查', () => {
    expect(checkCompliance(TREND_ATTRIBUTION_SECTION)).toBeNull()
    expect(checkCompliance('台股築底期追蹤')).toBeNull()
    expect(checkCompliance('媒體稱台股進入築底期')).toBeNull()
    expect(checkCompliance('台股真的築底了嗎？')).toBeNull()
    expect(checkCompliance('美股反彈→決定築底型態能否成立')).toBeNull()
  })

  it('podcast 標題的不行例列在對照例裡（#231）', () => {
    expect(TREND_ATTRIBUTION_SECTION).toContain('「台股真的築底了嗎？」')
  })

  // 對照組：#217 的個股加走向詞檢查仍有作用，上面的放行不是檢查失效。
  it('同一句換成個股時仍被 shared 合規檢查擋下', () => {
    expect(checkCompliance('2330 進入築底期')).not.toBeNull()
  })

  // 延續追蹤線的提示原本舉「能源通膨追蹤：…」當 headline 寫法，11/30 主標正是「台股築底期追蹤：…」。
  it('synthesizer 的延續追蹤線提示不舉「X追蹤：」當 headline 範例，並指回這條規則', () => {
    const note = SYNTHESIZER_USER_TEXT.continuityNote
    expect(note).not.toContain('追蹤：')
    expect(note).toContain('「轉述走向說法要標出處」')
    expect(TREND_ATTRIBUTION_SECTION).toContain('# 轉述走向說法要標出處\n')
    expect(checkCompliance(note)).toBeNull()
  })
})
