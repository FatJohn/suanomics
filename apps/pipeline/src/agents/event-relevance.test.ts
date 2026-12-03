import type { DecomposerOutput, RetrievedArticle } from './types.js'
import { describe, expect, it } from 'vitest'
import { buildAliasMap } from './entity-aliases.js'
import { filterRelevantToEvent } from './event-relevance.js'
import { buildTopicAliasMap } from './topic-aliases.js'

const ALIASES = buildAliasMap([{ canonical: 'fed', aliases: ['Fed', 'FOMC', '聯準會'] }])
const TOPICS = buildTopicAliasMap([{ canonical: 'export-controls', aliases: ['出口管制'] }, { canonical: 'robotics', aliases: ['機器人'] }])

function decomposed(name: string, topicTags: string[]): DecomposerOutput {
  // 檢索用的 hypothesis 刻意放和事件無關的 entity／topic：相關度只看事件本身，不看下游假設。
  return { primaryEntity: { name, kind: 'org' }, topicTags, cascadeHypotheses: [{ industry: 'i', mechanism: 'm', retrieveQuery: { entities: ['台積電'], topics: ['semiconductor'], days: 7 } }] }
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
})
