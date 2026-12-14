import { exportBackup } from './backup'
import { addDays, localDate } from './logic'
import type { Snapshot } from './types'

/** How many daily copies stay on the device, including today. Older ones are removed. */
export const DAILY_BACKUP_DAYS = 30

const DB_NAME = 'routinejot-daily'
const STORE = 'days'

export type DailyCopy = {
  date: string
  savedAt: number
  body: string
}

export function expiredDates(dates: string[], today: string, keep = DAILY_BACKUP_DAYS): string[] {
  const cutoff = addDays(today, 1 - keep)
  return dates.filter((date) => date < cutoff)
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

function run<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('A daily copy could not be read.'))
  })
}

export async function saveDailyBackup(snapshot: Snapshot, today = localDate()): Promise<void> {
  const db = await openDaily()
  try {
    const copy: DailyCopy = { date: today, savedAt: Date.now(), body: exportBackup(snapshot) }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      store.put(copy)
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
}

export async function listDailyBackups(): Promise<Pick<DailyCopy, 'date' | 'savedAt'>[]> {
  const db = await openDaily()
  try {
    const rows = await run<DailyCopy[]>(db.transaction(STORE, 'readonly').objectStore(STORE).getAll())
    return rows
      .map((row) => ({ date: row.date, savedAt: row.savedAt }))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  } finally {
    db.close()
  }
}

export async function readDailyBackup(date: string): Promise<string | null> {
  const db = await openDaily()
  try {
    const row = await run<DailyCopy | undefined>(db.transaction(STORE, 'readonly').objectStore(STORE).get(date))
    return row?.body ?? null
  } finally {
    db.close()
  }
}
