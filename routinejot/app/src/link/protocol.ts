import type { Snapshot } from '../types'

export const RELAY_URL = 'wss://triplog-relay.joesnicnacs.workers.dev'
export const STUN_URL = 'stun:stun.l.google.com:19302'
export const ROOM_TTL_MS = 4 * 60 * 1000
export const ROOM_REFRESH_EARLY_MS = 5 * 1000
export const PAIRING_KEEP_MS = 30 * 24 * 60 * 60 * 1000
export const LINK_PREFIX = 'routinejot:'

export const STATUS_SYNC = 'Linked · syncing'
export const STATUS_RECONNECT = 'Reconnecting…'
export const STATUS_PHONE_AWAY = 'Phone not open: changes will sync when it is'
export const STATUS_DESK_AWAY = 'Computer not open: changes will sync when it is'
export const STATUS_UNLINKED = 'Unlinked'
export const STATUS_WAITING = 'Waiting for the phone to scan the code.'
export const STATUS_SAVED = 'Saved on the phone'

export const LINK_STORES = ['pillars', 'goals', 'identities', 'routines', 'tasks', 'notes', 'completions', 'weeks'] as const
export type LinkStore = (typeof LINK_STORES)[number]

const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export type Pairing = {
  id: string
  secret: string
  createdAt: number
  until: number
}

export type Outbox = {
  known: Record<LinkStore, Record<string, 1>>
  pending: Record<LinkStore, Record<string, Record<string, unknown>>>
}

export function emptyOutbox(): Outbox {
  const known = {} as Outbox['known']
  const pending = {} as Outbox['pending']
  for (const store of LINK_STORES) {
    known[store] = {}
    pending[store] = {}
  }
  return { known, pending }
}

export function isDesktopClient({ userAgent = '', width = 0, maxTouchPoints = 0 } = {}): boolean {
  const ua = String(userAgent || '')
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false
  if (maxTouchPoints > 1 && /Mac/i.test(ua)) return false
  if (width >= 900) return true
  return /Windows|Macintosh|Mac OS X|Linux|CrOS|X11/i.test(ua)
}

export function relayWebSocket(relayUrl: string, room: string, persist = false): string {
  const raw = String(relayUrl || '').trim().replace(/\/$/, '')
  if (!raw || !/^[a-f0-9]{32}$/.test(room)) return ''
  const http = raw.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:')
  let url: URL
  try {
    url = new URL(http)
  } catch {
    return ''
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return ''
  const ws = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${ws}//${url.host}/room/${room}${persist ? '?persist=1' : ''}`
}

export function activeRelay(configured = RELAY_URL): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname
    const override = (window as Window & { __ROUTINEJOT_RELAY_URL?: string }).__ROUTINEJOT_RELAY_URL
    if ((host === 'localhost' || host === '127.0.0.1') && typeof override === 'string' && override.trim()) return override.trim()
  }
  return configured
}

export function randomRoom(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function randomPairCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  let out = ''
  for (const byte of bytes) out += PAIR_ALPHABET[byte % 32]
  return out
}

export function normalizePairCode(text: string): string {
  const compact = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(compact)) return ''
  return compact
}

export function formatPairCode(code: string): string {
  const compact = normalizePairCode(code)
  if (!compact) return ''
  return `${compact.slice(0, 3)}-${compact.slice(3)}`
}

