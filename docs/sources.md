# 資料來源清單

讀者：維護者、新增或調整資料來源的 AI coding agent
型別：參考

本頁列出 pipeline 使用的每個外部來源、條款連結與允許用法，2026-11-08 查核。新增來源前先在這裡加一行；條款禁止 AI 用途、robots 擋 feed 路徑或查不到條款的來源不接。`apps/pipeline/src/db/seed-sources.test.ts` 比對 seed 與本頁，seed 裡的 URL 不在本頁或該行沒有條款連結時測試會紅。

抓取用法分三種，對應 `SeedEntry.content`：

| 用法 | 存什麼 |
|---|---|
| 正文 | 標題、連結、feed 摘要，並抓文章頁正文 |
| 前言 | 標題、連結、feed 摘要，不抓文章頁 |
| 標題連結 | 只存標題與連結 |

## 新聞來源

| 名稱 | slug | Feed URL | 類型 | 條款連結 | 允許用法 |
|---|---|---|---|---|---|
| 中央銀行新聞稿 | `cbc-press` | https://www.cbc.gov.tw/tw/rss-302-1.xml | 官方 RSS | https://www.cbc.gov.tw/tw/cp-307-36676-de020-1.html | 正文。政府資料開放授權第 1 版，須註明出處 |
| 金管會新聞稿 | `fsc-press` | https://www.fsc.gov.tw/RSS/Messages?serno=201202290009&language=chinese | 官方 RSS | https://www.fsc.gov.tw/ch/main.jsp?websitelink=artsublink.jsp&dataserno=201604250004 | 正文。政府資料開放授權第 1 版，須註明出處 |
| 行政院新聞 | `ey-press` | https://www.ey.gov.tw/RSS_Content.aspx?ModuleType=3 | 官方 RSS | https://www.ey.gov.tw/Page/2EADDBFEDDB6357E | 正文。政府資料開放授權第 1 版 |
| 總統府新聞 | `president-news` | https://www.president.gov.tw/RSSNEWS.aspx | 官方 RSS | https://www.president.gov.tw/Page/18 | 正文。政府資料開放授權第 1 版，須註明出處 |
| 外交部新聞稿 | `mofa-press` | https://www.mofa.gov.tw/OpenData.aspx?SN=E0AB271EE713F7E8 | 官方 RSS | https://www.mofa.gov.tw/cp.aspx?n=292 | 正文。政府資料開放授權第 1 版 |
| 疾管署新聞稿 | `cdc-press` | https://www.cdc.gov.tw/RSS/RssXml/Hh094B49-DRwe2RR4eFfrQ?type=1 | 官方 RSS | https://www.cdc.gov.tw/Category/Fpage/TxkBIR9agw_IBRRmvn9TcQ | 正文。開放宣告無償非專屬，須註明出處 |
| 聯準會新聞稿 | `fed-press` | https://www.federalreserve.gov/feeds/press_all.xml | 官方 RSS | https://www.federalreserve.gov/disclaimer.htm | 正文。公共領域，請註明出處 |
| 白宮新聞 | `whitehouse-news` | https://www.whitehouse.gov/news/feed/ | 官方 RSS | https://www.whitehouse.gov/copyright/ | 正文。政府製作內容不受著作權保護 |
| 美國財政部新聞稿 | `treasury-press` | https://home.treasury.gov/news/press-releases | 官方網頁 | https://www.copyright.gov/title17/92chap1.html#105 | 正文。美國政府著作不受著作權保護（17 U.S.C. §105），站方沒有著作權條款頁；robots 全部允許。沒有 RSS（訂閱只有 GovDelivery email），從伺服器端產生的列表頁取新稿再抓文章頁；只讀第一頁（10 則），連續多天抓取失敗時，超出第一頁的稿不會補進來。`https://ofac.treasury.gov/rss.xml` 是制裁計畫清單，不是新聞，不接 |
| 美國貿易代表署新聞稿 | `ustr-press` | https://ustr.gov/rss.xml | 官方 RSS | https://www.copyright.gov/title17/92chap1.html#105 | 正文。只收新聞稿：網址不含 `/press-releases/` 的項目（如 `/countries-regions/` 的國家概況頁，pubDate 是更新日）不入庫。美國政府著作（17 U.S.C. §105）；robots 不擋 feed 與文章頁；2009 年置頂舊稿由 14 天抓取窗濾掉 |
| 美國國務院新聞稿 | `state-press` | https://www.state.gov/rss-feed/press-releases/feed/ | 官方 RSS | https://www.state.gov/copyright-information/ | 前言。公共領域；robots 的 crawl-delay 5 秒，不併發抓文章頁 |
| GDACS 全球災害警報 | `gdacs` | https://www.gdacs.org/xml/rss.xml | 國際機構 RSS | https://www.gdacs.org/About/termofuse.aspx | 前言。feed 標示 public domain；robots 限 1 分鐘 1 次，不抓文章頁 |
| 美國聯邦公報（產業安全局、財政部、貿易代表署） | `federal-register` | https://www.federalregister.gov/api/v1/documents.json?conditions[agencies][]=industry-and-security-bureau&conditions[agencies][]=treasury-department&conditions[agencies][]=trade-representative-office-of-united-states | 官方 API | https://www.federalregister.gov/reader-aids/developer-resources/rest-api | 正文。不需 API key；只收網址所列三個機關的規則與公告，正文抓 `raw_text_url` 的全文，生效日取 `effective_on` 寫進 `news_items.effective_on`；美國政府著作（17 U.S.C. §105）；robots 不擋 `/api/` 與全文路徑 |
| 中央社財經 | `cna` | https://feeds.feedburner.com/rsscna/finance | 發行商 RSS | https://www.cna.com.tw/about/rss.aspx | 前言。限非商業，僅標題、前言、連結，須標示中央通訊社；內部分析用，網站只引用標題與連結 |
| 鉅亨網台股 | `google-news-cnyes` | https://news.cnyes.com/rss/v1/news/category/tw_stock | 發行商 RSS | https://www.cnyes.com/cnyes_about/cnyes_sos01.html | 標題連結。條款禁未經授權轉載 |
| 鉅亨網國際股市 | `cnyes-world` | https://news.cnyes.com/rss/v1/news/category/wd_stock | 發行商 RSS | https://www.cnyes.com/cnyes_about/cnyes_sos01.html | 標題連結。條款禁未經授權轉載 |

