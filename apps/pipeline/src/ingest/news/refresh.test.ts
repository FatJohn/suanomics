import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DailyCostLimitExceededError } from '../../agents/cost-gate.js'
import { runNewsRefresh } from './refresh.js'

vi.mock('../../db/repos/news-repo.js')
vi.mock('../external/rss-fetcher.js')
vi.mock('../external/scraper.js')
vi.mock('../external/firecrawl.js')
vi.mock('../external/federal-register.js', async importOriginal => ({
  ...await importOriginal<typeof import('../external/federal-register.js')>(),
  fetchFederalRegisterEntries: vi.fn(),
}))
vi.mock('./categorize.js')
vi.mock('./tag.js')
vi.mock('./feed-parse.js')
vi.mock('./federal-register-bodies.js')

describe('runNewsRefresh', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('來源回應交給 parseSourceFeed 依來源格式解析', async () => {
    const repo = await import('../../db/repos/news-repo.js')
    const rss = await import('../external/rss-fetcher.js')
    const feed = await import('./feed-parse.js')
    const src = { id: 1, slug: 'treasury-press', rssUrl: 'https://home.treasury.gov/news/press-releases' }
    vi.mocked(repo.getActiveSources).mockResolvedValue([src] as never)
    vi.mocked(rss.fetchRss).mockResolvedValue('<html>listing</html>')
    vi.mocked(feed.parseSourceFeed).mockReturnValue([])
    vi.mocked(rss.dedupByExternalId).mockReturnValue([])
    vi.mocked(repo.getExistingExternalIds).mockResolvedValue(new Set())
    vi.mocked(repo.buildUpsertRows).mockReturnValue([] as never)
    vi.mocked(repo.insertNewsItems).mockResolvedValue([])
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([])
    await runNewsRefresh()
    expect(feed.parseSourceFeed).toHaveBeenCalledWith(src, '<html>listing</html>')
  })

  it('returns 0 inserted when no sources are active', async () => {
    const repo = await import('../../db/repos/news-repo.js')
    vi.mocked(repo.getActiveSources).mockResolvedValue([])
    const result = await runNewsRefresh()
    expect(result.sourcesProcessed).toBe(0)
    expect(result.totalInserted).toBe(0)
    expect(result.sourcesFailed).toBe(0)
    expect(result.perSource).toEqual([])
    // 直接列出完整鍵集合：多一個或少一個欄位都要讓這條紅。
    expect(Object.keys(result).sort()).toEqual(['perSource', 'sourcesFailed', 'sourcesProcessed', 'totalInserted'])
  })
})

