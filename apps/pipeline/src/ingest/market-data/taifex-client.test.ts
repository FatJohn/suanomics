import type { SeriesSpec } from './series-config.js'
import { Buffer } from 'node:buffer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SERIES_SPECS } from './series-config.js'
import { fetchTaifexSeries, parseTaifexContracts } from './taifex-client.js'

const CSV_HEADER = '日期,商品名稱,身份別,多方交易口數,多方交易契約金額(千元),空方交易口數,空方交易契約金額(千元),多空交易口數淨額,多空交易契約金額淨額(千元),多方未平倉口數,多方未平倉契約金額(千元),空方未平倉口數,空方未平倉契約金額(千元),多空未平倉口數淨額,多空未平倉契約金額淨額(千元)'

// 實測 sample（2026/07/06+07、含自營商/投信/外資及陸資三列）
const SAMPLE_CSV = [
  CSV_HEADER,
  '2026/07/06,臺股期貨,自營商,4071,38334094,4491,42319405,-420,-3985311,7201,67685444,4531,42610411,2670,25075033',
  '2026/07/06,臺股期貨,投信,1149,10841142,1108,10411332,41,429810,73263,686887640,6009,56386795,67254,630500845',
  '2026/07/06,臺股期貨,外資及陸資,48892,460442236,48000,452132325,892,8309911,6297,59069965,86384,810086464,-80087,-751016499',
  '2026/07/07,臺股期貨,自營商,9599,89216796,8725,80801239,874,8415557,8255,75651750,4462,40918141,3793,34733609',
  '2026/07/07,臺股期貨,投信,4144,38207227,3211,29580244,933,8626983,74373,679835781,6186,56594303,68187,623241478',
  '2026/07/07,臺股期貨,外資及陸資,70707,658601916,70618,658215974,89,385942,6562,60012723,86604,791865413,-80042,-731852690',
].join('\n')

describe('parseTaifexContracts', () => {
  it('extracts 外資及陸資 臺股期貨 未平倉多空淨額口數 per trading day', () => {
    expect(parseTaifexContracts(SAMPLE_CSV)).toEqual([
      { date: '2026-07-06', value: -80087 },
      { date: '2026-07-07', value: -80042 },
    ])
  })

  it('filters out 自營商 and 投信 rows', () => {
    const points = parseTaifexContracts(SAMPLE_CSV)
    expect(points).toHaveLength(2)
    expect(points.map(p => p.value)).not.toContain(2670) // 自營商未平倉淨額
    expect(points.map(p => p.value)).not.toContain(67254) // 投信未平倉淨額
  })

  it('returns empty for non-trading-day HTML response', () => {
    const html = '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN">\n<html><body>查無資料</body></html>'
    expect(parseTaifexContracts(html)).toEqual([])
  })

  it('returns empty when target column name is absent (header changed)', () => {
    const csv = ['日期,商品名稱,身份別,多方交易口數', '2026/07/07,臺股期貨,外資及陸資,70707'].join('\n')
    expect(parseTaifexContracts(csv)).toEqual([])
  })

  it('trims whitespace on 商品名稱/身份別 before matching（防 TAIFEX 欄位補空白靜默濾掉整列）', () => {
    const csv = [
      CSV_HEADER,
      '2026/07/07, 臺股期貨 , 外資及陸資 ,70707,658601916,70618,658215974,89,385942,6562,60012723,86604,791865413,-80042,-731852690',
    ].join('\n')
    expect(parseTaifexContracts(csv)).toEqual([
      { date: '2026-07-07', value: -80042 },
    ])
  })

  it('skips 盤中未揭露列（多方/空方未平倉口數皆為 0）、只保留已結算列', () => {
    // 實測 2026/07/08 盤中（16:15 結算揭露前）：成交量有值、但三個未平倉欄全為 0（未揭露、非淨部位歸零）
    const csv = [
      CSV_HEADER,
      '2026/07/08,臺股期貨,外資及陸資,80320,731920919,81515,743087474,-1195,-11166555,0,0,0,0,0,0',
      '2026/07/07,臺股期貨,外資及陸資,70707,658601916,70618,658215974,89,385942,6562,60012723,86604,791865413,-80042,-731852690',
    ].join('\n')
    expect(parseTaifexContracts(csv)).toEqual([
      { date: '2026-07-07', value: -80042 },
    ])
  })
})

const SPEC = SERIES_SPECS.find(s => s.seriesId === 'foreign-taifex-net') as SeriesSpec