## 語料來源（`external_sources`）

| 名稱 | slug | Feed URL | 類型 | 條款連結 | 允許用法 |
|---|---|---|---|---|---|
| Fed FOMC statements | `fomc-statements` | https://www.federalreserve.gov/feeds/press_monetary.xml | 官方 RSS | https://www.federalreserve.gov/disclaimer.htm | 正文。公共領域 |
| 金管會新聞稿列表 | `fsc-news` | https://www.fsc.gov.tw/ch/home.jsp?id=96&parentpath=0,2 | 官方網頁 | https://www.fsc.gov.tw/ch/main.jsp?websitelink=artsublink.jsp&dataserno=201604250004 | 正文。政府資料開放授權第 1 版 |
| 公開資訊觀測站重大訊息 | `twse-mops-news` | https://mops.twse.com.tw/mops/web/t146sb05 | 官方網頁 | https://www.twse.com.tw/zh/terms/use.html | 零產出，未抓取 |
| 台灣證交所公告 | `twse-announcements` | https://openapi.twse.com.tw/v1/news/newsList | 官方 OpenAPI | https://www.twse.com.tw/zh/terms/use.html | 正文。列表走 OpenAPI，正文另抓 www.twse.com.tw 的公告明細與 PDF 抽字；正文裡的年增率原句會進 analyst 素材與報告引文，維護者 2026-12-05 接受 |
| 中央社政治 | `cna-politics` | https://feeds.feedburner.com/rsscna/politics | 發行商 RSS | https://www.cna.com.tw/about/rss.aspx | 前言。同中央社財經 |

`cbc-press`、`ey-press`、`whitehouse-statements` 與新聞來源共用同一個 feed，條款相同。

## 結構化資料

