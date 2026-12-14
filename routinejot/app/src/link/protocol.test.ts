import { describe, expect, it } from 'vitest'
import { beginSpake } from './pake.js'
import {
  absorbPhoneSnapshot,
  emptyOutbox,
  encodePairingQr,
  parsePairing,
  pendingCount,
} from './protocol'
import { DEFAULT_SETTINGS, type Snapshot, type Task } from '../types'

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

function snap(tasks: Task[]): Snapshot {
  return {
    pillars: [],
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

describe('pairing codes', () => {
  it('reads a RoutineJot code and ignores a mileage-app code', () => {
    const exp = Date.now() + 60_000
    const qr = encodePairingQr('K7P4QX', exp)
    expect(qr.startsWith('routinejot:')).toBe(true)
    expect(parsePairing(qr, exp - 1)).toMatchObject({ ok: true, code: 'K7P4QX' })
    expect(parsePairing(qr, exp + 1).ok).toBe(false)
    expect(parsePairing('triplog:K7P4QX.' + exp.toString(16)).ok).toBe(false)
  })
})

describe('phone snapshot', () => {
  it('keeps a newer desktop change until the phone has saved it', () => {
    const phone = snap([task('phone', 'From the phone', 10)])
    const local = snap([task('phone', 'From the phone', 10), task('desk', 'From the desk', 50)])
    const merged = absorbPhoneSnapshot(local, phone, emptyOutbox())
    expect(merged.snapshot.tasks.map((row) => row.title).sort()).toEqual(['From the desk', 'From the phone'])
    expect(pendingCount(merged.box)).toBe(1)
    expect(merged.snapshot.settings.onboarded).toBe(true)
    expect(merged.snapshot.settings.theme).toBe(local.settings.theme)
  })
})

describe('pairing handshake', () => {
  it('derives the same key from one code and rejects a different code', async () => {
    const desk = await beginSpake('desktop', 'K7P4QX')
    const phone = await beginSpake('phone', 'K7P4QX')
    const wrong = await beginSpake('phone', 'K7P4QY')
    const fromDesk = await desk.finish(phone.point)
    const fromPhone = await phone.finish(desk.point)
    const fromWrong = await wrong.finish(desk.point)
    expect(fromDesk.matches(fromPhone.confirm)).toBe(true)
    expect(fromPhone.matches(fromDesk.confirm)).toBe(true)
    expect(fromDesk.matches(fromWrong.confirm)).toBe(false)
  })
})
