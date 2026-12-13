import type { MigrationSnapshot } from './schema-drift.js'
import { describe, expect, it } from 'vitest'
import { findMissingMigrations } from './schema-drift.js'

const A = ['table a', 'column a.id']
const B = ['table b', 'column b.id', 'index b.b_key']

function history(...steps: [string, string[]][]): MigrationSnapshot[] {
  return steps.map(([tag, objects]) => ({ tag, objects: new Set(objects) }))
}

describe('findMissingMigrations', () => {
  it('全部都在時沒有缺', () => {
    expect(findMissingMigrations(history(['0000_a', A], ['0001_b', [...A, ...B]]), new Set([...A, ...B]))).toEqual([])
  })

  it('資料庫多出來的東西不算缺', () => {
    expect(findMissingMigrations(history(['0000_a', A]), new Set([...A, 'table extra']))).toEqual([])
  })

  it('整張表不在時指出加它的 migration，不逐欄列出', () => {
    expect(findMissingMigrations(history(['0000_a', A], ['0001_b', [...A, ...B]]), new Set(A)))
      .toEqual([{ tag: '0001_b', missing: ['table b'] }])
  })

  it('表在、欄位或索引不在時各自列出', () => {
    const later = [...A, 'column a.note', 'index a.a_note_idx']
    expect(findMissingMigrations(history(['0000_a', A], ['0001_note', later]), new Set(A)))
      .toEqual([{ tag: '0001_note', missing: ['column a.note', 'index a.a_note_idx'] }])
  })

  it('缺好幾支時照 migration 順序全部列出', () => {
    const steps = history(['0000_a', A], ['0001_b', [...A, ...B]], ['0002_note', [...A, ...B, 'column a.note']])
    expect(findMissingMigrations(steps, new Set(A)).map(m => m.tag)).toEqual(['0001_b', '0002_note'])
  })

  it('後來的 migration 已經刪掉的東西不要求存在', () => {
    expect(findMissingMigrations(history(['0000', [...A, ...B]], ['0001_drop_b', A]), new Set(A))).toEqual([])
  })

  it('刪掉後又加回來的，算在加回來的那支', () => {
    const steps = history(['0000', [...A, ...B]], ['0001_drop_b', A], ['0002_readd_b', [...A, ...B]])
    expect(findMissingMigrations(steps, new Set(A)).map(m => m.tag)).toEqual(['0002_readd_b'])
  })
})
