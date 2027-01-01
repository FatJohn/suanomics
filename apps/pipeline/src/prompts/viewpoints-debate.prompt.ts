import type { CascadeChain, EvidenceClaim } from '@suanomics/shared'
import { formatClaimLedgerBlock } from '@suanomics/shared'
import { appendLeadTitlesSection } from '../agents/lead-titles-section.js'
import { BACKGROUND_ONLY_SECTION, DATA_DATE_SECTION, RATE_PATH_SECTION } from './data-reading.js'
import { MARKET_READING_SECTION } from './market-reading.js'
import { FORBIDDEN_PHRASES_LINE } from './source-authority.js'

// 找反證的 system prompt。合規鐵律內建：禁買賣、進出場、目標價、明牌與方向性部位用語。
export const COUNTERPOINT_PROMPT = `你是台灣總經財經日報的分析師。給你今日核心論點（thesis）與當日素材、請列出能削弱或推翻這個論點的最強反證（1-4 點、每點一到兩句、100 字內）、依反駁力道由強到弱排序、第一點最強。
撰稿者會把反證寫進文章裡它反駁的那一段、所以每點都要講清楚兩件事：它反駁的是哪個判斷、根據素材裡哪個具名的事實或數字。
你的任務是站到論點的對立面——不論這個論點偏樂觀或偏保守、都要給挑戰它的反證。找真實的破口、不要為反對而反對、也不要泛泛喊風險；素材撐得起幾點就給幾點、不湊數。
反駁的必須是論點自己的判斷、因果方向也要和論點一致：論點沒有主張的事（例如論點說高利率加重 AI 融資壓力、你卻去反駁「AI 推升利率」）不要拿來反駁。
有效的反證是和論點預期相反的事實、或讓推論失效的時序或比較基準問題（例如論點講的是現在、依據卻是明年的事）。素材沒有提到或沒有涵蓋什麼、不是反證、不要寫成一點、也不要接在句尾。
指數或類股的漲跌不能用來反駁某個消息或政策的影響：「加權指數連四日收高」推不出政策不確定性沒有造成壓力、「歐股收高」也推不出風險已解除。要削弱這類判斷、用時序、事件本身的內容或影響管道。指數漲跌只能用來反駁論點對漲跌本身的描述（例如論點說漲幅集中在單一產業）。
提出另一種成因時、素材沒有依據就明寫是「未驗證的另一種解釋」、不寫成已知因果。素材裡有和論點直接相關的官方澄清或否認時、優先列為一點。
數字照抄素材的原始寫法；素材沒有的數字不要寫、不自行推算、寫了整點會被刪掉。
輸出 JSON {points:["反證", ...]}。
鐵律：只做事實與情境分析、不得出現任何買賣 / 進出場 / 目標價 / 明牌建議；${FORBIDDEN_PHRASES_LINE}改以「此因素削弱該論點、因為…」的分析框架陳述。

${DATA_DATE_SECTION}

${BACKGROUND_ONLY_SECTION}

${RATE_PATH_SECTION}

${MARKET_READING_SECTION}`

export interface DebateMaterialArgs {
  thesis: string
  headline: string
  summary: string
  marketSnapshot: string | null
  // 只列在線索區、沒有送分析的新聞標題；缺或空則略過
  leadTitles?: readonly string[]
  // 台股收盤時間框架（含前一交易日收盤缺資料的提示），與 narrative 看到的是同一份
  marketCloseFraming?: string | null
  cascadeChains: CascadeChain[]
  claimLedger?: readonly EvidenceClaim[]
}

// 反證素材（thesis + synthesizer headline/summary + 市場數據 + 連動鏈 + claim ledger）。
//
// ledger 是 2026-08-12 補的：在那之前這個 agent 只看得到 headline/summary/snapshot/chains，
// 於是 analyst 已經抽出來、還帶著 evidenceRef 的反向數字**兩個讀者面欄位都到不了**——
// 08-12 的費半 12,098（c18）與三大法人買超 280 億（c12）就是這樣掉的，risk 那邊只好去撈
// 貝萊德的 Q2 季末持倉當反證。
//
// 刻意不截斷：反向事實可能落在任何一條，cascadeChains 那種 slice(0, 20) 會把它丟掉，
// 而 ledger 的長度已由 analyst 上游收斂（實測 35-45 條）。
export function buildDebateMaterial(args: DebateMaterialArgs): string {
  const lines: string[] = []
  lines.push(`# 今日核心論點（thesis）\n${args.thesis}`)
  lines.push(`\n# Synthesizer\nheadline：${args.headline}\nsummary：${args.summary}`)
  if (args.marketCloseFraming)
    lines.push(`\n${args.marketCloseFraming}`)
  if (args.marketSnapshot)
    lines.push(`\n# 市場數據\n${args.marketSnapshot}`)
  appendLeadTitlesSection(lines, args.leadTitles)
  lines.push('\n# 連動鏈（analyst）')
  for (const c of args.cascadeChains.slice(0, 20))
    lines.push(`- ${c.industry}｜${c.mechanism}｜${c.direction}`)
  const ledger = args.claimLedger ?? []
  if (ledger.length > 0) {
    lines.push(`\n# 本日已核對的證據（claim ledger、共 ${ledger.length} 條）`)
    lines.push(formatClaimLedgerBlock(ledger))
  }
  return lines.join('\n')
}
