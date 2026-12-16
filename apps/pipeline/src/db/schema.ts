import { sql } from 'drizzle-orm'
import { boolean, check, date, index, integer, jsonb, numeric, pgTable, serial, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'

export const newsSources = pgTable('news_sources', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  displayName: text('display_name').notNull(),
  rssUrl: text('rss_url').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const newsItems = pgTable('news_items', {
  id: serial('id').primaryKey(),
  sourceId: integer('source_id').notNull().references(() => newsSources.id),
  externalId: text('external_id').notNull(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
  contentText: text('content_text'),
  contentSource: text('content_source').notNull(), // 'rss-excerpt' | 'scrape' | 'user-paste'
  category: text('category'), // ItemCategory | null（ingestion LLM 打標、null=未標、selection 退來源層）
  topicTags: jsonb('topic_tags').notNull().default(sql`'[]'::jsonb`), // per-item LLM 故事標籤、dedup 聚類鍵
  taggedAt: timestamp('tagged_at', { withTimezone: true }), // null=尚未標、backfill/refresh idempotent 依此
  effectiveOn: date('effective_on'), // Federal Register 規則與公告的生效日；其他來源沒有，留 null
}, t => ({
  sourceExternalUnique: unique().on(t.sourceId, t.externalId),
  publishedIdx: index('idx_news_items_published').on(t.publishedAt),
}))

export const analyses = pgTable('analyses', {
  // ── 既有 ──
  id: serial('id').primaryKey(),
  newsItemId: integer('news_item_id').references(() => newsItems.id),
  schemaVersion: text('schema_version').notNull().default('v1'),
  payload: jsonb('payload').notNull(),
  model: text('model').notNull(),
  promptHash: text('prompt_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

  // ── 新加 ──
  inputHash: text('input_hash'),
  inputUrl: text('input_url'),
  entities: jsonb('entities').notNull().default(sql`'[]'::jsonb`),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
}, t => ({
  newsItemIdx: index('idx_analyses_news_item').on(t.newsItemId),
  inputHashIdx: index('idx_analyses_input_hash').on(t.inputHash),
  entitiesGinIdx: index('idx_analyses_entities_gin').using('gin', t.entities, sql`jsonb_path_ops`),
  createdAtIdx: index('idx_analyses_created_at').on(t.createdAt.desc()),
  expiresAtIdx: index('idx_analyses_expires_at').on(t.expiresAt),
}))

export const dailyBriefs = pgTable('daily_briefs', {
  id: serial('id').primaryKey(),
  briefDate: date('brief_date').notNull().unique(),
  selectedNewsIds: integer('selected_news_ids').array().notNull(),
  summary: text('summary').notNull(),
  // 存完整 MarketBrief JSON（含 narrative / cascadeChains / newsTitlesById / 等所有 structured 欄位）
  // nullable 為既有 row 向後相容、新 worker 寫入後 frontend 才有 narrative 可 render
  briefJson: jsonb('brief_json').$type<unknown>(),
  // podcast CLI 寫入的稿子（PodcastSchema）
  podcastJson: jsonb('podcast_json').$type<unknown>(),
  // 音檔在 R2 的公開網址（欄名沿用 v0）＋生成時間；null＝尚未產出，網站不顯示播放器
  podcastAudioPath: text('podcast_audio_path'),
  podcastAudioGeneratedAt: timestamp('podcast_audio_generated_at', { withTimezone: true }),
  // 'incomplete' = 花費閘中止；此時 brief_json 為 null，已完成階段的產出在 progress。
  status: text('status').notNull().default('complete'),
  progress: jsonb('progress').$type<unknown>(),
  // complete 時 generateBrief 吃到的 editor 結果與市場資料。事後重建不回來（storyline 已寫回、市場資料已更新），
  // 影子報告要拿同一份輸入重跑才比得出差異。
  runInputs: jsonb('run_inputs').$type<unknown>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  statusCheck: check('daily_briefs_status_check', sql`${t.status} IN ('complete', 'incomplete')`),
}))

// A/B 用的對照報告：同一份 run_inputs 換一個 variant 重跑，不發佈、不寫回 storyline。
export const shadowBriefs = pgTable('shadow_briefs', {
  id: serial('id').primaryKey(),
  briefDate: date('brief_date').notNull(),
  variant: text('variant').notNull(),
  selectedNewsIds: integer('selected_news_ids').array().notNull(),
  briefJson: jsonb('brief_json').$type<unknown>().notNull(),
  // 產出時 run_inputs 的 hash：正式報告 --force 重跑換了輸入，舊影子就對不上、不能拿來比。
  inputsHash: text('inputs_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  dateVariant: unique('shadow_briefs_date_variant').on(t.briefDate, t.variant),
}))

export const externalSources = pgTable('external_sources', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  displayName: text('display_name').notNull(),
  kind: text('kind').notNull(),
  tier: smallint('tier').notNull(),
  config: jsonb('config').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  kindCheck: check('external_sources_kind_check', sql`${t.kind} IN ('rss', 'html-selector', 'official-feed')`),
  tierCheck: check('external_sources_tier_check', sql`${t.tier} IN (1, 2)`),
}))

export const externalArticles = pgTable('external_articles', {
  id: uuid('id').primaryKey().defaultRandom(),
  sourceId: uuid('source_id').notNull().references(() => externalSources.id, { onDelete: 'cascade' }),
  externalId: text('external_id'),
  url: text('url').notNull(),
  urlHash: text('url_hash').notNull(),
  title: text('title').notNull(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
  rawExcerpt: text('raw_excerpt'),
  fullText: text('full_text'),
  contentHash: text('content_hash'),
  contentSummary: text('content_summary'),
  entities: jsonb('entities').notNull().default(sql`'[]'::jsonb`),
  topicTags: jsonb('topic_tags').notNull().default(sql`'[]'::jsonb`),
  llmModel: text('llm_model'),
  llmCostUsd: numeric('llm_cost_usd', { precision: 10, scale: 6 }),
}, t => ({
  sourceUrlUnique: unique('external_articles_source_url_unique').on(t.sourceId, t.urlHash),
  urlHashIdx: index('idx_external_articles_url_hash').on(t.urlHash),
  contentHashIdx: index('idx_external_articles_content_hash').on(t.contentHash),
  fetchedAtIdx: index('idx_external_articles_fetched_at').on(t.fetchedAt.desc()),
}))

// market data：transform 後的數值序列落地
export const marketDataPoints = pgTable('market_data_points', {
  id: serial('id').primaryKey(),
  seriesId: text('series_id').notNull(),
  date: date('date').notNull(),
  value: numeric('value', { precision: 18, scale: 6 }).notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  seriesDateUnique: unique('market_data_points_series_date_unique').on(t.seriesId, t.date),
  seriesDateIdx: index('idx_market_data_series_date').on(t.seriesId, t.date.desc()),
}))

// 衍生序列換算時被略過的月份與原因（例：年增率缺去年同月基期）。
// refresh 與快照分屬不同行程，原因要落地，快照才能在該序列的行上註明。
export const marketDataGaps = pgTable('market_data_gaps', {
  id: serial('id').primaryKey(),
  seriesId: text('series_id').notNull(),
  date: date('date').notNull(),
  baseMonth: text('base_month').notNull(),
  reason: text('reason').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  seriesDateUnique: unique('market_data_gaps_series_date_unique').on(t.seriesId, t.date),
}))

