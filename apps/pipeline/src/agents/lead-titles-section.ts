import { LEAD_TITLES_SECTION_USER_TEXT } from '../prompts/lead-titles-section.user-content.js'

// 線索標題會和報告列在同一頁，寫報告的 agent 看不到就會寫出相反的說法（#256）。
export function appendLeadTitlesSection(lines: string[], leadTitles: readonly string[] | undefined): void {
  if (!leadTitles || leadTitles.length === 0)
    return
  lines.push('', LEAD_TITLES_SECTION_USER_TEXT.heading, ...leadTitles.map(t => `- ${t}`))
}
