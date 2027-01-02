import type { MarketBrief } from '@suanomics/shared'
import { FORBIDDEN_PHRASES } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { formatUserContent } from '../agents/narrative-writer.js'
import { SECTOR_MOVE_LINE } from './market-reading.js'
import { NARRATIVE_CLAIM_LEDGER_INSTRUCTION, NARRATIVE_WRITER_SYSTEM_PROMPT, NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT } from './narrative-writer.prompt.js'
import { FORBIDDEN_PHRASES_LINE } from './source-authority.js'

// 停接 Nasdaq 後快照沒有這兩個指數（#262、#266），範例寫它們會讓模型寫出沒有出處的數字。
describe('範例只用快照仍有的序列', () => {
  it.each([
    ['NARRATIVE_WRITER_SYSTEM_PROMPT', NARRATIVE_WRITER_SYSTEM_PROMPT],
    ['NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT', NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT],
    ['NARRATIVE_CLAIM_LEDGER_INSTRUCTION', NARRATIVE_CLAIM_LEDGER_INSTRUCTION],
  ])('%s 不提費城半導體指數與那斯達克綜合指數', (_name, prompt) => {
    expect(prompt).not.toMatch(/費城半導體|費半|那斯達克|納斯達克|那指|納指/)
  })
})

describe('跨日連續性節', () => {
  it('含跨日連續性節 + 三動作關鍵字', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('跨日連續性')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('接回昨天')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('相較昨日')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('兌現')
  })
  it('含誠實鐵律（禁硬連 / 稀疏日冷開場）', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('誠實鐵律')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('攀附')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('冷開場')
  })
})

describe('時間框架節', () => {
  it('含時間框架 + 禁止照抄來源今日 + 昨日', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('時間框架')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('禁止照抄')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('昨日')
  })
})

describe('時間框架節 台股對照表規則', () => {
  it('含對照表 + 台股 + 其他市場用發布時間', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('對照表')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('台股')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('發布時間')
  })
})

describe('narrative writer system prompt (主題式)', () => {
  it('不再強制逐則新聞一段', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).not.toContain('每則 news 一段')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).not.toContain('與輸入 newsId 數對齊')
  })
  it('含主題式 + 當日主軸 + 過場指示', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('當日主軸')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('主題段')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('承接')
  })
  it('保留合規鐵律', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('建議買')
  })
  it('指示每段務必完整句收尾', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('完整句')
  })
})

describe('具名數字紀律節', () => {
  it('含具名數字規則 + 禁推算/編造', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('具名數字')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('禁止自行推算')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('阿拉伯數字')
  })
})

describe('缺基期註記與落後標注分流', () => {
  it('缺基期原因可以寫進文章，落後標注仍是內部提示', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('無法計算年增率」這類缺基期註記是給讀者的事實、可以寫進文章')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('「落後 N 個交易日」這串標注**只是給你的內部提示、不要寫進文章**')
  })
})

describe('週末 prompt', () => {
  it('含本週回顧 + 下週前瞻結構關鍵字', () => {
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('本週回顧')
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('下週前瞻')
  })
  it('保留合規鐵律 + 具名數字（阿拉伯）紀律', () => {
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('建議買')
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('具名數字')
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('阿拉伯數字')
  })
})

describe('narrative writer weekday thesis spine + outlook', () => {
  it('intro 明確採用輸入本日論點立論', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('本日論點')
  })
  it('sections 須扣回本日論點（脊椎）', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('扣回')
  })
  it('outro 給觀察框架 + 下一個驗證點（前瞻）', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('觀察框架')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('下一個驗證點')
  })
  it('保留合規鐵律與具名數字紀律', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('建議買')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('阿拉伯數字')
  })
  it('前瞻用語不得引入 FORBIDDEN_PHRASES', () => {
    const outsideList = NARRATIVE_WRITER_SYSTEM_PROMPT.replaceAll(FORBIDDEN_PHRASES_LINE, '')
    for (const bad of FORBIDDEN_PHRASES)
      expect(outsideList).not.toContain(bad)
  })
  it('weekend prompt 未被動到（仍含下週前瞻）', () => {
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('下週前瞻')
  })
})

