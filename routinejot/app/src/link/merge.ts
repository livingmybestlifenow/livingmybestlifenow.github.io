import { effectiveTheme } from '../logic'
import type { Goal, Identity, Pillar, Routine, Settings, Snapshot, Task, WeekPlan } from '../types'
import { chooseRecord, shouldDelete } from './protocol'

export const COLLECTIONS = ['pillars', 'goals', 'identities', 'routines', 'tasks', 'notes', 'completions', 'weeks'] as const
export type Collection = (typeof COLLECTIONS)[number]
export type StampBook = Record<string, number>
export type Tomb = { key: string; at: number }
export type Role = 'phone' | 'desktop'

export type Change =
  | { op: 'put'; store: Collection | 'settings'; id: string; at: number; record: unknown }
  | { op: 'delete'; store: Collection; id: string; at: number }

const KEY_FIELD: Record<Collection, string> = {
  pillars: 'id',
  goals: 'id',
  identities: 'id',
  routines: 'id',
  tasks: 'id',
  notes: 'date',
  completions: 'id',
  weeks: 'weekStart',
}

export function rowId(store: Collection, row: unknown): string {
  if (!row || typeof row !== 'object') return ''
  const value = (row as Record<string, unknown>)[KEY_FIELD[store]]
  return typeof value === 'string' ? value : ''
}

export function stampKey(store: string, id: string): string {
  return `${store}:${id}`
}

