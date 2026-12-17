import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Snapshot, type Task } from '../types'
import { applyOne, diffLocal, mergeSides, stampKey } from './merge'

function task(id: string, title: string, updatedAt: number): Task {
  return {
    id,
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

function snap(partial: Partial<Snapshot> = {}): Snapshot {
  return {
    pillars: [
      { id: 'phone-health', name: 'Health', value: '', order: 0, createdAt: 1 },
      { id: 'phone-mind', name: 'Mind', value: '', order: 1, createdAt: 1 },
    ],
    goals: [],
    identities: [],
    routines: [],
    tasks: [],
    notes: [],
    completions: [],
    weeks: [],
    settings: { ...DEFAULT_SETTINGS, onboarded: true },
    ...partial,
  }
}

describe('planner merge', () => {
  it('lets the phone win a tie and keeps a newer edit from either side', () => {
    const phone = snap({ tasks: [task('a', 'Phone title', 20), task('b', 'From phone', 5)] })
    const desk = snap({
      pillars: [
        { id: 'desk-health', name: 'Health', value: 'Move', order: 0, createdAt: 2 },
        { id: 'desk-mind', name: 'Mind', value: '', order: 1, createdAt: 2 },
      ],
      tasks: [task('a', 'Desk title', 20), task('c', 'From desk', 8)],
    })
    desk.goals = [{ id: 'g', pillarId: 'desk-health', text: 'Walk', targetDate: null, order: 0, createdAt: 3 }]
    const merged = mergeSides({
      local: desk,
      remote: phone,
      localStamps: { [stampKey('tasks', 'a')]: 20, [stampKey('tasks', 'c')]: 8, [stampKey('goals', 'g')]: 3, [stampKey('pillars', 'desk-health')]: 4 },
      remoteStamps: { [stampKey('tasks', 'a')]: 20, [stampKey('tasks', 'b')]: 5 },
      localTombs: [],
      remoteTombs: [],
      role: 'desktop',
    })
    expect(merged.snapshot.tasks.find((item) => item.id === 'a')?.title).toBe('Phone title')
    expect(merged.snapshot.tasks.map((item) => item.id).sort()).toEqual(['a', 'b', 'c'])
    expect(merged.snapshot.pillars.map((item) => item.id).sort()).toEqual(['phone-health', 'phone-mind'])
    expect(merged.snapshot.pillars.find((item) => item.id === 'phone-health')?.value).toBe('Move')
    expect(merged.snapshot.goals[0]?.pillarId).toBe('phone-health')
    expect(merged.outbound.some((change) => change.op === 'put' && change.id === 'c')).toBe(true)
    expect(merged.outbound.some((change) => change.op === 'put' && change.id === 'a')).toBe(false)
  })

  it('drops a desktop row the phone deleted more recently', () => {
    const phone = snap()
    const desk = snap({ tasks: [task('a', 'Keep', 10)] })
    const merged = mergeSides({
      local: desk,
      remote: phone,
      localStamps: { [stampKey('tasks', 'a')]: 10 },
      remoteStamps: {},
      localTombs: [],
      remoteTombs: [{ key: stampKey('tasks', 'a'), at: 30 }],
      role: 'desktop',
    })
    expect(merged.snapshot.tasks).toHaveLength(0)
    expect(merged.outbound).toHaveLength(0)
  })

  it('records a local edit without echoing the first load', () => {
    const first = snap({ tasks: [task('a', 'Call', 10)] })
    const seeded = diffLocal(null, first, {}, [], 10)
    expect(seeded.changes).toHaveLength(0)
    const next = snap({ tasks: [task('a', 'Call the shop', 99)] })
    const diff = diffLocal(first, next, seeded.stamps, seeded.tombs, 99)
    expect(diff.changes).toEqual([expect.objectContaining({ op: 'put', id: 'a', at: 99 })])
    const removed = diffLocal(next, snap(), diff.stamps, diff.tombs, 120)
    expect(removed.changes).toEqual([expect.objectContaining({ op: 'delete', id: 'a', at: 120 })])
  })

  it('refuses a desktop edit that is older than the phone copy', () => {
    const local = snap({ tasks: [task('a', 'Phone', 50)] })
    const applied = applyOne({
      local,
      stamps: { [stampKey('tasks', 'a')]: 50 },
      tombs: [],
      change: { op: 'put', store: 'tasks', id: 'a', at: 40, record: task('a', 'Desk', 40) },
      role: 'phone',
    })
    expect(applied.take).toBe(false)
    expect(applied.snapshot.tasks[0]?.title).toBe('Phone')
  })
})