describe('時間框架節 總括泛稱禁令 (2026-07-31)', () => {
  // baseline 實跑顯示 intro/section/outro 三處都中招、且 outro 冒出「今日市場」
  // 這個 intro 以外的變體。規則層本身刻意拆寫成「「今日」或「今天」搭配…」、不含這些連續
  // 字串。
  //
  // 已知限制（review 揭露、刻意接受）：這是**封閉清單**、只擋得住列出的組合。它防的是
  // 「後人把規則寫直白」與「few-shot 又冒出同款措辭」，不是 LLM 產出層的守衛——產出層
  // 靠規則本身的通則陳述 + narrative-smoke 人工看。真正的回歸偵測缺口。
  it('weekday prompt 全文不含總括泛稱', () => {
    const banned = [
      '今日盤面',
      '今天盤面',
      '今日大盤',
      '今天大盤',
      '今日市場',
      '今天市場',
      '今日行情',
      '今天行情',
      '今日台股',
      '今天台股',
    ]
    for (const word of banned)
      expect(NARRATIVE_WRITER_SYSTEM_PROMPT).not.toContain(word)
  })

  it('含前瞻框架用語（改規則時不得把 few-shot 落下）', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('今日觀察主軸')
  })

  // review 揭露的繞道：editor 產的 dailyThesis 輸出空間可能自帶總括泛稱
  // （`editor-output.test.ts` 的 fixture 就是「…是今日台股結構性關注升溫的核心」），
  // 而 narrative 被指示「明確採用輸入本日論點」——不擋就會原樣照抄繞過本修復。
  it('明確要求改寫自帶總括泛稱的本日論點（堵 editor thesis 繞道）', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('改寫掉再用')
  })

  it('週末 prompt 不受本次改動影響（仍有既有的今日/今天禁令）', () => {
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('不要用「今日/今天」')
  })
})

// 脊椎指示把「扣回本日論點」寫成可照抄的宣告句型、模型跟著 few-shot 逐字
// 複誦到 production（「收束回本日論點」「這正支撐了本日論點所說的」等）。規則節本身**允許**
// 出現這些句子（它們在規則節是負面示例、用來告訴模型不要這樣寫），所以只鎖定 few-shot 範圍、
// 不能對整份 prompt 做 not.toContain——那樣規則節裡的負面示例反而會讓測試自己紅。
describe('段落收尾式宣告句已從 few-shot 移除', () => {
  const shots = NARRATIVE_WRITER_SYSTEM_PROMPT.split('# 範例（few-shot）')[1] ?? ''

  it('few-shot 不含已知的模板宣告句', () => {
    const banned = ['收束回本日論點', '這正支撐了本日論點', '這一段把本日論點', '順著本日論點的邏輯']
    for (const phrase of banned)
      expect(shots).not.toContain(phrase)
  })

  // ★ 斷言鎖的是**散文裡的指代**（`如本日論點所述`），不是「本日論點」四個字。
  // 只斷言四個字時，few-shot 的輸入示例標題「## 本日論點：」會讓它永遠綠——把 intro 裡
  // 唯一那句正常指代整句刪掉仍然全綠（2026-09-08 驗收實測），等於這條邊界沒有防線。
  it('few-shot 的輸出示例仍保留「本日論點」的正常指代（沒有把指代整段砍掉）', () => {
    expect(shots).toContain('如本日論點所述')
  })

  // 同一條指示有第二個現場：user content 在 dailyThesis 有值時也會給一句脊椎指示。
  // 兩邊措辭不一致時，離模型更近的 user content 會把模板句拉回來，而 system prompt 的
  // 測試全綠、沒有人會被告知（同一句規則被分別維護在兩處、只改一處的典型疏漏）。
  it('user content 的脊椎指示不給可照抄的宣告動詞', () => {
    const userContent = formatUserContent({
      brief: { headline: 'h', summary: 's', citations: [] } as unknown as MarketBrief,
      analystOutputs: [],
      news: [],
      citations: [],
      briefDate: '2026-09-08',
      dailyThesis: '今日主線是 X。',
    }, false)
    expect(userContent).toContain('本日論點')
    expect(userContent).not.toContain('收束回它')
    expect(userContent).not.toContain('扣回它')
  })
})

