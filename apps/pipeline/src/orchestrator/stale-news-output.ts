import { appendFile } from 'node:fs/promises'

function taipeiMinute(at: Date): string {
  return at.toLocaleString('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** 讓 daily.yml 的通知 job 知道新聞太舊；值直接放進 issue 內文。 */
export async function appendStaleNewsOutput(path: string | undefined, lastFetchedAt: Date | null): Promise<void> {
  if (!path)
    return
  const value = lastFetchedAt === null ? '沒有任何紀錄' : `${taipeiMinute(lastFetchedAt)}（台北時間）`
  await appendFile(path, `stale_news_last_fetch=${value}\n`)
}