| 名稱 | 端點 | 類型 | 條款連結 | 允許用法 |
|---|---|---|---|---|
| TWSE OpenAPI | https://openapi.twse.com.tw/v1 底下的 FMTQIK、MI_INDEX、MI_QFIIS_cat、MI_MARGN、STOCK_DAY_ALL、t187ap04_L、holidaySchedule | 官方 OpenAPI | https://www.twse.com.tw/zh/terms/use.html | 數字與事件。OpenAPI 平台歡迎介接；holidaySchedule 只供人工核對休市表，pipeline 不抓取；要指定年度時用官網 `https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?date=<西元年>0101&response=json` |
| TWSE 傳統 JSON | https://www.twse.com.tw/rwd/zh/ 底下的 BFI82U、MI_MARGN、TWT93U、FMTQIK、MI_INDEX | 官方 JSON | https://www.twse.com.tw/zh/terms/use.html | 數字。使用條款限制自動化下載，既有序列沿用，維護者 2026-11-08 複核接受。FMTQIK 是加權指數的備援（OpenAPI 版台北 05:20 前後才更新，晚於 05:00 起跑），#123 新增，維護者 2027-01-02 複核接受。MI_INDEX（`type=IND`）取 12 個類股的單日漲跌百分比，盤後就有；OpenAPI 版台北 05:21 前後才更新，只用來補前一交易日，#287 新增，維護者 2027-01-02 複核接受 |
| TPEx OpenAPI | https://www.tpex.org.tw/openapi/v1 底下的 tpex_mainboard_daily_close_quotes、mopsfin_t187ap04_O、tpex_index | 官方 OpenAPI | https://www.tpex.org.tw/zh-tw/gtsm_disclaimer.html?l=zh-tw | 數字與事件。OpenAPI 平台歡迎介接 |
| TPEx OpenAPI 黃金現貨 | https://www.tpex.org.tw/openapi/v1/tpex_gold_latest | 官方 OpenAPI | https://www.tpex.org.tw/zh-tw/gtsm_disclaimer.html?l=zh-tw | 數字。只取臺銀金 AU9901 的成交均價（新台幣，每台錢），報告只當背景引用。授權依據比照上一行的 TPEx OpenAPI 端點，維護者 2026-12-19 定案（#270）；同一份資料另以[政府資料開放授權第 1 版](https://data.gov.tw/license)登記在 [data.gov.tw 資料集 32443](https://data.gov.tw/dataset/32443)，須註明出處。API 一次只給一個營業日，近兩週走勢由 pipeline 逐日存下 |
| Fed 行事曆 | https://www.federalreserve.gov/json/calendar.json | 官方 JSON | https://www.federalreserve.gov/disclaimer.htm | 事件日期。公共領域 |
| FRED | https://api.stlouisfed.org/fred/series/observations | 官方 API | https://fred.stlouisfed.org/docs/api/terms_of_use.html | 數字。部分序列版權屬第三方，個人使用以外須取得所有者同意，維護者 2026-11-08 複核接受。聯邦資金利率目標區間上下限 DFEDTARU、DFEDTARL 由 #174 新增，資料出自 Federal Reserve Board，FRED 序列頁 2026-12-04 查核標為公共領域 |
| TAIFEX | https://www.taifex.com.tw | 官方網站 | https://www.taifex.com.tw/cht/edu/userTerms | 數字。維護者 2026-11-08 複核接受 |
| 人事行政總處辦公日曆表 | https://www.dgpa.gov.tw/information?uid=83&pid=13114 | 官方網頁 | https://www.dgpa.gov.tw/archive?uid=76 | 放假日期。TWSE 未公告當年開休市日期時，暫代台股休市表，人工核對，pipeline 不抓取 |
| NYSE 休市表 | https://www.nyse.com/markets/hours-calendars | 官方網頁 | https://www.ice.com/privacy-security-center/terms-of-use | 休市日期。人工年度核對後寫進 `packages/shared/src/market-holidays.ts`，pipeline 不抓取 |
| 期交所臺股期貨契約規格與指數期貨最後結算價 | https://www.taifex.com.tw/cht/2/tX 、https://www.taifex.com.tw/cht/5/futIndxFSP | 官方網頁 | https://www.taifex.com.tw/cht/edu/userTerms | 結算日規則與歷史結算日。人工核對 `apps/pipeline/src/ingest/market-data/derivatives-expiry.ts` 的台指期結算日，pipeline 不抓取；查無機器可讀的結算日預告表 |
| Cboe 美股選擇權休市表與年度到期日曆 | https://www.cboe.com/about/hours/us-options/ | 官方網頁 | https://www.cboe.com/terms | 四巫日與遇休市提前的實例（年度到期日曆 PDF，例如 2026-06 標在 06-18）。人工核對，pipeline 不抓取；查無公開 API |
| 美國證管會 8-K 申報 | https://data.sec.gov/submissions/ 底下各 CIK 的 `CIK##########.json`，CIK 只取 `apps/pipeline/src/ingest/sec/watchlist.ts` | 官方 JSON API | https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data | 標題、連結與申報項目編號，只收 8-K，不抓申報文件正文（文件由公司撰寫，不適用 17 U.S.C. §105）。User-Agent 宣告名稱與聯絡 email（環境變數 `SEC_USER_AGENT`），沒宣告回 403；證管會上限每秒 10 次，pipeline 每 125ms 打一次。不用 `browse-edgar?action=getcurrent` 的 Atom：那份 feed 列的是全市場依時間排序的申報，不分公司 |

