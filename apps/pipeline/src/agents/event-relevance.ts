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

function entityNames(entities: unknown[]): string[] {
  return entities.flatMap(e =>
    typeof e === 'object' && e !== null && 'name' in e && typeof e.name === 'string' ? [e.name] : [],
  )
}

function isRelevant(decomposed: DecomposerOutput, doc: RetrievedArticle, aliases: AliasMap, topics: TopicAliasMap): boolean {
  const subject = canonicalizeEntity(decomposed.primaryEntity.name, aliases)
  if (subject !== '' && entityNames(doc.entities).some(n => canonicalizeEntity(n, aliases) === subject))
    return true
  const docTags = new Set(doc.topicTags.map(normalizeTopicForm))
  // 以 alias group 為單位計數：decomposer 可能同一概念中英各給一個，不能因此湊滿門檻。
  const shared = new Set(decomposed.topicTags
    .filter(t => expandTopic(t, topics).some(f => docTags.has(normalizeTopicForm(f))))
    .map(t => normalizeTopicForm(topics.formToGroup.get(normalizeTopicForm(t))?.[0] ?? t)))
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