// 實測 2026-12-14：期交所的錯誤頁是 HTTP 200、UTF-8，訊息在 alert 裡。
function errorPage(message: string): string {
  return `<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">

<head><meta http-equiv="X-UA-Compatible" content="IE=edge"></head>
<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-Hant-TW" >
\t\t<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN"
   "http://www.w3.org/TR/html4/loose.dtd">
<html>
    <head>
        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
    </head>
    <body>
   \t\t<script>
\t\t\talert("${message}");
\t\t    \t\twindow.location.replace("futContractsDateView");
\t\t    \t</script>
    </body>
</html>`
}

// 「日期,商品名稱,身份別,多空未平倉口數淨額」與一列 2026/12/11 臺股期貨外資及陸資 -96653 的 Big5 位元組。
const BIG5_CSV = Buffer.from(
  'a4e9b4c12cb0d3ab7ea657bad92ca8ada5f7a74f2ca668aac5a5bca5adaddca466bcc6b262c3420a'
  + '323032362f31322f31312cbb4faad1b4c1b3662ca57eb8eaa4ceb3b0b8ea2c2d39363635330a',
  'hex',
)

function stubFetch(body: string | Buffer, contentType: string) {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(typeof body === 'string' ? body : new Uint8Array(body), { headers: { 'content-type': contentType } }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function queriedWindow(now: string): Promise<string[]> {
  const fetchMock = stubFetch(BIG5_CSV, 'text/html;charset=MS950')
  await fetchTaifexSeries(SPEC, new Date(now))
  const params = new URLSearchParams(String(fetchMock.mock.calls[0]?.[1].body))
  return [params.get('queryStartDate') ?? '', params.get('queryEndDate') ?? '']
}

describe('fetchTaifexSeries', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('解析 Big5 CSV', async () => {
    stubFetch(BIG5_CSV, 'text/html;charset=MS950')
    await expect(fetchTaifexSeries(SPEC, new Date('2026-12-13T21:05:00Z'))).resolves.toEqual([{ date: '2026-12-11', value: -96653 }])
  })

  it.each(['日期時間錯誤 DateTime error', '查無資料'])('回應是錯誤網頁時 throw，訊息含回應類型與讀得懂的內容：%s', async (message) => {
    stubFetch(errorPage(message), 'text/html;charset=UTF-8')
    const err = await fetchTaifexSeries(SPEC, new Date('2026-12-13T21:05:00Z')).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect(String(err)).toContain('taifex-client: TXF')
    expect(String(err)).toContain('2026/11/27~2026/12/11')
    expect(String(err)).toContain('text/html;charset=UTF-8')
    expect(String(err)).toContain('<!DOCTYPE HTML')
    expect(String(err)).toContain(message)
  })

  it('是 CSV 但解析出 0 筆時 throw（查詢區間必含交易日）', async () => {
    stubFetch(BIG5_CSV.subarray(0, BIG5_CSV.indexOf(0x0A) + 1), 'text/html;charset=MS950')
    await expect(fetchTaifexSeries(SPEC, new Date('2026-12-13T21:05:00Z'))).rejects.toThrow(/0 筆.*MS950.*日期,商品名稱/)
  })

  // 期交所拒絕結束日晚於最新資料日的查詢，所以結束日要落在已公布的交易日。
  it.each([
    ['週一 05:05，結束日是上週五', '2026-12-13T21:05:00Z', '2026/11/27', '2026/12/11'],
    ['週五 09:50 盤中，結束日是前一交易日', '2026-12-11T01:50:00Z', '2026/11/26', '2026/12/10'],
    ['週二 05:05，結束日是週一', '2026-12-07T21:06:00Z', '2026/11/23', '2026/12/07'],
    ['交易日 16:29，當日未平倉還沒到公布時間', '2026-12-14T08:29:00Z', '2026/11/27', '2026/12/11'],
    ['交易日 16:30，當日已公布', '2026-12-14T08:30:00Z', '2026/11/30', '2026/12/14'],
    ['週六 20:00，結束日是週五', '2026-12-12T12:00:00Z', '2026/11/27', '2026/12/11'],
    ['中秋到教師節連假後第一個交易日 05:05，結束日是連假前最後交易日', '2026-09-28T21:05:00Z', '2026/09/10', '2026/09/24'],
  ])('%s', async (_name, now, start, end) => {
    expect(await queriedWindow(now)).toEqual([start, end])
  })
})
