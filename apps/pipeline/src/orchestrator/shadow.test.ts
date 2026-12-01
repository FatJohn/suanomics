import type { BriefRunInputs } from './daily.js'
import type { ShadowDeps } from './shadow.js'
import { describe, expect, it, vi } from 'vitest'
import { CostGateError, DailyCostGate } from '../agents/cost-gate.js'
import { runInputsHash } from '../db/repos/shadow-briefs-repo.js'
import { EMPTY_MARKET_CONTEXT } from '../ingest/market-data/context.js'
import { NO_CORPUS_VARIANT, parseShadowArgs, requireDailyFeatureFlags, runShadow, shadowCostLimit, TITLE_RULE_OFF_VARIANT, TITLE_RULE_ON_VARIANT } from './shadow.js'

const DATE = '2026-11-19'
const NEWS = [1, 2].map(id => ({ id, title: `t${id}`, url: `u${id}`, text: 'x', publishedAt: null }))
const INPUTS: BriefRunInputs = {
  version: 1,
  editor: { news: NEWS, selection: null, storylineBlock: 'sb', continuityHint: 'ch' },
  market: { ...EMPTY_MARKET_CONTEXT, snapshotBlock: 'snap' },
}
const brief = { headline: 'H', summary: 'S' }

function fakeDeps(overrides: Partial<ShadowDeps> = {}): ShadowDeps {
  return {
    gate: new DailyCostGate(1),
    log: () => {},
    getSource: vi.fn(async () => ({ selectedNewsIds: [1, 2], runInputs: INPUTS as unknown })),
    getExisting: vi.fn(async () => null),
    generateBrief: vi.fn(async () => brief as never),
    saveShadow: vi.fn(async () => 9),
    ...overrides,
  }
}

describe('runShadow', () => {
  it('用正式報告的 run_inputs 關掉 corpus 重跑，存成 no-corpus 影子報告', async () => {
    const deps = fakeDeps()
    expect(await runShadow({ date: DATE, force: false }, deps)).toEqual({ status: 'complete', date: DATE, shadowId: 9 })
    const p = vi.mocked(deps.generateBrief).mock.calls[0]?.[0]
    expect(p).toMatchObject({ date: DATE, news: NEWS, market: INPUTS.market, retrieveCorpus: false })
    // #34 的 no-corpus 比較維持 #173 之前的行為：沒有 corpus 時套規則，只有標題的新聞會全部變線索。
    expect(p?.titleOnlyRule).toBe(false)
    expect(p?.editor).toEqual({ ...INPUTS.editor, storyline: null })
    expect(deps.saveShadow).toHaveBeenCalledWith(DATE, NO_CORPUS_VARIANT, [1, 2], brief, runInputsHash(INPUTS))
  })

  it('帳本的報告日設成該報告日', async () => {
    const gate = new DailyCostGate(1)
    const setReportDate = vi.spyOn(gate, 'setReportDate')
    await runShadow({ date: DATE, force: false }, fakeDeps({ gate }))
    expect(setReportDate).toHaveBeenCalledWith(DATE)
  })

  it('已有同一份輸入產的影子報告時略過，不呼叫 LLM', async () => {
    const deps = fakeDeps({ getExisting: vi.fn(async () => ({ id: 3, inputsHash: runInputsHash(INPUTS) })) })
    expect(await runShadow({ date: DATE, force: false }, deps)).toEqual({ status: 'skipped', reason: 'already-exists', date: DATE })
    expect(deps.generateBrief).not.toHaveBeenCalled()
  })

  it('正式報告重跑換了輸入時，舊影子報告不算數、照常重跑', async () => {
    const deps = fakeDeps({ getExisting: vi.fn(async () => ({ id: 3, inputsHash: 'stale' })) })
    expect((await runShadow({ date: DATE, force: false }, deps)).status).toBe('complete')
  })

  it('--force 時已有影子報告也重跑', async () => {
    const deps = fakeDeps({ getExisting: vi.fn(async () => ({ id: 3, inputsHash: runInputsHash(INPUTS) })) })
    expect((await runShadow({ date: DATE, force: true }, deps)).status).toBe('complete')
  })

  it('沒有 complete 的正式報告時失敗，不呼叫 LLM', async () => {
    const deps = fakeDeps({ getSource: vi.fn(async () => null) })
    await expect(runShadow({ date: DATE, force: false }, deps)).rejects.toThrow('沒有 complete')
    expect(deps.generateBrief).not.toHaveBeenCalled()
  })

  it.each([
    ['null', null],
    ['版本不符', { ...INPUTS, version: 2 }],
    ['缺 editor.news', { ...INPUTS, editor: {} }],
    ['缺 market', { version: 1, editor: INPUTS.editor }],
  ])('run_inputs %s 時失敗，不呼叫 LLM', async (_label, runInputs) => {
    const deps = fakeDeps({ getSource: vi.fn(async () => ({ selectedNewsIds: [1], runInputs })) })
    await expect(runShadow({ date: DATE, force: false }, deps)).rejects.toThrow('run_inputs')
    expect(deps.generateBrief).not.toHaveBeenCalled()
  })

  it('generateBrief 失敗時不寫影子報告', async () => {
    const deps = fakeDeps({ generateBrief: vi.fn(async () => Promise.reject(new Error('boom'))) })
    await expect(runShadow({ date: DATE, force: false }, deps)).rejects.toThrow('boom')
    expect(deps.saveShadow).not.toHaveBeenCalled()
  })
})