export async function roomFromCode(code: string): Promise<string> {
  const compact = normalizePairCode(code)
  if (!compact) return ''
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`routinejot-room-v1:${compact}`)))
  return [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function encodePairingQr(code: string, expiresAt: number): string {
  const compact = normalizePairCode(code)
  const exp = Math.floor(Number(expiresAt))
  if (!compact || !Number.isFinite(exp) || exp <= 0) throw new Error('The link code is incomplete.')
  return `${LINK_PREFIX}${compact}.${exp.toString(16)}`
}

export function parsePairing(text: string, now = Date.now()): { ok: true; code: string; expiresAt: number } | { ok: false; reason: 'old' | 'expired' | 'ignore'; code?: string } {
  const raw = String(text || '').trim()
  if (/^triplog:/i.test(raw)) return { ok: false, reason: 'old' }
  if (/^routinejot:[a-f0-9]{32}\./i.test(raw)) return { ok: false, reason: 'old' }
  const qr = /^routinejot:([A-Za-z0-9]{6})\.([0-9a-fA-F]+)$/.exec(raw.replace(/\s+/g, ''))
  if (qr) {
    const code = normalizePairCode(qr[1] ?? '')
    if (!code) return { ok: false, reason: 'ignore' }
    const expiresAt = Number.parseInt(qr[2] ?? '', 16)
    if (!Number.isFinite(expiresAt)) return { ok: false, reason: 'ignore' }
    if (expiresAt <= now) return { ok: false, reason: 'expired', code }
    return { ok: true, code, expiresAt }
  }
  if (/^routinejot:/i.test(raw)) return { ok: false, reason: 'old' }
  const code = normalizePairCode(raw)
  if (code) return { ok: true, code, expiresAt: 0 }
  return { ok: false, reason: 'ignore' }
}

export function createPairing(now = Date.now()): Pairing {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  const secret = btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return { id: randomRoom(), secret, createdAt: now, until: now + PAIRING_KEEP_MS }
}

export function pairingUsable(record: Partial<Pairing> | null | undefined, now = Date.now(), enforceUntil = false): record is Pairing {
  if (!record || typeof record.id !== 'string' || typeof record.secret !== 'string') return false
  if (!/^[a-f0-9]{32}$/.test(record.id)) return false
  if (record.secret.length < 40) return false
  if (typeof record.createdAt !== 'number' || typeof record.until !== 'number') return false
  if (enforceUntil && record.until <= now) return false
  return true
}

export async function persistentRoom(secret: string, now = Date.now()): Promise<string> {
  const raw = b64ToBytes(secret)
  const day = new Date(now).toISOString().slice(0, 10)
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`routinejot-persist:${day}`)))
  return [...mac.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function refreshDelay(ttl = ROOM_TTL_MS): number {
  const life = Number(ttl)
  if (!Number.isFinite(life) || life < 1000) return ROOM_TTL_MS - ROOM_REFRESH_EARLY_MS
  if (life <= ROOM_REFRESH_EARLY_MS + 1000) return life
  return life - ROOM_REFRESH_EARLY_MS
}

export function formatRefreshCountdown(remainingMs: number): string {
  const sec = Math.max(0, Math.ceil(Number(remainingMs) / 1000))
  const minutes = Math.floor(sec / 60)
  const seconds = sec % 60
  return `Refreshes in ${minutes}:${String(seconds).padStart(2, '0')}`
}

function b64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const padded = String(text).replace(/-/g, '+').replace(/_/g, '/')
  const mod = padded.length % 4
  const base = padded + (mod ? '='.repeat(4 - mod) : '')
  const binary = atob(base)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function bytesToB64(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function importLinkKey(keyBytes: Uint8Array): Promise<CryptoKey> {
  const raw = new Uint8Array(keyBytes)
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function sealMessage(key: CryptoKey, payload: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoded = new TextEncoder().encode(JSON.stringify(payload))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded))
  return JSON.stringify({ v: 1, iv: bytesToB64(iv), ct: bytesToB64(cipher) })
}

export async function openMessage(key: CryptoKey, packed: string): Promise<unknown> {
  const message = JSON.parse(packed) as { v?: number; iv?: string; ct?: string }
  if (!message || message.v !== 1 || typeof message.iv !== 'string' || typeof message.ct !== 'string') {
    throw new Error('The link sent a message this app cannot read.')
  }
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(message.iv) }, key, b64ToBytes(message.ct))
  return JSON.parse(new TextDecoder().decode(plain))
}

export function chunkText(text: string, size = 12000): string[] {
  const id = randomRoom().slice(0, 8)
  const parts: string[] = []
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size))
  if (parts.length === 1) return [JSON.stringify({ t: 'msg', d: parts[0] })]
  return parts.map((part, index) => JSON.stringify({ t: 'part', id, i: index, n: parts.length, d: part }))
}

export function collectChunk(pending: Map<string, { n: number; parts: string[] }>, raw: string): string | null {
  const frame = JSON.parse(raw) as { t?: string; d?: string; id?: string; i?: number; n?: number }
  if (!frame || frame.t === 'msg') return frame && typeof frame.d === 'string' ? frame.d : null
  if (frame.t !== 'part' || typeof frame.id !== 'string' || typeof frame.d !== 'string' || typeof frame.n !== 'number' || typeof frame.i !== 'number') return null
  let bag = pending.get(frame.id)
  if (!bag) {
    bag = { n: frame.n, parts: [] }
    pending.set(frame.id, bag)
  }
  bag.parts[frame.i] = frame.d
  if (bag.parts.filter((part) => typeof part === 'string').length < bag.n) return null
  pending.delete(frame.id)
  return bag.parts.join('')
}

export function recordId(store: LinkStore, record: Record<string, unknown>): string {
  if (store === 'notes') return String(record.date ?? '')
  if (store === 'weeks') return String(record.weekStart ?? '')
  return String(record.id ?? '')
}

