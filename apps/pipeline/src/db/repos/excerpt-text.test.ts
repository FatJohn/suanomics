import { describe, expect, it } from 'vitest'
import { excerptToPlainText } from './excerpt-text.js'

describe('excerptToPlainText', () => {
  it('剝掉標籤，區塊標籤換成換行', () => {
    expect(excerptToPlainText('<span id="pageTitle" class="field">Weekly Trade Focus</span>\n\n   <div class="x"><p>First para.</p>\n<p>Second <a href="https://x">link</a> para.</p></div>'))
      .toBe('Weekly Trade Focus\nFirst para.\nSecond link para.')
  })

  it('解開具名與數字 entity', () => {
    expect(excerptToPlainText('<p>A&nbsp;&amp;&nbsp;B &lt;C&gt; &quot;D&quot; &#39;E&#39; &mdash; &#x4E2D;&#25991; &rsquo;</p>'))
      .toBe('A & B <C> "D" \'E\' — 中文 ’')
  })

  it('解開外文字母的附加符號 entity 與常見符號', () => {
    expect(excerptToPlainText('<p>Jos&eacute; &Scaron;ef&ccedil;ovi&ccedil; M&uuml;ller FedNow&reg; 5&times;3 &bogus;</p>'))
      .toBe('José Šefçoviç Müller FedNow® 5×3 &bogus;')
  })

  it('不認得的 entity 原樣保留，不會撞到物件原型上的名稱', () => {
    expect(excerptToPlainText('<p>&constructor; &toString; &xconstructor; &#xD800;</p>'))
      .toBe('&constructor; &toString; &xconstructor; &#xD800;')
  })

  it('表格儲存格與定義清單項目之間換行', () => {
    expect(excerptToPlainText('<table><tr><td>a</td><td>b</td></tr></table><dl><dt>c</dt><dd>d</dd></dl>'))
      .toBe('a\nb\nc\nd')
  })

  it('摘要被截斷在標籤中間時丟掉殘片', () => {
    expect(excerptToPlainText('<p>Rates held.</p><a href="https://x')).toBe('Rates held.')
  })

  it('script、style 與註解整段丟掉', () => {
    expect(excerptToPlainText('<style>p{color:red}</style><!-- note --><p>正文</p><script>alert(1)</script>'))
      .toBe('正文')
  })

  it('只有標記與空白時回空字串', () => {
    expect(excerptToPlainText('<p></p><br/>&nbsp; &nbsp;')).toBe('')
  })

  it('純文字原樣回傳，連空白都不動', () => {
    const plain = '疾病管制署今(2026)年12月4日表示，\n  近期 PJ.2.1 變異株占比上升。AT&T 與 a < b 不是標記。'
    expect(excerptToPlainText(plain)).toBe(plain)
  })
})
