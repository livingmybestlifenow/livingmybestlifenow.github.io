// Pure rules for the desktop link. No network and no database.
import { asCategory, type Receipt } from './types'

export const DESKTOP_DB = 'stubjot-desktop-link'
export const PHONE_DB = 'stubjot'
export const CHANNEL_LABEL = 'stubjot-sync'
export const LINK_PREFIX = 'stubjot:'
export const KEEP_KEY = 'stubjot-link-keep'
export const DISCARD_KEY = 'stubjot-link-discard'
export const OFFERED_KEY = 'stubjot-link-offered'
export const STUN_URL = 'stun:stun.l.google.com:19302'
export const DISCONNECT_TEXT = 'Phone disconnected. Open StubJot on your phone.'
export const WIFI_TEXT = 'Could not connect directly. Put the phone and this computer on the same Wi-Fi, then try again.'

export type SyncRole = 'phone' | 'desktop'

export type SyncPhoto = {
  id: string
  width: number
  height: number
  createdAt: number
  type: string
  data: string
}

export type Snapshot = {
  kind: 'snapshot'
  at: number
  includePhotos: boolean
  receipts: Receipt[]
  photos: SyncPhoto[]
}

export function linkEnabled(relayUrl: string): boolean {
  return Boolean(String(relayUrl || '').trim())
}

export function relayWebSocket(relayUrl: string, room: string): string {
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
  return `${ws}//${url.host}/room/${room}`
}

export function randomRoom(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function randomKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32))
}

export function bytesToBase64(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64ToBytes(text: string): Uint8Array {
  const padded = String(text).replace(/-/g, '+').replace(/_/g, '/')
  const mod = padded.length % 4
  const base = padded + (mod ? '='.repeat(4 - mod) : '')
  const binary = atob(base)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function encodeLink(room: string, keyBytes: Uint8Array): string {
  if (!/^[a-f0-9]{32}$/.test(room) || !(keyBytes instanceof Uint8Array) || keyBytes.length !== 32) {
    throw new Error('The link code is incomplete.')
  }
  return `${LINK_PREFIX}${room}.${bytesToBase64(keyBytes)}`
}

export function decodeLink(text: string): { room: string; key: Uint8Array } | null {
  const match = /^stubjot:([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(String(text || '').trim())
  if (!match) return null
  const key = base64ToBytes(match[2])
  if (key.length !== 32) return null
  return { room: match[1], key }
}

export async function importLinkKey(keyBytes: Uint8Array): Promise<CryptoKey> {
  const raw = new Uint8Array(keyBytes)
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function sealMessage(key: CryptoKey, payload: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoded = new TextEncoder().encode(JSON.stringify(payload))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded))
  return JSON.stringify({ v: 1, iv: bytesToBase64(iv), ct: bytesToBase64(cipher) })
}

export async function openMessage(key: CryptoKey, packed: string): Promise<unknown> {
  const message = JSON.parse(packed) as { v?: unknown; iv?: unknown; ct?: unknown }
  if (!message || message.v !== 1 || typeof message.iv !== 'string' || typeof message.ct !== 'string') {
    throw new Error('The link sent a message this app cannot read.')
  }
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(base64ToBytes(message.iv)) },
    key,
    new Uint8Array(base64ToBytes(message.ct)),
  )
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
  const frame = JSON.parse(raw) as { t?: string; d?: unknown; id?: unknown; i?: unknown; n?: unknown }
  if (!frame || frame.t === 'msg') return frame && typeof frame.d === 'string' ? frame.d : null
  if (frame.t !== 'part' || typeof frame.id !== 'string' || typeof frame.d !== 'string' || typeof frame.n !== 'number') return null
  let bag = pending.get(frame.id)
  if (!bag) {
    bag = { n: frame.n, parts: [] }
    pending.set(frame.id, bag)
  }
  bag.parts[Number(frame.i)] = frame.d
  if (bag.parts.filter((part) => typeof part === 'string').length < bag.n) return null
  pending.delete(frame.id)
  return bag.parts.join('')
}

export function recordTime(row: { updatedAt?: number; createdAt?: number } | null | undefined): number {
  if (!row || typeof row !== 'object') return 0
  const updated = Number(row.updatedAt)
  if (Number.isFinite(updated) && updated > 0) return updated
  const created = Number(row.createdAt)
  return Number.isFinite(created) && created > 0 ? created : 0
}

export function chooseRecord<T extends { updatedAt?: number; createdAt?: number }>(
  local: T | null | undefined,
  remote: T | null | undefined,
  role: SyncRole,
): { record: T | null | undefined; take: boolean } {
  if (!remote) return { record: local, take: false }
  if (!local) return { record: remote, take: true }
  const localTime = recordTime(local)
  const remoteTime = recordTime(remote)
  if (remoteTime > localTime) return { record: remote, take: true }
  if (remoteTime < localTime) return { record: local, take: false }
  if (role === 'desktop') return { record: remote, take: true }
  return { record: local, take: false }
}

export function shouldDelete(local: { updatedAt?: number; createdAt?: number } | null | undefined, deletedAt: number, role: SyncRole): boolean {
  if (!local) return true
  const localTime = recordTime(local)
  if (deletedAt > localTime) return true
  if (deletedAt < localTime) return false
  return role === 'desktop'
}

export function isDesktopClient({ userAgent = '', width = 0, maxTouchPoints = 0 } = {}): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return false
  if (maxTouchPoints > 1 && /Mac/.test(userAgent)) return false
  return width >= 900
}

