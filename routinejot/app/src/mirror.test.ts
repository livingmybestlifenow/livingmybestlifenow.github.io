import { describe, expect, it } from 'vitest'
import { chooseSnapshot, snapshotStamp } from './mirror'
import { DEFAULT_SETTINGS, type Snapshot, type Task } from './types'

function snap(tasks: Task[] = []): Snapshot {
  return {
    pillars: [{ id: 'p', name: 'Health', value: '', order: 0, createdAt: 10 }],
    goals: [],
    identities: [],
    routines: [],
    tasks,
    notes: [],
    completions: [],
    weeks: [],
    settings: { ...DEFAULT_SETTINGS, onboarded: true },
  }
}

function task(title: string, updatedAt: number): Task {
  return {
    id: title,
    title,
    priority: 'A',
    rank: 1,
    status: 'open',
    date: '2026-12-14',
    pillarId: null,
    goalId: null,
    delegate: '',
    forwardedFrom: null,
    createdAt: updatedAt,
    updatedAt,
  }
}

describe('which copy to open', () => {
  it('keeps the indexed copy when it is current', () => {
    const idb = snap([task('Call', 50)])
    expect(chooseSnapshot(idb, { savedAt: 40, snapshot: snap() })).toBe('idb')
  })

  it('restores the local copy when the database is empty or older', () => {
    const empty = { ...snap(), pillars: [] }
    const mirror = { savedAt: 80, snapshot: snap([task('Call', 50)]) }
    expect(chooseSnapshot(empty, mirror)).toBe('mirror')
    expect(chooseSnapshot(snap(), { savedAt: snapshotStamp(snap()) + 5, snapshot: snap([task('Call', 90)]) })).toBe('mirror')
  })

  it('seeds only when both copies are empty', () => {
    const empty = { ...snap(), pillars: [] }
    expect(chooseSnapshot(empty, null)).toBe('seed')
  })

  it('prefers a saved plan over a fresh empty seed', () => {
    const seeded = snap()
    seeded.settings = { ...DEFAULT_SETTINGS }
    const saved = snap([task('Call', 20)])
    expect(chooseSnapshot(seeded, { savedAt: 10, snapshot: saved })).toBe('mirror')
  })
})
