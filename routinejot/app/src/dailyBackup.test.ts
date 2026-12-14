import { describe, expect, it } from 'vitest'
import { DAILY_BACKUP_DAYS, expiredDates, HOUR_MS, snapshotDecision } from './dailyBackup'
import { defaultSnapshot } from './logic'
import { previewGapFill, recordDates } from './merge'
import type { Snapshot, Task } from './types'

function task(id: string, date: string, updatedAt: number): Task {
  return {
    id,
    title: id,
    priority: 'A',
    rank: 1,
    status: 'open',
    date,
    pillarId: null,
    goalId: null,
    delegate: '',
    forwardedFrom: null,
    createdAt: updatedAt,
    updatedAt,
  }
}

function withTasks(tasks: Task[]): Snapshot {
  return { ...defaultSnapshot(), tasks }
}

describe('daily backups', () => {
  it('keeps 30 days and names the older ones', () => {
    const today = '2026-12-14'
    const kept = '2026-11-15'
    const older = '2026-11-14'
    expect(expiredDates([older, kept, today], today)).toEqual([older])
    expect(expiredDates([today], today, DAILY_BACKUP_DAYS)).toEqual([])
  })

  it('saves once on a new day, skips an unchanged plan, and waits an hour in the background', () => {
    const last = { date: '2026-12-13', savedAt: 1_000, hash: 'aaa' }
    expect(snapshotDecision(last, 5_000, '2026-12-14', 'bbb', 'open')).toBe('save')
    expect(snapshotDecision({ ...last, date: '2026-12-14' }, 5_000, '2026-12-14', 'bbb', 'open')).toBe('skip')
    expect(snapshotDecision(last, 5_000, '2026-12-14', 'aaa', 'open')).toBe('skip')
    expect(snapshotDecision(last, last.savedAt + HOUR_MS - 1, '2026-12-14', 'bbb', 'hidden')).toBe('skip')
    expect(snapshotDecision(last, last.savedAt + HOUR_MS, '2026-12-14', 'bbb', 'hidden')).toBe('save')
  })
})

describe('gap fill', () => {
  it('merges Dec 1, Dec 10, and live Dec 14 without inventing the days between', () => {
    const live = withTasks([task('live', '2026-12-14', 14)])
    const dec1 = withTasks([task('early', '2026-12-01', 1)])
    const dec10 = withTasks([task('mid', '2026-12-10', 10), task('live', '2026-12-10', 10)])
    const result = previewGapFill(live, [
      { id: 'dec1', label: 'Dec 1 backup', snapshot: dec1 },
      { id: 'dec10', label: 'Dec 10 backup', snapshot: dec10 },
    ])
    expect(result.snapshot.tasks.map((item) => item.id).sort()).toEqual(['early', 'live', 'mid'])
    expect(result.snapshot.tasks.find((item) => item.id === 'live')?.date).toBe('2026-12-14')
    expect(recordDates(result.snapshot)).toEqual(['2026-12-01', '2026-12-10', '2026-12-14'])
    expect(result.lines[0]).toMatchObject({ label: 'Dec 1 backup', from: '2026-12-01', to: '2026-12-01', added: 1, updated: 0 })
    expect(result.lines[1]).toMatchObject({ from: '2026-12-10', to: '2026-12-10', added: 1, updated: 0 })
  })
})
