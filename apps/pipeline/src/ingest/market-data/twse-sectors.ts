export interface TwseSector {
  /** MI_INDEX 的「指數」欄，OpenAPI 與傳統 JSON 同名。 */
  indexName: string
  seriesId: string
  displayName: string
  /** 文章對這個產業的常見叫法，出處檢查用來認句子講的是不是這個類股。 */
  names: readonly string[]
}

// 進快照的類股（#287）。MI_INDEX 有三十多個產業類指數，只留總經與政策新聞常有傳導管道的：
// 每多一條，用到快照的 prompt 就多一行。
// 電子工業類涵蓋半導體與電子各類，並列會重複計算，所以不列。
export const TWSE_SECTORS: readonly TwseSector[] = [
  { indexName: '半導體類指數', seriesId: 'twse-sector-semiconductor-pct', displayName: '半導體類股', names: ['半導體'] },
  { indexName: '電腦及週邊設備類指數', seriesId: 'twse-sector-computer-pct', displayName: '電腦及週邊設備類股', names: ['電腦及週邊設備', '電腦週邊', '電腦'] },
  { indexName: '電子零組件類指數', seriesId: 'twse-sector-components-pct', displayName: '電子零組件類股', names: ['電子零組件', '零組件'] },
  { indexName: '通信網路類指數', seriesId: 'twse-sector-communications-pct', displayName: '通信網路類股', names: ['通信網路', '網通'] },
  { indexName: '金融保險類指數', seriesId: 'twse-sector-financial-pct', displayName: '金融保險類股', names: ['金融保險', '金融'] },
  { indexName: '航運類指數', seriesId: 'twse-sector-shipping-pct', displayName: '航運類股', names: ['航運'] },
  { indexName: '塑膠類指數', seriesId: 'twse-sector-plastics-pct', displayName: '塑膠類股', names: ['塑膠', '塑化'] },
  { indexName: '鋼鐵類指數', seriesId: 'twse-sector-steel-pct', displayName: '鋼鐵類股', names: ['鋼鐵'] },
  { indexName: '油電燃氣類指數', seriesId: 'twse-sector-energy-pct', displayName: '油電燃氣類股', names: ['油電燃氣', '油電'] },
  { indexName: '汽車類指數', seriesId: 'twse-sector-automobile-pct', displayName: '汽車類股', names: ['汽車'] },
  { indexName: '建材營造類指數', seriesId: 'twse-sector-construction-pct', displayName: '建材營造類股', names: ['建材營造', '營建', '營造'] },
  { indexName: '生技醫療類指數', seriesId: 'twse-sector-biotech-pct', displayName: '生技醫療類股', names: ['生技醫療', '生技'] },
]