// 呼叫端證明：scrapeArticle 的三種結果（有正文／成功但沒正文／呼叫失敗）
// 要走到三條不同的分支。改之前三者都是 null，呼叫端只有一個 `if (text)`，
// 「這篇沒有正文」與「這篇根本沒抓到」完全同型。
describe('runNewsRefresh 對 scrape 結果的分流', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  async function setupOneSourceWithTwoItems(): Promise<{
    repo: typeof import('../../db/repos/news-repo.js')
    scraper: typeof import('../external/scraper.js')
  }> {
    const repo = await import('../../db/repos/news-repo.js')
    const rss = await import('../external/rss-fetcher.js')
    const scraper = await import('../external/scraper.js')
    vi.mocked(repo.getActiveSources).mockResolvedValue([
      { id: 1, slug: 'demo-source', rssUrl: 'https://feed.example/rss' },
    ] as never)
    vi.mocked(rss.fetchRss).mockResolvedValue('<rss/>')
    vi.mocked(rss.parseRssXml).mockReturnValue([] as never)
    vi.mocked(rss.dedupByExternalId).mockReturnValue([{ externalId: 'e1' }, { externalId: 'e2' }] as never)
    vi.mocked(repo.getExistingExternalIds).mockResolvedValue(new Set())
    vi.mocked(repo.buildUpsertRows).mockReturnValue([] as never)
    vi.mocked(repo.insertNewsItems).mockResolvedValue([11, 12])
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([
      { id: 11, url: 'https://news.example/1', title: 't1', contentText: null },
      { id: 12, url: 'https://news.example/2', title: 't2', contentText: null },
    ] as never)
    return { repo, scraper }
  }

  it('有正文 → 寫入；呼叫失敗 → 不寫入、也不讓整個來源算失敗', async () => {
    const { repo, scraper } = await setupOneSourceWithTwoItems()
    vi.mocked(scraper.scrapeArticle).mockImplementation(async (url: string) =>
      url.endsWith('/1')
        ? { ok: true, text: '這是一篇抓得到正文的新聞、長度足夠通過門檻的內容。' }
        : { ok: false, reason: 'http_error', detail: 'HTTP 403' },
    )
    const result = await runNewsRefresh()
    expect(vi.mocked(repo.updateScrapedContent).mock.calls.map(c => c[0])).toEqual([11])
    // scrape 失敗是單篇的事、不該把整個來源標成失敗（那會讓 SLO 誤報來源死掉）
    expect(result.sourcesFailed).toBe(0)
    expect(result.perSource[0]?.failed).toBe(false)
    // 失敗次數掛在 perSource 回傳給呼叫端（v0 由 job runner 寫進 metadata；v1 的落地處由 #25 決定）。
    expect(result.perSource[0]?.scrapeFailed).toBe(1)
  })

  it.each([
    ['categorize', './categorize.js'],
    ['tag', './tag.js'],
  ] as const)('%s 碰到花費閘超限時中止整輪 refresh，不只跳過該來源', async (kind, path) => {
    const { scraper } = await setupOneSourceWithTwoItems()
    vi.mocked(scraper.scrapeArticle).mockResolvedValue({ ok: true, text: '這是一篇抓得到正文的新聞、長度足夠通過門檻的內容。' })
    const mod = await import(path) as Record<string, unknown>
    const fn = mod[kind === 'categorize' ? 'categorizeAndStore' : 'tagAndStore']
    vi.mocked(fn as () => Promise<void>).mockRejectedValue(new DailyCostLimitExceededError(1, 2))
    await expect(runNewsRefresh()).rejects.toBeInstanceOf(DailyCostLimitExceededError)
  })

  it('解析失敗（parse_error）一樣只是單篇的事，不把整個來源標成失敗', async () => {
    // 這條守的是 2026-08-22 驗收抓到的行為倒退：解析拋例外若穿出 scrapeArticle，
    // pMap 的 Promise.all 會整批 reject、撞來源層 catch，於是 RSS 好好的來源被
    // 標成 failed → SLO 假告警。scraper 那邊已把它收成 parse_error（見 scraper.test.ts）。
    const { repo, scraper } = await setupOneSourceWithTwoItems()
    vi.mocked(scraper.scrapeArticle).mockResolvedValue({ ok: false, reason: 'parse_error', detail: 'Maximum call stack size exceeded' })
    const result = await runNewsRefresh()
    expect(repo.updateScrapedContent).not.toHaveBeenCalled()
    expect(result.sourcesFailed).toBe(0)
    expect(result.perSource[0]?.failed).toBe(false)
  })

  it('★ 成功但沒有正文 → 不寫入，而且與「呼叫失敗」走的不是同一條路', async () => {
    const { repo, scraper } = await setupOneSourceWithTwoItems()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(scraper.scrapeArticle).mockImplementation(async (url: string) =>
      url.endsWith('/1')
        ? { ok: true, text: null }
        : { ok: false, reason: 'timeout', detail: 'timeout after 10000ms' },
    )
    const result = await runNewsRefresh()
    expect(repo.updateScrapedContent).not.toHaveBeenCalled()
    // ★ 兩篇都沒寫入，但這是兩種不同的原因——「沒有正文」不能併進「呼叫失敗」的
    // 計數，否則其中一個數字會把另一類情況也算進來，量趨勢時整條線都是假的。
    expect(result.perSource[0]).toMatchObject({ scrapeFailed: 1, scrapeEmpty: 1 })
    // 兩條路各自出聲、前綴不同（`scrape empty:` / `scrape <reason>:`），所以各自的 URL
    // 只會出現在屬於自己的那一行——這就是分得開的可觀測證據
    const lines = warn.mock.calls.map(c => String(c[0]))
    expect(lines.some(l => l.includes('scrape empty') && l.includes('https://news.example/1'))).toBe(true)
    const timeoutLine = lines.find(l => l.includes('timeout'))
    expect(timeoutLine).toBeDefined()
    expect(timeoutLine).not.toContain('/1')
    warn.mockRestore()
  })
})

