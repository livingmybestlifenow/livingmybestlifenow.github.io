import { formatBytes } from './format'
import { cleanSettings, moveItem } from './logic'
import { chooseSnapshot, readMirror, writeMirror } from './mirror'
import { DEFAULT_PILLAR_NAMES, DEFAULT_SETTINGS, type Pillar, type Routine, type ScreenPlace, type Settings, type Snapshot } from './types'

const DB_NAME = 'routinejot'
const DB_VERSION = 1

const STORES = ['pillars', 'goals', 'identities', 'routines', 'tasks', 'notes', 'completions', 'weeks', 'meta'] as const

let opening: Promise<IDBDatabase> | null = null

function explain(error: unknown, fallback: string): Error {
  if (error instanceof DOMException && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
    return new Error('This device is out of space. Export a backup, then remove notes or tasks you have already copied.')
  }
  if (error instanceof Error && error.message) return error
  return new Error(fallback)
}

function openDb(): Promise<IDBDatabase> {
  if (opening) return opening
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: name === 'notes' ? 'date' : name === 'weeks' ? 'weekStart' : name === 'meta' ? 'key' : 'id' })
        }
      }
    }
    request.onsuccess = () => {
      const db = request.result
      const drop = () => {
        opening = null
      }
      db.onversionchange = () => {
        db.close()
        drop()
      }
      db.onclose = drop
      resolve(db)
    }
    request.onerror = () => {
      opening = null
      reject(explain(request.error, 'The plan on this device could not be opened.'))
    }
  })
  return opening
}

function writeTx(db: IDBDatabase, stores: string | string[]): IDBTransaction {
  const names = typeof stores === 'string' ? [stores] : stores
  try {
    return db.transaction(names, 'readwrite', { durability: 'strict' })
  } catch {
    return db.transaction(names, 'readwrite')
  }
}

function finish(tx: IDBTransaction, fallback: string): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(explain(tx.error, fallback))
    tx.onabort = () => reject(explain(tx.error, fallback))
  })
}

function requestOf<T>(request: IDBRequest<T>, fallback: string): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(explain(request.error, fallback))
  })
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    if (await navigator.storage.persisted?.()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

export async function storageUsageLabel(): Promise<string | null> {
  try {
    const estimate = await navigator.storage?.estimate?.()
    if (estimate?.usage == null) return null
    return formatBytes(estimate.usage)
  } catch {
    return null
  }
}

function seedPillars(now = Date.now()): Pillar[] {
  return DEFAULT_PILLAR_NAMES.map((name, order) => ({
    id: crypto.randomUUID(),
    name,
    value: '',
    order,
    createdAt: now,
  }))
}

async function readSnapshot(db: IDBDatabase): Promise<Snapshot> {
  const tx = db.transaction(['pillars', 'goals', 'identities', 'routines', 'tasks', 'notes', 'completions', 'weeks', 'meta'], 'readonly')
  const pillars = requestOf(tx.objectStore('pillars').getAll(), 'The life pillars could not be read.')
  const goals = requestOf(tx.objectStore('goals').getAll(), 'The goals could not be read.')
  const identities = requestOf(tx.objectStore('identities').getAll(), 'The identity lines could not be read.')
  const routines = requestOf(tx.objectStore('routines').getAll(), 'The routines could not be read.')
  const tasks = requestOf(tx.objectStore('tasks').getAll(), 'The tasks could not be read.')
  const notes = requestOf(tx.objectStore('notes').getAll(), 'The notes could not be read.')
  const completions = requestOf(tx.objectStore('completions').getAll(), 'The check marks could not be read.')
  const weeks = requestOf(tx.objectStore('weeks').getAll(), 'The weekly plan could not be read.')
  const settingsRow = requestOf(tx.objectStore('meta').get('settings'), 'Settings could not be read.')
  const [pillarRows, goalRows, identityRows, routineRows, taskRows, noteRows, completionRows, weekRows, settings] = await Promise.all([
    pillars,
    goals,
    identities,
    routines,
    tasks,
    notes,
    completions,
    weeks,
    settingsRow,
  ])
  await finish(tx, 'RoutineJot could not be read on this device.')
  const settingsValue = settings && typeof settings === 'object' && 'value' in settings ? (settings as { value?: Partial<Settings> }).value : null
  return {
    pillars: pillarRows as Snapshot['pillars'],
    goals: goalRows as Snapshot['goals'],
    identities: identityRows as Snapshot['identities'],
    routines: routineRows as Snapshot['routines'],
    tasks: taskRows as Snapshot['tasks'],
    notes: noteRows as Snapshot['notes'],
    completions: completionRows as Snapshot['completions'],
    weeks: weekRows as Snapshot['weeks'],
    settings: cleanSettings(settingsValue ?? DEFAULT_SETTINGS),
  }
}

export async function loadAll(): Promise<Snapshot> {
  const db = await openDb()
  const existing = await readSnapshot(db)
  const mirror = readMirror()
  const choice = chooseSnapshot(existing, mirror)
  if (choice === 'mirror' && mirror) {
    await replaceAll(mirror.snapshot, ['place', 'routine-draft', 'presence'])
    return mirror.snapshot
  }
  if (choice === 'idb') {
    writeMirror(existing)
    return existing
  }
  const seeded = seedPillars()
  const fresh = { ...existing, pillars: seeded, settings: { ...DEFAULT_SETTINGS } }
  writeMirror(fresh)
  const tx = writeTx(db, ['pillars', 'meta'])
  for (const pillar of seeded) tx.objectStore('pillars').put(pillar)
  tx.objectStore('meta').put({ key: 'settings', value: DEFAULT_SETTINGS })
  await finish(tx, 'The life pillars could not be prepared.')
  return fresh
}

async function putIn(storeName: (typeof STORES)[number], value: unknown, fallback: string): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, storeName)
  tx.objectStore(storeName).put(value)
  await finish(tx, fallback)
}

