import { extractText, getDocumentProxy } from 'unpdf'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BODY_FETCH_TIMEOUT_MS } from './_body-fetch.js'
import { fetchRssSource } from './rss.js'

// mock unpdf：這裡要驗的是「怎麼找到那份 PDF、拿不到時怎麼降級」，不是 pdf.js 的解析能力。
// 真實解析能力用一次性實測確認過（見 PR 描述），不放進單元測試——那需要一份 290KB 的
// PDF fixture，而它驗的是別人家的函式庫。
vi.mock('unpdf', () => ({
  getDocumentProxy: vi.fn(async () => ({ loadingTask: { destroy: vi.fn(async () => {}) } })),
  extractText: vi.fn(async () => ({ text: '頁 1\n加權股價指數收盤為 45,224.29 點', totalPages: 1 })),
}))

const LIST = JSON.stringify([
  { Title: '本週發行量加權股價指數跌幅約為1.28%', Url: 'https://www.twse.com.tw/zh/about/news/news/content.html?ABC123', Date: '1150821' },
])
const DETAIL_WITH_PDF = JSON.stringify({
  stat: 'ok',
  tables: [{ title: 't', fields: ['text', 'html', 'pdf', 'lang'], data: ['', '', '/news/news/tsecnews/XYZ.pdf', 'zh-tw'] }],
})

// `%PDF-1.5` 的前八個 byte。實作會檢查 magic bytes——TWSE 的路徑組錯時回的是 HTTP 200
// 的 HTML 錯誤頁（soft-404），只靠 res.ok 擋不住，錯誤頁會被送進 unpdf 當 PDF 解。
const FAKE_PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x35])
function pdfResponse(body: Uint8Array<ArrayBuffer> = FAKE_PDF): Response {
  return new Response(body, { status: 200, headers: { 'content-type': 'application/pdf' } })
}

function routeFetch(routes: Array<[string, () => Response]>): void {
  globalThis.fetch = vi.fn(async (input: unknown) => {
    const url = String(input)
    const hit = routes.find(([frag]) => url.includes(frag))
    return hit ? hit[1]() : new Response('', { status: 404 })
  }) as never
}