export function normalizeSyncedReceipt(value: unknown): Receipt | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<Receipt>
  if (typeof record.id !== 'string' || typeof record.createdAt !== 'number') return null
  return {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : record.createdAt,
    amountCents: typeof record.amountCents === 'number' ? record.amountCents : null,
    date: typeof record.date === 'string' ? record.date : null,
    vendor: typeof record.vendor === 'string' ? record.vendor : '',
    category: asCategory(typeof record.category === 'string' ? record.category : 'other'),
    note: typeof record.note === 'string' ? record.note : '',
    verified: record.verified === true,
    photoId: typeof record.photoId === 'string' ? record.photoId : null,
    ocrSnippet: typeof record.ocrSnippet === 'string' ? record.ocrSnippet : '',
    glare: record.glare === true,
    blur: record.blur === true,
  }
}

export function normalizeSyncedPhoto(value: unknown): SyncPhoto | null {
  if (!value || typeof value !== 'object') return null
  const photo = value as Partial<SyncPhoto>
  if (typeof photo.id !== 'string' || typeof photo.data !== 'string' || photo.data.length === 0) return null
  if (typeof photo.createdAt !== 'number') return null
  return {
    id: photo.id,
    width: typeof photo.width === 'number' ? photo.width : 0,
    height: typeof photo.height === 'number' ? photo.height : 0,
    createdAt: photo.createdAt,
    type: typeof photo.type === 'string' && photo.type ? photo.type : 'image/jpeg',
    data: photo.data,
  }
}

export function snapshotFrom(receipts: Receipt[], photos: SyncPhoto[], includePhotos: boolean, now = Date.now()): Snapshot {
  return {
    kind: 'snapshot',
    at: now,
    includePhotos: includePhotos === true,
    receipts: (receipts || []).map((receipt) => normalizeSyncedReceipt(receipt)).filter((receipt): receipt is Receipt => receipt !== null),
    photos: includePhotos ? (photos || []).map((photo) => normalizeSyncedPhoto(photo)).filter((photo): photo is SyncPhoto => photo !== null) : [],
  }
}

export function diffRecords<T extends { id?: string; updatedAt?: number; createdAt?: number }>(
  previous: Map<string, number>,
  rows: T[],
  store: string,
): { puts: T[]; deletes: string[] } {
  const puts: T[] = []
  const deletes: string[] = []
  const next = new Map<string, T>()
  for (const row of rows || []) {
    if (!row || row.id == null) continue
    next.set(String(row.id), row)
    const before = previous.get(`${store}:${row.id}`)
    if (before !== recordTime(row)) puts.push(row)
  }
  for (const key of previous.keys()) {
    if (!key.startsWith(`${store}:`)) continue
    const id = key.slice(store.length + 1)
    if (!next.has(id)) deletes.push(id)
  }
  return { puts, deletes }
}