export async function putPillar(pillar: Pillar): Promise<void> {
  await putIn('pillars', pillar, 'The pillar could not be saved.')
}

export async function putPillars(pillars: Pillar[]): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, 'pillars')
  for (const pillar of pillars) tx.objectStore('pillars').put(pillar)
  await finish(tx, 'The pillars could not be reordered.')
}

export async function deletePillar(id: string): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, ['pillars', 'goals', 'identities', 'routines', 'tasks'])
  tx.objectStore('pillars').delete(id)
  const goals = (await requestOf(tx.objectStore('goals').getAll(), 'The goals could not be read.')) as Snapshot['goals']
  const identities = (await requestOf(tx.objectStore('identities').getAll(), 'The identity lines could not be read.')) as Snapshot['identities']
  const routines = (await requestOf(tx.objectStore('routines').getAll(), 'The routines could not be read.')) as Snapshot['routines']
  const tasks = (await requestOf(tx.objectStore('tasks').getAll(), 'The tasks could not be read.')) as Snapshot['tasks']
  const goalIds = new Set(goals.filter((goal) => goal.pillarId === id).map((goal) => goal.id))
  for (const goal of goals) if (goal.pillarId === id) tx.objectStore('goals').delete(goal.id)
  for (const identity of identities) if (identity.pillarId === id) tx.objectStore('identities').delete(identity.id)
  for (const routine of routines) {
    if (routine.pillarId === id || (routine.goalId && goalIds.has(routine.goalId))) {
      tx.objectStore('routines').put({
        ...routine,
        pillarId: routine.pillarId === id ? null : routine.pillarId,
        goalId: routine.goalId && goalIds.has(routine.goalId) ? null : routine.goalId,
      })
    }
  }
  for (const task of tasks) {
    if (task.pillarId === id || (task.goalId && goalIds.has(task.goalId))) {
      tx.objectStore('tasks').put({
        ...task,
        pillarId: task.pillarId === id ? null : task.pillarId,
        goalId: task.goalId && goalIds.has(task.goalId) ? null : task.goalId,
      })
    }
  }
  await finish(tx, 'The pillar could not be deleted.')
}

export async function putGoal(goal: Snapshot['goals'][number]): Promise<void> {
  await putIn('goals', goal, 'The goal could not be saved.')
}

export async function deleteGoal(id: string): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, ['goals', 'routines', 'tasks'])
  tx.objectStore('goals').delete(id)
  const routines = (await requestOf(tx.objectStore('routines').getAll(), 'The routines could not be read.')) as Snapshot['routines']
  const tasks = (await requestOf(tx.objectStore('tasks').getAll(), 'The tasks could not be read.')) as Snapshot['tasks']
  for (const routine of routines) if (routine.goalId === id) tx.objectStore('routines').put({ ...routine, goalId: null })
  for (const task of tasks) if (task.goalId === id) tx.objectStore('tasks').put({ ...task, goalId: null })
  await finish(tx, 'The goal could not be deleted.')
}

export async function putIdentity(identity: Snapshot['identities'][number]): Promise<void> {
  await putIn('identities', identity, 'The identity line could not be saved.')
}

export async function putIdentities(identities: Snapshot['identities']): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, 'identities')
  for (const identity of identities) tx.objectStore('identities').put(identity)
  await finish(tx, 'The identity lines could not be reordered.')
}

export async function deleteIdentity(id: string): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, 'identities')
  tx.objectStore('identities').delete(id)
  await finish(tx, 'The identity line could not be deleted.')
}

export async function putRoutine(routine: Snapshot['routines'][number]): Promise<void> {
  await putIn('routines', routine, 'The routine could not be saved.')
}

