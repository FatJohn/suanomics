import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SEC_SUBMISSIONS_BASE } from '../ingest/sec/edgar-8k.js'
import { EXTERNAL_SOURCES_SEED } from './seed-external-sources.js'
import { SEED } from './seed.js'
import { collectHttpUrls } from './source-policy.js'

const doc = readFileSync(new URL('../../../../docs/sources.md', import.meta.url), 'utf-8')
const dataRows = doc.split('\n').filter(line => line.startsWith('|') && !/^\|[-|\s]+\|$/.test(line) && !line.startsWith('| 名稱') && !line.startsWith('| 用法')).filter(line => !/^\| (?:正文|前言|標題連結) \|/.test(line))

function rowFor(url: string): string | undefined {
  return dataRows.find(line => line.split('|').some(cell => cell.trim() === url))
}

// 〈不接的來源〉末段點名但表裡沒有自己網域網址的來源（CNBC 的條款連結在別的網域；聯合報系、工商時報、RSSHub、Google News 只有名字）
const BANNED_WITHOUT_OWN_URL = ['cnbc.com', 'udn.com', 'ctee.com.tw', 'rsshub.app', 'news.google.com']
const SECOND_LEVEL_LABELS = new Set(['co', 'com', 'gov', 'or', 'org', 'net', 'edu', 'ac', 'go', 'ne'])

function section(markdown: string, heading: string): string {
  const start = markdown.indexOf(heading)
  const end = markdown.indexOf('\n## ', start + heading.length)
  return markdown.slice(start, end === -1 ? undefined : end)
}

function tableRows(text: string): string[] {
  return text.split('\n').filter(line => line.startsWith('|') && !/^\|[-|\s]+\|$/.test(line)).slice(1)
}

// 條款連結常在 www、legal 等子網域，取到可註冊網域才能擋同站其他主機的 feed
function registrableDomain(hostname: string): string {
  const labels = hostname.split('.')
  const keep = labels.length >= 3 && labels.at(-1)?.length === 2 && SECOND_LEVEL_LABELS.has(labels.at(-2) ?? '') ? 3 : 2
  return labels.slice(-keep).join('.')
}

function bannedDomains(markdown: string): string[] {
  const rejectedCandidates = tableRows(section(markdown, '## 候選來源')).filter(row => row.split('|').at(-2)?.trim().startsWith('不接'))
  const rows = [...tableRows(section(markdown, '## 不接的來源')), ...rejectedCandidates]
  const hosts = rows.flatMap(row => row.match(/https?:\/\/[^\s|)`]+/g) ?? []).map(url => registrableDomain(new URL(url).hostname))
  return [...new Set([...hosts, ...BANNED_WITHOUT_OWN_URL])]
}

function bannedDomainOf(url: string, banned: string[]): string | undefined {
  const hostname = new URL(url).hostname.replace(/\.$/, '')
  return banned.find(domain => hostname === domain || hostname.endsWith(`.${domain}`))
}

describe('docs/sources.md', () => {
  it('每一行都有 https 條款連結', () => {
    expect(dataRows.length).toBeGreaterThan(20)
    for (const row of dataRows)
      expect(row.match(/https:\/\//g)?.length ?? 0, row).toBeGreaterThanOrEqual(1)
  })

  it('news_sources 每筆 feed 都在表內，且 URL 之外另有條款連結', () => {
    for (const { slug, rssUrl } of SEED) {
      const row = rowFor(rssUrl)
      expect(row, `${slug} 不在 docs/sources.md`).toBeDefined()
      expect(row?.match(/https:\/\//g)?.length ?? 0, slug).toBeGreaterThanOrEqual(2)
    }
  })

  it('external_sources 每筆 URL 都在表內', () => {
    for (const source of EXTERNAL_SOURCES_SEED) {
      for (const url of collectHttpUrls(source.config))
        expect(rowFor(url), `${source.slug} ${url} 不在 docs/sources.md`).toBeDefined()
    }
  })

  it('證管會 8-K 端點在結構化資料表內，且不留在候選表', () => {
    const structured = doc.slice(doc.indexOf('## 結構化資料'), doc.indexOf('## 候選來源'))
    const candidates = doc.slice(doc.indexOf('## 候選來源'), doc.indexOf('## 不接的來源'))
    expect(structured).toContain(SEC_SUBMISSIONS_BASE)
    expect(candidates).not.toContain('8-K')
  })

  it('不接清單裡的網域不得出現在 seed', () => {
    const banned = bannedDomains(doc)
    const urls = [...SEED.map(s => s.rssUrl), ...EXTERNAL_SOURCES_SEED.flatMap(s => collectHttpUrls(s.config))]
    for (const url of urls)
      expect(bannedDomainOf(url, banned), url).toBeUndefined()
  })
})

describe('不接網域的取得與比對', () => {
  const banned = bannedDomains(doc)

  it('從〈不接的來源〉與候選表標「不接」的列取得網域', () => {
    for (const domain of ['opec.org', 'mofcom.gov.cn', 'who.int', 'cwa.gov.tw', 'bbc.co.uk', 'nhk.or.jp', 'yahoo.com', 'ltn.com.tw'])
      expect(banned, domain).toContain(domain)
  })

  it('以主機名比對，不分大小寫，含子網域', () => {
    expect(bannedDomainOf('https://WHO.INT/rss', banned)).toBe('who.int')
    expect(bannedDomainOf('https://www.Opec.org/feed', banned)).toBe('opec.org')
    expect(bannedDomainOf('https://news.mofcom.gov.cn/x', banned)).toBe('mofcom.gov.cn')
    expect(bannedDomainOf('https://www.who.int./rss', banned)).toBe('who.int')
  })

  it('只有查詢參數或路徑含不接網域、或尾綴相似的主機不擋', () => {
    expect(bannedDomainOf('https://example.com/?ref=opec.org', banned)).toBeUndefined()
    expect(bannedDomainOf('https://example.com/who.int/feed', banned)).toBeUndefined()
    expect(bannedDomainOf('https://notwho.int/rss', banned)).toBeUndefined()
  })
})