// ★★ 落地率的分子分母要能直接從 perSource 算出來，不必回 DB 做減法——這裡把四條路徑
// 放進同一個直連來源跑一次，對帳 inserted 拆解成「真的寫入」加上每一類「沒寫入」的
// 計數器，總和要恰好等於原始篇數。Google News 代理已在 feed 層整批跳過（見下一個
// describe），不會走到這裡，所以這裡只用直連網址。
describe('runNewsRefresh 落地率不變量', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('★ inserted 恰好等於寫入次數加上每一類沒寫入的計數器（直連來源）', async () => {
    const repo = await import('../../db/repos/news-repo.js')
    const rss = await import('../external/rss-fetcher.js')
    const scraper = await import('../external/scraper.js')
    vi.mocked(repo.getActiveSources).mockResolvedValue([
      { id: 1, slug: 'demo-source', rssUrl: 'https://feed.example/rss' },
    ] as never)
    vi.mocked(rss.fetchRss).mockResolvedValue('<rss/>')
    vi.mocked(rss.parseRssXml).mockReturnValue([] as never)
    vi.mocked(rss.dedupByExternalId).mockReturnValue([{ externalId: 'e1' }] as never)
    vi.mocked(repo.getExistingExternalIds).mockResolvedValue(new Set())
    vi.mocked(repo.buildUpsertRows).mockReturnValue([] as never)
    vi.mocked(repo.insertNewsItems).mockResolvedValue([11, 12, 13, 14])
    // 四則涵蓋四條路徑：落在拒抓清單（ctee）、scrape ok:false、scrape ok:true 但
    // text:null、scrape 有正文。
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([
      { id: 11, url: 'https://www.ctee.com.tw/news/1', title: 't1', contentText: null },
      { id: 12, url: 'https://news.example/2', title: 't2', contentText: null },
      { id: 13, url: 'https://news.example/3', title: 't3', contentText: null },
      { id: 14, url: 'https://news.example/4', title: 't4', contentText: null },
    ] as never)
    vi.mocked(scraper.scrapeArticle).mockImplementation(async (url: string) => {
      if (url.endsWith('/2'))
        return { ok: false, reason: 'http_error', detail: 'HTTP 403' }
      if (url.endsWith('/3'))
        return { ok: true, text: null }
      return { ok: true, text: '正文'.repeat(20) }
    })

    const result = await runNewsRefresh()
    const p = result.perSource[0]

    const writtenCount = vi.mocked(repo.updateScrapedContent).mock.calls.length
    const bodyDenied = p?.bodyDenied ?? 0
    const scrapeFailed = p?.scrapeFailed ?? 0
    const scrapeEmpty = p?.scrapeEmpty ?? 0
    expect(result.totalInserted).toBe(writtenCount + bodyDenied + scrapeFailed + scrapeEmpty)
    expect(writtenCount).toBe(1)
    expect(p).toMatchObject({ bodyDenied: 1, scrapeFailed: 1, scrapeEmpty: 1 })
  })
})

