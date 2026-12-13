---
status: accepted
date: 2026-11-07
---

# 持久狀態放 Neon Postgres、沿用 drizzle

pipeline 改成批次後仍有跨日要讀回的狀態：storylines（敘事連續性與週回顧）、近三日 brief 摘要、market data 歷史（YoY／MoM 要前期值）、news 候選池與 dedupe。v0 的 drizzle schema 與 repos 經過五個月實戰，是整次重構裡最沒有理由換掉的部分。決定用 Neon 的免費 Postgres（2026-11-07 查核：每專案 1 GB、100 CU-hours/月、閒置 5 分鐘自動休眠），從 Actions 直連，drizzle 與 migration 原樣沿用。

## Considered Options

- **Neon Postgres 免費層**（採用）：schema 零改動；每日一次冷啟動可接受。
- **Cloudflare D1**：與 Pages／R2 同家，但從 Actions 寫入只能走 HTTP API，drizzle 的 D1 driver 要在 Workers 內才自然；好處要等網站有 Workers 層才兌現。
- **SQLite 檔 commit 回 repo 或放 R2**：零服務，但 migration 與併發自己管、git 內長二進位檔。

## Consequences

- `background_jobs` 表與 audio storage 抽象從 schema 移除。
- CI 的真資料庫測試用 Postgres service container，與 v0 相同；Neon 只有 production 一個專案。

## 後續

2026-12-13（#249）：production 少套用兩支 migration，早報照常顯示成功，八天後才發現。決定由 GitHub Actions 檢查並開 issue 通知，套用仍由維護者在本機手動做。自動套用要把能建表、刪表與改權限的 owner role 放進 Actions，外流的後果比 `suanomics_pipeline` 大得多。

檢查直接比對資料庫裡的資料表、欄位、索引與唯一鍵，不讀 drizzle 的 migration 紀錄表：Actions 用的 role 讀不到那張表，而且紀錄表寫著已套用不代表東西真的在。代價是沒有新增這四種東西的 migration 認不出來，例如只改 CHECK、NOT NULL 或資料的。檢查沒過不擋早報：缺的若只影響報告的一部分，有報告比沒有好；缺的若是核心資料表或欄位，早報自己會失敗。步驟見 [對 production 套用 migration](../operations/production-migration.md)。
