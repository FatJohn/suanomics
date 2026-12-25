import type { MarketBrief } from '@suanomics/shared'
import { MarketBriefDisclaimer } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { parseBriefJson, presentBrief, safeHttpUrl, WITHHELD_NEWS_TITLE } from './present-brief'

const CITE_A = { title: '來源 A', url: 'https://a.example/1', quote: '原文引用不上站' }
const BASE: MarketBrief = {
  headline: '美債殖利率走升',
  summary: '摘要內容。',
  relatedNews: [],
  affectedIndustries: [],
  relatedETFs: [],
  reasoningChain: ['a', 'b'],
  citations: [CITE_A],
  disclaimer: MarketBriefDisclaimer,
}
const NARRATIVE = {
  intro: '開場。建議買進。',
  sections: [{ heading: '利率', body: '本文。', takeaway: '結論', relatedNewsIds: [], claimIds: [], citationUrls: [CITE_A.url] }],
  outro: '結尾。',
}

describe('presentBrief', () => {
  it('podcast 音檔只收 https 網址，沒有或不合格時為 null', () => {
    expect(presentBrief('2095-01-01', BASE, [], 'https://audio.example/podcasts/2095-01-01.mp3').audioUrl).toBe('https://audio.example/podcasts/2095-01-01.mp3')
    expect(presentBrief('2095-01-01', BASE, []).audioUrl).toBeNull()
    expect(presentBrief('2095-01-01', BASE, [], 'http://audio.example/a.mp3').audioUrl).toBeNull()
    expect(presentBrief('2095-01-01', BASE, [], 'javascript:alert(1)').audioUrl).toBeNull()
  })

  it('敘事裡被攔截的句子不進 view', () => {
    const view = presentBrief('2095-01-01', { ...BASE, narrative: NARRATIVE }, [])
    expect(view.narrative?.intro).toBe('開場。')
    expect(JSON.stringify(view)).not.toContain('建議買')
  })

  it('標題被攔截時改用日期標題，h1 不會空白', () => {
    expect(presentBrief('2095-01-01', { ...BASE, headline: '建議買進台積電' }, []).headline).toBe('2095-01-01 總經報告')
  })

  it('段落引用由 url 對回 citation，且不帶 quote', () => {
    const view = presentBrief('2095-01-01', { ...BASE, narrative: NARRATIVE }, [])
    expect(view.narrative?.sections[0]?.citations).toEqual([{ title: '來源 A', url: CITE_A.url }])
    expect(JSON.stringify(view)).not.toContain('原文引用不上站')
  })

  it('非 http(s) 的 citation 不輸出連結', () => {
    const view = presentBrief('2095-01-01', { ...BASE, citations: [CITE_A, { ...CITE_A, url: 'javascript:alert(1)' }] }, [])
    expect(view.sources.map(c => c.url)).toEqual([CITE_A.url])
  })

  it('viewpoints 逐點過濾，被攔截的點不顯示', () => {
    const view = presentBrief('2095-01-01', { ...BASE, viewpoints: { supportPoints: ['需求強', '建議加碼'], riskPoints: ['匯率'], netRead: '淨讀。' } }, [])
    expect(view.viewpoints?.supportPoints.map(p => p.text)).toEqual(['需求強'])
  })
})