export function initialStamp(row: unknown): number {
  if (!row || typeof row !== 'object') return 1
  const record = row as { updatedAt?: number; createdAt?: number; at?: number }
  if (typeof record.updatedAt === 'number' && record.updatedAt > 0) return record.updatedAt
  if (typeof record.createdAt === 'number' && record.createdAt > 0) return record.createdAt
  if (typeof record.at === 'number' && record.at > 0) return record.at
  return 1
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function normName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

function rowsOf(snapshot: Snapshot, store: Collection): unknown[] {
  return snapshot[store] as unknown[]
}

export function deskToPhonePillars(phonePillars: Pillar[], deskPillars: Pillar[]): Map<string, string> {
  const phoneByName = new Map<string, string[]>()
  for (const pillar of phonePillars) {
    const name = normName(pillar.name)
    if (!name) continue
    phoneByName.set(name, [...(phoneByName.get(name) ?? []), pillar.id])
  }
  const deskCount = new Map<string, number>()
  for (const pillar of deskPillars) {
    const name = normName(pillar.name)
    deskCount.set(name, (deskCount.get(name) ?? 0) + 1)
  }
  const map = new Map<string, string>()
  for (const pillar of deskPillars) {
    const name = normName(pillar.name)
    const targets = phoneByName.get(name)
    if (!name || deskCount.get(name) !== 1 || !targets || targets.length !== 1) continue
    const target = targets[0]
    if (target && target !== pillar.id) map.set(pillar.id, target)
  }
  return map
}

function rewriteId(id: string | null | undefined, map: Map<string, string>): string | null {
  if (!id) return id ?? null
  return map.get(id) ?? id
}

function rewriteSnapshot(snapshot: Snapshot, map: Map<string, string>): Snapshot {
  if (!map.size) return snapshot
  const next = clone(snapshot)
  next.pillars = next.pillars.map((pillar) => (map.has(pillar.id) ? { ...pillar, id: map.get(pillar.id) ?? pillar.id } : pillar))
  next.goals = next.goals.map((goal) => ({ ...goal, pillarId: rewriteId(goal.pillarId, map) ?? goal.pillarId }))
  next.identities = next.identities.map((identity) => ({ ...identity, pillarId: rewriteId(identity.pillarId, map) ?? identity.pillarId }))
  next.routines = next.routines.map((routine) => ({
    ...routine,
    pillarId: rewriteId(routine.pillarId, map),
    goalId: routine.goalId,
  }))
  next.tasks = next.tasks.map((task) => ({
    ...task,
    pillarId: rewriteId(task.pillarId, map),
  }))
  next.weeks = next.weeks.map((week) => ({
    ...week,
    focuses: week.focuses.map((focus) => ({ ...focus, pillarId: rewriteId(focus.pillarId, map) ?? focus.pillarId })),
  }))
  return next
}

function rewriteBook(book: StampBook, map: Map<string, string>): StampBook {
  if (!map.size) return { ...book }
  const next: StampBook = {}
  for (const [key, at] of Object.entries(book)) {
    const mapped = remapKey(key, map)
    next[mapped] = Math.max(next[mapped] ?? 0, at)
  }
  return next
}

function rewriteTombs(tombs: Tomb[], map: Map<string, string>): Tomb[] {
  if (!map.size) return tombs.map((tomb) => ({ ...tomb }))
  const next = new Map<string, number>()
  for (const tomb of tombs) {
    const key = remapKey(tomb.key, map)
    next.set(key, Math.max(next.get(key) ?? 0, tomb.at))
  }
  return [...next.entries()].map(([key, at]) => ({ key, at }))
}

function remapKey(key: string, map: Map<string, string>): string {
  const split = key.indexOf(':')
  if (split < 0) return key
  const store = key.slice(0, split)
  const id = key.slice(split + 1)
  if (store === 'pillars' && map.has(id)) return stampKey('pillars', map.get(id) ?? id)
  return key
}

function dedupePillars(pillars: Pillar[]): Pillar[] {
  const seen = new Set<string>()
  const next: Pillar[] = []
  for (const pillar of pillars) {
    if (seen.has(pillar.id)) continue
    seen.add(pillar.id)
    next.push(pillar)
  }
  return next
}

export function emptySnapshot(settings: Settings): Snapshot {
  return {
    pillars: [],
    goals: [],
    identities: [],
    routines: [],
    tasks: [],
    notes: [],
    completions: [],
    weeks: [],
    settings,
  }
}

export type MergeResult = {
  snapshot: Snapshot
  stamps: StampBook
  tombs: Tomb[]
  outbound: Change[]
}

export function mergeSides(input: {
  local: Snapshot
  remote: Snapshot
  localStamps: StampBook
  remoteStamps: StampBook
  localTombs: Tomb[]
  remoteTombs: Tomb[]
  role: Role
}): MergeResult {
  const phonePillars = input.role === 'phone' ? input.local.pillars : input.remote.pillars
  const deskPillars = input.role === 'phone' ? input.remote.pillars : input.local.pillars
  const map = deskToPhonePillars(phonePillars, deskPillars)
  const local = input.role === 'desktop' ? rewriteSnapshot(input.local, map) : input.local
  const remote = input.role === 'phone' ? rewriteSnapshot(input.remote, map) : input.remote
  const localStamps = input.role === 'desktop' ? rewriteBook(input.localStamps, map) : { ...input.localStamps }
  const remoteStamps = input.role === 'phone' ? rewriteBook(input.remoteStamps, map) : { ...input.remoteStamps }
  const localTombs = indexTombs(input.role === 'desktop' ? rewriteTombs(input.localTombs, map) : input.localTombs)
  const remoteTombs = indexTombs(input.role === 'phone' ? rewriteTombs(input.remoteTombs, map) : input.remoteTombs)

  const snapshot = emptySnapshot(input.local.settings)
  const stamps: StampBook = {}
  const tombs: Tomb[] = []
  const outbound: Change[] = []

  for (const store of COLLECTIONS) {
    const localRows = new Map<string, unknown>()
    const remoteRows = new Map<string, unknown>()
    for (const row of rowsOf(local, store)) {
      const id = rowId(store, row)
      if (id) localRows.set(id, row)
    }
    for (const row of rowsOf(remote, store)) {
      const id = rowId(store, row)
      if (id) remoteRows.set(id, row)
    }
    const ids = new Set([...localRows.keys(), ...remoteRows.keys()])
    const kept: unknown[] = []
    for (const id of ids) {
      const key = stampKey(store, id)
      const localRow = localRows.get(id) ?? null
      const remoteRow = remoteRows.get(id) ?? null
      const localAt = localRow ? (localStamps[key] ?? initialStamp(localRow)) : 0
      const remoteAt = remoteRow ? (remoteStamps[key] ?? initialStamp(remoteRow)) : 0
      const localDeleted = localTombs.get(key) ?? 0
      const remoteDeleted = remoteTombs.get(key) ?? 0
      if (!localRow && remoteRow && localDeleted > remoteAt) {
        tombs.push({ key, at: localDeleted })
        outbound.push({ op: 'delete', store, id, at: localDeleted })
        continue
      }
      if (localRow && !remoteRow && remoteDeleted > localAt) {
        tombs.push({ key, at: remoteDeleted })
        continue
      }
      if (!localRow && !remoteRow) continue
      const choice = chooseRecord(localRow, remoteRow, localAt, remoteAt, input.role)
      if (!choice.record) continue
      const at = choice.take ? remoteAt || remoteDeleted : localAt
      kept.push(choice.record)
      stamps[key] = at || initialStamp(choice.record)
      if (!choice.take && remoteRow && stable(localRow) !== stable(remoteRow)) {
        outbound.push({ op: 'put', store, id, at: localAt, record: localRow })
      } else if (!choice.take && !remoteRow && localRow) {
        outbound.push({ op: 'put', store, id, at: localAt, record: localRow })
      }
    }
    assign(snapshot, store, store === 'pillars' ? dedupePillars(kept as Pillar[]) : kept)
  }

  const settingsKey = stampKey('settings', 'settings')
  const localSettingsAt = localStamps[settingsKey] ?? 1
  const remoteSettingsAt = remoteStamps[settingsKey] ?? 1
  const settingsChoice = chooseRecord(local.settings, remote.settings, localSettingsAt, remoteSettingsAt, input.role)
  const picked = (settingsChoice.record ?? local.settings) as Settings
  const onboarded = Boolean(local.settings.onboarded || remote.settings.onboarded)
  snapshot.settings = { ...local.settings, ...remote.settings, ...picked, onboarded }
  snapshot.settings = { ...snapshot.settings, theme: effectiveTheme(snapshot.settings) }
  stamps[settingsKey] = settingsChoice.take ? remoteSettingsAt : localSettingsAt
  if (!settingsChoice.take && localSettingsAt > remoteSettingsAt) {
    outbound.push({ op: 'put', store: 'settings', id: 'settings', at: localSettingsAt, record: local.settings })
  }

  return { snapshot, stamps, tombs: trimTombs(tombs), outbound }
}

function assign(snapshot: Snapshot, store: Collection, rows: unknown[]) {
  if (store === 'pillars') snapshot.pillars = rows as Pillar[]
  else if (store === 'goals') snapshot.goals = rows as Goal[]
  else if (store === 'identities') snapshot.identities = rows as Identity[]
  else if (store === 'routines') snapshot.routines = rows as Routine[]
  else if (store === 'tasks') snapshot.tasks = rows as Task[]
  else if (store === 'notes') snapshot.notes = rows as Snapshot['notes']
  else if (store === 'completions') snapshot.completions = rows as Snapshot['completions']
  else snapshot.weeks = rows as WeekPlan[]
}

function indexTombs(tombs: Tomb[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const tomb of tombs) map.set(tomb.key, Math.max(map.get(tomb.key) ?? 0, tomb.at))
  return map
}

function trimTombs(tombs: Tomb[]): Tomb[] {
  return tombs.sort((a, b) => b.at - a.at).slice(0, 400)
}

function stable(value: unknown): string {
  return JSON.stringify(value)
}

export function bootstrapBooks(snapshot: Snapshot, stamps: StampBook, tombs: Tomb[]): { stamps: StampBook; tombs: Tomb[] } {
  const next = { ...stamps }
  for (const store of COLLECTIONS) {
    for (const row of rowsOf(snapshot, store)) {
      const id = rowId(store, row)
      if (!id) continue
      const key = stampKey(store, id)
      if (next[key] == null) next[key] = initialStamp(row)
    }
  }
  const settingsKey = stampKey('settings', 'settings')
  if (next[settingsKey] == null) next[settingsKey] = 1
  return { stamps: next, tombs }
}

export function diffLocal(prev: Snapshot | null, next: Snapshot, stamps: StampBook, tombs: Tomb[], now: number): { stamps: StampBook; tombs: Tomb[]; changes: Change[] } {
  if (!prev) {
    const seeded = bootstrapBooks(next, stamps, tombs)
    return { ...seeded, changes: [] }
  }
  const book = { ...stamps }
  const tombMap = indexTombs(tombs)
  const changes: Change[] = []
  for (const store of COLLECTIONS) {
    const before = new Map<string, unknown>()
    const after = new Map<string, unknown>()
    for (const row of rowsOf(prev, store)) {
      const id = rowId(store, row)
      if (id) before.set(id, row)
    }
    for (const row of rowsOf(next, store)) {
      const id = rowId(store, row)
      if (id) after.set(id, row)
    }
    for (const [id, row] of after) {
      const key = stampKey(store, id)
      const prior = before.get(id)
      if (!prior || stable(prior) !== stable(row)) {
        book[key] = now
        tombMap.delete(key)
        changes.push({ op: 'put', store, id, at: now, record: row })
      }
    }
    for (const id of before.keys()) {
      if (after.has(id)) continue
      const key = stampKey(store, id)
      tombMap.set(key, now)
      delete book[key]
      changes.push({ op: 'delete', store, id, at: now })
    }
  }
  const settingsKey = stampKey('settings', 'settings')
  if (stable(prev.settings) !== stable(next.settings)) {
    book[settingsKey] = now
    changes.push({ op: 'put', store: 'settings', id: 'settings', at: now, record: next.settings })
  }
  return { stamps: book, tombs: trimTombs([...tombMap.entries()].map(([key, at]) => ({ key, at }))), changes }
}

export function applyOne(input: {
  local: Snapshot
  stamps: StampBook
  tombs: Tomb[]
  change: Change
  role: Role
}): { snapshot: Snapshot; stamps: StampBook; tombs: Tomb[]; take: boolean } {
  const snapshot = clone(input.local)
  const stamps = { ...input.stamps }
  const tombMap = indexTombs(input.tombs)
  const change = input.change
  const key = stampKey(change.store, change.id)
  if (change.op === 'delete') {
    const store = change.store
    const rows = rowsOf(snapshot, store)
    const id = change.id
    const existing = rows.find((row) => rowId(store, row) === id)
    const localAt = existing ? (stamps[key] ?? initialStamp(existing)) : 0
    const take = shouldDelete(localAt, change.at, input.role, Boolean(existing))
    if (!take) return { snapshot: input.local, stamps: input.stamps, tombs: input.tombs, take: false }
    assign(snapshot, store, rows.filter((row) => rowId(store, row) !== id))
    delete stamps[key]
    tombMap.set(key, change.at)
    return { snapshot, stamps, tombs: trimTombs([...tombMap.entries()].map(([tombKey, at]) => ({ key: tombKey, at }))), take: true }
  }
  if (change.op !== 'put') return { snapshot: input.local, stamps: input.stamps, tombs: input.tombs, take: false }
  if (change.store === 'settings') {
    const localAt = stamps[key] ?? 1
    const choice = chooseRecord(snapshot.settings, change.record as Settings, localAt, change.at, input.role)
    if (!choice.take) return { snapshot: input.local, stamps: input.stamps, tombs: input.tombs, take: false }
    const picked = choice.record as Settings
    const onboarded = snapshot.settings.onboarded || picked.onboarded
    snapshot.settings = { ...snapshot.settings, ...picked, onboarded }
    snapshot.settings = { ...snapshot.settings, theme: effectiveTheme(snapshot.settings) }
    stamps[key] = change.at
    return { snapshot, stamps, tombs: input.tombs, take: true }
  }
  const store = change.store
  const deleted = tombMap.get(key) ?? 0
  if (deleted > change.at) return { snapshot: input.local, stamps: input.stamps, tombs: input.tombs, take: false }
  const rows = rowsOf(snapshot, store)
  const existing = rows.find((row) => rowId(store, row) === change.id) ?? null
  const localAt = existing ? (stamps[key] ?? initialStamp(existing)) : 0
  const choice = chooseRecord(existing, change.record, localAt, change.at, input.role)
  if (!choice.take || !choice.record) return { snapshot: input.local, stamps: input.stamps, tombs: input.tombs, take: false }
  const without = rows.filter((row) => rowId(store, row) !== change.id)
  assign(snapshot, store, [...without, choice.record])
  stamps[key] = change.at
  tombMap.delete(key)
  return { snapshot, stamps, tombs: trimTombs([...tombMap.entries()].map(([tombKey, at]) => ({ key: tombKey, at }))), take: true }
}

export function snapshotPayload(snapshot: Snapshot, stamps: StampBook, tombs: Tomb[], at: number) {
  return { kind: 'snapshot' as const, at, snapshot, stamps, tombs }
}
