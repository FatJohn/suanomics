// narrative-writer.ts 每次呼叫組給模型的 user content 模板：段落標題與指示句。
// 對應 apps/pipeline/src/agents/narrative-writer.ts 的 formatUserContent()；獨立成檔是為了讓
// 「怎麼描述素材給模型看」這份繁中模板，跟組裝順序、截斷、條件分支等邏輯分開，換語言或
// 市場時只需替換這份資料，不必動 runner 的組裝邏輯。
export const NARRATIVE_WRITER_USER_TEXT = {
  intro: (briefDate: string): string => `今天 ${briefDate}、請依下列素材產 narrative：`,
  dailyThesisHeading: '## 本日論點（thesis 脊椎、全文貫穿）',
  // 這句與 system prompt 的「# 結構」節是同一條指示的第二個現場（見 narrative-writer.ts
  // formatUserContent 呼叫處註解）、措辭需與那邊一起換。
  dailyThesisInstruction: 'intro 以此立論（它是待檢驗的判斷、語氣跟著 body 權衡後的結果走）、每個主題段用內容承接它（不要寫「這正印證了本日論點」這類宣告句）、outro 交代這條主線目前的判斷與改判條件。',
  mainThemesHeading: '## 0. 當日主軸（narrative 組織骨幹）',
  mainThemesInstructionProvided: '依這些主軸把相關新聞與 cascade 編織成主題段落、一條站得住的主線一段（1-4 段、不湊段數）、說不出台股影響的主軸不寫、不要逐則新聞各寫一段。',
  mainThemesInstructionMissing: '（未提供）請自行從下列選稿歸納當日主軸、一條站得住的主線一段（1-4 段、不湊段數）、不要逐則新聞各寫一段。',
  counterpointsHeading: (count: number): string => `## 反證素材（共 ${count} 則、由強到弱）`,
  counterpointsInstruction: '至少採用一則、優先第一則、寫進它反駁的那一段；數字照抄。',
  newsSectionHeading: (count: number): string => `## 2. 每則新聞 + analyst 結果（共 ${count} 則）`,
  publishedLabelLine: (label: string): string => `發布時間：${label}`,
  titleOnlyLine: '（這則只有標題、沒有內文：標題只用來點出事件，事件細節與論據只能取自下方 analyst 結果與引用來源，兩者都沒有的細節不要寫，也不要寫成「未揭露」）',
  citationsHeading: (count: number): string => `## 3. 可用 citations（共 ${count} 條、citationUrls 必須是這個 subset）`,
  claimLedgerHeading: (count: number): string => `## 4. 本日已核對的證據（claim ledger、共 ${count} 條）`,
  calendarSectionHeading: '# 行事曆參考（前瞻素材；只可引用列出的事件與日期）',
  storylineSectionHeading: '# 敘事線參考（依「跨日連續性」節處理：只在真有延續的主線講今日相對「先前」的 delta 與伏筆兌現；無延續勿硬提、稀疏日冷開場）',
  officialSectionHeading: '# 主管機關公告（一手素材；只可引用列出的機關、日期與內容，不可據此推論未列出的數字或政策）',
  outputInstruction: '請輸出 narrative JSON。',
}