// 讀者面「一句話結論」（reader-redesign C 方案的三裝置之一）
describe('takeaway 一句話結論', () => {
  it('平日 prompt 要求每段產一句自足的結論句', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('takeaway')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('自足')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('過場句')
  })
  it('平日 prompt 的 schema 區塊列出 takeaway', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('"takeaway"')
  })
  it('平日 prompt 的 few-shot 兩段都示範 takeaway（指示與範例必須同步、否則範例的錨定力會壓過指示）', () => {
    const shots = NARRATIVE_WRITER_SYSTEM_PROMPT.split('# 範例（few-shot）')[1] ?? ''
    expect(shots.split('"takeaway"').length - 1).toBe(2)
  })
  it('週末 prompt 同樣要求 takeaway 並列進 schema', () => {
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('takeaway')
    expect(NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT).toContain('"takeaway"')
  })
})

// #282：舊指示的「3 段最自然」加全文字數下限算下來就是三段，素材不夠時會湊段數。
describe('段數由站得住的主線決定', () => {
  const PROMPTS = [['平日', NARRATIVE_WRITER_SYSTEM_PROMPT], ['週末', NARRATIVE_WRITER_WEEKEND_SYSTEM_PROMPT]] as const

  it.each(PROMPTS)('%s prompt 沒有偏好的段數與全文字數下限', (_, prompt) => {
    expect(prompt).not.toMatch(/3 段最自然|1500|2500|2-4 段|2-3 個/)
    expect(prompt).toContain('不為了湊段數或字數加段')
  })

  it('撐不起一段的新聞不寫，範例也示範略過一則', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('線索')
    const shots = NARRATIVE_WRITER_SYSTEM_PROMPT.split('# 範例（few-shot）')[1] ?? ''
    const [input, output] = shots.split('## 輸出示例')
    expect(input).toContain('n-visa')
    expect(output?.split('```')[0]?.match(/"relatedNewsIds": \[.*\]/g)?.join('')).not.toContain('n-visa')
  })

  it('user content 的主軸指示不要求固定段數', () => {
    const base = { brief: { headline: 'h', summary: 's', citations: [] } as unknown as MarketBrief, analystOutputs: [], news: [], citations: [], briefDate: '2026-12-22' }
    for (const p of [base, { ...base, mainThemes: ['主軸'] }])
      expect(formatUserContent(p, false)).toContain('不湊段數')
  })
})

describe('反證寫進它反駁的段落，結尾寫改判條件', () => {
  it('要求至少採用一則、寫在同一段，不另開反方段', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('## 反證素材')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('至少採用一則')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('不另開一段')
  })

  it('outro 要寫目前的判斷與改判條件', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('目前的判斷')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('改判條件')
  })
})

// 2026-12-23 的新舊版比較：分析句尾接了「素材未涵蓋」，整句被缺口句檢查刪掉，產業分析跟著消失。
describe('分析句不帶素材缺口，結論強度前後一致', () => {
  const shots = NARRATIVE_WRITER_SYSTEM_PROMPT.split('# 範例（few-shot）')[1] ?? ''

  it('要求保留產業傳導，且不把缺口接在分析句後面', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('整句會被系統刪掉')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('優先寫出輸入已有的台股產業傳導')
  })

  it('intro、heading、takeaway 不得比 body 肯定', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('不得比 body 肯定')
  })

  it('範例不預告段數，導讀與結論句也不寫 body 已打折的「整條」', () => {
    const output = shots.split('## 輸出示例')[1] ?? ''
    expect(output).not.toContain('以下兩個主題')
    for (const m of output.matchAll(/"(?:intro|heading|takeaway)": "([^"]*)"/g))
      expect(m[1]).not.toContain('整條')
  })

  it('沒有共同影響管道的新聞不併成一段', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('共用同一個具體的影響管道')
  })
})