// Google News 代理 feed（不論 site: 型或關鍵字型）整批在 feed 層跳過抓正文——
// 抓轉址頁本身拿不到正文（本機 DB 實測 22,271 則、content_source='scrape' 0 則）。
describe('runNewsRefresh 對 Google News 代理 feed 的整批跳過', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  const GN_URL = 'https://news.google.com/rss/articles/CBMiTEST?oc=5'

  async function setupProxySource(rssUrl = 'https://news.google.com/rss/search?q=keyword&hl=zh-TW'): Promise<{
    repo: typeof import('../../db/repos/news-repo.js')
    scraper: typeof import('../external/scraper.js')
  }> {
    const repo = await import('../../db/repos/news-repo.js')
    const rss = await import('../external/rss-fetcher.js')
    const scraper = await import('../external/scraper.js')
    vi.mocked(repo.getActiveSources).mockResolvedValue([{ id: 1, slug: 'google-news-demo', rssUrl }] as never)
    vi.mocked(rss.fetchRss).mockResolvedValue('<rss/>')
    vi.mocked(rss.parseRssXml).mockReturnValue([] as never)
    vi.mocked(rss.dedupByExternalId).mockReturnValue([{ externalId: 'e1' }] as never)
    vi.mocked(repo.getExistingExternalIds).mockResolvedValue(new Set())
    vi.mocked(repo.buildUpsertRows).mockReturnValue([] as never)
    vi.mocked(repo.insertNewsItems).mockResolvedValue([11])
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([
      { id: 11, url: GN_URL, title: 't1', contentText: null },
    ] as never)
    return { repo, scraper }
  }

  it('不限 site: 型，Google News 代理 feed 整批跳過抓正文', async () => {
    const { scraper } = await setupProxySource('https://news.google.com/rss/search?q=keyword&hl=zh-TW')

    const result = await runNewsRefresh()

    expect(scraper.scrapeArticle).not.toHaveBeenCalled()
    expect(result.perSource[0]).toMatchObject({ feedSkipped: 1, bodyDenied: 0 })
    // 列出完整鍵集合：perSource 的欄位是寫進 job metadata 的契約，多一個或少一個都要紅。
    expect(Object.keys(result.perSource[0] ?? {}).sort()).toEqual(
      ['bodyDenied', 'error', 'failed', 'feedSkipped', 'httpStatus', 'inserted', 'scrapeEmpty', 'scrapeFailed', 'slug'],
    )
    expect(result.totalInserted).toBe(1)
  })

  it('直連網址（沒有代理）落在拒抓清單上也一樣不抓', async () => {
    const { repo, scraper } = await setupProxySource('https://feed.ctee.example/rss')
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([
      { id: 11, url: 'https://www.ctee.com.tw/news/direct/1', title: 't1', contentText: null },
    ] as never)

    const result = await runNewsRefresh()

    expect(scraper.scrapeArticle).not.toHaveBeenCalled()
    expect(result.perSource[0]).toMatchObject({ bodyDenied: 1, feedSkipped: 0 })
  })
})

