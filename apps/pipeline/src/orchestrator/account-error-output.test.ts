import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { CostGateError, DailyCostLimitExceededError, LlmAccountError } from '../agents/cost-gate.js'
import { appendAccountErrorOutput } from './account-error-output.js'

function outputFile(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'gh-output-')), 'out')
  writeFileSync(path, 'before=1\n')
  return path
}

describe('appendAccountErrorOutput', () => {
  it('帳務錯誤時附加 llm_account_error=true', async () => {
    const path = outputFile()
    await appendAccountErrorOutput(path, new LlmAccountError('HTTP 401'))
    expect(readFileSync(path, 'utf8')).toBe('before=1\nllm_account_error=true\n')
  })

  it.each([
    ['一般錯誤', new Error('db down')],
    ['花費閘錯誤', new CostGateError('x')],
    ['花費上限', new DailyCostLimitExceededError(1, 1)],
    ['非 Error', 'LlmAccountError'],
  ])('%s不寫', async (_label, err) => {
    const path = outputFile()
    await appendAccountErrorOutput(path, err)
    expect(readFileSync(path, 'utf8')).toBe('before=1\n')
  })

  it('不在 Actions 裡就不寫', async () => {
    await expect(appendAccountErrorOutput(undefined, new LlmAccountError('x'))).resolves.toBeUndefined()
  })

  it('寫不進去只 warn，不蓋掉原本的錯誤', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(appendAccountErrorOutput('/nonexistent/out', new LlmAccountError('x'))).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
