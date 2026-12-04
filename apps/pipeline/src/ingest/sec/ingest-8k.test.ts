import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fetchSubmissionsThrottled, MIN_REQUEST_INTERVAL_MS } from './ingest-8k.js'

const fixture = JSON.parse(readFileSync(new URL('__fixtures__/submissions-8k.json', import.meta.url), 'utf-8')) as unknown

describe('fetchSubmissionsThrottled', () => {
  it('依序打每個 CIK，相鄰請求間隔讓每秒不超過 10 次', async () => {
    let clock = 0
    const calledAt: number[] = []
    const urls: string[] = []
    await fetchSubmissionsThrottled(['1045810', '320193', '2488'], {
      fetchJson: async (url) => {
        calledAt.push(clock)
        urls.push(url)
        return fixture
      },
      sleep: async (ms) => {
        clock += ms
      },
      now: () => clock,
    })
    expect(urls).toEqual([
      'https://data.sec.gov/submissions/CIK0001045810.json',
      'https://data.sec.gov/submissions/CIK0000320193.json',
      'https://data.sec.gov/submissions/CIK0000002488.json',
    ])
    expect(MIN_REQUEST_INTERVAL_MS).toBeGreaterThanOrEqual(100)
    for (let i = 1; i < calledAt.length; i++)
      expect((calledAt[i] ?? 0) - (calledAt[i - 1] ?? 0)).toBeGreaterThanOrEqual(MIN_REQUEST_INTERVAL_MS)
  })

  it('單一 CIK 失敗時其他 CIK 照抓，失敗另外回報', async () => {
    const result = await fetchSubmissionsThrottled(['1', '2'], {
      fetchJson: async (url) => {
        if (url.includes('CIK0000000001'))
          throw new Error('HTTP 404')
        return fixture
      },
      sleep: async () => {},
      now: () => 0,
    })
    expect(result.responses).toEqual([{ cik: '2', body: fixture }])
    expect(result.failed).toEqual([{ cik: '1', error: 'HTTP 404' }])
  })
})