// 抓正文途中 throw 時，同一個來源不能在 perSource 出現兩列——按 slug 聚合的讀法
// 遇到重複列，分母怎麼算都不對。
describe('runNewsRefresh 的 perSource 每個來源只有一列', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  async function setupOneSource(): Promise<typeof import('../../db/repos/news-repo.js')> {
    const repo = await import('../../db/repos/news-repo.js')
    const rss = await import('../external/rss-fetcher.js')
    vi.mocked(repo.getActiveSources).mockResolvedValue([
      { id: 1, slug: 'demo-source', rssUrl: 'https://feed.example/rss' },
    ] as never)
    vi.mocked(rss.fetchRss).mockResolvedValue('<rss/>')
    vi.mocked(rss.parseRssXml).mockReturnValue([] as never)
    vi.mocked(rss.dedupByExternalId).mockReturnValue([{ externalId: 'e1' }] as never)
    vi.mocked(repo.getExistingExternalIds).mockResolvedValue(new Set())
    vi.mocked(repo.buildUpsertRows).mockReturnValue([] as never)
    return repo
  }

  it('插入成功、抓正文途中 throw → 一列，同時帶著真實 inserted 與 failed', async () => {
    const repo = await setupOneSource()
    const scraper = await import('../external/scraper.js')
    vi.mocked(repo.insertNewsItems).mockResolvedValue([11, 12])
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([
      { id: 11, url: 'https://news.example/1', title: 't1', contentText: null },
      { id: 12, url: 'https://news.example/2', title: 't2', contentText: null },
    ] as never)
    // 抓正文之後的那一步炸掉（categorize 是被 catch 的、tag 也是，所以挑 scrape 本身
    // 之外會穿出去的：讓 updateScrapedContent throw）
    vi.mocked(scraper.scrapeArticle).mockResolvedValue({ ok: true, text: '正文'.repeat(20) })
    vi.mocked(repo.updateScrapedContent).mockRejectedValue(new Error('db write failed'))

    const result = await runNewsRefresh()

    const rows = result.perSource.filter(p => p.slug === 'demo-source')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ inserted: 2, failed: true })
    expect(result.sourcesFailed).toBe(1)
  })

  it('連新聞都還沒插入就失敗 → 也是一列（inserted 0、failed）', async () => {
    const repo = await setupOneSource()
    vi.mocked(repo.insertNewsItems).mockRejectedValue(new Error('insert failed'))

    const result = await runNewsRefresh()

    expect(result.perSource).toHaveLength(1)
    expect(result.perSource[0]).toMatchObject({ slug: 'demo-source', inserted: 0, failed: true })
  })

  it('失敗的那一列帶著錯誤訊息', async () => {
    const repo = await setupOneSource()
    vi.mocked(repo.insertNewsItems).mockRejectedValue(new Error('insert failed'))

    const result = await runNewsRefresh()

    expect(result.perSource[0]).toMatchObject({ failed: true, error: 'insert failed' })
  })

  it('插入成功、抓正文途中 throw → 同一列補上錯誤訊息', async () => {
    const repo = await setupOneSource()
    const scraper = await import('../external/scraper.js')
    vi.mocked(repo.insertNewsItems).mockResolvedValue([11])
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([{ id: 11, url: 'https://news.example/1', title: 't1', contentText: null }] as never)
    vi.mocked(scraper.scrapeArticle).mockResolvedValue({ ok: true, text: '正文'.repeat(20) })
    vi.mocked(repo.updateScrapedContent).mockRejectedValue(new Error('db write failed'))

    const result = await runNewsRefresh()

    expect(result.perSource).toHaveLength(1)
    expect(result.perSource[0]).toMatchObject({ inserted: 1, failed: true, error: 'db write failed' })
  })
})

