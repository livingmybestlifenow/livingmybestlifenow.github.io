import { exportBackup } from './backup'
import { addDays, localDate } from './logic'
import type { Snapshot } from './types'

/** How many days of copies stay on the device. Older ones are removed. */
export const DAILY_BACKUP_DAYS = 30

/** A background copy is taken at most this often. */
export const HOUR_MS = 60 * 60 * 1000

const DB_NAME = 'routinejot-daily'
const STORE = 'days'

export type SnapshotReason = 'open' | 'visible' | 'hidden' | 'safety'

export type SnapshotMeta = {
  date: string
  savedAt: number
  hash: string
}

type StoredCopy = SnapshotMeta & {
  size: number
  encoding: 'gzip' | 'plain'
  body?: string
  bytes?: ArrayBuffer
}

export function expiredDates(dates: string[], today: string, keep = DAILY_BACKUP_DAYS): string[] {
  const cutoff = addDays(today, 1 - keep)
  return dates.filter((date) => date < cutoff)
}

export function snapshotHash(text: string): string {
  let hash = 5381
  for (let i = 0; i < text.length; i += 1) hash = (hash * 33) ^ text.charCodeAt(i)
  return (hash >>> 0).toString(16)
}

/** Once a day on open, and at most hourly when the app goes to the background. Skip an unchanged plan. */
export function snapshotDecision(
  last: SnapshotMeta | null,
  now: number,
  today: string,
  hash: string,
  reason: SnapshotReason,
): 'save' | 'skip' {
  if (last?.hash === hash) return 'skip'
  if (reason === 'safety') return 'save'
  if (reason === 'hidden') {
    if (last && now - last.savedAt < HOUR_MS) return 'skip'
    return 'save'
  }
  if (last?.date === today) return 'skip'
  return 'save'
}

function openDaily(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'date' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('The daily copies could not be opened.'))
  })
}

function requestOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('A daily copy could not be read.'))
  })
}

async function pack(text: string): Promise<{ encoding: 'gzip' | 'plain'; bytes: ArrayBuffer; size: number }> {
  const plain = new TextEncoder().encode(text)
  if (typeof CompressionStream === 'undefined') {
    return { encoding: 'plain', bytes: plain.buffer as ArrayBuffer, size: plain.byteLength }
  }
  const stream = new Blob([plain]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = await new Response(stream).arrayBuffer()
  return { encoding: 'gzip', bytes, size: bytes.byteLength }
}

async function unpack(row: StoredCopy): Promise<string> {
  if (row.body) return row.body
  if (!row.bytes) return ''
  if (row.encoding === 'gzip' && typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([row.bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Response(stream).text()
  }
  return new TextDecoder().decode(row.bytes)
}

async function rowsOf(): Promise<StoredCopy[]> {
  const db = await openDaily()
  try {
    return await requestOf(db.transaction(STORE, 'readonly').objectStore(STORE).getAll())
  } finally {
    db.close()
  }
}

function latest(rows: StoredCopy[]): SnapshotMeta | null {
  const row = rows.reduce<StoredCopy | null>((best, item) => (!best || item.savedAt > best.savedAt ? item : best), null)
  return row ? { date: row.date, savedAt: row.savedAt, hash: row.hash } : null
}

export async function captureSnapshot(snapshot: Snapshot, reason: SnapshotReason, now = Date.now(), today = localDate()): Promise<'save' | 'skip'> {
  const text = exportBackup(snapshot)
  const hash = snapshotHash(text)
  const existing = await rowsOf()
  const decision = snapshotDecision(latest(existing), now, today, hash, reason)
  if (decision === 'skip') return 'skip'
  const packed = await pack(text)
  const copy: StoredCopy = { date: today, savedAt: now, hash, size: packed.size, encoding: packed.encoding, bytes: packed.bytes }
  const db = await openDaily()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const current = store.get(today)
      current.onsuccess = () => {
        const row = current.result as StoredCopy | undefined
        if (row && row.savedAt > now) return
        store.put(copy)
      }
      const keys = store.getAllKeys()
      keys.onsuccess = () => {
        for (const date of expiredDates(keys.result.map(String), today)) store.delete(date)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('A daily copy could not be saved.'))
    })
  } finally {
    db.close()
  }
  return 'save'
}

export async function listDailyBackups(today = localDate()): Promise<{ date: string; savedAt: number; size: number }[]> {
  const rows = await rowsOf()
  const expired = expiredDates(rows.map((row) => row.date), today)
  if (expired.length) {
    const db = await openDaily()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite')
        const store = tx.objectStore(STORE)
        for (const date of expired) store.delete(date)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('An old copy could not be removed.'))
      })
    } finally {
      db.close()
    }
  }
  return rows
    .filter((row) => !expired.includes(row.date))
    .map((row) => ({ date: row.date, savedAt: row.savedAt, size: row.size || row.body?.length || 0 }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

export async function readDailyBackup(date: string): Promise<string | null> {
  const db = await openDaily()
  try {
    const row = await requestOf<StoredCopy | undefined>(db.transaction(STORE, 'readonly').objectStore(STORE).get(date))
    return row ? unpack(row) : null
  } finally {
    db.close()
  }
}
