import type { DecomposerOutput, RetrievedArticle } from './types.js'
import { describe, expect, it } from 'vitest'
import { buildAliasMap } from './entity-aliases.js'
import { filterRelevantToEvent } from './event-relevance.js'
import { buildTopicAliasMap } from './topic-aliases.js'

const ALIASES = buildAliasMap([{ canonical: 'fed', aliases: ['Fed', 'FOMC', '聯準會'] }])
const TOPICS = buildTopicAliasMap([
  { canonical: 'export-controls', aliases: ['出口管制'] },
  { canonical: 'robotics', aliases: ['機器人'] },
  { canonical: 'trade', aliases: ['貿易'] },
  { canonical: 'supply-chain', aliases: ['供應鏈韌性'] },
  { canonical: 'geopolitics', aliases: ['地緣政治'] },
  { canonical: 'us-china', aliases: ['美中關係'] },
  { canonical: 'semiconductor', aliases: ['半導體'] },
])

function decomposed(name: string, topicTags: string[], kind = 'org'): DecomposerOutput {
  // 檢索用的 hypothesis 刻意放和事件無關的 entity／topic：相關度只看事件本身，不看下游假設。
  return { primaryEntity: { name, kind }, topicTags, cascadeHypotheses: [{ industry: 'i', mechanism: 'm', retrieveQuery: { entities: ['台積電'], topics: ['semiconductor'], days: 7 } }] }
}

function doc(url: string, entities: unknown[], topicTags: string[]): RetrievedArticle {
  return { id: url, url, title: url, contentSummary: null, entities, topicTags, fetchedAt: '2026-11-30' }
}

function relevantUrls(d: DecomposerOutput, docs: RetrievedArticle[]): string[] {
  return filterRelevantToEvent(d, docs, ALIASES, TOPICS).map(x => x.url)
}

