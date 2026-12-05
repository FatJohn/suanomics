// ParsedEntry was previously imported from apps/server/src/lib/brief/rss-fetcher.ts.
// Defined locally here to keep the db layer free of ingest coupling.
// Deduplication with rss-fetcher's definition happens in Task 8 when rss-fetcher moves.
import { excerptToPlainText } from './excerpt-text.js'

export interface ParsedEntry {
  externalId: string
  title: string
  url: string
  publishedAt: Date | null
  excerpt: string
  effectiveOn?: string | null
}

export interface UpsertRow {
  sourceId: number
  externalId: string
  title: string
  url: string
  publishedAt: Date | null
  contentText: string | null
  contentSource: 'rss-excerpt' | 'scrape' | 'user-paste'
  effectiveOn: string | null
}

export function buildUpsertRows(entries: readonly ParsedEntry[], sourceId: number): UpsertRow[] {
  return entries.map(e => ({
    sourceId,
    externalId: e.externalId,
    title: e.title,
    url: e.url,
    publishedAt: e.publishedAt,
    contentText: excerptToPlainText(e.excerpt) || null,
    contentSource: 'rss-excerpt' as const,
    effectiveOn: e.effectiveOn ?? null,
  }))
}