describe('runNewsRefresh 的 ingest 政策', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.unstubAllEnvs()
  })

  async function setup(slug: string): Promise<{
    repo: typeof import('../../db/repos/news-repo.js')
    scraper: typeof import('../external/scraper.js')
    firecrawl: typeof import('../external/firecrawl.js')
    rss: typeof import('../external/rss-fetcher.js')
  }> {
    const repo = await import('../../db/repos/news-repo.js')
    const rss = await import('../external/rss-fetcher.js')
    const scraper = await import('../external/scraper.js')
    const firecrawl = await import('../external/firecrawl.js')
    vi.mocked(repo.getActiveSources).mockResolvedValue([{ id: 1, slug, rssUrl: 'https://feed.example/rss' }] as never)
    vi.mocked(rss.fetchRss).mockResolvedValue('<rss/>')
    vi.mocked(rss.parseRssXml).mockReturnValue([] as never)
    vi.mocked(rss.dedupByExternalId).mockReturnValue([{ externalId: 'e1', publishedAt: null }] as never)
    vi.mocked(repo.getExistingExternalIds).mockResolvedValue(new Set())
    vi.mocked(repo.buildUpsertRows).mockReturnValue([] as never)
    vi.mocked(repo.insertNewsItems).mockResolvedValue([11])
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([{ id: 11, url: 'https://news.example/1', title: 't', contentText: null }] as never)
    return { repo, scraper, firecrawl, rss }
  }

  it('條款只給標題與連結的來源不存 feed 摘要', async () => {
    const { repo } = await setup('google-news-cnyes')
    const rss = await import('../external/rss-fetcher.js')
    vi.mocked(rss.dedupByExternalId).mockReturnValue([{ externalId: 'e1', publishedAt: null, excerpt: '摘要' }] as never)
    await runNewsRefresh()
    expect(vi.mocked(repo.buildUpsertRows).mock.calls[0]?.[0]).toEqual([{ externalId: 'e1', publishedAt: null, excerpt: '' }])
  })

  it('feed-excerpt 來源保留摘要但不抓正文', async () => {
    const { repo, scraper } = await setup('cna')
    const rss = await import('../external/rss-fetcher.js')
    vi.mocked(rss.dedupByExternalId).mockReturnValue([{ externalId: 'e1', publishedAt: null, excerpt: '前言' }] as never)
    await runNewsRefresh()
    expect(vi.mocked(repo.buildUpsertRows).mock.calls[0]?.[0]).toEqual([{ externalId: 'e1', publishedAt: null, excerpt: '前言' }])
    expect(scraper.scrapeArticle).not.toHaveBeenCalled()
  })

  it('不抓正文的來源計入 feedSkipped', async () => {
    const { scraper } = await setup('cna')
    const result = await runNewsRefresh()
    expect(scraper.scrapeArticle).not.toHaveBeenCalled()
    expect(result.perSource[0]?.feedSkipped).toBe(1)
  })

  it('抽不到正文且有 FIRECRAWL_API_KEY 才打 Firecrawl', async () => {
    const { repo, scraper, firecrawl } = await setup('demo-source')
    vi.stubEnv('FIRECRAWL_API_KEY', 'k')
    vi.mocked(scraper.scrapeArticle).mockResolvedValue({ ok: true, text: null })
    vi.mocked(firecrawl.scrapeWithFirecrawl).mockResolvedValue('備援正文')
    await runNewsRefresh()
    expect(firecrawl.scrapeWithFirecrawl).toHaveBeenCalledWith('https://news.example/1', 'k')
    expect(repo.updateScrapedContent).toHaveBeenCalledWith(11, '備援正文')
  })

  it('沒有 FIRECRAWL_API_KEY 不打 Firecrawl', async () => {
    const { scraper, firecrawl } = await setup('demo-source')
    vi.stubEnv('FIRECRAWL_API_KEY', '')
    vi.mocked(scraper.scrapeArticle).mockResolvedValue({ ok: false, reason: 'http_error', detail: 'HTTP 403' })
    const result = await runNewsRefresh()
    expect(firecrawl.scrapeWithFirecrawl).not.toHaveBeenCalled()
    expect(result.perSource[0]?.scrapeFailed).toBe(1)
  })

  it('feed HTTP 失敗時逐來源記錄狀態碼', async () => {
    const { rss } = await setup('demo-source')
    vi.mocked(rss.fetchRss).mockRejectedValue(Object.assign(new Error('RSS HTTP 403'), { status: 403 }))
    const result = await runNewsRefresh()
    expect(result.perSource[0]).toMatchObject({ failed: true, httpStatus: 403 })
  })
})

