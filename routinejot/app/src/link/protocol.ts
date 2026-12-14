// Pairing rules for the phone/desktop link. The relay only forwards these
// signaling shapes. Planner records travel on the encrypted data channel.

export const RELAY_URL = 'wss://triplog-relay.joesnicnacs.workers.dev'
export const LINK_PREFIX = 'routinejot:'
export const STUN_URL = 'stun:stun.l.google.com:19302'
export const ROOM_TTL_MS = 4 * 60 * 1000
export const ROOM_REFRESH_EARLY_MS = 5 * 1000
export const PAIRING_KEEP_MS = 30 * 24 * 60 * 60 * 1000
export const LINK_WAIT_MS = 20_000

export const STATUS_SYNC = 'Linked · syncing'
export const STATUS_RECONNECT = 'Reconnecting…'
export const STATUS_PHONE_AWAY = 'Phone not open: changes will sync when it is'
export const STATUS_DESK_AWAY = 'Computer not open: changes will sync when it is'
export const STATUS_UNLINKED = 'Unlinked'
export const STATUS_WAITING = 'Waiting for the phone to scan the code.'
export const WIFI_TEXT = 'Could not connect directly. Put the phone and this computer on the same Wi-Fi, then try again.'
export const REACH_TEXT = "Couldn't reach the computer. Make sure both are on the same Wi-Fi and try again."
export const MISMATCH_TEXT = "That code didn't match. Look at the computer for a new one."
export const FOREIGN_TEXT = 'That code is not from RoutineJot. Use the code on the RoutineJot computer.'
export const EXPIRED_TEXT = 'That code expired. Look at the computer for a new one.'

const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export type Pairing = {
  id: string
  secret: string
  createdAt: number
  until: number
}

export type ParsedCode =
  | { ok: true; code: string; expiresAt: number }
  | { ok: false; reason: 'foreign' | 'expired' | 'ignore' }

export function relayHttp(relayUrl: string): URL | null {
  const raw = String(relayUrl || '').trim()
  if (!raw) return null
  const http = raw.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:')
  let url: URL
  try {
    url = new URL(http)
  } catch {
    return null
  }
  if (url.username || url.password || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null
  if (!url.host) return null
  return url
}

export function asWebSocket(url: URL | null): string {
  if (!url) return ''
  const ws = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${ws}//${url.host}`
}

export function relayWebSocket(relayUrl: string, room: string, persist = false): string {
  const raw = String(relayUrl || '').trim().replace(/\/$/, '')
  if (!raw || !/^[a-f0-9]{32}$/.test(room)) return ''
  const http = relayHttp(raw)
  if (!http) return ''
  const ws = http.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${ws}//${http.host}/room/${room}${persist ? '?persist=1' : ''}`
}

export function chooseRelay(fromCode: string, configured: string): string {
  const code = relayHttp(fromCode)
  const local = relayHttp(configured)
  if (code) {
    const loopback = code.hostname === 'localhost' || code.hostname === '127.0.0.1'
    const same = Boolean(local && code.host === local.host)
    if (loopback || same) return asWebSocket(code)
    if (!local && code.protocol === 'https:' && code.hostname.endsWith('.workers.dev')) return asWebSocket(code)
  }
  return asWebSocket(local)
}

export function activeRelay(locationHost = '', stored = ''): string {
  const configured = RELAY_URL
  const loopback = locationHost === 'localhost' || locationHost === '127.0.0.1'
  if (loopback && stored && relayHttp(stored)) return asWebSocket(relayHttp(stored))
  return configured
}

export function randomRoom(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function randomKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32))
}

export function bytesToB64(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function b64ToBytes(text: string): Uint8Array {
  const padded = String(text).replace(/-/g, '+').replace(/_/g, '/')
  const mod = padded.length % 4
  const base = padded + (mod ? '='.repeat(4 - mod) : '')
  const binary = atob(base)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function createPairing(now = Date.now()): Pairing {
  return {
    id: randomRoom(),
    secret: bytesToB64(randomKey()),
    createdAt: now,
    until: now + PAIRING_KEEP_MS,
  }
}

export function pairingUsable(record: Pairing | null | undefined, now = Date.now(), enforceUntil = false): record is Pairing {
  if (!record || typeof record.id !== 'string' || typeof record.secret !== 'string') return false
  if (!/^[a-f0-9]{32}$/.test(record.id)) return false
  if (record.secret.length < 40) return false
  if (enforceUntil && record.until != null && Number(record.until) <= now) return false
  return true
}

export async function persistentRoom(secret: string, now = Date.now()): Promise<string> {
  const raw = b64ToBytes(secret)
  const day = new Date(now).toISOString().slice(0, 10)
  const key = await crypto.subtle.importKey('raw', raw.slice(), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`routinejot-persist:${day}`)))
  return [...mac.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function randomPairCode(): string {
  let out = ''
  while (out.length < 6) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0] ?? 0
    if (byte >= 248) continue
    out += PAIR_ALPHABET[byte % PAIR_ALPHABET.length]
  }
  return out
}