// storylines：跨日敘事線
export const storylines = pgTable('storylines', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  thesis: text('thesis').notNull(),
  status: text('status').notNull().default('open'),
  entities: jsonb('entities').notNull().default(sql`'[]'::jsonb`),
  updates: jsonb('updates').notNull().default(sql`'[]'::jsonb`),
  // thesis 裡數字的出處（#264）；null 是出處檢查上線前建的線。
  thesisSources: jsonb('thesis_sources'),
  lastTouchedBriefDate: date('last_touched_brief_date'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  statusCheck: check('storylines_status_check', sql`${t.status} IN ('open', 'confirmed', 'refuted', 'dormant')`),
  statusIdx: index('idx_storylines_status').on(t.status),
}))

// 每日各新聞來源的抓取結果，用來判斷連續失敗（ADR 0002）。
export const sourceFetchResults = pgTable('source_fetch_results', {
  id: serial('id').primaryKey(),
  runDate: date('run_date').notNull(),
  slug: text('slug').notNull(),
  failed: boolean('failed').notNull(),
  httpStatus: integer('http_status'),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  dateSlugUnique: unique('source_fetch_results_date_slug_unique').on(t.runDate, t.slug),
  runDateIdx: index('idx_source_fetch_results_run_date').on(t.runDate.desc()),
}))

