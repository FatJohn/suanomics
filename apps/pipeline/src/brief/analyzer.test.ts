import type { MarketBrief } from '@suanomics/shared'
import { MarketBriefDisclaimer } from '@suanomics/shared'
import { describe, expect, it } from 'vitest'
import { finalizeBriefSafety, INSUFFICIENT_CITATION_URL } from './analyzer.js'

describe('finalizeBriefSafety cross-field compliance', () => {
  it('treats a ticker and a direction verb in separate prose fields as non-violation', () => {
    // headline 含 ticker 2330、summary 含 bare 加碼、各自欄位皆 clean（非 reader-adjacent）→ 內容不動
    const brief: MarketBrief = {
      headline: '台股焦點 2330',
      summary: '加碼買盤的觀察',
      relatedNews: [],
      affectedIndustries: [],
      relatedETFs: [],
      reasoningChain: ['步驟一', '步驟二'],
      citations: [{ title: 't', url: 'https://known/1', quote: 'q' }],
      disclaimer: MarketBriefDisclaimer,
    }
    const out = finalizeBriefSafety(brief)
    expect(out.headline).toBe('台股焦點 2330')
    expect(out.summary).toBe('加碼買盤的觀察')
  })
})

// CascadeChainSchema 的 citation url 只要 min(1)、MarketBriefCitationSchema 要 .url()。
// 兩者不對稱、而 adaptAnalystToMarketBrief 是把 chain citations 直接 flatMap 過去的，
// 所以一個沒有 scheme 的字串（例如新聞內部 id）會一路走到 MarketBriefSchema.parse 才炸。
// 炸掉的代價不是少一條引用：db-related／cache-hit 會被 runAnalyze 的 try/catch 接住、
// 整套 decomposer + tier1 + tier2 重跑一次（帳單翻倍、使用者拿到完全不同的分析），
// 其餘 mode 則直接 job 失敗。
describe('finalizeBriefSafety citation url gate', () => {
  const clean: MarketBrief = {
    headline: 'h',
    summary: 's',
    relatedNews: [],
    affectedIndustries: [],
    relatedETFs: [],
    reasoningChain: ['步驟一', '步驟二'],
    citations: [{ title: 't', url: 'https://real/1', quote: 'q' }],
    disclaimer: MarketBriefDisclaimer,
  }

  it('drops an unparsable citation url instead of throwing', () => {
    const out = finalizeBriefSafety({
      ...clean,
      citations: [
        { title: 't', url: '6578928', quote: 'q' },
        { title: 't2', url: 'https://real/1', quote: 'q' },
      ],
    })
    expect(out.citations.map(c => c.url)).toEqual(['https://real/1'])
  })

  it('keeps every url the schema itself accepts, not just http(s)', () => {
    // 判準必須跟 MarketBriefCitationSchema 是同一份，不能收緊成「只留 http(s)」：
    // data:insufficient 是 graceful sentinel（收緊就會把 placeholder 自己殺掉），
    // analyses://<id> 是 routing.ts 的 toRetrievedArticleShape 會餵進候選池的內部
    // 引用——兩者都過得了 .url()，都不是這裡要處理的對象。
    const urls = [INSUFFICIENT_CITATION_URL, 'analyses://12', 'https://real/1']
    const out = finalizeBriefSafety({
      ...clean,
      citations: urls.map(u => ({ title: 't', url: u, quote: 'q' })),
    })
    expect(out.citations.map(c => c.url)).toEqual(urls)
  })

  it('falls back to the placeholder when every citation url is unparsable', () => {
    // 過濾掉之後可能是空陣列、而 MarketBriefSchema.citations 是 min(1)——
    // 少了這一步，只是把 throw 從 url 換成 too_small、什麼也沒修好。
    const out = finalizeBriefSafety({
      ...clean,
      citations: [
        { title: 't', url: '6578928', quote: 'q' },
        { title: 't2', url: 'spaceX_ipo_inflation_shock', quote: 'q' },
      ],
    })
    expect(out.citations).toHaveLength(1)
    expect(out.citations[0]?.url).toBe(INSUFFICIENT_CITATION_URL)
  })

  // 丟掉之後要留得下痕跡。這裡把「爛 url」從『炸掉 → fallback → background_jobs
  // 記下 fallbackFrom』換成『安靜丟掉』，如果只留一行 console.warn，就等於用一個
  // 靜默失敗換掉另一個——而這整份 spec 就是在治靜默失敗。
  it('records the drop count in the optional stats object', () => {
    const stats = { droppedCitationUrls: 0 }
    finalizeBriefSafety({
      ...clean,
      citations: [
        { title: 't', url: '6578928', quote: 'q' },
        { title: 't2', url: 'https://real/1', quote: 'q' },
      ],
    }, stats)
    expect(stats.droppedCitationUrls).toBe(1)
  })

  it('leaves the stats object at zero when nothing is dropped', () => {
    const stats = { droppedCitationUrls: 0 }
    finalizeBriefSafety(clean, stats)
    expect(stats.droppedCitationUrls).toBe(0)
  })

  it('still throws when the parse failure is not citation-url shaped', () => {
    // 反向對照：這裡只拆掉「爛 citation url」這一種 throw。db-related／cache-hit 的
    // fallback 網子還在，別把它讀成「finalizeBriefSafety 從此不會 throw」。
    // relatedNews.url 同樣是 .url()、而且沒有任何一層在過濾它。
    expect(() => finalizeBriefSafety({
      ...clean,
      relatedNews: [{ title: 'n', url: '6578928', relationType: 'cause', reasoning: 'r' }],
    })).toThrow()
  })
})