export async function deleteRoutine(id: string): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, ['routines', 'completions'])
  tx.objectStore('routines').delete(id)
  const completions = (await requestOf(tx.objectStore('completions').getAll(), 'The check marks could not be read.')) as Snapshot['completions']
  for (const completion of completions) if (completion.routineId === id) tx.objectStore('completions').delete(completion.id)
  await finish(tx, 'The routine could not be deleted.')
}

export async function putTask(task: Snapshot['tasks'][number]): Promise<void> {
  await putIn('tasks', task, 'The task could not be saved.')
}

export async function putTasks(tasks: Snapshot['tasks']): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, 'tasks')
  for (const task of tasks) tx.objectStore('tasks').put(task)
  await finish(tx, 'The tasks could not be saved.')
}

export async function putNote(note: Snapshot['notes'][number]): Promise<void> {
  await putIn('notes', note, 'The note could not be saved.')
}

export async function putCompletion(completion: Snapshot['completions'][number]): Promise<void> {
  await putIn('completions', completion, 'The check mark could not be saved.')
}

export async function putWeek(week: Snapshot['weeks'][number]): Promise<void> {
  await putIn('weeks', week, 'The week could not be saved.')
}

export async function putSettings(settings: Settings): Promise<void> {
  await putIn('meta', { key: 'settings', value: settings }, 'Settings could not be saved.')
}

async function readMeta(key: string): Promise<unknown> {
  const db = await openDb()
  const tx = db.transaction('meta', 'readonly')
  const row = await requestOf(tx.objectStore('meta').get(key), 'The open screen could not be read.')
  await finish(tx, 'The open screen could not be read.')
  if (row && typeof row === 'object' && 'value' in row) return (row as { value: unknown }).value
  return null
}

export async function readPlace(): Promise<unknown> {
  return readMeta('place')
}

export async function readPresence(): Promise<unknown> {
  return readMeta('presence')
}

export async function writePresence(value: { lastSeen: string | null; welcomedOn: string | null }): Promise<void> {
  await putIn('meta', { key: 'presence', value }, 'The welcome note could not be saved.')
}

export async function writePlace(place: ScreenPlace): Promise<void> {
  await putIn('meta', { key: 'place', value: place }, 'The open screen could not be saved.')
}

export async function readRoutineDraft(): Promise<unknown> {
  return readMeta('routine-draft')
}

export async function writeRoutineDraft(routine: Routine): Promise<void> {
  await putIn('meta', { key: 'routine-draft', value: routine }, 'The routine draft could not be saved.')
}

export async function clearRoutineDraft(): Promise<void> {
  const db = await openDb()
  const tx = writeTx(db, 'meta')
  tx.objectStore('meta').delete('routine-draft')
  await finish(tx, 'The routine draft could not be cleared.')
}

export async function replaceAll(snapshot: Snapshot, preserve: string[] = []): Promise<void> {
  const db = await openDb()
  const preserved: unknown[] = []
  if (preserve.length) {
    const read = db.transaction('meta', 'readonly')
    for (const key of preserve) {
      preserved.push(await requestOf(read.objectStore('meta').get(key), 'The open screen could not be read.'))
    }
    await finish(read, 'The open screen could not be read.')
  }
  const tx = writeTx(db, [...STORES])
  for (const name of STORES) tx.objectStore(name).clear()
  for (const pillar of snapshot.pillars) tx.objectStore('pillars').put(pillar)
  for (const goal of snapshot.goals) tx.objectStore('goals').put(goal)
  for (const identity of snapshot.identities) tx.objectStore('identities').put(identity)
  for (const routine of snapshot.routines) tx.objectStore('routines').put(routine)
  for (const task of snapshot.tasks) tx.objectStore('tasks').put(task)
  for (const note of snapshot.notes) tx.objectStore('notes').put(note)
  for (const completion of snapshot.completions) tx.objectStore('completions').put(completion)
  for (const week of snapshot.weeks) tx.objectStore('weeks').put(week)
  tx.objectStore('meta').put({ key: 'settings', value: snapshot.settings })
  for (const row of preserved) {
    if (row && typeof row === 'object' && 'key' in row) tx.objectStore('meta').put(row)
  }
  await finish(tx, 'The backup could not be restored.')
}

export async function deleteAllData(): Promise<Snapshot> {
  const snapshot: Snapshot = {
    pillars: seedPillars(),
    goals: [],
    identities: [],
    routines: [],
    tasks: [],
    notes: [],
    completions: [],
    weeks: [],
    settings: { ...DEFAULT_SETTINGS },
  }
  await replaceAll(snapshot)
  return snapshot
}

export function orderedPillars(pillars: Pillar[], id: string, direction: -1 | 1): Pillar[] {
  return moveItem(pillars, id, direction)
}
