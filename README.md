# 掐指連總經 Suanomics

<!-- 型別：入口 -->

掐指連總經在每個台股交易日開盤前自動產出一份總經報告：前一晚世界上發生了什麼、透過什麼機制牽動哪些台股標的、方向為何，每條連動鏈附引用來源。

**English:** Suanomics publishes a macro briefing before every Taiwan stock market open. A multi-agent LLM pipeline reads overnight news, traces how each event reaches Taiwan-listed stocks and in which direction, and cites a source for every link in the chain. The reports are written in Traditional Chinese.

[![2026-12-18 的講義：標題、本日必考重點，以及牽動產業與方向](docs/images/report.webp)](https://suanomics.everbegin.net/d/2026-12-18/)

報告在 <https://suanomics.everbegin.net/>。首頁是日期最晚的一份開盤前重點講義，列出牽動的產業與方向，詳解段落各附新聞出處；「歷史講義」頁列出過去每一回。非交易日不出報告，網站停在前一份。

`main` 是從空樹重建的版本；v0 的程式碼與文件在 tag `v0-legacy`。

本專案以 Apache-2.0 授權釋出，全文見 [LICENSE](LICENSE)。

## 從哪裡開始讀

| 想知道 | 讀 |
|---|---|
| 系統長什麼樣、為什麼這樣設計 | [docs/architecture/design-basis.md](docs/architecture/design-basis.md) |
| 每個重大取捨的完整理由 | [docs/adr/](docs/adr/) |
| 進度與待辦 | GitHub Issues 的 milestone |