describe('finalizeBriefSafety summary clamp (#239)', () => {
  it('does not leave a trailing lead-in when the summary is over 300', () => {
    const body = `${'甲'.repeat(270)}。`
    const out = finalizeBriefSafety({
      headline: 'h',
      summary: `${body}政策面有三則消息。一是聯準會${'乙'.repeat(40)}。`,
      relatedNews: [],
      affectedIndustries: [],
      relatedETFs: [],
      reasoningChain: ['步驟一', '步驟二'],
      citations: [{ title: 't', url: 'https://real/1', quote: 'q' }],
      disclaimer: MarketBriefDisclaimer,
    })
    expect(out.summary).toBe(body)
  })
})

// #240：連動鏈從 2 年期殖利率與政策利率的差距推出政策方向，素材沒有這個判斷的來源。
describe('finalizeBriefSafety rate-gap policy inference in cascade chains', () => {
  const chain = (mechanism: string): NonNullable<MarketBrief['cascadeChains']>[number] => ({
    industry: '金融',
    mechanism,
    affectedTickers: [],
    direction: 'neutral',
    citations: [],
  })
  const brief = (mechanism: string): MarketBrief => ({
    headline: 'h',
    summary: 's',
    relatedNews: [],
    affectedIndustries: [],
    relatedETFs: [],
    reasoningChain: ['步驟一', '步驟二'],
    citations: [{ title: 't', url: 'https://real/1', quote: 'q' }],
    disclaimer: MarketBriefDisclaimer,
    cascadeChains: [chain(mechanism)],
  })
  const LEVELS = '美債 2 年期殖利率 4.61%（12/4），聯邦資金利率目標區間 3.50%–3.75%（10/30）。'
  const INFERENCE = '兩者期限與資料日不同，相減差距 0.86 個百分點，與政策利率走高的預期方向一致。'

  it('drops the inference sentence and keeps the level sentence', () => {
    const out = finalizeBriefSafety(brief(`${LEVELS}${INFERENCE}`))
    expect(out.cascadeChains?.[0]?.mechanism).toBe(LEVELS)
  })

  it('falls back to the placeholder when the whole mechanism is the inference', () => {
    const out = finalizeBriefSafety(brief(INFERENCE))
    expect(out.cascadeChains?.[0]?.mechanism).toBe('（內容因合規調整已移除）')
  })

  // fresh review：整段判斷再從尾端逐句丟，會刪錯句也會漏刪。
  it('drops only the inference sentence, wherever it sits', () => {
    // 各句單看都不是推論，合起來才湊齊關鍵字。
    const clean = '美債 2 年期殖利率高於 3.5%。聯邦資金利率目標區間仍為 3.50%–3.75%。市場對降息的討論升溫，金融股評價隨之調整。'
    expect(finalizeBriefSafety(brief(clean)).cascadeChains?.[0]?.mechanism).toBe(clean)
    const first = '美債 2 年期殖利率高於聯邦資金利率目標區間上限，暗示升息機率仍在。'
    const rest = '原油期貨同步走高，航運成本上升。'
    expect(finalizeBriefSafety(brief(`${first}${rest}`)).cascadeChains?.[0]?.mechanism).toBe(rest)
  })

  // 12/7 影子報告的這一句在 reasoningChain（網站上的「連動鏈」）。
  it('drops the inference from reasoningChain, summary and dailyThesis', () => {
    const shadow = '美國聯邦資金利率目標區間 3.75% 至 4%（12/6）、美債 2 年期殖利率 4.86%（12/3），兩者期限與資料日不同，高於區間上限 0.86 個百分點，與政策利率走高的預期方向一致；10 年期實質利率 2.95%（12/3）上升，折現率偏高對高估值資產形成壓力。'
    const out = finalizeBriefSafety({
      ...brief(LEVELS),
      summary: `台股承壓。${INFERENCE}`,
      dailyThesis: `今日觀察主軸在於外資動向。${INFERENCE}`,
      reasoningChain: ['步驟一', shadow, '步驟二'],
    })
    expect(out.reasoningChain).toEqual(['步驟一', '步驟二'])
    expect(out.summary).toBe('台股承壓。')
    expect(out.dailyThesis).toBe('今日觀察主軸在於外資動向。')
  })

  it('leaves a FedWatch-sourced direction alone', () => {
    const sourced = 'FedWatch 顯示 12 月降息機率升至 70%，美債 2 年期殖利率同步回落，聯邦資金利率目標區間仍為 3.50%–3.75%。'
    const out = finalizeBriefSafety(brief(sourced))
    expect(out.cascadeChains?.[0]?.mechanism).toBe(sourced)
  })
})