// tsconfig 的 lib 沒有 ES2024，不能用 Promise.withResolvers。
function deferred<T>(): { promise: Promise<T>, resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

async function firstBody(routes: Array<[string, () => Response]>): Promise<string | null> {
  routeFetch(routes)
  const entries = await fetchRssSource({ feedUrl: 'https://openapi.twse.com.tw/v1/news/newsList', format: 'twse-news-json' })
  expect(entries).toHaveLength(1)
  expect(entries[0]?.fetchBody, 'twse-news-json 的 entry 應該帶 fetchBody').toBeTypeOf('function')
  return (await entries[0]?.fetchBody?.()) ?? null
}

describe('twse-news-json 的 fetchBody', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('走 newsDetail 找到 pdf 路徑、抓回來抽出正文', async () => {
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/news/news/tsecnews/XYZ.pdf', () => pdfResponse()],
    ])
    expect(body).toContain('45,224.29')
  })

  it('正文 PDF 的路徑要接在 /staticFiles 底下（前端 web-news.js 就是這樣組的）', async () => {
    await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/news/news/tsecnews/XYZ.pdf', () => pdfResponse()],
    ])
    const called = (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(c => String(c[0]))
    expect(called.some(u => u.includes('/staticFiles/news/news/tsecnews/XYZ.pdf'))).toBe(true)
  })

  // 這則的 id 帶特殊字元。少了這條，拿掉 encodeURIComponent 的突變會存活。
  it('newsDetail 的 id 有做 URL 編碼', async () => {
    const weird = JSON.stringify([{ Title: 't', Url: 'https://www.twse.com.tw/x?a b&c=1', Date: '1150821' }])
    await firstBody([
      ['newsList', () => new Response(weird, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => pdfResponse()],
    ])
    const called = (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(c => String(c[0]))
    const detailCall = called.find(u => u.includes('newsDetail')) ?? ''
    expect(detailCall).toContain('a%20b%26c%3D1')
  })

  // soft-404：TWSE 路徑組錯時回 HTTP 200 的 HTML 錯誤頁，res.ok 擋不住。
  it('回應不是 PDF（HTML 錯誤頁）時回 null，不送進解析器', async () => {
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => new Response('<html>404</html>', { status: 200, headers: { 'content-type': 'text/html' } })],
    ])
    expect(body).toBeNull()
  })

  it('content-type 說是 PDF 但內容不是（magic bytes 不符）時回 null', async () => {
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => pdfResponse(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))],
    ])
    expect(body).toBeNull()
  })

  // 沒有上限的 arrayBuffer() 會讓整個行程被 V8 的 heap limit 殺掉（exit 134、
  // catch 不到）。這條釘住那道上限；20MB 的門檻寫在 rss.ts 的 MAX_PDF_BYTES。
  it('正文 PDF 超過大小上限時中斷、回 null', async () => {
    const huge = new Uint8Array(21 * 1024 * 1024)
    huge.set(FAKE_PDF, 0)
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => pdfResponse(huge)],
    ])
    expect(body).toBeNull()
  })

  // 抽不出字＝掃描影像型的 PDF。這是「TWSE 換了 PDF 產生器」的唯一訊號，不能讓空字串
  // 進 corpus 假裝有內容。少了這條，把 `merged === '' ? null : merged` 改成恆回 merged
  // 的突變會存活。
  it('正文 PDF 抽不出任何文字（掃描檔）時回 null，不是空字串', async () => {
    vi.mocked(extractText).mockResolvedValueOnce({ text: '   \n  ', totalPages: 1 } as never)
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => pdfResponse()],
    ])
    expect(body).toBeNull()
  })

  // proxy 不釋放的話，大批重抓時每份 PDF 都留在記憶體直到 process 結束（#244）。
  it.each([
    ['抽取成功', () => {}, (body: string | null) => expect(body).toContain('45,224.29')],
    ['抽不出字', () => vi.mocked(extractText).mockResolvedValueOnce({ text: '  ', totalPages: 1 } as never), (body: string | null) => expect(body).toBeNull()],
    ['抽取拋錯', () => vi.mocked(extractText).mockRejectedValueOnce(new Error('bad xref')), (body: string | null) => expect(body).toBeNull()],
  ])('%s時都會釋放 PDF document proxy', async (_label, arrange, assertBody) => {
    const destroy = vi.fn(async () => {})
    vi.mocked(getDocumentProxy).mockResolvedValueOnce({ loadingTask: { destroy } } as never)
    arrange()
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => pdfResponse()],
    ])
    assertBody(body)
    expect(destroy).toHaveBeenCalledTimes(1)
    // 在 extractText 之前就 destroy 的話，真實環境下每份正文都抽不到；mock 的 extractText 不碰 proxy，只能看呼叫順序。
    if (vi.mocked(extractText).mock.invocationCallOrder.length > 0)
      expect(destroy.mock.invocationCallOrder[0]).toBeGreaterThan(vi.mocked(extractText).mock.invocationCallOrder.at(-1) ?? Infinity)
  })

  it('釋放 proxy 失敗時，已抽到的正文照樣回傳', async () => {
    vi.mocked(getDocumentProxy).mockResolvedValueOnce({ loadingTask: { destroy: vi.fn(async () => Promise.reject(new Error('worker gone'))) } } as never)
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => pdfResponse()],
    ])
    expect(body).toContain('45,224.29')
  })

  // 畸形 PDF 讓解析一直跑不完時，不能讓整輪 corpus refresh 卡到 job 逾時（#246）。
  // 只假 setTimeout：fetch 與 Response stream 照真的跑，時間只在解析開始後才推進。
  describe('解析 PDF 逾時', () => {
    const ROUTES: Array<[string, () => Response]> = [
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => pdfResponse()],
    ]
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('抽取一直不結束時，在上限內回 null、記警告，並釋放 PDF', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      // pdf.js 的 destroy 會等進行中的 task 自己結束，抽取卡住時 destroy 也跟著不回來。
      const destroy = vi.fn(() => new Promise<void>(() => {}))
      vi.mocked(getDocumentProxy).mockResolvedValueOnce({ loadingTask: { destroy } } as never)
      const { promise: started, resolve: markStarted } = deferred<void>()
      vi.mocked(extractText).mockImplementationOnce(() => {
        markStarted()
        return new Promise(() => {}) as never
      })
      const body = firstBody(ROUTES)
      await started
      await vi.advanceTimersByTimeAsync(BODY_FETCH_TIMEOUT_MS)
      expect(await body).toBeNull()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('twse announcement body failed'), expect.stringContaining('deadline'))
      expect(destroy).toHaveBeenCalledTimes(1)
    })

    // 逾時當下 proxy 還沒拿到手，沒有東西可以 destroy；它之後才回來的話仍要釋放。
    it('載入 PDF 一直不結束時，在上限內回 null，proxy 晚到也會釋放', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const destroy = vi.fn(async () => {})
      const { promise: proxy, resolve: deliverProxy } = deferred<never>()
      const { promise: started, resolve: markStarted } = deferred<void>()
      vi.mocked(getDocumentProxy).mockImplementationOnce(() => {
        markStarted()
        return proxy
      })
      const body = firstBody(ROUTES)
      await started
      await vi.advanceTimersByTimeAsync(BODY_FETCH_TIMEOUT_MS)
      expect(await body).toBeNull()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('twse announcement body failed'), expect.stringContaining('deadline'))
      expect(vi.mocked(extractText)).not.toHaveBeenCalled()
      deliverProxy({ loadingTask: { destroy } } as never)
      await vi.waitFor(() => expect(destroy).toHaveBeenCalledTimes(1))
    })

    // 逾時後已經沒人在等這個載入；它之後才失敗也不能變成 unhandled rejection 讓 process 掛掉。
    it('載入在逾時之後才失敗時，不留下 unhandled rejection', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { promise: started, resolve: markStarted } = deferred<void>()
      let failLoad: (err: Error) => void = () => {}
      vi.mocked(getDocumentProxy).mockImplementationOnce(() => {
        markStarted()
        return new Promise<never>((_, reject) => {
          failLoad = reject
        })
      })
      const body = firstBody(ROUTES)
      await started
      await vi.advanceTimersByTimeAsync(BODY_FETCH_TIMEOUT_MS)
      expect(await body).toBeNull()
      failLoad(new Error('late load failure'))
      await vi.advanceTimersByTimeAsync(0)
    })
  })

  // ★ 這條釘的是「用 fields 對位」而不是「寫死 index」。少了它，把
  //   `fields.indexOf('pdf')` 改成寫死 `data[2]` 的突變會存活——因為上面兩條 fixture 的
  //   pdf 剛好就在第 2 格，而「沒有 pdf 欄位」那條的 data[2] 是 'zh-tw'，湊出來的路徑
  //   404 之後一樣回 null，測試分辨不出差別。
  it('pdf 欄位不在固定位置時也要找得到', async () => {
    const reordered = JSON.stringify({
      stat: 'ok',
      tables: [{ fields: ['pdf', 'text', 'html', 'lang'], data: ['/news/news/tsecnews/XYZ.pdf', '', '', 'zh-tw'] }],
    })
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(reordered, { status: 200 })],
      ['/staticFiles/news/news/tsecnews/XYZ.pdf', () => pdfResponse()],
    ])
    expect(body).toContain('45,224.29')
  })

  // 下面幾條的共同點：拿不到正文要回 null 走「沒有 body 就不 enrich」那條路，
  // 不能往上拋——一篇公告的 PDF 掛掉不該讓整輪 corpus refresh 失敗。
  it('newsDetail 沒有 pdf 欄位時回 null', async () => {
    const noPdf = JSON.stringify({ stat: 'ok', tables: [{ fields: ['text', 'html', 'lang'], data: ['', '', 'zh-tw'] }] })
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(noPdf, { status: 200 })],
    ])
    expect(body).toBeNull()
    // ★ 不只是回 null——根本不該去打 /staticFiles。少了這條斷言，拿掉 `if (!pdfPath)`
    //   的突變會存活：它會去打 `/staticFilesundefined`，soft-404 之後同樣回 null。
    const called = (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(c => String(c[0]))
    expect(called.some(u => u.includes('/staticFiles'))).toBe(false)
  })

  it('正文 PDF 下載失敗時回 null，不拋', async () => {
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response(DETAIL_WITH_PDF, { status: 200 })],
      ['/staticFiles/', () => new Response('', { status: 500 })],
    ])
    expect(body).toBeNull()
  })

  it('newsDetail 回非 JSON 時回 null，不拋', async () => {
    const body = await firstBody([
      ['newsList', () => new Response(LIST, { status: 200 })],
      ['newsDetail', () => new Response('<html>維護中</html>', { status: 200 })],
    ])
    expect(body).toBeNull()
  })

  it('網址沒有 query id 時回 null（拿不到 newsDetail 的 id）', async () => {
    const noId = JSON.stringify([{ Title: 't', Url: 'https://www.twse.com.tw/zh/about/news/news/content.html', Date: '1150821' }])
    const body = await firstBody([['newsList', () => new Response(noId, { status: 200 })]])
    expect(body).toBeNull()
  })
})
