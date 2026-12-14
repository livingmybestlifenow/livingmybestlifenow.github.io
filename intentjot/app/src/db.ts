import { formatBytes } from './format'
import { cleanSettings } from './logic'
import { DEFAULT_AREA_NAMES, type Area, type AudioBlob, type DailyAction, type ListenDay, type Settings, type Statement } from './types'

const DB_NAME = 'intentjot'
const DB_VERSION = 1

let opening: Promise<IDBDatabase> | null = null

function explain(error: unknown, fallback: string): Error {
  if (error instanceof DOMException && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
    return new Error('This device is out of space. Export a backup, then delete recordings you have already copied.')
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
      if (!db.objectStoreNames.contains('areas')) db.createObjectStore('areas', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('statements')) db.createObjectStore('statements', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('actions')) db.createObjectStore('actions', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('listens')) db.createObjectStore('listens', { keyPath: 'date' })
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        opening = null
      }
      resolve(db)
    }
    request.onerror = () => {
      opening = null
      reject(explain(request.error, 'The statements on this device could not be opened.'))
    }
  })
  return opening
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

export type Snapshot = {
  areas: Area[]
  statements: Statement[]
  actions: DailyAction[]
  listens: ListenDay[]
  settings: Settings
}

function isArea(value: unknown): value is Area {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<Area>
  return typeof row.id === 'string' && typeof row.name === 'string'
}

function isStatement(value: unknown): value is Statement {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<Statement>
  return typeof row.id === 'string' && typeof row.areaId === 'string' && typeof row.text === 'string'
}

export function normalizeStatement(row: Statement): Statement {
  return {
    ...row,
    versions: Array.isArray(row.versions) ? row.versions.filter((version) => version && typeof version.text === 'string') : [],
    voice: row.voice && typeof row.voice === 'object' && 'kind' in row.voice ? row.voice : { kind: 'none' },
    pause: row.pause ?? null,
    repeats: typeof row.repeats === 'number' ? Math.min(5, Math.max(1, Math.round(row.repeats))) : null,
    order: typeof row.order === 'number' ? row.order : 0,
    createdAt: row.createdAt ?? row.updatedAt ?? Date.now(),
    updatedAt: row.updatedAt ?? row.createdAt ?? Date.now(),
  }
}

async function ensureSeed(): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['areas', 'meta'], 'readwrite')
  const store = tx.objectStore('areas')
  const existing = await requestOf(store.getAll(), 'The life areas could not be prepared.')
  if (!(existing as Area[]).length) {
    const now = Date.now()
    DEFAULT_AREA_NAMES.forEach((name, order) => {
      const area: Area = { id: crypto.randomUUID(), name, order, createdAt: now }
      store.put(area)
    })
  }
  tx.objectStore('meta').put({ key: 'seeded', value: true })
  await finish(tx, 'The life areas could not be prepared.')
}

export async function loadAll(): Promise<Snapshot> {
  await ensureSeed()
  const db = await openDb()
  const tx = db.transaction(['areas', 'statements', 'actions', 'listens', 'meta'], 'readonly')
  const areas = requestOf(tx.objectStore('areas').getAll(), 'The life areas could not be read.')
  const statements = requestOf(tx.objectStore('statements').getAll(), 'The statements could not be read.')
  const actions = requestOf(tx.objectStore('actions').getAll(), 'The actions could not be read.')
  const listens = requestOf(tx.objectStore('listens').getAll(), 'The listen history could not be read.')
  const settingsRow = requestOf(tx.objectStore('meta').get('settings'), 'Settings could not be read.')
  const [areaRows, statementRows, actionRows, listenRows, settings] = await Promise.all([areas, statements, actions, listens, settingsRow])
  await finish(tx, 'IntentJot could not be read on this device.')
  const settingsValue = settings && typeof settings === 'object' && 'value' in settings ? (settings as { value?: Partial<Settings> }).value : null
  return {
    areas: (areaRows as unknown[]).filter(isArea).map((area) => ({ ...area, order: area.order ?? 0, createdAt: area.createdAt ?? 0 })),
    statements: (statementRows as unknown[]).filter(isStatement).map(normalizeStatement),
    actions: (actionRows as DailyAction[]).filter((row) => row && typeof row.id === 'string' && typeof row.text === 'string'),
    listens: (listenRows as ListenDay[]).filter((row) => row && typeof row.date === 'string'),
    settings: cleanSettings(settingsValue),
  }
}

