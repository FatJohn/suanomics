import { checkCompliance, containsForbiddenPhrase, TW_STOCK_NAMES } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { ANALYST_TIER1_SYSTEM_PROMPT } from './analyst-tier1.prompt.js'
import { ANALYST_TIER2_SYSTEM_PROMPT } from './analyst-tier2.prompt.js'
import { DECOMPOSER_SYSTEM_PROMPT } from './decomposer.prompt.js'
import { EDITOR_SYSTEM_PROMPT } from './editor.prompt.js'
import { NARRATIVE_WRITER_SYSTEM_PROMPT, NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT } from './narrative-writer.prompt.js'
import { PODCAST_WRITER_SYSTEM_PROMPT } from './podcast-writer.prompt.js'
import { FORBIDDEN_PHRASES_LINE } from './source-authority.js'
import { SYNTHESIZER_SYSTEM_PROMPT } from './synthesizer.prompt.js'
import { THINKING_METHODS, THINKING_METHODS_SECTION } from './thinking-methods.js'

const METHOD_NAMES = [
  '拆開內部結構辨輪動或全面撤退',
  '逐層排除後鎖定剩下的風險',
  '先排除流行說法再找共同原因',
  '區分時間延後與需求消失',
  '把對立說法推到底再反駁',
  '拿歷史相似時期對照並找出不同',
  '拉長時間尺度重看當下',
  '證據不足就降低結論強度',
  '兩個規律打架就取折衷',
  '站在當事人誘因推演行為',
  '用實際交易或官方資料驗證傳聞',
  '找對照基準衡量數字大小',
  '指標不夠就補上第二個視角',
  '問股價已先反映到多遠',
  '同個機制反向推演副作用',
  '不確定時列情境找決定性變數',
  '用生活比喻落地抽象結論',
]

// TW_STOCK_NAMES 只有台股權值股，另列常見外國標的的中文名，擋方法段混進單一標的。
const FOREIGN_STOCK_NAMES = ['輝達', '蘋果', '特斯拉', '微軟', '谷歌', '亞馬遜', '超微', '英特爾', '博通', '美光', '高通', '艾司摩爾', '三星', '甲骨文', '波克夏']

const PROMPTS = {
  'analyst-tier1': ANALYST_TIER1_SYSTEM_PROMPT,
  'analyst-tier2': ANALYST_TIER2_SYSTEM_PROMPT,
  'decomposer': DECOMPOSER_SYSTEM_PROMPT,
  'synthesizer': SYNTHESIZER_SYSTEM_PROMPT,
  'editor': EDITOR_SYSTEM_PROMPT,
  'narrative-writer 日報': NARRATIVE_WRITER_SYSTEM_PROMPT,
  'narrative-writer 週報': NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT,
  'podcast-writer': PODCAST_WRITER_SYSTEM_PROMPT,
}

describe('思考方法段', () => {
  it('收錄全部方法，每條有方法名、做法與何時用', () => {
    expect(THINKING_METHODS.map(m => m.name)).toEqual(METHOD_NAMES)
    for (const m of THINKING_METHODS) {
      expect(THINKING_METHODS_SECTION).toContain(`### ${m.id} ${m.name}`)
      expect(THINKING_METHODS_SECTION).toContain(`- 做法：${m.description}`)
      expect(THINKING_METHODS_SECTION).toContain(`- 何時用：${m.whenToUse}`)
    }
  })

  it.each(Object.entries(PROMPTS))('%s 的 system prompt 帶思考方法段', (_agent, prompt) => {
    expect(prompt).toContain(THINKING_METHODS_SECTION)
    for (const name of METHOD_NAMES)
      expect(prompt).toContain(name)
  })

  it('通過 checkCompliance 與共用禁用語清單', () => {
    for (const line of THINKING_METHODS_SECTION.split('\n')) {
      expect(containsForbiddenPhrase(line).hit, line).toBe(false)
      expect(checkCompliance(line), line).toBeNull()
    }
    expect(checkCompliance(THINKING_METHODS_SECTION)).toBeNull()
  })

  // 方法段只放歸納後的做法：股號是數字、影片連結與英文標的名稱都是 ASCII，去掉方法編號後一個都不該有。
  it('不含阿拉伯數字（方法編號除外）、單一標的名稱、連結與逐字稿引句', () => {
    const body = THINKING_METHODS_SECTION.replace(/\bM\d{2}\b/g, '')
    expect(body).not.toMatch(/[0-9\uFF10-\uFF19]/)
    expect(body).not.toMatch(/[A-Z]/i)
    expect(body).not.toMatch(/[「」『』"“”]/)
    for (const name of [...TW_STOCK_NAMES, ...FOREIGN_STOCK_NAMES])
      expect(body).not.toContain(name)
  })

  // 方法段是推理檢查，不從持有者或買方的角度評好壞，免得模型順著寫出換句話說的投資建議。
  it('不以持有者或買賣方的立場評價走勢', () => {
    for (const word of ['持有', '買進', '賣出'])
      expect(THINKING_METHODS_SECTION).not.toContain(word)
  })

  it('decomposer 帶共用禁用語清單', () => {
    expect(DECOMPOSER_SYSTEM_PROMPT).toContain(FORBIDDEN_PHRASES_LINE)
  })
})
