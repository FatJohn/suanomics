export interface TwseSector {
  /** MI_INDEX 的「指數」欄，OpenAPI 與傳統 JSON 同名。 */
  indexName: string
  seriesId: string
  displayName: string
}

// 進快照的類股（#287）。MI_INDEX 有三十多個產業類指數，只留總經與政策新聞常有傳導管道的：
// 每多一條，用到快照的 prompt 就多一行，數字出處檢查的比對池也多兩個百分比。
// 電子工業類涵蓋半導體與電子各類，並列會重複計算，所以不列。
export const TWSE_SECTORS: readonly TwseSector[] = [
  { indexName: '半導體類指數', seriesId: 'twse-sector-semiconductor-pct', displayName: '半導體類股' },
  { indexName: '電腦及週邊設備類指數', seriesId: 'twse-sector-computer-pct', displayName: '電腦及週邊設備類股' },
  { indexName: '電子零組件類指數', seriesId: 'twse-sector-components-pct', displayName: '電子零組件類股' },
  { indexName: '通信網路類指數', seriesId: 'twse-sector-communications-pct', displayName: '通信網路類股' },
  { indexName: '金融保險類指數', seriesId: 'twse-sector-financial-pct', displayName: '金融保險類股' },
  { indexName: '航運類指數', seriesId: 'twse-sector-shipping-pct', displayName: '航運類股' },
  { indexName: '塑膠類指數', seriesId: 'twse-sector-plastics-pct', displayName: '塑膠類股' },
  { indexName: '鋼鐵類指數', seriesId: 'twse-sector-steel-pct', displayName: '鋼鐵類股' },
  { indexName: '油電燃氣類指數', seriesId: 'twse-sector-energy-pct', displayName: '油電燃氣類股' },
  { indexName: '汽車類指數', seriesId: 'twse-sector-automobile-pct', displayName: '汽車類股' },
  { indexName: '建材營造類指數', seriesId: 'twse-sector-construction-pct', displayName: '建材營造類股' },
  { indexName: '生技醫療類指數', seriesId: 'twse-sector-biotech-pct', displayName: '生技醫療類股' },
]