// 2026-12-21～23 的比較：日銀、簽證、晶片管制被併成一段且沒有台股落點；淨空縮小卻寫成「續增」；
// 指數上漲被當成「政策沒有壓力」的證據。
describe('主題段要有台股落點，判斷與改判條件逐項對應', () => {
  it('說不出台股影響的國際新聞不寫進正文，主軸撐不起一段時也不湊併', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('影響哪個台股產業或台股的資金條件')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).not.toContain('可以合併或不寫')
    const base = { brief: { headline: 'h', summary: 's', citations: [] } as unknown as MarketBrief, analystOutputs: [], news: [], citations: [], briefDate: '2026-12-22' }
    expect(formatUserContent({ ...base, mainThemes: ['主軸'] }, false)).toContain('說不出台股影響的主軸不寫')
  })

  it('同一判斷全文強度一致、增減方向對得上數字、不用指數漲跌推論消息的影響', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('同一個判斷在 intro、heading、takeaway、body、outro 的強度要一致')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('對照前值與現值')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('不能用來證明某個消息有沒有影響')
  })

  it('改判條件一項只對一個判斷，並寫出變化方向', () => {
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('一項條件只對應一個')
    expect(NARRATIVE_WRITER_SYSTEM_PROMPT).toContain('「細節揭露」「出現實質變化」')
  })
})

// #287：下面的例子都是上一段那些規則已經寫進 prompt 之後的產出，所以補的是規則沒講到的情況。
describe('盤面與央行段落的產業落點（#287）', () => {
  const P = NARRATIVE_WRITER_SYSTEM_PROMPT

  it('產業要有素材寫明的管道，類股漲跌不能代替管道', () => {
    expect(P).toContain('# 盤面與央行段落的產業落點')
    expect(P).toContain('管道只能取自 analyst 結果、新聞或引用來源')
    expect(P).toContain('找不到管道就只寫資金條件、不點名受影響的產業')
    expect(P).toContain(SECTOR_MOVE_LINE)
  })

  // 12/22：「對台股的傳導目前看不到具體事實」整段留在正文，因為散文風格節允許「目前還看不出…」。
  it('自己寫明看不出台股影響的新聞整則刪掉，「目前還看不出」只限判斷的一部分', () => {
    expect(P).toContain('把那則新聞整個刪掉、不留下說明句')
    expect(P).toContain('只限已經寫出台股影響的新聞')
  })

  // 12/22 小標「政策變數尚未壓抑盤面」。
  it('小標、結論句與結尾也不拿指數或類股漲跌推論消息的影響', () => {
    expect(P).toContain('「政策變數尚未壓抑盤面」')
  })

  it('漲跌不能否定前一天的說法，靠漲跌反駁消息影響的反證不採用', () => {
    expect(P).toContain('前一天追蹤的說法也不能用指數漲跌判定成立或被推翻')
    expect(P).toContain('用指數或類股漲跌反駁消息影響的反證不採用')
  })

  it('尚無可檢驗資料、曝險看不出來的支線也刪掉', () => {
    expect(P).toContain('「尚無可檢驗資料」「曝險看不出來」')
  })

  // 12/29 影子報告：古巴自成一段，台股落點只有「若擴大」加上「曝險看不出來」，還拿歐股收漲說衝擊較小。
  it('只靠「若事件擴大」才碰得到台股的新聞撐不起一段，海外股市漲跌也不能證明衝擊大小', () => {
    expect(P).toContain('要等事件擴大才碰得到台股')
    expect(P).toContain('海外股市也一樣')
  })

  // 12/21 結尾：揭露 OpenAI 貸款的金額、利率，信貸壓力的判斷就會增強。
  it('資訊揭露本身不算改判條件', () => {
    expect(P).toContain('資訊被揭露本身不代表壓力變大或變小')
    expect(P).toContain('信貸壓力的判斷就要下修')
  })
})
