export interface SecWatchEntry {
  cik: string
  name: string
}

// 台股供應鏈的美國客戶與同業。只收這份清單的 8-K；name 只供人讀，寫進 DB 的公司名用 submissions 回應的。
// 台積電等外國發行人申報 6-K 不申報 8-K，不放這裡。
export const SEC_8K_WATCHLIST: readonly SecWatchEntry[] = [
  { cik: '1045810', name: 'NVIDIA' },
  { cik: '320193', name: 'Apple' },
  { cik: '2488', name: 'AMD' },
  { cik: '1730168', name: 'Broadcom' },
  { cik: '804328', name: 'Qualcomm' },
  { cik: '789019', name: 'Microsoft' },
  { cik: '1652044', name: 'Alphabet' },
  { cik: '1018724', name: 'Amazon' },
  { cik: '1326801', name: 'Meta' },
  { cik: '1341439', name: 'Oracle' },
  { cik: '1318605', name: 'Tesla' },
  { cik: '50863', name: 'Intel' },
  { cik: '723125', name: 'Micron' },
  { cik: '1571996', name: 'Dell Technologies' },
  { cik: '1375365', name: 'Super Micro Computer' },
  { cik: '1835632', name: 'Marvell Technology' },
  { cik: '858877', name: 'Cisco' },
  { cik: '47217', name: 'HP Inc' },
  { cik: '1596532', name: 'Arista Networks' },
]