## 候選來源（未接）

國際題材有正文的候選，2026-12-01 查核，還沒有加進 seed。每列的抓取結果、兩則鉅亨標題的對照與接不接的理由見 [Spike #178：有正文的國際新聞來源，與用標題對一手來源補正文](spikes/178-international-sources.md)。條款連結指向 17 U.S.C. §105 的列，是站方沒有著作權條款頁、以美國政府著作不受著作權保護為依據。

| 名稱 | Feed URL | 類型 | 條款連結 | 建議用法或不接理由 |
|---|---|---|---|---|
| 美國商務部產業安全局新聞稿 | https://www.bis.gov/news-updates | 官方網頁 | https://www.copyright.gov/title17/92chap1.html#105 | 可接，正文。沒有 RSS（`/news-updates/rss.xml` 回 HTML 頁）；新聞稿正文內嵌在頁面的 `__NEXT_DATA__`；robots 全部允許；2026-08-14 到 11-16 只發 4 則 |
| OPEC 新聞稿 | https://www.opec.org/press-releases.html | 官方網頁 | https://www.opec.org/terms-and-conditions.html | 不接。條款第 6 條禁止未經書面授權散布、禁止存進共享資料庫，第 8 條著作權屬 OPEC；列表頁與條款頁對 curl 回 403（Cloudflare）；沒有 RSS |
| 中國商務部政策發布 | https://www.mofcom.gov.cn/zcfb/index.html | 官方網頁 | https://www.mofcom.gov.cn/robots.txt | 不接。robots 對一般 user-agent 寫 `Disallow: /`；站上查無著作權或使用條款頁，頁尾只有主辦單位與備案號；沒有 RSS |

## 不接的來源

| 名稱 | 條款連結 | 原因 |
|---|---|---|
| BBC News | https://www.bbc.co.uk/usingthebbc/terms-of-use/ | 條款禁止擷取 RSS metadata，AI 用途須先取得許可 |
| Al Jazeera | https://www.aljazeera.com/terms-and-conditions/ | 條款禁 text or data mining 與 web scraping，robots 註解禁 AI／LLM 開發 |
| NHK World | https://www3.nhk.or.jp/nhkworld/en/terms/ | 沒有官方英文 RSS；條款禁著作權法許可外的重製，robots 擋 AI |
| TechNews 科技新報 | https://technews.tw/copyright/ | 僅限個人參考，robots 點名擋 Anthropic |
| Yahoo 股市、Yahoo 財經 | https://legal.yahoo.com/tw/zh-hant/yahoo/terms/otos/index.html | 條款禁自動化存取，robots 點名擋 AI |
| EIA Today in Energy | https://www.eia.gov/about/copyrights_reuse.php | 授權為公共領域，但 robots 的 `Disallow: /rss` 擋 feed 路徑 |
| 自由時報 | https://service.ltn.com.tw/copyright | 限非商業，robots 點名擋 AI |
| OilPrice.com | https://oilprice.com/terms-and-conditions | 僅限個人使用，robots 擋 AI |
| CNBC | https://versantmedia.com/terms/ | 僅限個人非商業，robots 點名擋 AI |
| 壹蘋新聞網 | https://news.nextapple.com/terms | 條款禁自動化大量抓取與轉載 |
| WHO News | https://www.who.int/about/policies/terms-of-use | 僅限非商業，feed 近一個月沒有新稿 |
| 中央氣象署 RSS | https://www.cwa.gov.tw/V8/C/S/eservice/rss.html | 條款禁解析 RSS 製作衍生產品 |
| Nasdaq（`api.nasdaq.com` 的費城半導體指數、納斯達克綜合指數） | https://www.nasdaq.com/legal | 2026-12-15 查核：robots 對所有 user-agent 寫 `Disallow: /`；條款禁自動擷取、只授權個人非商業使用、未經書面同意不得用於 AI 或資料分析軟體。維護者 2026-12-15 決定不接（#262）。FRED 上這兩個指數的序列 NASDAQSOX、NASDAQCOM 標示須先取得 Nasdaq 同意，也不接 |

聯合報系、工商時報、RSSHub 與 Google News 代理也不接，理由見 [ADR 0007](adr/0007-news-sources.md)。