// 每個論點旁的「見該段」要連到讀者實際看到的那一段
describe('presentBrief 正反觀點的段落參照', () => {
  const section = (heading: string, body: string) => ({ ...NARRATIVE.sections[0] as NonNullable<typeof NARRATIVE.sections[0]>, heading, body })
  const narrative = { ...NARRATIVE, sections: [section('甲', '甲本文。'), section('乙', '建議買進。'), section('丙', '丙本文。')] }
  const viewpoints = { supportPoints: ['支持一', '支持二', '支持三'], riskPoints: ['風險一', '建議加碼'], netRead: '淨讀。', supportRefs: [1, 3, null], riskRefs: [2, 1] }

  it('段落號對到顯示序號，整段被攔截的段落之後的號往前補', () => {
    const view = presentBrief('2095-01-01', { ...BASE, narrative, viewpoints }, [])
    expect(view.viewpoints?.supportPoints).toEqual([
      { text: '支持一', section: 1 },
      { text: '支持二', section: 2 },
      { text: '支持三', section: 'overall' },
    ])
  })

  // 段落被攔下不等於論點是整體性的，標「整體判斷」會說錯，所以不標。
  it('指到被攔截段落的參照不標，被攔截的論點連同參照一起拿掉', () => {
    const view = presentBrief('2095-01-01', { ...BASE, narrative, viewpoints }, [])
    expect(view.viewpoints?.riskPoints).toEqual([{ text: '風險一', section: null }])
  })

  it('舊報告沒有參照時不標任何段落', () => {
    const view = presentBrief('2095-01-01', { ...BASE, narrative, viewpoints: { supportPoints: ['支持一', '支持二'], riskPoints: ['風險一', '風險二'], netRead: '淨讀。' } }, [])
    expect(view.viewpoints?.supportPoints).toEqual([{ text: '支持一', section: null }, { text: '支持二', section: null }])
  })
})

describe('presentBrief 敘事 markdown', () => {
  it('刪句後敘事不殘留不成對的強調標記', () => {
    const narrative = { ...NARRATIVE, intro: '**建議買進。**開場。', sections: [{ ...NARRATIVE.sections[0] as NonNullable<typeof NARRATIVE.sections[0]>, body: '**建議買進。**本文。' }], outro: '**建議買進。**結尾。' }
    const view = presentBrief('2095-01-01', { ...BASE, narrative }, [])
    expect([view.narrative?.intro, view.narrative?.sections[0]?.body, view.narrative?.outro]).toEqual(['開場。', '本文。', '結尾。'])
  })
})

describe('presentBrief 過濾後的空內容', () => {
  // 標題與目錄只剩小標，被攔截成空字串時會變成沒有文字的 h2 與連結。
  it('小標被攔截時改用通用小標', () => {
    const narrative = { ...NARRATIVE, sections: [{ ...NARRATIVE.sections[0] as NonNullable<typeof NARRATIVE.sections[0]>, heading: '建議買進' }] }
    expect(presentBrief('2095-01-01', { ...BASE, narrative }, []).narrative?.sections[0]?.heading).toBe('詳解')
  })

  it('本文整段被攔截的段落不輸出', () => {
    const narrative = { ...NARRATIVE, sections: [{ ...NARRATIVE.sections[0] as NonNullable<typeof NARRATIVE.sections[0]>, body: '建議買進。' }] }
    expect(presentBrief('2095-01-01', { ...BASE, narrative }, []).narrative?.sections).toEqual([])
  })
})

describe('presentBrief 牽動產業', () => {
  const INDUSTRY = { name: '半導體', direction: 'negative' as const, confidence: 'medium' as const, reasoning: '費半重挫。' }

  it('帶出產業、方向、信心與理由', () => {
    const view = presentBrief('2095-01-01', { ...BASE, affectedIndustries: [INDUSTRY] }, [])
    expect(view.industries).toEqual([{ name: '半導體', direction: 'negative', confidence: 'medium', reasoning: '費半重挫。', citations: [] }])
  })

  it('理由裡被攔截的句子不進 view', () => {
    const view = presentBrief('2095-01-01', { ...BASE, affectedIndustries: [{ ...INDUSTRY, reasoning: '費半重挫。建議賣出。' }] }, [])
    expect(view.industries[0]?.reasoning).toBe('費半重挫。')
  })

  it('理由是 placeholder 類字串或空白時降級成沒有理由，產業本身照列（#124）', () => {
    const industries = [{ ...INDUSTRY, name: '電機機械', reasoning: 'placeholder' }, { ...INDUSTRY, name: '航運業', reasoning: '  \n' }, INDUSTRY]
    const view = presentBrief('2095-01-01', { ...BASE, affectedIndustries: industries }, [])
    expect(view.industries.map(i => [i.name, i.reasoning])).toEqual([['電機機械', ''], ['航運業', ''], ['半導體', '費半重挫。']])
  })

  it('產業名被攔截時整筆不輸出', () => {
    const view = presentBrief('2095-01-01', { ...BASE, affectedIndustries: [{ ...INDUSTRY, name: '建議買進' }, INDUSTRY] }, [])
    expect(view.industries.map(i => i.name)).toEqual(['半導體'])
  })
})

