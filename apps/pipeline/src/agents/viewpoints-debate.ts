import type { CascadeChain, EvidenceClaim, Viewpoints } from '@suanomics/shared'
import type { DebateSection } from '../prompts/viewpoints-debate.prompt.js'
import type { LlmCallRecord } from './call-agent.js'
import { checkCompliance, stripViolatingProse, ViewpointsSchema } from '@suanomics/shared'
import {
  buildDebateMaterial,
  NET_READ_PROMPT,
  RISK_PROMPT,
  SUPPORT_PROMPT,
} from '../prompts/viewpoints-debate.prompt.js'
import { VIEWPOINTS_DEBATE_USER_TEXT } from '../prompts/viewpoints-debate.user-content.js'
import { hasGarbledChars } from './_garbled-text.js'
import { truncateAtSentence } from './_truncate.js'
import { callAgent } from './call-agent.js'
import { CostGateError } from './cost-gate.js'
import { dropWrongRateSteps } from './rate-steps.js'
import { ViewpointsNetReadResponse, ViewpointsPointsResponse } from './response-schemas.js'
import { resolveSectionRef } from './viewpoint-refs.js'

export interface RunViewpointsDebateParams {
  thesis: string
  headline: string
  summary: string
  marketSnapshot: string | null
  // 只列在線索區、沒有送分析的新聞標題；缺或空則略過
  leadTitles?: readonly string[]
  marketCloseFraming?: string | null
  cascadeChains: CascadeChain[]
  // analyst 已核對過的證據；缺席時辯論只剩 headline/summary/snapshot/chains，
  // 反向數字會兩個讀者面欄位都到不了
  claimLedger?: readonly EvidenceClaim[]
  // narrative 的詳解段落；缺席或空陣列時論點不帶段落參照
  sections?: readonly DebateSection[]
  onCallRecord?: (r: LlmCallRecord) => void
}

