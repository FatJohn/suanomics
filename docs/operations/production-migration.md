# 對 production 套用 migration

讀者：維護者
型別：流程

migration 由維護者在本機用 owner role 手動套用，GitHub Actions 只檢查、不套用。理由見 [持久狀態放 Neon Postgres、沿用 drizzle 的〈後續〉](../adr/0003-neon-postgres.md#後續)。

## 何時要做

帶 migration 的 PR merge 進 `main` 之後就要做，趕在下一個台北 05:00 早報之前。漏掉時有兩處會發現：

- Schema Check workflow：`apps/pipeline/migrations/` 的改動進 `main` 時執行，少套用就失敗。
- Daily Brief workflow：每次執行都先檢查，少套用時早報照常產出，run 頁面有錯誤標註。

兩處都會開一張標題是「production 資料庫少套用 migration」的 GitHub issue 並指派給 repo owner，內文列出少了哪幾支。已有開著的就在上面留言。

## 資料庫角色

| 角色 | 權限 | 用在哪 |
|---|---|---|
| owner | 可以建表與改表 | 只在維護者本機套用 migration；連線字串在維護者的 1Password，不放進 GitHub Actions |
| `suanomics_pipeline` | 讀寫資料，不能建表；owner 建的新資料表由 default privileges 自動授權給它 | GitHub Environment `production` 的 `DATABASE_URL` |
| `suanomics_web` | 只能讀網站用到的資料表，新資料表不會自動授權 | GitHub Environment `production` 的 `WEB_DATABASE_URL` |

## 步驟

1. 切到 `main` 的最新 commit 並安裝依賴： <!-- allow-time-word -->

   ```bash
   git switch main && git pull --ff-only
   pnpm install --frozen-lockfile
   ```

2. 從 1Password 複製 owner role 的連線字串，執行下面這行後貼上並按 Enter。輸入不會顯示，也不會進 shell history：

   ```bash
   read -rs DATABASE_URL && export DATABASE_URL
   ```

3. 看少套用哪幾支。有缺時列出 migration 名稱與缺的東西，以 1 結束：

   ```bash
   pnpm --filter @suanomics/pipeline run db:check
   ```

4. 套用，最後一行印出 `[db:migrate] done`：

   ```bash
   pnpm --filter @suanomics/pipeline run db:migrate
   ```

5. 再跑一次檢查，確認印出 `[db:check] 通過`：

   ```bash
   pnpm --filter @suanomics/pipeline run db:check
   ```

6. 清掉連線字串：

   ```bash
   unset DATABASE_URL
   ```

7. 網站要讀新資料表時，用 owner role 在 Neon 的 SQL Editor 授權給網站的 role，把 `<table>` 換成資料表名稱：

   ```sql
   GRANT SELECT ON <table> TO suanomics_web;
   ```

8. 關閉通知 issue。

## 檢查認不出的 migration

`db:check` 比對資料表、欄位、索引與唯一鍵存不存在。只改 CHECK 條件、欄位型別、資料內容，或只做刪除的 migration，沒套用時檢查仍會通過。這類 migration 要以步驟 4 印出 `[db:migrate] done` 為準；`db:migrate` 重複執行不會重套已套用的。
