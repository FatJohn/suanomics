import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildFederalRegisterRequestUrl,
  federalRegisterAgencies,
  fetchRawText,
  isFederalRegisterApiUrl,
  parseFederalRegisterDocuments,
  parseRetryAfterMs,
  RAW_TEXT_MAX_CHARS,
  rawTextToPlain,
} from './federal-register.js'

const SOURCE_URL = 'https://www.federalregister.gov/api/v1/documents.json?conditions[agencies][]=industry-and-security-bureau&conditions[agencies][]=treasury-department&conditions[agencies][]=trade-representative-office-of-united-states'
const ALLOWED = ['industry-and-security-bureau', 'treasury-department', 'trade-representative-office-of-united-states']

function doc(overrides: Record<string, unknown> = {}) {
  return {
    document_number: '2026-23999',
    title: 'Additions to the Entity List',
    agencies: [{ slug: 'commerce-department' }, { slug: 'industry-and-security-bureau' }],
    effective_on: '2026-11-23',
    publication_date: '2026-11-25',
    raw_text_url: 'https://www.federalregister.gov/documents/full_text/text/2026/11/25/2026-23999.txt',
    html_url: 'https://www.federalregister.gov/documents/2026/11/25/2026-23999/additions-to-the-entity-list',
    abstract: 'In this rule, BIS adds 7 entities to the Entity List.',
    ...overrides,
  }
}

describe('isFederalRegisterApiUrl', () => {
  it('認得 documents.json 端點，不論 query', () => {
    expect(isFederalRegisterApiUrl(SOURCE_URL)).toBe(true)
    expect(isFederalRegisterApiUrl('https://www.federalregister.gov/api/v1/documents.json')).toBe(true)
  })

  it('其他網址與偽裝網域不算', () => {
    expect(isFederalRegisterApiUrl('https://www.federalreserve.gov/feeds/press_all.xml')).toBe(false)
    expect(isFederalRegisterApiUrl('https://www.federalregister.gov/documents/2026/11/25/x')).toBe(false)
    expect(isFederalRegisterApiUrl('https://www.federalregister.gov.evil.com/api/v1/documents.json')).toBe(false)
    expect(isFederalRegisterApiUrl('not a url')).toBe(false)
  })
})

describe('federalRegisterAgencies', () => {
  it('從來源網址取出機關條件', () => {
    expect(federalRegisterAgencies(SOURCE_URL)).toEqual(ALLOWED)
  })
})

describe('buildFederalRegisterRequestUrl', () => {
  it('保留機關條件，加上起始刊登日、最新優先與需要的欄位', () => {
    const url = new URL(buildFederalRegisterRequestUrl(SOURCE_URL, new Date('2026-12-04T06:00:00Z'), 14 * 24))
    expect(url.searchParams.getAll('conditions[agencies][]')).toEqual(ALLOWED)
    expect(url.searchParams.get('conditions[publication_date][gte]')).toBe('2026-11-20')
    expect(url.searchParams.get('order')).toBe('newest')
    expect(url.searchParams.getAll('fields[]')).toEqual(expect.arrayContaining(['document_number', 'title', 'agencies', 'effective_on', 'publication_date', 'raw_text_url', 'html_url', 'abstract']))
    expect(Number(url.searchParams.get('per_page'))).toBeGreaterThanOrEqual(100)
  })
})

describe('parseFederalRegisterDocuments', () => {
  it('轉成新聞列：document_number 當 external id、html_url 當連結、帶生效日與全文網址', () => {
    expect(parseFederalRegisterDocuments({ count: 1, results: [doc()] }, ALLOWED)).toEqual([{
      externalId: '2026-23999',
      title: 'Additions to the Entity List',
      url: 'https://www.federalregister.gov/documents/2026/11/25/2026-23999/additions-to-the-entity-list',
      publishedAt: new Date('2026-11-25T00:00:00Z'),
      excerpt: 'In this rule, BIS adds 7 entities to the Entity List.',
      effectiveOn: '2026-11-23',
      rawTextUrl: 'https://www.federalregister.gov/documents/full_text/text/2026/11/25/2026-23999.txt',
    }])
  })

  it('三個機關的文件都收，其他機關的文件不收', () => {
    const results = [
      doc({ document_number: 'bis' }),
      doc({ document_number: 'treasury', agencies: [{ slug: 'treasury-department' }, { slug: 'foreign-assets-control-office' }] }),
      doc({ document_number: 'ustr', agencies: [{ slug: 'trade-representative-office-of-united-states' }] }),
      doc({ document_number: 'epa', agencies: [{ slug: 'environmental-protection-agency' }] }),
      doc({ document_number: 'no-slug', agencies: [{ slug: null }] }),
    ]
    expect(parseFederalRegisterDocuments({ count: 5, results }, ALLOWED).map(e => e.externalId)).toEqual(['bis', 'treasury', 'ustr'])
  })

  it('沒有生效日、摘要或全文網址時留空', () => {
    const [entry] = parseFederalRegisterDocuments({ count: 1, results: [doc({ effective_on: null, abstract: null, raw_text_url: null })] }, ALLOWED)
    expect(entry?.effectiveOn).toBeNull()
    expect(entry?.excerpt).toBe('')
    expect(entry?.rawTextUrl).toBeNull()
  })

  it('查無文件時 API 不回 results，當成零則', () => {
    expect(parseFederalRegisterDocuments({ count: 0, description: 'none' }, ALLOWED)).toEqual([])
  })

  it('回應形狀不對就丟錯，讓來源標成失敗', () => {
    expect(() => parseFederalRegisterDocuments({ results: [{ title: 'x' }] }, ALLOWED)).toThrow()
  })
})

