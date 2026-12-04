import { describe, expect, it } from 'vitest'
import { parseTreasuryPressList } from './treasury-press-list.js'

// 2026-12-04 從 https://home.treasury.gov/news/press-releases 原樣截取的前三則（Drupal 輸出，屬性不帶引號）。
const LISTING = `<div class=content--2col__body data-news-list data-news-search-list data-news-category=press-releases><div><span class=date-format><time datetime=2026-12-03T14:50:00Z class=datetime>December 3, 2026</time>
</span><span>&nbsp;&nbsp;&nbsp;<span class=subcategory><a href=/news/press-releases/readouts hreflang=en>Readouts</a></span></span><h3 class=featured-stories__headline><a href=/news/press-releases/sb0703/ hreflang=en>READOUT: Secretary of the Treasury Scott Bessent&rsquo;s Call with Japanese Minister of Finance Satsuki Katayama</a></h3></div><div><span class=date-format><time datetime=2026-12-02T15:00:00Z class=datetime>December 2, 2026</time>
</span><span></span><h3 class=featured-stories__headline><a href=/news/press-releases/sb0702/ hreflang=en>Operation Economic Outcast Targets UAE Branches of Pakistan-Based Bank</a></h3></div><div><span class=date-format><time datetime=2026-12-02T11:00:00Z class=datetime>December 2, 2026</time>
</span><span></span><h3 class=featured-stories__headline><a href=/news/press-releases/sb0701/ hreflang=en>100 Days of Operation Economic Outcast: The Dominoes Are Falling for the Iranian Regime</a></h3></div></div>`

const PAGE_URL = 'https://home.treasury.gov/news/press-releases'

describe('parseTreasuryPressList', () => {
  it('依列表順序取出標題、絕對網址與發布時間，子分類連結不算一則', () => {
    expect(parseTreasuryPressList(LISTING, PAGE_URL)).toEqual([
      {
        externalId: 'https://home.treasury.gov/news/press-releases/sb0703/',
        title: 'READOUT: Secretary of the Treasury Scott Bessent’s Call with Japanese Minister of Finance Satsuki Katayama',
        url: 'https://home.treasury.gov/news/press-releases/sb0703/',
        publishedAt: new Date('2026-12-03T14:50:00Z'),
        excerpt: '',
      },
      {
        externalId: 'https://home.treasury.gov/news/press-releases/sb0702/',
        title: 'Operation Economic Outcast Targets UAE Branches of Pakistan-Based Bank',
        url: 'https://home.treasury.gov/news/press-releases/sb0702/',
        publishedAt: new Date('2026-12-02T15:00:00Z'),
        excerpt: '',
      },
      {
        externalId: 'https://home.treasury.gov/news/press-releases/sb0701/',
        title: '100 Days of Operation Economic Outcast: The Dominoes Are Falling for the Iranian Regime',
        url: 'https://home.treasury.gov/news/press-releases/sb0701/',
        publishedAt: new Date('2026-12-02T11:00:00Z'),
        excerpt: '',
      },
    ])
  })

  it('時間解析不了時 publishedAt 為 null，標題或連結缺的那則略過', () => {
    const html = `<div data-news-list>
      <div><time datetime=not-a-date>?</time><h3 class=featured-stories__headline><a href=/news/press-releases/sb0001/>Kept</a></h3></div>
      <div><time datetime=2026-12-01T00:00:00Z>x</time><h3 class=featured-stories__headline><a href=/news/press-releases/sb0002/>  </a></h3></div>
      <div><time datetime=2026-12-01T00:00:00Z>x</time><h3 class=featured-stories__headline><a>No link</a></h3></div>
    </div>`
    const entries = parseTreasuryPressList(html, PAGE_URL)
    expect(entries.map(e => e.title)).toEqual(['Kept'])
    expect(entries[0]?.publishedAt).toBeNull()
  })

  it('找不到列表容器（改版或錯誤頁）時 throw，讓來源記為失敗而不是靜默零則', () => {
    expect(() => parseTreasuryPressList('<html><body>Access Denied</body></html>', PAGE_URL)).toThrow(/data-news-list/)
  })

  it('列表容器在但沒有任何一則時回空陣列', () => {
    expect(parseTreasuryPressList('<div data-news-list></div>', PAGE_URL)).toEqual([])
  })
})
