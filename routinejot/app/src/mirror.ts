import type { Snapshot } from './types'
import { cleanSettings } from './logic'

const MIRROR_KEY = 'routinejot-mirror'
const SETUP_KEY = 'routinejot-setup'
const NOTE_PREFIX = 'routinejot-note:'

export type SetupStep = 'pillars' | 'aim' | 'routine'

export type SetupProgress = {
  step: SetupStep
  pillarId: string
  value: string
  goal: string
  target: string
}

export type MirrorFile = {
  savedAt: number
  snapshot: Snapshot
}

export function snapshotStamp(snapshot: Snapshot): number {
  const times = [0]
  const push = (row: { updatedAt?: number; createdAt?: number; at?: number } | null | undefined) => {
    if (!row) return
    times.push(row.updatedAt || row.at || row.createdAt || 0)
  }
  snapshot.pillars.forEach(push)
  snapshot.goals.forEach(push)
  snapshot.identities.forEach(push)
  snapshot.routines.forEach(push)
  snapshot.tasks.forEach(push)
  snapshot.notes.forEach(push)
  snapshot.completions.forEach(push)
  snapshot.weeks.forEach(push)
  return Math.max(...times)
}

function hasWork(snapshot: Snapshot): boolean {
  return (
    snapshot.settings.onboarded ||
    snapshot.tasks.length > 0 ||
    snapshot.routines.length > 0 ||
    snapshot.goals.length > 0 ||
    snapshot.identities.length > 0 ||
    snapshot.notes.some((note) => note.text.trim().length > 0)
  )
}

export function chooseSnapshot(idb: Snapshot, mirror: MirrorFile | null): 'idb' | 'mirror' | 'seed' {
  const mirrorReady = Boolean(mirror && mirror.snapshot.pillars.length > 0)
  if (!mirrorReady || !mirror) return idb.pillars.length > 0 ? 'idb' : 'seed'
  if (idb.pillars.length === 0) return 'mirror'
  if (hasWork(mirror.snapshot) && !hasWork(idb)) return 'mirror'
  if (mirror.savedAt > snapshotStamp(idb)) return 'mirror'
  return 'idb'
}

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

export function writeMirror(snapshot: Snapshot, savedAt = Date.now()) {
  const store = storage()
  if (!store) return
  try {
    const file: MirrorFile = { savedAt, snapshot }
    store.setItem(MIRROR_KEY, JSON.stringify(file))
  } catch {
    /* the device may refuse the extra copy */
  }
}

export function readMirror(): MirrorFile | null {
  const store = storage()
  if (!store) return null
  try {
    const raw = store.getItem(MIRROR_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<MirrorFile>
    const snapshot = parsed.snapshot
    if (!snapshot || !Array.isArray(snapshot.pillars)) return null
    return {
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
      snapshot: { ...snapshot, settings: cleanSettings(snapshot.settings) },
    }
  } catch {
    return null
  }
}

export function readSetup(): SetupProgress {
  const empty: SetupProgress = { step: 'pillars', pillarId: '', value: '', goal: '', target: '' }
  const store = storage()
  if (!store) return empty
  try {
    const raw = store.getItem(SETUP_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<SetupProgress>
    const step = parsed.step === 'aim' || parsed.step === 'routine' || parsed.step === 'pillars' ? parsed.step : 'pillars'
    return {
      step,
      pillarId: typeof parsed.pillarId === 'string' ? parsed.pillarId : '',
      value: typeof parsed.value === 'string' ? parsed.value : '',
      goal: typeof parsed.goal === 'string' ? parsed.goal : '',
      target: typeof parsed.target === 'string' ? parsed.target : '',
    }
  } catch {
    return empty
  }
}

export function writeSetup(patch: Partial<SetupProgress>) {
  const store = storage()
  if (!store) return
  try {
    store.setItem(SETUP_KEY, JSON.stringify({ ...readSetup(), ...patch }))
  } catch {
    /* keep going with the in-memory step */
  }
}

export function clearSetup() {
  const store = storage()
  try {
    store?.removeItem(SETUP_KEY)
  } catch {
    /* already gone */
  }
}

export function noteKey(date: string): string {
  return `${NOTE_PREFIX}${date}`
}

export function writeNoteDraft(date: string, text: string) {
  const store = storage()
  if (!store) return
  try {
    store.setItem(noteKey(date), text)
  } catch {
    /* the IndexedDB copy is the other chance */
  }
}

export function readNoteDraft(date: string): string | null {
  const store = storage()
  if (!store) return null
  try {
    return store.getItem(noteKey(date))
  } catch {
    return null
  }
}
