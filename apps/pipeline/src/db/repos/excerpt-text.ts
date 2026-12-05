// 只認 `<` 後接字母、`/`、`!` 的標籤與有分號的 entity：純文字裡的 `a < b`、`AT&T` 不算 HTML。
const HTML_MARK = /<[a-z!/][^>]*>|&(?:#\d+|#x[0-9a-f]+|[a-z]+);/i
const BLOCK_TAG = /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|dl|dt|dd|table|section|article|header|footer|blockquote|pre|hr)\b[^>]*>/gi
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
  if (Object.hasOwn(NAMED_ENTITIES, name))
    return NAMED_ENTITIES[name]
  const suffix = name.slice(1)
  return Object.hasOwn(DIACRITICS, suffix) ? `${name[0]}${DIACRITICS[suffix]}`.normalize('NFC') : undefined
}

function decodeEntities(s: string): string {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] !== '#')
      return decodeNamed(body) ?? m
    const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
    const surrogate = code >= 0xD800 && code <= 0xDFFF
    return code > 0 && code <= 0x10FFFF && !surrogate ? String.fromCodePoint(code) : m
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
      .replace(/<[a-z!/][^>]*>/gi, '')
      // feed 截斷摘要時可能停在標籤中間，留下沒有 `>` 的殘片。
      .replace(/<[a-z!/][^>]*$/i, ''),
  )
  return text
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line !== '')
    .join('\n')
}
