import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSourceFetchHistory, recordSourceFetchResults } from '../../db/repos/source-fetch-repo.js'
import { reportSourceFailures } from './report-source-failures.js'

vi.mock('../../db/repos/source-fetch-repo.js')

describe('reportSourceFailures', () => {
  beforeEach(() => vi.resetAllMocks())

  it('記錄逐來源狀態，連續失敗達門檻時輸出告警', async () => {
    vi.mocked(getSourceFetchHistory).mockResolvedValue(new Map([['cna', [
      { runDate: '2026-11-09', failed: true, httpStatus: 403 },
      { runDate: '2026-11-08', failed: true, httpStatus: 403 },
      { runDate: '2026-11-07', failed: true, httpStatus: 500 },
    ]]]))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await reportSourceFailures('2026-11-09', { sourcesProcessed: 1, sourcesFailed: 1, totalInserted: 0, perSource: [{ slug: 'cna', inserted: 0, failed: true, httpStatus: 403 }] as never })
    expect(recordSourceFetchResults).toHaveBeenCalledWith('2026-11-09', [{ slug: 'cna', failed: true, httpStatus: 403 }])
    expect(warn).toHaveBeenCalledWith('::warning title=新聞來源連續失敗::cna 連續 3 天失敗（HTTP 403）')
    warn.mockRestore()
  })
})
