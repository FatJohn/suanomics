import type { MarketBrief } from '@suanomics/shared'
import { MarketBriefDisclaimer, MarketBriefSchema } from '@suanomics/shared'
import { experimental_AstroContainer as AstroContainer } from 'astro/container'
import { describe, expect, it } from 'vitest'
import { presentBrief } from '../lib/present-brief'
import BriefArticle from './BriefArticle.astro'

const CITE = { title: '來源 A', url: 'https://a.example/1', quote: 'q' }
const section = (heading: string) => ({ heading, body: `${heading}本文。`.repeat(50), takeaway: `${heading}的結論。`, relatedNewsIds: [], claimIds: [], citationUrls: [CITE.url] })
const NEW_BRIEF: MarketBrief = {
  headline: '外資現貨與期貨不同調',
  dailyThesis: '政策不確定性壓著反彈，資金仍在觀望。',
  summary: '摘要內容。',
  relatedNews: [],
  affectedIndustries: [],
  relatedETFs: [],
  reasoningChain: ['a', 'b'],
  citations: [CITE],
  disclaimer: MarketBriefDisclaimer,
  narrative: { intro: '導讀。'.repeat(50), sections: [section('外資現貨'), section('日銀決議')], outro: '目前的判斷。'.repeat(30) },
}
const OLD_BRIEF: MarketBrief = {
  ...NEW_BRIEF,
  viewpoints: { supportPoints: ['支持理由一', '支持理由二'], riskPoints: ['風險理由一', '風險理由二'], netRead: '綜合來看。'.repeat(30), supportRefs: [2, null], riskRefs: [1, 1] },
}

async function render(brief: MarketBrief): Promise<string> {
  const container = await AstroContainer.create()
  return container.renderToString(BriefArticle, { props: { brief: presentBrief('2095-01-01', MarketBriefSchema.parse(brief), []), lectureNo: 1 } })
}

const text = (html: string) => html.replace(/<[^>]+>/g, '')

describe('講義頁的正反觀點區', () => {
  it('舊報告照舊顯示兩欄理由與總結，目錄有該區', async () => {
    const html = await render(OLD_BRIEF)
    for (const s of ['正反觀點', '支持主軸成立的理由', '支持理由一', '可能推翻主軸的風險', '風險理由二', '綜合來看。', '整體判斷'])
      expect(text(html)).toContain(s)
    expect(html).toContain('href="#views"')
  })

  // 段落標題不再有編號，連結文字寫「見詳解 2」讀者對不到。
  it('舊報告的論點連到它依據的段落，不提已經拿掉的編號', async () => {
    const html = await render(OLD_BRIEF)
    expect(html).toMatch(/<a[^>]*href="#sec-2"[^>]*aria-label="見該段：日銀決議"[^>]*>見該段<\/a>/)
    expect(text(html)).not.toMatch(/見詳解/)
  })

  it('新報告沒有正反觀點區，目錄也沒有', async () => {
    const html = await render(NEW_BRIEF)
    expect(html).not.toContain('正反觀點')
    expect(html).not.toContain('#views')
  })
})

describe('講義頁的段落標題', () => {
  it.each([['新報告', NEW_BRIEF], ['舊報告', OLD_BRIEF]])('%s只留小標，不編號', async (_, brief) => {
    const html = await render(brief)
    expect(html).toMatch(/<h2 id="sec-1-title"[^>]*>外資現貨<\/h2>/)
    expect(html).toMatch(/<a href="#sec-2"[^>]*>日銀決議<\/a>/)
    expect(text(html)).not.toMatch(/詳解 ?\d/)
  })
})

describe('講義頁的線索區', () => {
  // 線索也會列分析過、但沒寫進詳解的新聞，說明不能寫成「只有標題」「未據以分析」。
  it('說明對兩種線索都成立', async () => {
    const html = text(await render({ ...NEW_BRIEF, leads: [{ title: '簽證新聞', url: 'https://l.example/1' }] }))
    expect(html).toContain('簽證新聞')
    expect(html).not.toMatch(/只有標題，|未據以分析/)
  })
})
