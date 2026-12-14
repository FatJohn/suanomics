// industry-citations agent（`apps/pipeline/src/agents/industry-citations.ts`）送給 LLM 的 user content 文字。
export const INDUSTRY_CITATIONS_USER_TEXT = {
  industryHeading: (name: string) => `## 產業：${name}`,
  reasoning: (text: string) => `理由：${text}`,
  sourcesHeading: '候選來源：',
  quote: (text: string) => `   摘錄：${text}`,
  mechanism: (text: string) => `   引用時的論述：${text}`,
}
