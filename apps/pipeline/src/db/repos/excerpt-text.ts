// 只認 `<` 後接字母、`/`、`!` 的標籤與有分號的 entity：純文字裡的 `a < b`、`AT&T` 不算 HTML。
const HTML_MARK = /<[a-z!/][^>]*>|&(?:#\d+|#x[0-9a-f]+|[a-z]+);/i
const BLOCK_TAG = /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|table|section|article|header|footer|blockquote|pre|hr)\b[^>]*>/gi
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  middot: '·',
  bull: '•',
  shy: '',
  reg: '®',
  copy: '©',
  trade: '™',
  deg: '°',
  times: '×',
  divide: '÷',
  plusmn: '±',
  infin: '∞',
  euro: '€',
  pound: '£',
  yen: '¥',
  sect: '§',
  szlig: 'ß',
  oslash: 'ø',
  Oslash: 'Ø',
  aelig: 'æ',
  AElig: 'Æ',
}
// 外電人名地名常見 `&eacute;`、`&scaron;` 這類：字母加組合附加符號再 NFC 合成。
const DIACRITICS: Record<string, string> = {
  acute: '\u0301',
  grave: '\u0300',
  circ: '\u0302',
  tilde: '\u0303',
  uml: '\u0308',
  cedil: '\u0327',
  ring: '\u030A',
  caron: '\u030C',
}

function decodeNamed(name: string): string | undefined {
  const named = NAMED_ENTITIES[name]
  if (named !== undefined)
    return named
  const mark = DIACRITICS[name.slice(1)]
  return mark === undefined ? undefined : `${name[0]}${mark}`.normalize('NFC')
}

function decodeEntities(s: string): string {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] !== '#')
      return decodeNamed(body) ?? m
    const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
    return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : m
  })
}

/**
 * RSS description 轉成送進 LLM 與存進 `content_text` 的純文字。
 * 不含 HTML 標記的輸入原樣回傳（連空白都不動），既有純文字來源的摘要因此不變。
 */
export function excerptToPlainText(excerpt: string): string {
  if (!HTML_MARK.test(excerpt))
    return excerpt
  const text = decodeEntities(
    excerpt
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(BLOCK_TAG, '\n')
      .replace(/<[a-z!/][^>]*>/gi, ''),
  )
  return text
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line !== '')
    .join('\n')
}