export function recordTime(record: Record<string, unknown> | null | undefined): number {
  if (!record) return 0
  const updated = Number(record.updatedAt)
  if (Number.isFinite(updated) && updated > 0) return updated
  const at = Number(record.at)
  if (Number.isFinite(at) && at > 0) return at
  const created = Number(record.createdAt)
  return Number.isFinite(created) && created > 0 ? created : 0
}

export function rowsOf(snapshot: Snapshot, store: LinkStore): Record<string, unknown>[] {
  const value = snapshot[store] as unknown
  if (!Array.isArray(value)) return []
  return value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
}

export function chooseRecord(local: Record<string, unknown> | null, remote: Record<string, unknown> | null, role: 'phone' | 'desktop') {
  if (!remote) return { record: local, take: false }
  if (!local) return { record: remote, take: true }
  const localTime = recordTime(local)
  const remoteTime = recordTime(remote)
  if (remoteTime > localTime) return { record: remote, take: true }
  if (remoteTime < localTime) return { record: local, take: false }
  if (role === 'desktop') return { record: remote, take: true }
  return { record: local, take: false }
}

export function shouldDelete(local: Record<string, unknown> | null, deletedAt: number, role: 'phone' | 'desktop'): boolean {
  if (!local) return true
  const localTime = recordTime(local)
  if (deletedAt > localTime) return true
  if (deletedAt < localTime) return false
  return role === 'desktop'
}

export function outboxHas(box: Outbox): boolean {
  return LINK_STORES.some((store) => Object.keys(box.pending[store] || {}).length > 0)
}

export function pendingCount(box: Outbox): number {
  return LINK_STORES.reduce((sum, store) => sum + Object.keys(box.pending[store] || {}).length, 0)
}

function cloneBox(box: Outbox): Outbox {
  return {
    known: Object.fromEntries(LINK_STORES.map((store) => [store, { ...box.known[store] }])) as Outbox['known'],
    pending: Object.fromEntries(LINK_STORES.map((store) => [store, { ...box.pending[store] }])) as Outbox['pending'],
  }
}

export function absorbPhoneSnapshot(local: Snapshot, phone: Snapshot, box: Outbox): { snapshot: Snapshot; box: Outbox } {
  const prior = cloneBox(box)
  const nextBox = emptyOutbox()
  for (const store of LINK_STORES) {
    for (const row of rowsOf(phone, store)) {
      const id = recordId(store, row)
      if (id) nextBox.known[store][id] = 1
    }
  }
  const keep = (store: LinkStore, row: Record<string, unknown>) => {
    const id = recordId(store, row)
    if (!id) return
    const phoneRow = rowsOf(phone, store).find((item) => recordId(store, item) === id) ?? null
    if (!phoneRow || recordTime(row) > recordTime(phoneRow)) nextBox.pending[store][id] = row
  }
  for (const store of LINK_STORES) {
    for (const row of Object.values(prior.pending[store])) keep(store, row)
    for (const row of rowsOf(local, store)) keep(store, row)
  }
  const snapshot: Snapshot = {
    pillars: phone.pillars.map((row) => ({ ...row })),
    goals: phone.goals.map((row) => ({ ...row })),
    identities: phone.identities.map((row) => ({ ...row })),
    routines: phone.routines.map((row) => ({ ...row, steps: row.steps.map((step) => ({ ...step })) })),
    tasks: phone.tasks.map((row) => ({ ...row })),
    notes: phone.notes.map((row) => ({ ...row })),
    completions: phone.completions.map((row) => ({ ...row })),
    weeks: phone.weeks.map((row) => ({ ...row, focuses: row.focuses.map((item) => ({ ...item })), review: row.review.map((item) => ({ ...item })) })),
    settings: { ...phone.settings, theme: local.settings.theme, pro: local.settings.pro, onboarded: true },
  }
  for (const store of LINK_STORES) {
    for (const row of Object.values(nextBox.pending[store])) upsertRow(snapshot, store, row)
  }
  return { snapshot, box: nextBox }
}

export function upsertRow(snapshot: Snapshot, store: LinkStore, record: Record<string, unknown>) {
  const id = recordId(store, record)
  const list = snapshot[store] as unknown as Record<string, unknown>[]
  const index = list.findIndex((row) => recordId(store, row) === id)
  if (index >= 0) list[index] = record
  else list.push(record)
}

export function removeRow(snapshot: Snapshot, store: LinkStore, id: string) {
  const list = snapshot[store] as unknown as Record<string, unknown>[]
  const index = list.findIndex((row) => recordId(store, row) === id)
  if (index >= 0) list.splice(index, 1)
}
