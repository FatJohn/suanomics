import type { AliasMap } from './entity-aliases.js'
import type { TopicAliasMap } from './topic-aliases.js'
import type { DecomposerOutput, RetrievedArticle } from './types.js'
import { canonicalizeEntity, getDefaultAliasMap } from './entity-aliases.js'
import { expandTopic, getDefaultTopicAliasMap, normalizeTopicForm } from './topic-aliases.js'

// 只有標題的新聞，檢索到的文件要和事件本身相關才算有文件（#189）。
// 檢索查詢用的是 cascade hypothesis 的下游 entity／topic，命中的文件不一定和事件有關，
// 所以這裡只拿事件本身（primaryEntity、topicTags）比，不另外呼叫 LLM。
// 單一 topic 重疊太寬（像 trade-policy 這類泛用 tag），要兩個以上才算。
const MIN_SHARED_TOPICS = 2

// 主體是國家或地區泛稱時，文件帶同一個 entity 幾乎不說明和事件有關（#196：2026-12-01 主體「中國」
// 命中對台軍售、資訊操作等 4 份無關文件）。decomposer 的 kind 是自由字串，所以名稱與 kind 都看。
const GENERIC_SUBJECT_NAMES = new Set([
  '中國',
  '中國大陸',
  '大陸',
  'china',
  '美國',
  'us',
  'usa',
  'united states',
  'u.s.',
  'u.s.a.',
  'america',
  'prc',
  'mainland china',
  '歐盟',
  'eu',
  'european union',
  '歐洲',
  'europe',
  '日本',
  'japan',
  '台灣',
  'taiwan',
  '韓國',
  '南韓',
  'south korea',
  'korea',
  '英國',
  'uk',
  'united kingdom',
  '德國',
  'germany',
  '法國',
  'france',
  '越南',
  'vietnam',
  '香港',
  'hong kong',
  '新加坡',
  'singapore',
  '俄羅斯',
  'russia',
  '印度',
  'india',
  '中東',
  'middle east',
  '亞洲',
  'asia',
  '全球',
  'global',
])
const GENERIC_SUBJECT_KINDS = new Set(['country', 'nation', 'region', 'territory', 'location', 'gpe', 'economy', '國家', '地區', '經濟體'])

// 以 topic alias group 的 canonical 比對（不在對照表的 tag 以正規化後的原字串比對）。
// 整組排除，所以泛用 group 裡的具體 alias（台海屬 china、出口管制屬 trade）也不計入；只會讓更多新聞列線索。這些 tag 太寬，單靠它們重疊湊不出和事件的關聯
// （#196：「出口管制」屬 trade、「供應鏈韌性」屬 supply-chain，湊滿門檻命中直航復航新聞），不計入門檻。
const GENERIC_TOPICS = new Set([
  'trade',
  'geopolitics',
  'supply-chain',
  'us-china',
  'policy',
  'politics',
  'economy',
  'macroeconomics',
  'china',
  'japan',
  'india',
  'europe',
  'russia',
  'hong-kong',
  'middle-east',
  'taiwan',
  'united-states',
  'trade-policy',
  'international-trade',
  'us-china-relations',
  'geopolitical-risk',
  'global-economy',
])

function isGenericSubject(decomposed: DecomposerOutput): boolean {
  const { name, kind } = decomposed.primaryEntity
  return GENERIC_SUBJECT_NAMES.has(name.trim().toLowerCase()) || GENERIC_SUBJECT_KINDS.has(kind.trim().toLowerCase())
}

function entityNames(entities: unknown[]): string[] {
  return entities.flatMap(e =>
    typeof e === 'object' && e !== null && 'name' in e && typeof e.name === 'string' ? [e.name] : [],
  )
}

function isRelevant(decomposed: DecomposerOutput, doc: RetrievedArticle, aliases: AliasMap, topics: TopicAliasMap): boolean {
  const subject = isGenericSubject(decomposed) ? '' : canonicalizeEntity(decomposed.primaryEntity.name, aliases)
  if (subject !== '' && entityNames(doc.entities).some(n => canonicalizeEntity(n, aliases) === subject))
    return true
  const docTags = new Set(doc.topicTags.map(normalizeTopicForm))
  // 以 alias group 為單位計數：decomposer 可能同一概念中英各給一個，不能因此湊滿門檻。
  const shared = new Set(decomposed.topicTags
    .filter(t => expandTopic(t, topics).some(f => docTags.has(normalizeTopicForm(f))))
    .map(t => normalizeTopicForm(topics.formToGroup.get(normalizeTopicForm(t))?.[0] ?? t))
    .filter(g => !GENERIC_TOPICS.has(g)))
  return shared.size >= MIN_SHARED_TOPICS
}

export function filterRelevantToEvent(
  decomposed: DecomposerOutput,
  docs: RetrievedArticle[],
  aliases: AliasMap = getDefaultAliasMap(),
  topics: TopicAliasMap = getDefaultTopicAliasMap(),
): RetrievedArticle[] {
  return docs.filter(d => isRelevant(decomposed, d, aliases, topics))
}
