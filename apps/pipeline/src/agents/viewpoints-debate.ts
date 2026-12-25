import type { DebateMaterialArgs } from '../prompts/viewpoints-debate.prompt.js'
import type { SourcePool } from './number-sources.js'
import { checkCompliance } from '@suanomics/shared'
import { buildDebateMaterial, COUNTERPOINT_PROMPT } from '../prompts/viewpoints-debate.prompt.js'
import { VIEWPOINTS_DEBATE_USER_TEXT } from '../prompts/viewpoints-debate.user-content.js'
import { hasGarbledChars } from './_garbled-text.js'
import { callAgent } from './call-agent.js'
import { CostGateError } from './cost-gate.js'
import { sentencesOf } from './narrative-gap-sentences.js'
import { checkSentence } from './number-sources.js'
import { dropWrongRateSteps } from './rate-steps.js'
import { CounterpointsResponse } from './response-schemas.js'

export interface RunCounterpointsParams extends DebateMaterialArgs {
  // 當天不是模型寫的素材裡的數字，與 narrative-writer 用同一份；缺則不檢查。
  numberSources?: SourcePool
}

const POINTS_MAX = 4

function dropUnsourced(points: string[], pool: SourcePool): string[] {
  const checked = points.map(point => ({ point, numbers: sentencesOf(point).flatMap(s => checkSentence(s, pool).unsourced) }))
  const removed = checked.filter(c => c.numbers.length > 0)
  // 事件名與詳解的 narrative_unsourced_numbers 分開，詳解的刪句統計才不會混進反證。
  if (removed.length > 0)
    console.warn(JSON.stringify({ event: 'counterpoint_unsourced_numbers', removed }))
  return checked.filter(c => c.numbers.length === 0).map(c => c.point)
}

/**
 * 找出能反駁本日論點的反證，由強到弱，交給 narrative-writer 當素材。
 * 失敗或沒有合格的反證時回空陣列，文章照常產出；只有花費閘與帳務錯誤往外丟。
 */
export async function runCounterpoints(p: RunCounterpointsParams): Promise<string[]> {
  try {
    const { points } = await callAgent('viewpoints-debate', {
      systemPrompt: COUNTERPOINT_PROMPT,
      userContent: VIEWPOINTS_DEBATE_USER_TEXT.counterpointUserContent(buildDebateMaterial(p)),
    }, CounterpointsResponse)
    const clean = points
      .map(x => dropWrongRateSteps(x.trim(), p.marketSnapshot))
      .filter(x => x && checkCompliance(x) === null && !hasGarbledChars(x))
    const sourced = p.numberSources ? dropUnsourced(clean, p.numberSources) : clean
    // 反證沒寫進報告時成品看不出原因，由這筆紀錄分辨是沒產出還是全被濾掉。
    console.warn(JSON.stringify({ event: 'counterpoints', received: points.length, kept: sourced.length }))
    return sourced.slice(0, POINTS_MAX)
  }
  catch (err) {
    if (err instanceof CostGateError)
      throw err
    console.warn(`[viewpoints-debate] degrade reason=error err=${err instanceof Error ? err.message : String(err)}`)
    return []
  }
}
