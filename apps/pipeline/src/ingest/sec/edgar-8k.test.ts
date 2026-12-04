import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assertSecUserAgent, filingUrl, parse8kFilings, submissionsUrl } from './edgar-8k.js'

const fixture = JSON.parse(readFileSync(new URL('__fixtures__/submissions-8k.json', import.meta.url), 'utf-8')) as unknown
const captured = JSON.parse(readFileSync(new URL('__fixtures__/submissions-nvda-captured.json', import.meta.url), 'utf-8')) as unknown

describe('parse8kFilings', () => {
  it('只留窗內、有申報項目的 8-K，項目編號拆成陣列', () => {
    const filings = parse8kFilings(fixture, new Set(['1045810']), '2026-11-27')
    expect(filings).toEqual([
      {
        cik: '1045810',
        companyName: 'NVIDIA CORP',
        accessionNumber: '0001045810-26-000101',
        form: '8-K',
        items: ['2.02', '9.01'],
        filingDate: '2026-12-03',
        acceptedAt: new Date('2026-12-03T16:05:12.000Z'),
        title: '8-K - NVIDIA CORP',
        url: 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000101/nvda-20261202.htm',
      },
    ])
  })

  it('8-K/A 與缺主文件的申報不收', () => {
    const accessions = parse8kFilings(fixture, new Set(['1045810']), '2026-11-27').map(f => f.accessionNumber)
    expect(accessions).not.toContain('0001045810-26-000097')
    expect(accessions).not.toContain('0001045810-26-000096')
  })

  it('回應的 CIK 不在清單內時一筆都不回', () => {
    expect(parse8kFilings(fixture, new Set(['320193']), '2026-11-01')).toEqual([])
  })

  it('清單 CIK 前面補零也比得到', () => {
    expect(parse8kFilings(fixture, new Set(['0001045810']), '2026-11-27')).toHaveLength(1)
  })

  it('真實擷取的回應：CIK 帶前導零、時間是 UTC、項目逗號分隔', () => {
    const filings = parse8kFilings(captured, new Set(['1045810']), '2026-11-01')
    expect(filings.map(f => [f.filingDate, f.items])).toEqual([
      ['2026-11-23', ['5.02', '9.01']],
      ['2026-11-17', ['2.02', '9.01']],
      ['2026-11-12', ['5.02', '9.01']],
    ])
    // 申報 index 頁的 Accepted 是美東 2026-11-17 16:20:51，等於 UTC 21:20:51。
    expect(filings[1]?.acceptedAt.toISOString()).toBe('2026-11-17T21:20:51.000Z')
    expect(filings[1]?.url).toBe('https://www.sec.gov/Archives/edgar/data/1045810/000104581026000088/nvda-20261117.htm')
  })

  it('形狀不對時丟錯，不靜默回空', () => {
    expect(() => parse8kFilings({ cik: '1', name: 'x' }, new Set(['1']), '2026-11-01')).toThrow()
  })
})

describe('assertSecUserAgent', () => {
  it('名稱加聯絡 email 通過', () => {
    expect(assertSecUserAgent('suanomics ops@example.com')).toBe('suanomics ops@example.com')
  })
  it.each([undefined, '', '   ', 'suanomics', 'ops@example.com', 'suanomics ops@'])('拒絕 %j', (raw) => {
    expect(() => assertSecUserAgent(raw)).toThrow(/SEC_USER_AGENT/)
  })
})

describe('url', () => {
  it('submissions 端點的 CIK 補滿 10 位', () => {
    expect(submissionsUrl('320193')).toBe('https://data.sec.gov/submissions/CIK0000320193.json')
  })
  it('文件連結用不補零的 CIK 與去掉連字號的 accession', () => {
    expect(filingUrl('0000320193', '0000320193-26-000001', 'a.htm')).toBe('https://www.sec.gov/Archives/edgar/data/320193/000032019326000001/a.htm')
  })
})