const POINTS_MAX = 4
const NET_READ_MIN = 120
const NET_READ_MAX = 360
const ENDS_AT_SENTENCE = /[。！？][」』）"]*$/

// 超長時截到句界，保住整個區塊。prompt 要求結論寫在最前面，被截掉的是後段條件。
// 找不到合格句界就原樣回傳交給 schema 擋：truncateAtSentence 此時會硬切，半句話不該上讀者面。
function fitNetRead(s: string): string {
  if (s.length <= NET_READ_MAX)
    return s
  const cut = truncateAtSentence(s, NET_READ_MAX, NET_READ_MIN)
  return typeof cut === 'string' && ENDS_AT_SENTENCE.test(cut) ? cut : s
}

// 模型偶爾多給（2026-11-27 risk 給 5 條，#133），多一條就讓整包過不了 schema。
// 保留前 4 條：prompt 沒要求依強弱排序，程式無從判斷哪條最弱；為少見的超量丟掉整包更糟。
function capPoints<T>(side: 'support' | 'risk', points: T[]): T[] {
  if (points.length <= POINTS_MAX)
    return points
  console.warn(`[viewpoints-debate] points.truncated side=${side} kept=${POINTS_MAX} dropped=${points.length - POINTS_MAX}`)
  return points.slice(0, POINTS_MAX)
}

// 所有 reader-facing viewpoints 文字拼成一字串、供 checkCompliance 掃描
function viewpointsText(v: Viewpoints): string {
  return [...v.supportPoints, ...v.riskPoints, v.netRead].join('\n')
}

// bounded debate：support ‖ risk（平行各一輪）→ net-read 收斂 → 合規 gate。
// 任一步失敗 / 違規 / 不合 schema → 回 null（graceful degrade、brief 照常出稿、不阻擋）。
export async function runViewpointsDebate(
  p: RunViewpointsDebateParams,
): Promise<Viewpoints | null> {
  try {
    const base = {
      thesis: p.thesis,
      headline: p.headline,
      summary: p.summary,
      marketSnapshot: p.marketSnapshot,
      ...(p.leadTitles ? { leadTitles: p.leadTitles } : {}),
      ...(p.marketCloseFraming ? { marketCloseFraming: p.marketCloseFraming } : {}),
      cascadeChains: p.cascadeChains,
      ...(p.claimLedger ? { claimLedger: p.claimLedger } : {}),
    }
    // net-read 不標段落，段落本文只給 support／risk。
    const material = buildDebateMaterial({ ...base, ...(p.sections ? { sections: p.sections } : {}) })
    const netReadMaterial = buildDebateMaterial(base)
    const onCall = p.onCallRecord
    const opt = onCall ? { onCallRecord: onCall } : {}

    const [support, risk] = await Promise.all([
      callAgent('viewpoints-debate', { systemPrompt: SUPPORT_PROMPT, userContent: VIEWPOINTS_DEBATE_USER_TEXT.supportUserContent(material) }, ViewpointsPointsResponse, {
        ...opt,
      }),
      callAgent('viewpoints-debate', { systemPrompt: RISK_PROMPT, userContent: VIEWPOINTS_DEBATE_USER_TEXT.riskUserContent(material) }, ViewpointsPointsResponse, {
        ...opt,
      }),
    ])

    // 句級降級（取代整包 all-or-nothing）：逐點濾除違規 point、netRead 逐句 strip 違規句。
    // 一個方向詞不再讓整個 viewpoints 消失；清乾淨後才驗 schema。
    //
    // 亂碼與合規並列在同一道濾網：2026-08-12 的 A/B 觀察到模型偶爾整句吐出被替換掉的字元
    // （`成由攥䍕挧攥萱刑甘成甥、嘐瀕外資售日買超台股達903.08億元`），而 compliance gate
    // 與 schema 都會放行。見 `_garbled-text.ts`。
    const clean = (pt: string): boolean => checkCompliance(pt) === null && !hasGarbledChars(pt)
    const sectionCount = p.sections?.length ?? 0
    // 論點與段落號成對過濾，丟掉違規點時它的參照一起走，兩個陣列才對得齊。
    const keep = (points: { text: string, section: number | null }[]) => points
      .map(x => ({ text: dropWrongRateSteps(x.text.trim(), p.marketSnapshot), section: resolveSectionRef(x.section, sectionCount) }))
      .filter(x => x.text && clean(x.text))
    // 先濾後截：被濾掉的違規點不該佔名額。
    const supportKept = capPoints('support', keep(support.points))
    const riskKept = capPoints('risk', keep(risk.points))
    // net-read 只看濾過、截過的論點，netRead 才不會引用讀者看不到的那條。
    const netReadOut = await callAgent('viewpoints-debate', { systemPrompt: NET_READ_PROMPT, userContent: VIEWPOINTS_DEBATE_USER_TEXT.netReadUserContent(netReadMaterial, supportKept.map(x => x.text), riskKept.map(x => x.text)) }, ViewpointsNetReadResponse, {
      ...opt,
    })

    const candidate = {
      supportPoints: supportKept.map(x => x.text),
      riskPoints: riskKept.map(x => x.text),
      ...(sectionCount > 0 ? { supportRefs: supportKept.map(x => x.section), riskRefs: riskKept.map(x => x.section) } : {}),
      // 先 strip 再截：違規句移除後可能已在上限內，順序反過來會多切掉合規內容。
      netRead: fitNetRead(stripViolatingProse(dropWrongRateSteps(netReadOut.netRead.trim(), p.marketSnapshot))),
    }
    // netRead 是單一段連續文字、沒有「丟掉壞的那一點」這個選項；亂碼就整包 degrade。
    // brief 照常出稿（少了 viewpoints 區塊），比讓亂碼上讀者面好。
    if (hasGarbledChars(candidate.netRead)) {
      console.warn('[viewpoints-debate] degrade reason=garbled-netread')
      return null
    }
    // strip 後若不足門檻（support/risk 各 <2、或 netRead <120）→ schema 擋下 → degrade null。
    const parsed = ViewpointsSchema.safeParse(candidate)
    if (!parsed.success) {
      console.warn(`[viewpoints-debate] degrade reason=schema-invalid issues=${JSON.stringify(parsed.error.issues).slice(0, 800)}`)
      return null
    }
    // 逐點/逐句 strip 後理應全 clean；防禦性複查跨點/跨句 proximity 殘留。
    const violation = checkCompliance(viewpointsText(parsed.data))
    if (violation) {
      console.warn(`[viewpoints-debate] degrade reason=compliance violation=${violation.violation} matched=${violation.matched}`)
      return null
    }
    return parsed.data
  }
  catch (err) {
    if (err instanceof CostGateError)
      throw err
    console.warn(`[viewpoints-debate] degrade reason=error err=${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}