describe('presentBrief 產業理由的出處', () => {
  const INDUSTRY = { name: '半導體業', direction: 'negative' as const, confidence: 'medium' as const, reasoning: '費半重挫。' }
  const CITE_B = { title: '來源 B', url: 'https://b.example/1', quote: 'q' }
  const CITE_C = { title: '來源 C', url: 'https://c.example/1', quote: 'q' }
  const CITE_D = { title: '來源 D', url: 'https://d.example/1', quote: 'q' }
  const brief = (citationUrls: string[] | undefined, reasoning = INDUSTRY.reasoning): MarketBrief => ({
    ...BASE,
    citations: [CITE_A, CITE_B, CITE_C, CITE_D],
    affectedIndustries: [{ ...INDUSTRY, reasoning, ...(citationUrls ? { citationUrls } : {}) }],
    cascadeChains: [{
      industry: '晶圓代工',
      mechanism: 'm',
      affectedTickers: [],
      direction: 'negative',
      citations: [{ ...CITE_D, title: '鏈上的標題' }],
      forceGroup: INDUSTRY.name,
    }],
  })
  const shown = (b: MarketBrief) => presentBrief('2095-01-01', b, []).industries[0]?.citations

  it('只列核對過的來源，標題用報告引用清單裡的標題，同網址只列一次', () => {
    expect(shown(brief([CITE_B.url, CITE_A.url, CITE_B.url]))).toEqual([{ title: '來源 B', url: CITE_B.url }, { title: '來源 A', url: CITE_A.url }])
  })

  it.each([['沒有對應來源', []], ['沒有核對結果', undefined]])('%s時不列出處，也不拿連動鏈的引用頂替，理由照常顯示', (_, urls) => {
    const view = presentBrief('2095-01-01', brief(urls), [])
    expect(view.industries).toEqual([{ ...INDUSTRY, citations: [] }])
  })

  it('理由沒有內容時不列出處', () => {
    expect(shown(brief([CITE_A.url], 'placeholder'))).toEqual([])
  })

  it('不在報告引用清單裡的網址不列', () => {
    expect(shown(brief(['https://unknown.example/x', CITE_C.url]))).toEqual([{ title: '來源 C', url: CITE_C.url }])
  })

  it('最多列 3 個出處', () => {
    expect(shown(brief([CITE_A.url, CITE_B.url, CITE_C.url, CITE_D.url]))?.map(c => c.url)).toEqual([CITE_A.url, CITE_B.url, CITE_C.url])
  })
})