async function putRow(storeName: 'areas' | 'statements' | 'actions' | 'listens', value: unknown, fallback: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(storeName, 'readwrite')
  tx.objectStore(storeName).put(value)
  await finish(tx, fallback)
}

export async function putArea(area: Area): Promise<void> {
  await putRow('areas', area, 'The area could not be saved.')
}

export async function putAreas(areas: Area[]): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('areas', 'readwrite')
  for (const area of areas) tx.objectStore('areas').put(area)
  await finish(tx, 'The areas could not be reordered.')
}

export async function deleteArea(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['areas', 'statements'], 'readwrite')
  tx.objectStore('areas').delete(id)
  const statements = await requestOf(tx.objectStore('statements').getAll(), 'The statements could not be read.')
  for (const statement of statements as Statement[]) {
    if (statement.areaId === id) tx.objectStore('statements').delete(statement.id)
  }
  await finish(tx, 'The area could not be deleted.')
}

export async function putStatement(statement: Statement): Promise<void> {
  await putRow('statements', statement, 'The statement could not be saved.')
}

export async function putStatements(statements: Statement[]): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('statements', 'readwrite')
  for (const statement of statements) tx.objectStore('statements').put(statement)
  await finish(tx, 'The statements could not be reordered.')
}

export async function deleteStatement(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('statements', 'readwrite')
  tx.objectStore('statements').delete(id)
  await finish(tx, 'The statement could not be deleted.')
}

export async function putAction(action: DailyAction): Promise<void> {
  await putRow('actions', action, 'The action could not be saved.')
}

export async function putListen(day: ListenDay): Promise<void> {
  await putRow('listens', day, 'The listen history could not be saved.')
}

export async function putSettings(settings: Settings): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('meta', 'readwrite')
  tx.objectStore('meta').put({ key: 'settings', value: settings })
  await finish(tx, 'Settings could not be saved.')
}

export async function putBlob(blob: AudioBlob): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('blobs', 'readwrite')
  tx.objectStore('blobs').put(blob)
  await finish(tx, 'The audio could not be saved on this device.')
}

export async function getBlob(id: string): Promise<AudioBlob | null> {
  const db = await openDb()
  const tx = db.transaction('blobs', 'readonly')
  const row = await requestOf(tx.objectStore('blobs').get(id), 'The audio could not be read.')
  await finish(tx, 'The audio could not be read.')
  if (!row || typeof row !== 'object') return null
  return row as AudioBlob
}

export async function listBlobs(): Promise<AudioBlob[]> {
  const db = await openDb()
  const tx = db.transaction('blobs', 'readonly')
  const rows = await requestOf(tx.objectStore('blobs').getAll(), 'The audio could not be read.')
  await finish(tx, 'The audio could not be read.')
  return (rows as AudioBlob[]).filter((row) => row && typeof row.id === 'string' && row.bytes)
}

export async function deleteBlob(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('blobs', 'readwrite')
  tx.objectStore('blobs').delete(id)
  await finish(tx, 'The audio could not be removed.')
}

export async function deleteBlobsByPrefix(prefix: string): Promise<void> {
  const blobs = await listBlobs()
  const db = await openDb()
  const tx = db.transaction('blobs', 'readwrite')
  for (const blob of blobs) {
    if (blob.id.startsWith(prefix)) tx.objectStore('blobs').delete(blob.id)
  }
  await finish(tx, 'Cached audio could not be removed.')
}

export async function replaceAll(snapshot: Snapshot, blobs: AudioBlob[]): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['areas', 'statements', 'actions', 'listens', 'blobs', 'meta'], 'readwrite')
  for (const name of ['areas', 'statements', 'actions', 'listens', 'blobs'] as const) tx.objectStore(name).clear()
  for (const area of snapshot.areas) tx.objectStore('areas').put(area)
  for (const statement of snapshot.statements) tx.objectStore('statements').put(statement)
  for (const action of snapshot.actions) tx.objectStore('actions').put(action)
  for (const listen of snapshot.listens) tx.objectStore('listens').put(listen)
  for (const blob of blobs) tx.objectStore('blobs').put(blob)
  tx.objectStore('meta').put({ key: 'settings', value: snapshot.settings })
  await finish(tx, 'The backup could not be restored.')
}

export async function deleteAllData(): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['areas', 'statements', 'actions', 'listens', 'blobs', 'meta'], 'readwrite')
  for (const name of ['areas', 'statements', 'actions', 'listens', 'blobs', 'meta'] as const) tx.objectStore(name).clear()
  await finish(tx, 'The data could not be deleted.')
  opening = null
  db.close()
}
