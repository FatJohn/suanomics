# Spike #178：有正文的國際新聞來源，與用標題對一手來源補正文

讀者：維護者、接國際來源或設計補正文步驟的 AI coding agent
型別：參考

- Issue：[#178](https://github.com/FatJohn/suanomics/issues/178)
- 查核日期：2026-12-01（台北時間 21:00 前後），本機 macOS 的 curl；curl 被擋的 OPEC 與 SEC 改用 Chrome 開頁面讀
- 只讀公開網頁與 feed；沒有註冊帳號、申請 API key、付費，也沒有對外詢問

## 結論

1. 可接的有四個美國官方來源，條款都允許：貿易代表署 RSS、Federal Register API、財政部新聞稿頁、證管會 8-K（只收標題與申報項目）。商務部產業安全局新聞稿也可接，但發稿少，規則類內容 Federal Register 已涵蓋。OPEC 與中國商務部不接。
2. 補正文步驟不做。兩則測例的一手原文都找得到，卻都出自不接的來源：機器人管制在中國商務部（robots 全擋），OPEC 延後決策在 OPEC（條款禁止存進資料庫）。條款允許的來源兩則都查無。搜尋型服務的條款也不給搜尋結果裡第三方內容的權利，Brave 還禁止把結果存成資料庫。
3. 鉅亨建議保留當選題線索，但要先處理條款問題：2026-12-01 讀到的服務條款第六條，未經書面授權不得「建立資料庫」，而 pipeline 會把標題與連結存進 Postgres。維護者 2026-12-01 決定保留鉅亨 feed、不向鉅亨詢問授權（理由見〈鉅亨內容授權〉）。

## 候選來源抓取結果

每個候選打一次，記 HTTP 狀態與前三筆標題（依發布時間由新到舊）。

| 候選 | 抓的網址 | 狀態 | 前三筆標題 |
|---|---|---|---|
| 美國貿易代表署 | https://ustr.gov/rss.xml | 200，`application/rss+xml`，10 筆 | 第一筆是 2009-07-20 的置頂舊稿 Weekly Trade Focus: APEC，跳過後：Readout of First Meeting of the Agricultural Working Group Under the Framework of the U.S.-China Board of Trade（11-25）；USTR Invites Public Comment on Proposed Modifications of the Section 301 Action Regarding Brazil's Unreasonable Acts, Policies, and Practices（11-25）；USTR Makes Determinations and Proposes Actions in 14 Section 301 Investigations Relating to Structural Excess Capacity and Production in Manufacturing Sectors（11-25） |
| 商務部產業安全局（新聞稿頁） | https://www.bis.gov/news-updates | 200，HTML（`/news-updates/rss.xml` 與 `media.bis.gov` 同路徑也回 HTML，不是 RSS） | BIS Issues Rule Addressing Remote Access to American Super Intelligence Technology（11-16）；BIS Reaches Administrative Enforcement Settlement with Lambda Research Corporation（10-02）；BIS Reaches Administrative Enforcement Settlement with Container Manufacturing Ltd.（08-24） |
| 商務部產業安全局（Federal Register API） | https://www.federalregister.gov/api/v1/documents.json?conditions[agencies][]=industry-and-security-bureau&order=newest&per_page=3 | 200，JSON | Notice of Final Determination（RETN US LLC 的 ICTS 案）（12-01）；Additions to the Entity List（11-25）；Agency Information Collection Activities; ... Additional Protocol Report Forms（11-23） |
| 美國財政部 | https://home.treasury.gov/news/press-releases | 200，HTML（`/news/press-releases/feed` 等 RSS 路徑都 404） | READOUT: Secretary Bessent's Meeting with UK Chancellor of the Exchequer John Healey（sb0700）；Operation Economic Outcast Disrupts Iran's Global Shadow Banking Networks（sb0699）；Treasury Identifies Nearly $15 Billion in Potential Iranian Shadow Banking（sb0698） |
| OPEC | https://www.opec.org/press-releases.html | curl 403（Cloudflare「Attention Required」頁）；Chrome 可開 | 17th High-Level Meeting of the OPEC-EU Energy Dialogue（11-30）；42nd OPEC and non-OPEC Ministerial Meeting（11-29）；Saudi Arabia, Russia, Iraq, Kuwait, Kazakhstan, Algeria, and Oman reaffirm commitment to market stability（11-29） |
| 中國商務部 | https://www.mofcom.gov.cn/zcfb/index.html | 200，HTML | 商务部 海关总署公告2026年第63号 公布对部分腿式机器人相关物项实施出口管制的决定；商务部公告2026年第64号 2027年蔺草及蔺草制品出口配额招标公告；商务部公告2026年第62号 公布对原产于日本、美国、韩国和马来西亚的进口聚苯硫醚所适用反倾销措施的期终复审裁定 |
| 美國證管會 8-K | https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&count=10&output=atom | curl 帶一般 UA 403（Your Request Originates from an Undeclared Automated Tool）；Chrome 可開，Atom 10 筆 | 8-K - Stratum Holdings Corp.（Item 2.02、9.01）；8-K - Summit Therapeutics Inc.（Item 8.01）；8-K - Century Therapeutics, Inc.（Item 7.01、9.01） |

robots 與條款的逐項判斷寫在 [資料來源清單的〈候選來源（未接）〉](../sources.md#候選來源未接)。補充三點：

- 中國商務部的英文站 `english.mofcom.gov.cn` 沒有 robots.txt（404），但 12-01 晚間還沒有這則公告的英文版，站上也查不到條款頁，所以一併不接。
- 中國政府網（gov.cn）的網站聲明禁止商業性原版轉載，其他單位提供的內容要向提供單位取得授權，不能當商務部公告的替代來源。
- 證管會的 User-Agent 要帶聯絡 email。本次沒有替維護者決定用哪個 email，所以 curl 沒有用合規的 UA 重打，改用瀏覽器讀。

## 兩則鉅亨標題的補正文測試

做法：從標題找出事件的一手發布機關，到該機關的官方頁面找原文，再判斷那個來源的條款允不允許本專案用途。

| 鉅亨標題 | 要找的事實 | 一手原文 | 條款允許的來源 |
|---|---|---|---|
| 繼稀土後中國再祭出口管制！這次輪到出貨占全球97%的人形機器人產業（https://news.cnyes.com/news/id/6676141） | 12 月 29 日生效 | 中國商務部、海關總署公告 2026 年第 63 號，文末「本公告自2026年12月29日起正式實施」：https://www.mofcom.gov.cn/zcfb/zc/art/2026/art_3dac0e436e0540468103d3b43ce2c6c6.html | 查無。商務部 robots 全擋；英文站沒有這則；美國官方來源沒有這則 |
| 伊拉克傳考慮退出OPEC！沙國能源部長否認組織瀕臨瓦解（https://news.cnyes.com/news/id/6676290） | 產量決策延至 2027 年 6 月 | OPEC 42nd OPEC and non-OPEC Ministerial Meeting 新聞稿第 5、7 點：產量水準在 2027-06-06 的第 43 次部長會議決定：https://www.opec.org/pr-detail/628-29-november-2026.html | 查無。OPEC 條款禁止存進資料庫；已接與候選的美國官方來源都沒有這則 |

兩則的共同點：事件主角是外國政府或國際組織，一手原文在它們自己的網站上，而這些網站的 robots 或條款不允許自動化抓取與儲存。條款允許的美國官方來源只涵蓋美國政府自己的動作。

## 搜尋型服務當比對步驟

### 候選服務

ADR 0007 列過的 Tavily、Exa、Brave 三家，2026-12-01 讀價格頁與條款：

| 服務 | 免費額度 | 付費價格 | 價格頁 | 條款 |
|---|---|---|---|---|
| Tavily | 每月 1,000 credits，basic search 每次 1 credit | 隨用隨付每 credit US$0.008；Project 方案 US$30／月 4,000 credits | https://www.tavily.com/pricing | https://tavily.com/terms |
| Exa | 每月 US$10 credits（約 2,500 次 Lite search） | Search 每千次 US$4 起；Contents 每千頁 US$1 | https://exa.ai/pricing | https://exa.ai/assets/Exa_Labs_Terms_of_Service.pdf |
| Brave Search API | 每月 US$5 credits | Search 每千次 US$5，預付 | https://brave.com/search/api/ | https://api-dashboard.search.brave.com/terms-of-service |

### 每月查詢量

只比對被選中的鉅亨新聞：網站 2026-11-09 到 12-01 共 17 期講義頁的出處區塊，選稿 128 則裡鉅亨 92 則（逐期計數以「鉅亨網」開頭、「選稿」結尾的行），每期約 5.4 則；每月約 21 個交易日，每則用中文標題與英文改寫各查一次，每月約 230 次。比對全部鉅亨新聞：12-01 晚間兩個鉅亨 feed 的筆數與時間跨度換算，每天約 175 則，每月約 5,200 則、10,400 次查詢。

### 費用

只比對選中的新聞，三家都在免費額度內。比對全部新聞時，Tavily 約 US$83、Exa 約 US$42 加正文費、Brave 約 US$52（每月，扣掉免費額度前）。

### 搜尋結果內文的使用條款

三家都不給搜尋結果裡第三方內容的權利，搜尋只能用來找網址，正文還是要從條款允許的來源抓：

- Brave 的使用限制（Use Restrictions）禁止儲存、快取搜尋結果或建成資料庫（運作所需的暫存除外），也禁止散布與衍生作品；第三方內容的權利屬原權利人。
- Exa 禁止未經許可重製、散布從服務取得的資訊（瀏覽器暫存除外）。
- Tavily 把 Output 的正確性與可能侵權的風險全歸使用者，不授與第三方內容的權利。

### 結論

不接搜尋型服務。用它找到的鉅亨新聞一手原文，在兩則測例裡都落在不接的來源；找到的若是條款允許的美國官方來源，直接把那個來源接成 feed 就能收到同一則，不需要靠標題反查。

## 鉅亨內容授權

- 管道：鉅亨網「聯絡資訊」頁（https://www.cnyes.com/cnyes_about/cnyes_ctcUsTpe.html）列出金融資訊元件合作洽談 b2b-sales@anuegroup.com.tw、專案合作 cooperation@anuegroup.com.tw。內容授權最接近前者。
- 報價：站上查無公開報價。
- 詢問狀態：不詢問。維護者 2026-12-01 判斷鉅亨以內容授權營利，問到可用授權的機會低，決定不寄信；下方草稿留作日後要問時的底稿。
- 條款：服務條款（https://www.cnyes.com/cnyes_about/cnyes_sos01.html）2026-12-01 的第六條寫「未經本公司或合法權利人事前書面授權，使用者不得以重製、公開傳輸、改作、散布、出租、轉讓、轉載、建立資料庫、提供第三人使用或其他方式利用前述內容」；第一條另有「不得利用本網站之任何資訊進行營利行為」。

寄信草稿（未寄出）：

```text
收件者：b2b-sales@anuegroup.com.tw
主旨：詢問鉅亨網新聞內容授權（RSS 標題、連結與正文用於自動化分析）

您好：

我們經營〔網站名稱，請維護者補上，並註明是否營利〕，一個台股盤前總經報告網站，每日以程式讀取鉅亨網台股與國際股市兩個 RSS，用於挑選當日要分析的新聞。想詢問以下授權的條件與報價：

1. 將 RSS 的標題與連結存入我們的資料庫，並送入 AI 模型挑選新聞；網站上只顯示標題與連往鉅亨網原文的連結。
2. 讀取文章正文，供 AI 模型產出分析；網站上不轉載正文，只引用標題與連結。

每日約讀取 175 則，其中每期被選進報告的約 5 則。請問貴公司是否提供這類授權，以及費用與條件。

謝謝。
```

## 建議與後續票

| 項目 | 建議 |
|---|---|
| 接哪些來源 | 貿易代表署 RSS、Federal Register API、財政部新聞稿頁、證管會 8-K，各開一張票；產業安全局新聞稿併入 Federal Register 那張，當補充 |
| 補正文步驟 | 不做 |
| 鉅亨 | 保留當選題線索；維護者 2026-12-01 決定保留現狀、不詢問授權 |

後續票草稿（未開，開票要維護者授權）：

1. **接美國貿易代表署新聞稿 RSS（正文）**：feed `https://ustr.gov/rss.xml`，正文取 description，依 pubDate 過濾置頂舊稿。驗收：seed 有這一列、docs/sources.md 該列從候選表移到新聞來源表、seed-sources 測試綠、一次 ingest 讀回 3 則以上 2026 年的正文。
2. **接 Federal Register API（產業安全局、財政部、貿易代表署的規則與公告，正文）**：用 `conditions[agencies][]` 篩三個機關，抓 `raw_text_url` 全文，`effective_on` 進結構化欄位；產業安全局新聞稿頁當補充。驗收：一次 ingest 讀回 Entity List 這類規則的全文與生效日。
3. **接美國財政部新聞稿頁（正文）**：沒有 RSS，用 HTML 列表頁加文章頁抽正文。驗收：一次 ingest 讀回列表頁前 3 則的正文。
4. **接證管會 8-K（標題連結加申報項目，限關注公司）**：先由維護者決定 User-Agent 的聯絡 email 與 CIK 清單；正文是否抓取另查條款。驗收：只收清單內 CIK 的 8-K，記錄 Item 編號。