describe('rawTextToPlain', () => {
  it('取出 pre 內文、去掉標籤並解開實體', () => {
    const html = '<html><head><title>FR</title></head><body><pre>\n[FR Doc No: 2026-23999]\nFrom <a href="http://www.gpo.gov">www.gpo.gov</a>\n\nDATES: This rule is effective November 23, 2026.\nA &amp; B &lt;C&gt; &quot;D&quot; &#39;E&#39;\n</pre></body></html>'
    expect(rawTextToPlain(html)).toBe('[FR Doc No: 2026-23999]\nFrom www.gpo.gov\n\nDATES: This rule is effective November 23, 2026.\nA & B <C> "D" \'E\'')
  })

  it('去掉 NUL 字元（Postgres text 欄不收，實際全文出現過）', () => {
    expect(rawTextToPlain('<pre>Part XII\u0000\u0000\nOffice of the United States Trade Representative</pre>')).toBe('Part XII\nOffice of the United States Trade Representative')
  })

  it('全文超過上限時截斷：正文會整段送進分析 prompt，關稅附表這類長文件會撐爆預算', () => {
    const text = rawTextToPlain(`<pre>${'SUMMARY: x\n'.repeat(RAW_TEXT_MAX_CHARS)}</pre>`)
    expect(text?.length).toBe(RAW_TEXT_MAX_CHARS)
    expect(text?.startsWith('SUMMARY: x')).toBe(true)
  })

  it('沒有 pre 或內文空白時回 null', () => {
    expect(rawTextToPlain('<html><body>Not found</body></html>')).toBeNull()
    expect(rawTextToPlain('<pre>  \n </pre>')).toBeNull()
  })
})

describe('parseRetryAfterMs', () => {
  it('秒數與 HTTP 日期都換成毫秒，缺或看不懂回 null', () => {
    const now = new Date('2026-12-04T07:00:00Z')
    expect(parseRetryAfterMs('40', now)).toBe(40_000)
    expect(parseRetryAfterMs('Fri, 04 Dec 2026 07:01:00 GMT', now)).toBe(60_000)
    expect(parseRetryAfterMs('Fri, 04 Dec 2026 06:59:00 GMT', now)).toBe(0)
    expect(parseRetryAfterMs(null, now)).toBeNull()
    expect(parseRetryAfterMs('soon', now)).toBeNull()
  })
})

describe('rAW_TEXT_MAX_CHARS', () => {
  it('是 20,000：實測 Entity List 增列約 17,000 字，上限不能低到截掉它', () => {
    expect(RAW_TEXT_MAX_CHARS).toBe(20_000)
  })
})

describe('fetchRawText', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('429 帶回狀態碼與 Retry-After，讓呼叫端等待重試', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('slow down', { status: 429, headers: { 'retry-after': '40' } })))
    expect(await fetchRawText('https://www.federalregister.gov/x.txt')).toEqual({ ok: false, status: 429, retryAfterMs: 40_000, detail: 'HTTP 429' })
  })

  it('200 回轉好的純文字', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<pre>DATES: effective</pre>', { status: 200 })))
    expect(await fetchRawText('https://www.federalregister.gov/x.txt')).toEqual({ ok: true, text: 'DATES: effective' })
  })

  it('連線失敗回沒有狀態碼的失敗', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed')
    }))
    expect(await fetchRawText('https://www.federalregister.gov/x.txt')).toMatchObject({ ok: false, status: null })
  })
})