export function normalizePairCode(text: string): string {
  const compact = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (compact.length !== 6) return ''
  for (const char of compact) if (!PAIR_ALPHABET.includes(char)) return ''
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
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`routinejot-room-v2:${compact}`)))
  return [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function encodePairingQr(code: string, expiresAt: number): string {
  const compact = normalizePairCode(code)
  const exp = Math.floor(Number(expiresAt))
  if (!compact || !Number.isFinite(exp) || exp <= 0) throw new Error('The link code is incomplete.')
  return `${LINK_PREFIX}${compact}.${exp.toString(16)}`
}

export function parsePairing(text: string, now = Date.now()): ParsedCode {
  const raw = String(text || '').trim()
  if (/^triplog:/i.test(raw)) return { ok: false, reason: 'foreign' }
  const qr = /^routinejot:([A-Za-z0-9]{6})\.([0-9a-fA-F]+)$/.exec(raw.replace(/\s+/g, ''))
  if (qr) {
    const code = normalizePairCode(qr[1] ?? '')
    if (!code) return { ok: false, reason: 'ignore' }
    const expiresAt = Number.parseInt(qr[2] ?? '', 16)
    if (!Number.isFinite(expiresAt)) return { ok: false, reason: 'ignore' }
    if (expiresAt <= now) return { ok: false, reason: 'expired' }
    return { ok: true, code, expiresAt }
  }
  if (/^routinejot:/i.test(raw)) return { ok: false, reason: 'ignore' }
  const code = normalizePairCode(raw)
  if (code) return { ok: true, code, expiresAt: 0 }
  return { ok: false, reason: 'ignore' }
}

export function parseReason(parsed: ParsedCode): string {
  if (parsed.ok) return ''
  if (parsed.reason === 'foreign') return FOREIGN_TEXT
  if (parsed.reason === 'expired') return EXPIRED_TEXT
  return 'Type the six-character code from the computer, like K7P-4QX.'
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

export function isDesktopClient({ userAgent = '', width = 0, maxTouchPoints = 0 } = {}): boolean {
  const ua = String(userAgent || '')
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false
  if (maxTouchPoints > 1 && /Mac/i.test(ua)) return false
  if (width >= 900) return true
  return /Windows|Macintosh|Mac OS X|Linux|CrOS|X11/i.test(ua)
}

export async function importLinkKey(keyBytes: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', keyBytes.slice(), 'AES-GCM', false, ['encrypt', 'decrypt'])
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
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(message.iv).slice() }, key, b64ToBytes(message.ct).slice())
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
  if (frame.t !== 'part' || typeof frame.id !== 'string' || typeof frame.d !== 'string' || typeof frame.i !== 'number' || typeof frame.n !== 'number') return null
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

export function recordTime(row: { updatedAt?: number; createdAt?: number; at?: number } | null | undefined): number {
  if (!row || typeof row !== 'object') return 0
  const updated = Number(row.updatedAt)
  if (Number.isFinite(updated) && updated > 0) return updated
  const created = Number(row.createdAt)
  if (Number.isFinite(created) && created > 0) return created
  const at = Number(row.at)
  return Number.isFinite(at) && at > 0 ? at : 0
}

export function chooseRecord<T>(local: T | null | undefined, remote: T | null | undefined, localAt: number, remoteAt: number, role: 'phone' | 'desktop'): { record: T | null | undefined; take: boolean } {
  if (remote == null) return { record: local, take: false }
  if (local == null) return { record: remote, take: true }
  if (remoteAt > localAt) return { record: remote, take: true }
  if (remoteAt < localAt) return { record: local, take: false }
  if (role === 'desktop') return { record: remote, take: true }
  return { record: local, take: false }
}

export function shouldDelete(localAt: number, deletedAt: number, role: 'phone' | 'desktop', exists: boolean): boolean {
  if (!exists) return true
  if (deletedAt > localAt) return true
  if (deletedAt < localAt) return false
  return role === 'desktop'
}
