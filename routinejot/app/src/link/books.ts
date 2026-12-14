import type { Tomb, StampBook } from './merge'
import { pairingUsable, type Pairing } from './protocol'

const PAIR_KEY = 'routinejot-pairing'
const STAMP_KEY = 'routinejot-link-stamps'
const TOMB_KEY = 'routinejot-link-tombs'
const OUTBOX_KEY = 'routinejot-link-outbox'

export type Outbox = {
  puts: Record<string, { store: string; id: string; at: number; record: unknown }>
  deletes: Record<string, { store: string; id: string; at: number }>
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* private mode or a full disk */
  }
}

export function loadPairing(): Pairing | null {
  const record = readJson<Pairing>(PAIR_KEY)
  return pairingUsable(record) ? record : null
}

export function savePairing(record: Pairing) {
  writeJson(PAIR_KEY, record)
}

export function clearPairing() {
  try {
    localStorage.removeItem(PAIR_KEY)
  } catch {
    /* private mode */
  }
}

export function loadStamps(): StampBook {
  const value = readJson<StampBook>(STAMP_KEY)
  return value && typeof value === 'object' ? value : {}
}

export function saveStamps(stamps: StampBook) {
  writeJson(STAMP_KEY, stamps)
}

export function loadTombs(): Tomb[] {
  const value = readJson<Tomb[]>(TOMB_KEY)
  if (!Array.isArray(value)) return []
  return value.filter((tomb) => tomb && typeof tomb.key === 'string' && typeof tomb.at === 'number')
}

export function saveTombs(tombs: Tomb[]) {
  writeJson(TOMB_KEY, tombs)
}

export function emptyOutbox(): Outbox {
  return { puts: {}, deletes: {} }
}

export function loadOutbox(): Outbox {
  const value = readJson<Outbox>(OUTBOX_KEY)
  if (!value || typeof value !== 'object') return emptyOutbox()
  return {
    puts: value.puts && typeof value.puts === 'object' ? value.puts : {},
    deletes: value.deletes && typeof value.deletes === 'object' ? value.deletes : {},
  }
}

export function saveOutbox(box: Outbox) {
  writeJson(OUTBOX_KEY, box)
}

export function clearOutbox() {
  try {
    localStorage.removeItem(OUTBOX_KEY)
  } catch {
    /* private mode */
  }
}
