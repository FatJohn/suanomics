import { appendFile } from 'node:fs/promises'
import { LlmAccountError } from '../agents/cost-gate.js'

/** 讓 daily.yml 的通知 job 認得出帳務錯誤。寫檔失敗只 warn：run 已經失敗，原本的錯誤不能被蓋掉。 */
export async function appendAccountErrorOutput(path: string | undefined, err: unknown): Promise<void> {
  if (!path || !(err instanceof LlmAccountError))
    return
  try {
    await appendFile(path, 'llm_account_error=true\n')
  }
  catch (writeErr) {
    console.warn(JSON.stringify({ event: 'account_error_output_failed', message: writeErr instanceof Error ? writeErr.message : String(writeErr) }))
  }
}