describe('runNewsRefresh 對 Federal Register API 來源', () => {
  const rssUrl = 'https://www.federalregister.gov/api/v1/documents.json?conditions[agencies][]=industry-and-security-bureau'
  const rawA = 'https://www.federalregister.gov/documents/full_text/text/2026/11/25/2026-1.txt'

  beforeEach(() => {
    vi.resetAllMocks()
  })

  async function setup() {
    const repo = await import('../../db/repos/news-repo.js')
    const rss = await import('../external/rss-fetcher.js')
    const scraper = await import('../external/scraper.js')
    const firecrawl = await import('../external/firecrawl.js')
    const fr = await import('../external/federal-register.js')
    const bodies = await import('./federal-register-bodies.js')
    vi.mocked(repo.getActiveSources).mockResolvedValue([{ id: 7, slug: 'federal-register', rssUrl }] as never)
    vi.mocked(fr.fetchFederalRegisterEntries).mockResolvedValue([
      { externalId: '2026-1', title: 'Additions to the Entity List', url: 'https://www.federalregister.gov/documents/2026/11/25/2026-1/x', publishedAt: null, excerpt: '摘要', effectiveOn: '2026-11-23', rawTextUrl: rawA },
      { externalId: '2026-2', title: 'Notice', url: 'https://www.federalregister.gov/documents/2026/11/25/2026-2/y', publishedAt: null, excerpt: '', effectiveOn: null, rawTextUrl: null },
    ])
    vi.mocked(repo.getExistingExternalIds).mockResolvedValue(new Set())
    vi.mocked(repo.buildUpsertRows).mockReturnValue([] as never)
    vi.mocked(repo.insertNewsItems).mockResolvedValue([11, 12])
    vi.mocked(repo.getNewsItemsByIds).mockResolvedValue([])
    vi.mocked(repo.getNewsItemsWithoutBody).mockResolvedValue([{ id: 11, externalId: '2026-1' }, { id: 12, externalId: '2026-2' }])
    vi.mocked(bodies.fetchFederalRegisterBodies).mockResolvedValue({ stored: 1, failed: 0, empty: 1, deferred: 0 })
    return { repo, rss, scraper, firecrawl, fr, bodies }
  }

  it('走 API 而不是 RSS，生效日隨列寫入', async () => {
    const { repo, rss, fr } = await setup()
    await runNewsRefresh()
    expect(rss.fetchRss).not.toHaveBeenCalled()
    expect(vi.mocked(fr.fetchFederalRegisterEntries).mock.calls[0]?.[0]).toBe(rssUrl)
    const entries = vi.mocked(repo.buildUpsertRows).mock.calls[0]?.[0]
    expect(entries?.map(e => e.effectiveOn)).toEqual(['2026-11-23', null])
  })

  it('窗內還沒有正文的列都交給循序抓全文，不走一般抓正文與 Firecrawl', async () => {
    const { repo, scraper, firecrawl, fr, bodies } = await setup()
    const result = await runNewsRefresh()
    expect(vi.mocked(repo.getNewsItemsWithoutBody).mock.calls).toEqual([[7, ['2026-1', '2026-2']]])
    const [targets, deps] = vi.mocked(bodies.fetchFederalRegisterBodies).mock.calls[0] ?? []
    expect(targets).toEqual([{ id: 11, rawTextUrl: rawA }, { id: 12, rawTextUrl: null }])
    expect(deps?.fetchText).toBe(fr.fetchRawText)
    expect(deps?.store).toBe(repo.updateScrapedContent)
    expect(deps?.sleep).toBe(bodies.sleep)
    expect(vi.mocked(bodies.fetchFederalRegisterBodies).mock.calls[0]?.[2]).toBeUndefined()
    expect(scraper.scrapeArticle).not.toHaveBeenCalled()
    expect(firecrawl.scrapeWithFirecrawl).not.toHaveBeenCalled()
    expect(result.perSource[0]).toMatchObject({ inserted: 2, failed: false, scrapeFailed: 0, scrapeEmpty: 1 })
  })

  it('上一輪被限流、已入庫但沒正文的列，這一輪會重抓', async () => {
    const { repo, bodies } = await setup()
    vi.mocked(repo.getExistingExternalIds).mockResolvedValue(new Set(['2026-1', '2026-2']))
    vi.mocked(repo.insertNewsItems).mockResolvedValue([])
    vi.mocked(repo.getNewsItemsWithoutBody).mockResolvedValue([{ id: 11, externalId: '2026-1' }])
    await runNewsRefresh()
    expect(vi.mocked(bodies.fetchFederalRegisterBodies).mock.calls[0]?.[0]).toEqual([{ id: 11, rawTextUrl: rawA }])
  })

  it('限流停手時，失敗與延後的都算進 scrapeFailed，來源本身不算失敗', async () => {
    const { bodies } = await setup()
    vi.mocked(bodies.fetchFederalRegisterBodies).mockResolvedValue({ stored: 0, failed: 1, empty: 0, deferred: 1 })
    const result = await runNewsRefresh()
    expect(result.perSource[0]).toMatchObject({ failed: false, scrapeFailed: 2 })
  })
})
