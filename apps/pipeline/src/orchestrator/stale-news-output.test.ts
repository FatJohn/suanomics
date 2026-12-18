import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appendStaleNewsOutput } from './stale-news-output.js'

function outputFile(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'gh-output-')), 'out')
  writeFileSync(path, 'before=1\n')
  return path
}

describe('appendStaleNewsOutput', () => {
  it('附加最近一次抓新聞的台北時間', async () => {
    const path = outputFile()
    await appendStaleNewsOutput(path, new Date('2026-12-17T14:40:05Z'))
    expect(readFileSync(path, 'utf8')).toBe('before=1\nstale_news_last_fetch=2026-12-17 22:40（台北時間）\n')
  })

  it('沒有紀錄時也要寫，通知 job 靠非空值觸發', async () => {
    const path = outputFile()
    await appendStaleNewsOutput(path, null)
    expect(readFileSync(path, 'utf8')).toBe('before=1\nstale_news_last_fetch=沒有任何紀錄\n')
  })

  it('不在 Actions 裡就不寫', async () => {
    await expect(appendStaleNewsOutput(undefined, null)).resolves.toBeUndefined()
  })
})
