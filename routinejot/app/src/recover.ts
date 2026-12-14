import { parseBackup } from './backup'
import { defaultSnapshot } from './logic'
import type { Snapshot } from './types'

const LIVE_DB = 'routinejot'
const DAILY_DB = 'routinejot-daily'
const KNOWN_STORES = new Set(['pillars', 'goals', 'identities', 'routines', 'tasks', 'notes', 'completions', 'weeks', 'meta'])

export type RecoveryFinding = {
  id: string
  source: string
  detail: string
  snapshot: Snapshot
}

function counts(snapshot: Snapshot): string {
  const parts = [
    snapshot.tasks.length ? `${snapshot.tasks.length} tasks` : '',
    snapshot.routines.length ? `${snapshot.routines.length} routines` : '',
    snapshot.notes.length ? `${snapshot.notes.length} notes` : '',
    snapshot.pillars.length ? `${snapshot.pillars.length} pillars` : '',
  ].filter(Boolean)
  return parts.join(', ') || 'a few records'
}

export function leftoverFromStorage(key: string, raw: string): Snapshot | null {
  if (key === 'routinejot-theme' || !key.startsWith('routinejot-')) return null
  if (key.startsWith('routinejot-note:')) {
    const date = key.slice('routinejot-note:'.length)
    if (!date || !raw.trim()) return null
    const snapshot = defaultSnapshot()
    snapshot.notes.push({ date, text: raw, updatedAt: 0 })
    return snapshot
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as { kind?: string; snapshot?: Snapshot; pillars?: unknown }
    if (record.kind === 'routinejot-backup') return parseBackup(raw)
    if (record.snapshot && typeof record.snapshot === 'object') return record.snapshot
    if (Array.isArray(record.pillars) || Array.isArray((record as Snapshot).tasks)) return record as Snapshot
  } catch {
    return null
  }
  return null
}

function onlyMissing(current: Snapshot, found: Snapshot): Snapshot {
  const snapshot = defaultSnapshot()
  const ids = (items: { id: string }[]) => new Set(items.map((item) => item.id))
  snapshot.pillars = found.pillars.filter((item) => !ids(current.pillars).has(item.id))
  snapshot.goals = found.goals.filter((item) => !ids(current.goals).has(item.id))
  snapshot.identities = found.identities.filter((item) => !ids(current.identities).has(item.id))
  snapshot.routines = found.routines.filter((item) => !ids(current.routines).has(item.id))
  snapshot.tasks = found.tasks.filter((item) => !ids(current.tasks).has(item.id))
  snapshot.completions = found.completions.filter((item) => !ids(current.completions).has(item.id))
  const notes = new Set(current.notes.filter((note) => note.text.trim()).map((note) => note.date))
  snapshot.notes = found.notes.filter((note) => note.text.trim() && !notes.has(note.date))
  const weeks = new Set(current.weeks.map((week) => week.weekStart))
  snapshot.weeks = found.weeks.filter((week) => !weeks.has(week.weekStart))
  snapshot.settings = current.settings
  return snapshot
}

function hasRows(snapshot: Snapshot): boolean {
  return Boolean(
    snapshot.pillars.length ||
      snapshot.goals.length ||
      snapshot.identities.length ||
      snapshot.routines.length ||
      snapshot.tasks.length ||
      snapshot.notes.length ||
      snapshot.completions.length ||
      snapshot.weeks.length,
  )
}

function asSnapshot(rows: unknown[]): Snapshot {
  const snapshot = defaultSnapshot()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const record = row as { id?: string; title?: string; name?: string; text?: string; date?: string; steps?: unknown; weekStart?: string }
    if (record.weekStart) snapshot.weeks.push(record as Snapshot['weeks'][number])
    else if (record.steps) snapshot.routines.push(record as Snapshot['routines'][number])
    else if (typeof record.title === 'string' && record.id) snapshot.tasks.push(record as Snapshot['tasks'][number])
    else if (typeof record.date === 'string' && typeof record.text === 'string' && !record.id) snapshot.notes.push(record as Snapshot['notes'][number])
    else if (typeof record.name === 'string' && record.id && !record.title) snapshot.pillars.push(record as Snapshot['pillars'][number])
  }
  return snapshot
}

async function readDatabase(name: string): Promise<Snapshot> {
  const snapshot = defaultSnapshot()
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    const names = [...db.objectStoreNames]
    for (const storeName of names) {
      const rows = await new Promise<unknown[]>((resolve, reject) => {
        const request = db.transaction(storeName, 'readonly').objectStore(storeName).getAll()
        request.onsuccess = () => resolve(request.result as unknown[])
        request.onerror = () => reject(request.error)
      })
      if (storeName === 'goals') snapshot.goals.push(...(rows as Snapshot['goals']))
      else if (storeName === 'identities') snapshot.identities.push(...(rows as Snapshot['identities']))
      else if (storeName === 'completions') snapshot.completions.push(...(rows as Snapshot['completions']))
      else if (KNOWN_STORES.has(storeName) || rows.length) {
        const chunk = asSnapshot(rows)
        snapshot.pillars.push(...chunk.pillars)
        snapshot.routines.push(...chunk.routines)
        snapshot.tasks.push(...chunk.tasks)
        snapshot.notes.push(...chunk.notes)
        snapshot.weeks.push(...chunk.weeks)
      }
    }
  } finally {
    db.close()
  }
  return snapshot
}

export async function scanLeftovers(current: Snapshot): Promise<RecoveryFinding[]> {
  const findings: RecoveryFinding[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (!key) continue
    const raw = localStorage.getItem(key)
    if (raw == null) continue
    const snapshot = leftoverFromStorage(key, raw)
    if (!snapshot) continue
    const missing = onlyMissing(current, snapshot)
    if (!hasRows(missing)) continue
    findings.push({ id: `local:${key}`, source: key, detail: counts(missing), snapshot: missing })
  }
  const listed = indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> }
  const names = typeof listed.databases === 'function' ? (await listed.databases()).map((item) => item.name).filter((name): name is string => Boolean(name)) : []
  for (const name of names) {
    if (!name.includes('routinejot') || name === DAILY_DB) continue
    try {
      const snapshot = await readDatabase(name)
      const missing = name === LIVE_DB ? onlyMissing(current, snapshot) : snapshot
      if (!hasRows(missing)) continue
      findings.push({
        id: `idb:${name}`,
        source: name === LIVE_DB ? 'Records on this device that are not on the plan' : name,
        detail: counts(missing),
        snapshot: missing,
      })
    } catch {
      /* a locked or old database can be skipped */
    }
  }
  return findings
}
