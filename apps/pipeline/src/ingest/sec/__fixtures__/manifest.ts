import type { FixtureManifest } from '../../fixtures/manifest.js'

export const secFixtures: FixtureManifest = {
  baseUrl: import.meta.url,
  label: 'sec-8k',
  entries: [
    {
      file: 'submissions-8k.json',
      kind: 'json',
      origin: 'synthetic',
      url: null,
      transform: 'hand-written',
      note: '照 submissions-nvda-captured.json 的欄位手寫的邊界案例（8-K/A、缺項目、缺主文件），值是虛構的。',
    },
    {
      file: 'submissions-nvda-captured.json',
      kind: 'json',
      origin: 'captured',
      url: 'https://data.sec.gov/submissions/CIK0001045810.json',
      capturedAt: '2026-12-05',
      transform: 'truncated',
      note: 'filings.recent 每個陣列只留前 20 筆，頂層只留 cik、entityType、name、tickers、filings。fixtures:check 的 User-Agent 沒宣告聯絡 email，證管會會回 403，這份要用 SEC_USER_AGENT 手動重抓。',
    },
  ],
}