// TWSE／TPEx 每日重大訊息；端點只回最新一日，靠這張表累積。
export const materialAnnouncements = pgTable('material_announcements', {
  id: serial('id').primaryKey(),
  market: text('market').notNull(), // 'twse' | 'tpex'
  companyCode: text('company_code').notNull(),
  companyName: text('company_name').notNull(),
  announcedAt: timestamp('announced_at', { withTimezone: true }).notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  clause: text('clause').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  announcementUnique: unique('material_announcements_unique').on(t.market, t.companyCode, t.announcedAt, t.title),
  announcedAtIdx: index('idx_material_announcements_announced_at').on(t.announcedAt.desc()),
}))

// 證管會 8-K 申報，只收 `ingest/sec/watchlist.ts` 的 CIK；只存標題、連結與申報項目，不抓正文。
export const secFilings = pgTable('sec_filings', {
  id: serial('id').primaryKey(),
  cik: text('cik').notNull(),
  companyName: text('company_name').notNull(),
  accessionNumber: text('accession_number').notNull().unique(),
  form: text('form').notNull(),
  items: jsonb('items').$type<string[]>().notNull(),
  filingDate: date('filing_date').notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  acceptedAtIdx: index('idx_sec_filings_accepted_at').on(t.acceptedAt.desc()),
}))

export const econCalendarEvents = pgTable('econ_calendar_events', {
  id: serial('id').primaryKey(),
  date: date('date').notNull(),
  title: text('title').notNull(),
  region: text('region').notNull(), // 'US' | 'TW' | 'GLOBAL'
  importance: text('importance').notNull(), // 'high' | 'medium' | 'low'
  source: text('source').notNull(), // 'manual' | 'fed-json'
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  eventUnique: unique('econ_calendar_events_date_title_unique').on(t.date, t.title),
  dateIdx: index('idx_econ_calendar_events_date').on(t.date),
}))

// 每次 LLM 呼叫一列，跟 provider 無關。網站不讀這張表（suanomics_web 沒有授權）。
// id 由 pipeline 產生，寫入重試時靠它去重。
export const llmCalls = pgTable('llm_calls', {
  id: uuid('id').primaryKey(),
  runId: text('run_id').notNull(),
  reportDate: date('report_date').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  agent: text('agent').notNull(),
  newsId: text('news_id'),
  // 四種 token 互斥：tokens_in 不含 cache read／write。
  tokensIn: integer('tokens_in').notNull(),
  tokensOut: integer('tokens_out').notNull(),
  cacheReadTokens: integer('cache_read_tokens').notNull(),
  cacheWriteTokens: integer('cache_write_tokens').notNull(),
  latencyMs: integer('latency_ms').notNull(),
  attempts: smallint('attempts').notNull(),
  status: text('status').notNull(),
  // null＝金額未知（API 沒回 usage）或地端模型。
  costUsd: numeric('cost_usd', { precision: 14, scale: 10 }),
  priceVersion: text('price_version').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  statusCheck: check('llm_calls_status_check', sql`${t.status} IN ('ok', 'invalid_output', 'failed')`),
  createdAtIdx: index('idx_llm_calls_created_at').on(t.createdAt.desc()),
  runIdIdx: index('idx_llm_calls_run_id').on(t.runId),
}))