// 出處區：引用來源與選稿合成一份，同一則新聞只出現一次（#146 項目 4）
describe('presentBrief 出處', () => {
  const CITE_B = { title: '來源 B', url: 'https://www.b.example/1', quote: 'q' }
  const news = (id: number, url: string, selected: boolean, title = `新聞 ${id}`) => ({
    id,
    title,
    url,
    publishedAt: new Date('2095-01-01T18:00:00Z'),
    sourceName: `來源站 ${id}`,
    selected,
  })

  it('引用對到新聞時帶來源名與台北日期，沒選稿的不帶新聞頁', () => {
    const view = presentBrief('2095-01-01', BASE, [news(7, CITE_A.url, false)])
    expect(view.sources).toEqual([{ title: '來源 A', url: CITE_A.url, sourceName: '來源站 7', date: '2095-01-02', newsId: null }])
  })

  it('選稿也被引用時只列一次，帶新聞頁', () => {
    const view = presentBrief('2095-01-01', BASE, [news(7, CITE_A.url, true)])
    expect(view.sources).toEqual([{ title: '來源 A', url: CITE_A.url, sourceName: '來源站 7', date: '2095-01-02', newsId: 7 }])
  })

  it('沒被引用的選稿接在引用之後，標題被攔截時用替代標題', () => {
    const view = presentBrief('2095-01-01', BASE, [news(8, 'https://c.example/2', true, '建議買進台積電'), news(9, 'javascript:alert(1)', true)])
    expect(view.sources.map(s => [s.title, s.url, s.newsId])).toEqual([
      ['來源 A', CITE_A.url, null],
      [WITHHELD_NEWS_TITLE, 'https://c.example/2', 8],
      ['新聞 9', null, 9],
    ])
  })

  it('引用清單裡重複的網址只列一次', () => {
    const view = presentBrief('2095-01-01', { ...BASE, citations: [CITE_A, { ...CITE_A, title: '同網址' }] }, [])
    expect(view.sources.map(s => s.url)).toEqual([CITE_A.url])
  })

  it('引用對不到新聞時來源名用網域、沒有日期', () => {
    const view = presentBrief('2095-01-01', { ...BASE, citations: [CITE_B] }, [])
    expect(view.sources).toEqual([{ title: '來源 B', url: CITE_B.url, sourceName: 'b.example', date: null, newsId: null }])
  })
})

describe('parseBriefJson', () => {
  it('不合 schema 時帶日期丟錯，擋下這次部署而不是發佈未驗證內容', () => {
    expect(() => parseBriefJson('2095-01-01', null)).toThrow('2095-01-01')
  })
})

describe('safeHttpUrl', () => {
  it('只放行 http 與 https', () => {
    expect(safeHttpUrl('https://a.example/x')).toBe('https://a.example/x')
    expect(safeHttpUrl('http://a.example/x')).toBe('http://a.example/x')
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('不是網址')).toBeNull()
  })
})

// #173：只有標題、沒檢索到文件的新聞只列成線索，講義頁只顯示標題與連結。
describe('presentBrief 線索清單', () => {
  const LEAD = { title: '繼稀土後中國再祭出口管制！這次輪到出貨占全球97%的人形機器人產業', url: 'https://news.example/robot' }

  it('帶出線索的標題與連結', () => {
    expect(presentBrief('2095-01-01', { ...BASE, leads: [LEAD] }, []).leads).toEqual([LEAD])
  })

  it('舊報告沒有 leads 時為空陣列', () => {
    expect(presentBrief('2095-01-01', BASE, []).leads).toEqual([])
  })

  it('線索的選稿不再列進出處', () => {
    const selected = { id: 5, title: LEAD.title, url: LEAD.url, publishedAt: null, sourceName: '來源站', selected: true }
    const view = presentBrief('2095-01-01', { ...BASE, leads: [LEAD] }, [selected])
    expect(view.sources.map(s => s.url)).toEqual([CITE_A.url])
  })

  it('標題被攔截而不列線索的選稿仍列在出處', () => {
    const title = '建議買進台積電'
    const selected = { id: 5, title, url: LEAD.url, publishedAt: null, sourceName: '來源站', selected: true }
    const view = presentBrief('2095-01-01', { ...BASE, leads: [{ ...LEAD, title }] }, [selected])
    expect(view.leads).toEqual([])
    expect(view.sources.map(s => s.url)).toEqual([CITE_A.url, LEAD.url])
    expect(view.sources[1]?.title).not.toContain('建議買進')
  })

  it('標題有一部分被攔截時整則不列，不顯示截斷的標題', () => {
    expect(presentBrief('2095-01-01', { ...BASE, leads: [{ ...LEAD, title: '外資喊進AI股。分析師建議買進台積電' }] }, []).leads).toEqual([])
  })

  it('非 http(s) 連結與被攔截的標題不輸出', () => {
    const view = presentBrief('2095-01-01', { ...BASE, leads: [{ ...LEAD, url: 'javascript:alert(1)' }, { ...LEAD, title: '建議買進台積電' }] }, [])
    expect(view.leads).toEqual([])
  })
})
