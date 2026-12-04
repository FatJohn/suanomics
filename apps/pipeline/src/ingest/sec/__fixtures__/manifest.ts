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
      note: '欄位名照證管會 submissions API 的 filings.recent 平行陣列手寫，值是虛構的。User-Agent 定案前不打證管會，所以還沒有真實擷取；fixtures:check 的 User-Agent 沒宣告聯絡 email，對證管會會 403，url 留 null。',
    },
  ],
}