// #173：同一版程式比「只有標題的新聞不進推論」規則開與關，corpus 都照正式報告開著。
describe('runShadow 只有標題規則的兩個 variant', () => {
  it.each([
    [TITLE_RULE_OFF_VARIANT, false],
    [TITLE_RULE_ON_VARIANT, true],
  ] as const)('%s：corpus 開著、titleOnlyRule=%s，存在自己的 variant', async (variant, titleOnlyRule) => {
    const deps = fakeDeps()
    await runShadow({ date: DATE, force: false, variant }, deps)
    expect(vi.mocked(deps.generateBrief).mock.calls[0]?.[0]).toMatchObject({ retrieveCorpus: true, titleOnlyRule })
    expect(deps.getExisting).toHaveBeenCalledWith(DATE, variant)
    expect(deps.saveShadow).toHaveBeenCalledWith(DATE, variant, [1, 2], brief, runInputsHash(INPUTS))
  })

  it('跑新 variant 不讀也不寫同一天的 no-corpus 影子', async () => {
    const deps = fakeDeps()
    await runShadow({ date: DATE, force: false, variant: TITLE_RULE_ON_VARIANT }, deps)
    await runShadow({ date: DATE, force: false, variant: TITLE_RULE_OFF_VARIANT }, deps)
    const touched = [...vi.mocked(deps.getExisting).mock.calls, ...vi.mocked(deps.saveShadow).mock.calls].map(c => c[1])
    expect(touched).not.toContain(NO_CORPUS_VARIANT)
  })

  it('同一天已有 no-corpus 影子時，新 variant 不被判成已存在', async () => {
    const getExisting = vi.fn(async (_d: string, v: string) => (v === NO_CORPUS_VARIANT ? { id: 3, inputsHash: runInputsHash(INPUTS) } : null))
    const deps = fakeDeps({ getExisting })
    expect((await runShadow({ date: DATE, force: false, variant: TITLE_RULE_ON_VARIANT }, deps)).status).toBe('complete')
  })
})

describe('parseShadowArgs', () => {
  it('不帶 --variant 時是 no-corpus', () => {
    expect(parseShadowArgs(['--date', DATE])).toEqual({ date: DATE, force: false, variant: NO_CORPUS_VARIANT })
  })

  it('讀 --variant 與 --force', () => {
    expect(parseShadowArgs(['--date', DATE, '--variant', TITLE_RULE_ON_VARIANT, '--force'])).toEqual({ date: DATE, force: true, variant: TITLE_RULE_ON_VARIANT })
  })

  it('未知 variant 在呼叫 LLM 前就失敗', () => {
    expect(() => parseShadowArgs(['--date', DATE, '--variant', 'rule-on'])).toThrow(/variant/)
  })
})

describe('shadowCostLimit', () => {
  it('上限扣掉今天帳本已花的金額，影子報告與正式報告合計不超過每日上限', () => {
    expect(shadowCostLimit(3, 1.25)).toBeCloseTo(1.75)
    expect(shadowCostLimit(3, 0)).toBe(3)
  })

  it('今天已花到上限時在呼叫 LLM 前就失敗', () => {
    expect(() => shadowCostLimit(3, 3)).toThrow(CostGateError)
    expect(() => shadowCostLimit(3, 3.4)).toThrow(/已花/)
  })
})

describe('requireDailyFeatureFlags', () => {
  const ON = { ANALYST_CLAIMS_ENABLED: 'true', NARRATIVE_LEDGER_ENABLED: 'true' }

  it('兩個開關都是 true、AGENT_MODELS 未設或空時通過', () => {
    expect(() => requireDailyFeatureFlags(ON)).not.toThrow()
    expect(() => requireDailyFeatureFlags({ ...ON, AGENT_MODELS: '' })).not.toThrow()
  })

  it.each([
    ['ANALYST_CLAIMS_ENABLED 缺', { NARRATIVE_LEDGER_ENABLED: 'true' }, /ANALYST_CLAIMS_ENABLED/],
    ['NARRATIVE_LEDGER_ENABLED 不是 true', { ...ON, NARRATIVE_LEDGER_ENABLED: '1' }, /NARRATIVE_LEDGER_ENABLED/],
    ['兩個都缺', {}, /ANALYST_CLAIMS_ENABLED、NARRATIVE_LEDGER_ENABLED/],
    ['AGENT_MODELS 有值（daily.yml 沒設，正式報告用預設 model）', { ...ON, AGENT_MODELS: 'analyst-tier1:anthropic/x' }, /AGENT_MODELS/],
  ])('%s 時在呼叫 LLM 前就失敗', (_label, env, message) => {
    expect(() => requireDailyFeatureFlags(env)).toThrow(message)
  })
})