describe('filterRelevantToEvent', () => {
  it('文件的 entity 與事件主體同一個（經 alias 對照）時相關', () => {
    expect(relevantUrls(decomposed('聯準會', []), [doc('a', [{ name: 'FOMC', kind: 'org' }], [])])).toEqual(['a'])
  })

  it('entity 比對不分大小寫與前後空白', () => {
    expect(relevantUrls(decomposed('Nvidia', []), [doc('a', [{ name: ' NVIDIA ' }], [])])).toEqual(['a'])
  })

  it('只和檢索 hypothesis 的 entity／topic 重疊、與事件主體和 topic 都不重疊時不相關', () => {
    expect(relevantUrls(decomposed('聯準會', ['出口管制', '機器人']), [doc('a', [{ name: '台積電' }], ['semiconductor'])])).toEqual([])
  })

  it('事件的 topic 有兩個以上出現在文件時相關（經 topic alias 對照）', () => {
    expect(relevantUrls(decomposed('中國商務部', ['出口管制', '機器人']), [doc('a', [], ['export-controls', 'robotics'])])).toEqual(['a'])
  })

  it('只重疊一個 topic 時不相關', () => {
    expect(relevantUrls(decomposed('中國商務部', ['出口管制', '機器人']), [doc('a', [], ['export-controls', 'semiconductor'])])).toEqual([])
  })

  it('同一個事件 topic 經 alias 展開命中多個文件 tag 只算一個', () => {
    expect(relevantUrls(decomposed('中國商務部', ['出口管制']), [doc('a', [], ['export-controls', '出口管制'])])).toEqual([])
  })

  it('事件這一側同一個 alias group 的 topic（中英各一、或重複）只算一個', () => {
    expect(relevantUrls(decomposed('中國商務部', ['出口管制', 'export-controls']), [doc('a', [], ['export-controls'])])).toEqual([])
    expect(relevantUrls(decomposed('中國商務部', ['機器人', '機器人']), [doc('b', [], ['robotics'])])).toEqual([])
  })

  it('entity 格式不符（不是帶 name 字串的物件）時略過該 entity，不丟例外', () => {
    expect(relevantUrls(decomposed('聯準會', []), [doc('a', ['聯準會', null, { name: 3 }], [])])).toEqual([])
  })

  it('保留相關文件的原順序，只濾掉不相關的', () => {
    const docs = [doc('a', [{ name: 'Fed' }], []), doc('b', [], []), doc('c', [{ name: '聯準會' }], [])]
    expect(relevantUrls(decomposed('FOMC', []), docs)).toEqual(['a', 'c'])
  })

  describe('泛稱主體', () => {
    it('主體是國家或地區泛稱（例如「中國」）時，文件只因帶有同一個 entity 不算相關', () => {
      expect(relevantUrls(decomposed('中國', [], 'country'), [doc('a', [{ name: '中國' }], [])])).toEqual([])
      expect(relevantUrls(decomposed('歐盟', [], 'org'), [doc('a', [{ name: '歐盟' }], [])])).toEqual([])
    })

    it('名稱在泛稱清單時不看 decomposer 給的 kind', () => {
      expect(relevantUrls(decomposed(' China ', [], 'government'), [doc('a', [{ name: 'China' }], [])])).toEqual([])
      expect(relevantUrls(decomposed('U.S.', [], 'government'), [doc('a', [{ name: 'U.S.' }], [])])).toEqual([])
      expect(relevantUrls(decomposed('香港', [], 'city'), [doc('a', [{ name: '香港' }], [])])).toEqual([])
    })

    it('kind 是國家或地區時，不在泛稱清單的名稱也算泛稱', () => {
      expect(relevantUrls(decomposed('沙烏地阿拉伯', [], 'Country'), [doc('a', [{ name: '沙烏地阿拉伯' }], [])])).toEqual([])
      expect(relevantUrls(decomposed('東南亞', [], 'region'), [doc('a', [{ name: '東南亞' }], [])])).toEqual([])
      expect(relevantUrls(decomposed('泰國', [], 'economy'), [doc('a', [{ name: '泰國' }], [])])).toEqual([])
    })

    it('泛稱主體的事件仍可經兩個非泛用 topic 判為相關', () => {
      expect(relevantUrls(decomposed('中國', ['半導體', '機器人'], 'country'), [doc('a', [{ name: '中國' }], ['semiconductor', 'robotics'])])).toEqual(['a'])
    })

    it('主體不是泛稱時 entity 路徑照舊', () => {
      expect(relevantUrls(decomposed('中國商務部', [], 'org'), [doc('a', [{ name: '中國商務部' }], [])])).toEqual(['a'])
    })
  })

  describe('泛用 topic', () => {
    it('文件和事件只在泛用 topic tag 上重疊時不算相關', () => {
      expect(relevantUrls(decomposed('X', ['trade', 'supply-chain', 'geopolitics', 'us-china']), [doc('a', [], ['trade', 'supply-chain', 'geopolitics', 'us-china'])])).toEqual([])
    })

    it('泛用 topic 經 alias 對照也算泛用（中文同義詞）', () => {
      expect(relevantUrls(decomposed('X', ['貿易', '供應鏈韌性']), [doc('a', [], ['trade', 'supply-chain'])])).toEqual([])
    })

    it('泛用 topic 不計入門檻：一個泛用加一個具體重疊仍不相關', () => {
      expect(relevantUrls(decomposed('X', ['機器人', 'trade']), [doc('a', [], ['robotics', 'trade'])])).toEqual([])
    })

    it('兩個非泛用 topic 重疊時，另有泛用 topic 重疊不影響判定', () => {
      expect(relevantUrls(decomposed('X', ['機器人', '半導體', 'trade']), [doc('a', [], ['robotics', 'semiconductor', 'trade'])])).toEqual(['a'])
    })

    it('不在 alias 對照表的泛用 tag 也不計入門檻', () => {
      expect(relevantUrls(decomposed('X', ['trade-policy', 'us-china-relations']), [doc('a', [], ['trade-policy', 'us-china-relations'])])).toEqual([])
    })

    it('正式對照表：「出口管制」屬 trade、「供應鏈韌性」屬 supply-chain，只靠這兩個重疊不相關（2026-12-01 實例）', () => {
      const e = decomposed('X', ['出口管制', '供應鏈韌性'])
      expect(filterRelevantToEvent(e, [doc('a', [], ['trade', 'supply-chain'])]).map(x => x.url)).toEqual([])
    })
  })
})
