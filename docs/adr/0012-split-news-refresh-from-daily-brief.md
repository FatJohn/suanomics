---
status: accepted
date: 2026-12-13
---

# 抓新聞與寫早報分成兩個 workflow

2026-12-09 到 12-11 的 Anthropic key 失效，早報連三天失敗。當時抓新聞與寫早報在同一個步驟，來源逐一處理，每個來源寫進資料庫後馬上呼叫 LLM 分類。第一次分類撞到 401，整個 run 就結束，後面的來源沒有抓。量大的 feed 只留最近幾十篇，漏掉的抓不回來。三天裡沒有人收到通知。決定把抓新聞拆成獨立的 `news-refresh.yml`，不呼叫 LLM；早報只讀資料庫裡已有的新聞；LLM 帳務錯誤開 GitHub issue 通知（#248）。

## 排程

| Workflow | 主觸發（Cloudflare Worker，台北時間） | 備援 |
|---|---|---|
| News Refresh | 04:40、10:40、16:40、22:40 | Actions `schedule` 排在 09:10、21:10，實際會延遲數小時 |
| Daily Brief | 05:00 | Worker 05:40、Actions `schedule` 05:20，見 [觸發器決策](0009-cron-trigger-via-cloudflare-worker.md) |

04:40 那次要趕在 05:00 之前寫完。本機實測，全部是新文章的一輪約 3 分鐘，沒有新文章時約 25 秒，不含 runner 安裝相依套件的時間。corpus refresh 維持在 Daily Brief 裡，不併進來：它要呼叫 LLM，而且當天的文章要趕上當天的檢索。

## 失敗時的行為

- **單一 feed 失敗**：記進 job summary，其他來源照抓，run 仍是成功。全部來源都失敗時 run 失敗。
- **LLM 帳務或認證錯誤**：Daily Brief 失敗，新聞照常進資料庫。通知 job 開一張 issue 指派給 repo owner；已有開著的就在上面留言，所以主跑、備援與 `schedule` 各失敗一次也只有一張。修好後由維護者關閉，關閉後再失敗會開新的。
- **分類沒做完**：新聞先進資料庫、分類留空。下一次 Daily Brief 補上候選窗內還空著的，每批各自寫回，已完成的批次不重做。非交易日也會補分類，連假後第一個交易日才不會一次分類全部，key 失效也能提早發現。
- **News Refresh 自己失敗或沒跑**：早報照常用資料庫裡現有的新聞產出，內容可能偏舊。這種情況目前沒有通知，只看得到 Actions 的失敗紀錄。

## 補跑舊日期

`--date` 早於今天時，候選新聞改用發布時間篩選。用抓取時間會漏掉事後才抓到的文章，中斷那幾天的報告就補不回來。規則：

- 上界是報告日台北 05:00（不含），也就是正常開跑的時間，之後才發布的新聞不寫進那天的報告。
- 只有日期的來源（聯邦公報、金管會）存成 UTC 零點，等於台北 08:00：報告日當天的排除，前一天的留下。
- 沒有發布時間的（疾管署）改看抓取時間。事後才抓到的無從判斷當時是否已發布，不收。

補跑只救得回已經在資料庫裡的新聞。中斷期間從 feed 掉出去的文章沒有補抓的辦法。

## Considered Options

- **通知用 GitHub issue**（採用）：不需要新的 secret 或服務，`issues: write` 只給通知 job，Daily Brief 的 job 維持 `contents: read`。
- **在同一個 workflow 裡先抓新聞、再呼叫 LLM**：改動較小，但一天只抓一次，早報沒觸發的那天仍然不會抓。

## Consequences

- 新的 Worker 要在合併後、下一個台北 04:40 前部署，否則隔天早報只剩 Actions `schedule` 抓到的新聞。
- Worker 用到 3 個 Cron Trigger。Cloudflare 免費方案[每個帳號最多 5 個](https://developers.cloudflare.com/workers/platform/limits/)。
