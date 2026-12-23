// Live link between a phone and desktop Chrome. The phone keeps IndexedDB
// "stubjot". The computer keeps a separate copy and talks over an encrypted
// data channel. The relay only forwards SDP and ICE, and only while both
// pages are open. There is no upload queue and no background sync.
import { useEffect, useState } from 'react'
import { downloadCsv, exportMessage } from './backup'
import {
  activeDatabaseName,
  deleteDesktopCopy,
  deletePhotoExact,
  deleteReceipt,
  getReceipt,
  listPhotos,
  listReceipts,
  putPhotoExact,
  putReceiptExact,
  replaceDesktopCopy,
  useDatabase,
} from './db'
import {
  CHANNEL_LABEL,
  DESKTOP_DB,
  DISCARD_KEY,
  DISCONNECT_TEXT,
  KEEP_KEY,
  OFFERED_KEY,
  PHONE_DB,
  STUN_URL,
  WIFI_TEXT,
  base64ToBytes,
  bytesToBase64,
  chooseRecord,
  chunkText,
  collectChunk,
  decodeLink,
  diffRecords,
  encodeLink,
  importLinkKey,
  isDesktopClient,
  linkEnabled,
  normalizeSyncedPhoto,
  normalizeSyncedReceipt,
  openMessage,
  randomKey,
  randomRoom,
  recordTime,
  relayWebSocket,
  sealMessage,
  shouldDelete,
  snapshotFrom,
  type Snapshot,
  type SyncPhoto,
  type SyncRole,
} from './sync-protocol'
import type { PhotoRecord, Receipt } from './types'

const ICE: RTCConfiguration = { iceServers: [{ urls: STUN_URL }] }

// A public relay uses STUN. A local relay is same-machine signaling, and the
// locked content security policy does not allow STUN until RELAY_URL is set.
function peerConfig(relay: string): RTCConfiguration {
  if (/^wss?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(relay)) return { iceServers: [] }
  return ICE
}

type IceInit = RTCIceCandidateInit

type SyncView = {
  enabled: boolean
  desktop: boolean
  includePhotos: boolean
  keep: boolean
  connected: boolean
  usingDesktopDb: boolean
  status: string
  error: string
  qrUrl: string | null
  scanning: boolean
}

type Session = {
  gen: number
  relay: string
  role: SyncRole | ''
  includePhotos: boolean
  pc: RTCPeerConnection | null
  channel: RTCDataChannel | null
  ws: WebSocket | null
  key: CryptoKey | null
  offer: { t: 'offer'; sdp: string } | null
  answer: { t: 'answer'; sdp: string } | null
  answered: boolean
  ice: IceInit[]
  seen: Map<string, number>
  chunks: Map<string, { n: number; parts: string[] }>
  ready: boolean
  lastPeer: number
  poll: number
  ping: number
  pump: number
  hideTimer: number
}

const session: Session = {
  gen: 0,
  relay: '',
  role: '',
  includePhotos: false,
  pc: null,
  channel: null,
  ws: null,
  key: null,
  offer: null,
  answer: null,
  answered: false,
  ice: [],
  seen: new Map(),
  chunks: new Map(),
  ready: false,
  lastPeer: 0,
  poll: 0,
  ping: 0,
  pump: 0,
  hideTimer: 0,
}

const view: SyncView = {
  enabled: false,
  desktop: false,
  includePhotos: false,
  keep: false,
  connected: false,
  usingDesktopDb: false,
  status: '',
  error: '',
  qrUrl: null,
  scanning: false,
}

const listeners = new Set<(next: SyncView) => void>()
const dataListeners = new Set<() => void>()
let booted = false

function publish(patch: Partial<SyncView> = {}) {
  Object.assign(view, patch)
  view.usingDesktopDb = activeDatabaseName() === DESKTOP_DB
  const snap = { ...view }
  for (const listener of listeners) listener(snap)
}

function emitData() {
  for (const listener of dataListeners) listener()
}

export function onSyncData(listener: () => void): () => void {
  dataListeners.add(listener)
  return () => dataListeners.delete(listener)
}

function problem(error: unknown): string {
  return error instanceof Error && error.message ? error.message : WIFI_TEXT
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function desktopNow(): boolean {
  return isDesktopClient({
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    maxTouchPoints: navigator.maxTouchPoints || 0,
  })
}

export function bootSync(): void {
  if (booted || typeof window === 'undefined') return
  booted = true
  watchVisibility()
  const usingDesktopDb = activeDatabaseName() === DESKTOP_DB
  publish({
    desktop: desktopNow(),
    keep: readFlag(KEEP_KEY),
    usingDesktopDb,
    status: usingDesktopDb ? DISCONNECT_TEXT : '',
  })
  void loadRelay()
}

async function loadRelay(): Promise<void> {
  let relay = ''
  try {
    const href = new URL('sync-config.js', document.baseURI).href
    const mod = (await import(/* @vite-ignore */ href)) as { RELAY_URL?: unknown }
    relay = typeof mod.RELAY_URL === 'string' ? mod.RELAY_URL.trim() : ''
  } catch {
    relay = ''
  }
  session.relay = relay
  publish({ enabled: linkEnabled(relay) })
  if (linkEnabled(relay)) window.setTimeout(maybeOfferDesktop, 400)
}

function maybeOfferDesktop() {
  if (!linkEnabled(session.relay) || !desktopNow() || view.connected || activeDatabaseName() === DESKTOP_DB) return
  try {
    if (sessionStorage.getItem(OFFERED_KEY) === '1') return
    sessionStorage.setItem(OFFERED_KEY, '1')
  } catch {
    /* private mode */
  }
  void showDesktopQr().catch((error: unknown) => {
    publish({ error: problem(error), qrUrl: null })
  })
}

function qrDataUrl(text: string): string {
  const maker = window.qrcode
  if (typeof maker !== 'function') throw new Error('The QR code could not be drawn on this browser.')
  const code = maker(0, 'M')
  code.addData(text)
  code.make()
  return code.createDataURL(6, 0)
}

export async function showDesktopQr(): Promise<void> {
  if (!linkEnabled(session.relay)) return
  closePeer()
  const room = randomRoom()
  const keyBytes = randomKey()
  session.key = await importLinkKey(keyBytes)
  session.role = 'desktop'
  publish({ qrUrl: qrDataUrl(encodeLink(room, keyBytes)), scanning: false, error: '' })
  try {
    await connectDesktop(room)
  } catch (error) {
    closePeer()
    publish({ qrUrl: null, error: problem(error) })
    throw error
  }
}

export function setIncludePhotos(value: boolean): void {
  if (view.connected) return
  session.includePhotos = value
  publish({ includePhotos: value })
}

export function setKeepCopy(value: boolean): void {
  try {
    if (value) localStorage.setItem(KEEP_KEY, '1')
    else localStorage.removeItem(KEEP_KEY)
  } catch {
    /* private mode */
  }
  publish({ keep: value })
}

export function cancelDialog(): void {
  const open = session.channel?.readyState === 'open'
  publish({ qrUrl: null, scanning: false })
  if (!open) closePeer()
}

export async function acceptScannedLink(text: string): Promise<void> {
  const decoded = decodeLink(text)
  if (!decoded) throw new Error('That QR code is not a StubJot desktop link.')
  closePeer()
  session.key = await importLinkKey(decoded.key)
  session.role = 'phone'
  session.includePhotos = view.includePhotos
  publish({ scanning: false, qrUrl: null, error: '', status: 'Connecting to the computer…' })
  try {
    await connectPhone(decoded.room)
  } catch (error) {
    closePeer()
    publish({ error: problem(error), status: '' })
    throw error
  }
}

export function beginScan(): void {
  if (!linkEnabled(session.relay) || view.connected) return
  publish({ scanning: true, error: '', qrUrl: null })
}

export function reportSyncError(text: string): void {
  publish({ error: text, scanning: false, qrUrl: null })
}

export async function exportLinkedCsv(): Promise<void> {
  const result = await downloadCsv(await listReceipts())
  const text = exportMessage(result, 'csv')
  if (text) publish({ status: text })
}

export async function unlink(tellPeer = true): Promise<void> {
  if (tellPeer) {
    try {
      await send({ kind: 'unlink' })
    } catch {
      /* the other side will time out */
    }
  }
  const wasDesktop = session.role === 'desktop' || activeDatabaseName() === DESKTOP_DB
  closePeer()
  if (wasDesktop) {
    try {
      localStorage.removeItem(KEEP_KEY)
    } catch {
      /* private mode */
    }
    try {
      localStorage.setItem(DISCARD_KEY, '1')
    } catch {
      /* private mode */
    }
    await useDatabase(PHONE_DB)
    await deleteDesktopCopy()
    try {
      localStorage.removeItem(DISCARD_KEY)
    } catch {
      /* private mode */
    }
    publish({ keep: false, status: '', error: '', connected: false })
    emitData()
    return
  }
  publish({ status: '', error: '', connected: false })
}

function closePeer() {
  session.gen += 1
  stopTimers()
  window.clearInterval(session.pump)
  try {
    session.channel?.close()
  } catch {
    /* closed */
  }
  try {
    session.pc?.close()
  } catch {
    /* closed */
  }
  try {
    session.ws?.close()
  } catch {
    /* closed */
  }
  session.channel = null
  session.pc = null
  session.ws = null
  session.key = null
  session.role = ''
  session.offer = null
  session.answer = null
  session.answered = false
  session.ice = []
  session.ready = false
  session.seen.clear()
  session.chunks.clear()
}

function connectSocket(room: string): Promise<WebSocket> {
  const url = relayWebSocket(session.relay, room)
  if (!url) return Promise.reject(new Error('The desktop link is not set up on this copy of StubJot yet.'))
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    let settled = false
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      ws.close()
      reject(new Error(WIFI_TEXT))
    }, 20000)
    ws.onerror = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      reject(new Error(WIFI_TEXT))
    }
    ws.onopen = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve(ws)
    }
  })
}

function pumpSignals() {
  window.clearInterval(session.pump)
  const gen = session.gen
  const sendAll = () => {
    if (gen !== session.gen) return
    const ws = session.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    if (session.role === 'desktop' && session.offer && !session.answered) ws.send(JSON.stringify(session.offer))
    if (session.role === 'phone' && session.answer && session.channel?.readyState !== 'open') {
      ws.send(JSON.stringify(session.answer))
    }
    for (const candidate of session.ice) ws.send(JSON.stringify({ t: 'ice', candidate }))
  }
  sendAll()
  session.pump = window.setInterval(sendAll, 400)
}

function wirePeer(pc: RTCPeerConnection, ws: WebSocket, role: SyncRole) {
  const pending: IceInit[] = []
  let remote = false
  const flush = async () => {
    if (!remote) return
    while (pending.length) {
      const candidate = pending.shift()
      if (!candidate) continue
      try {
        await pc.addIceCandidate(candidate)
      } catch {
        /* a late or duplicate candidate can miss */
      }
    }
  }
  pc.onicecandidate = (event) => {
    if (!event.candidate) return
    const init = event.candidate.toJSON()
    session.ice.push(init)
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'ice', candidate: init }))
  }
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') publish({ status: WIFI_TEXT, error: WIFI_TEXT })
  }
  ws.onmessage = (event) => {
    void (async () => {
      let message: { t?: string; sdp?: string; candidate?: IceInit | null }
      try {
        message = JSON.parse(String(event.data)) as { t?: string; sdp?: string; candidate?: IceInit | null }
      } catch {
        return
      }
      if (!message) return
      if (message.t === 'offer' && role === 'phone' && typeof message.sdp === 'string') {
        if (pc.currentRemoteDescription) return
        await pc.setRemoteDescription({ type: 'offer', sdp: message.sdp })
        remote = true
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        session.answer = { t: 'answer', sdp: pc.localDescription?.sdp || '' }
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(session.answer))
        await flush()
      } else if (message.t === 'answer' && role === 'desktop' && typeof message.sdp === 'string') {
        if (pc.currentRemoteDescription) return
        await pc.setRemoteDescription({ type: 'answer', sdp: message.sdp })
        session.answered = true
        remote = true
        await flush()
      } else if (message.t === 'ice' && message.candidate) {
        pending.push(message.candidate)
        await flush()
      }
    })().catch(() => publish({ error: WIFI_TEXT }))
  }
}

async function connectDesktop(room: string): Promise<void> {
  const ws = await connectSocket(room)
  session.ws = ws
  const pc = new RTCPeerConnection(peerConfig(session.relay))
  session.pc = pc
  const channel = pc.createDataChannel(CHANNEL_LABEL)
  bindChannel(channel, 'desktop')
  wirePeer(pc, ws, 'desktop')
  const offer = await pc.createOffer()
  await pc.setLocalDescription(offer)
  session.offer = { t: 'offer', sdp: pc.localDescription?.sdp || '' }
  pumpSignals()
}

async function connectPhone(room: string): Promise<void> {
  const ws = await connectSocket(room)
  session.ws = ws
  const pc = new RTCPeerConnection(peerConfig(session.relay))
  session.pc = pc
  pc.ondatachannel = (event) => {
    if (event.channel.label !== CHANNEL_LABEL) return
    bindChannel(event.channel, 'phone')
  }
  wirePeer(pc, ws, 'phone')
  pumpSignals()
}

function bindChannel(channel: RTCDataChannel, role: SyncRole) {
  session.channel = channel
  session.role = role
  channel.bufferedAmountLowThreshold = 256 * 1024
  channel.onmessage = (event) => {
    void onChannelData(event.data).catch(() => publish({ status: 'A sync message could not be read.' }))
  }
  channel.onclose = () => {
    stopTimers()
    session.channel = null
    const desktop = role === 'desktop' || activeDatabaseName() === DESKTOP_DB
    publish({
      connected: false,
      status: desktop ? DISCONNECT_TEXT : 'Desktop disconnected. Link again from More.',
    })
  }
  const opened = () => {
    publish({ connected: true, qrUrl: null, scanning: false, error: '' })
    if (role === 'phone') {
      void sendSnapshot().catch((error: unknown) => publish({ status: problem(error) }))
    } else {
      startTimers(false)
      publish({ status: 'Waiting for the phone’s receipts…' })
    }
    window.setTimeout(() => {
      window.clearInterval(session.pump)
      try {
        session.ws?.close()
      } catch {
        /* signaling is finished */
      }
    }, 2000)
  }
  channel.onopen = opened
  if (channel.readyState === 'open') opened()
}

async function encodePhoto(photo: PhotoRecord): Promise<SyncPhoto> {
  const bytes = new Uint8Array(await photo.blob.arrayBuffer())
  return {
    id: photo.id,
    width: photo.width,
    height: photo.height,
    createdAt: photo.createdAt,
    type: photo.blob.type || 'image/jpeg',
    data: bytesToBase64(bytes),
  }
}

function decodePhoto(photo: SyncPhoto): PhotoRecord {
  const bytes = base64ToBytes(photo.data).slice()
  return {
    id: photo.id,
    width: photo.width,
    height: photo.height,
    createdAt: photo.createdAt,
    blob: new Blob([bytes], { type: photo.type || 'image/jpeg' }),
  }
}

function remember(snapshot: Snapshot) {
  session.seen.clear()
  for (const receipt of snapshot.receipts) session.seen.set(`receipts:${receipt.id}`, recordTime(receipt))
  if (snapshot.includePhotos) {
    for (const photo of snapshot.photos) session.seen.set(`photos:${photo.id}`, photo.createdAt)
  }
}

async function sendSnapshot(): Promise<void> {
  const receipts = await listReceipts()
  const photos = session.includePhotos ? await Promise.all((await listPhotos()).map((photo) => encodePhoto(photo))) : []
  const snapshot = snapshotFrom(receipts, photos, session.includePhotos)
  remember(snapshot)
  await send(snapshot)
  startTimers(true)
  publish({ status: 'Linked to desktop.', connected: true })
}

async function applyPayload(payload: unknown): Promise<void> {
  if (!payload || typeof payload !== 'object') return
  const message = payload as { kind?: string; at?: number; includePhotos?: boolean; receipts?: unknown[]; photos?: unknown[]; store?: string; record?: unknown; id?: string; updatedAt?: number }
  if (message.kind === 'ping') {
    session.lastPeer = Date.now()
    return
  }
  if (message.kind === 'unlink') {
    await unlink(false)
    return
  }
  if (message.kind === 'snapshot') {
    if (session.role !== 'desktop') return
    session.lastPeer = Date.now()
    const includePhotos = message.includePhotos === true
    const receipts = (message.receipts || []).map((row) => normalizeSyncedReceipt(row)).filter((row): row is Receipt => row !== null)
    const encoded = includePhotos
      ? (message.photos || []).map((row) => normalizeSyncedPhoto(row)).filter((row): row is SyncPhoto => row !== null)
      : []
    session.includePhotos = includePhotos
    await replaceDesktopCopy(receipts, encoded.map((row) => decodePhoto(row)))
    await useDatabase(DESKTOP_DB)
    remember({ kind: 'snapshot', at: typeof message.at === 'number' ? message.at : Date.now(), includePhotos, receipts, photos: encoded })
    startTimers(true)
    publish({
      connected: true,
      status: includePhotos
        ? 'Linked. Receipt photos were included. Export a CSV when you want a file.'
        : 'Linked. Photos stayed on the phone. Export a CSV when you want a file.',
    })
    emitData()
    return
  }
  if (message.kind !== 'put' && message.kind !== 'delete') return
  session.lastPeer = Date.now()
  if (session.role === 'desktop' && activeDatabaseName() !== DESKTOP_DB) return
  if (message.store === 'photos') {
    if (!session.includePhotos) return
    if (message.kind === 'delete') {
      const id = typeof message.id === 'string' ? message.id : ''
      if (!id) return
      const localTime = session.seen.get(`photos:${id}`) || 0
      if (!shouldDelete({ updatedAt: localTime }, Number(message.updatedAt) || 0, session.role === 'phone' ? 'phone' : 'desktop')) return
      await deletePhotoExact(id)
      session.seen.delete(`photos:${id}`)
      emitData()
      return
    }
    const photo = normalizeSyncedPhoto(message.record)
    if (!photo) return
    const localTime = session.seen.get(`photos:${photo.id}`) || 0
    const choice = chooseRecord(
      localTime ? { updatedAt: localTime, createdAt: localTime } : null,
      { updatedAt: photo.createdAt, createdAt: photo.createdAt },
      session.role === 'phone' ? 'phone' : 'desktop',
    )
    if (!choice.take) return
    await putPhotoExact(decodePhoto(photo))
    session.seen.set(`photos:${photo.id}`, photo.createdAt)
    emitData()
    return
  }
  if (message.store !== 'receipts') return
  if (message.kind === 'delete') {
    const id = typeof message.id === 'string' ? message.id : ''
    if (!id) return
    const local = await getReceipt(id)
    if (!shouldDelete(local, Number(message.updatedAt) || 0, session.role === 'phone' ? 'phone' : 'desktop')) return
    if (local) await deleteReceipt(id)
    session.seen.delete(`receipts:${id}`)
    if (local?.photoId) session.seen.delete(`photos:${local.photoId}`)
    emitData()
    return
  }
  const incoming = normalizeSyncedReceipt(message.record)
  if (!incoming || session.role === '') return
  const local = await getReceipt(incoming.id)
  const choice = chooseRecord(local, incoming, session.role)
  if (!choice.take || !choice.record) return
  await putReceiptExact(choice.record)
  session.seen.set(`receipts:${choice.record.id}`, recordTime(choice.record))
  emitData()
}

async function send(payload: unknown): Promise<void> {
  const channel = session.channel
  if (!channel || channel.readyState !== 'open' || !session.key) return
  const sealed = await sealMessage(session.key, payload)
  for (const part of chunkText(sealed)) {
    if (channel.readyState !== 'open') return
    if (channel.bufferedAmount > 1_000_000) {
      await new Promise<void>((resolve) => {
        channel.addEventListener('bufferedamountlow', () => resolve(), { once: true })
      })
    }
    channel.send(part)
  }
}

function rawText(data: unknown): string {
  if (typeof data === 'string') return data
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data)
  if (ArrayBuffer.isView(data)) return new TextDecoder().decode(data)
  return ''
}

async function onChannelData(data: unknown): Promise<void> {
  const text = rawText(data)
  if (!text) return
  const sealed = collectChunk(session.chunks, text)
  if (!sealed || !session.key) return
  await applyPayload(await openMessage(session.key, sealed))
}

function startTimers(withPoll: boolean) {
  window.clearInterval(session.poll)
  window.clearInterval(session.ping)
  session.lastPeer = Date.now()
  session.ready = withPoll
  if (withPoll) session.poll = window.setInterval(() => void poll(), 1500)
  session.ping = window.setInterval(() => void heartbeat(), 2000)
}

function stopTimers() {
  window.clearInterval(session.poll)
  window.clearInterval(session.ping)
  session.poll = 0
  session.ping = 0
  session.ready = false
}

async function poll(): Promise<void> {
  if (!session.ready || document.visibilityState !== 'visible') return
  if (!session.channel || session.channel.readyState !== 'open') return
  if (session.role === 'desktop' && activeDatabaseName() !== DESKTOP_DB) return
  const receipts = await listReceipts()
  const diff = diffRecords(session.seen, receipts, 'receipts')
  for (const row of diff.puts) {
    const clean = normalizeSyncedReceipt(row)
    if (!clean) continue
    await send({ kind: 'put', store: 'receipts', record: clean })
    session.seen.set(`receipts:${clean.id}`, recordTime(clean))
  }
  for (const id of diff.deletes) {
    await send({ kind: 'delete', store: 'receipts', id, updatedAt: Date.now() })
    session.seen.delete(`receipts:${id}`)
  }
  if (!session.includePhotos) return
  const photos = await listPhotos()
  const rows = photos.map((photo) => ({ id: photo.id, createdAt: photo.createdAt, updatedAt: photo.createdAt }))
  const photoDiff = diffRecords(session.seen, rows, 'photos')
  for (const row of photoDiff.puts) {
    const photo = photos.find((item) => item.id === row.id)
    if (!photo) continue
    await send({ kind: 'put', store: 'photos', record: await encodePhoto(photo) })
    session.seen.set(`photos:${photo.id}`, photo.createdAt)
  }
  for (const id of photoDiff.deletes) {
    await send({ kind: 'delete', store: 'photos', id, updatedAt: Date.now() })
    session.seen.delete(`photos:${id}`)
  }
}

async function heartbeat(): Promise<void> {
  if (document.visibilityState !== 'visible') return
  if (!session.channel || session.channel.readyState !== 'open') return
  await send({ kind: 'ping', at: Date.now() })
  if (session.role === 'desktop' && session.ready && Date.now() - session.lastPeer > 8000) publish({ status: DISCONNECT_TEXT })
}

function watchVisibility() {
  document.addEventListener('visibilitychange', () => {
    window.clearTimeout(session.hideTimer)
    if (document.visibilityState === 'visible') return
    session.hideTimer = window.setTimeout(() => {
      if (document.visibilityState === 'visible' || !session.channel) return
      const desktop = activeDatabaseName() === DESKTOP_DB
      closePeer()
      if (desktop) publish({ connected: false, status: DISCONNECT_TEXT })
    }, 15000)
  })
  window.addEventListener('pagehide', () => {
    const desktop = activeDatabaseName() === DESKTOP_DB
    closePeer()
    if (!desktop) return
    try {
      if (localStorage.getItem(KEEP_KEY) === '1') return
      localStorage.setItem(DISCARD_KEY, '1')
    } catch {
      /* private mode */
    }
  })
}

export function useSync(): SyncView & {
  showQr: () => void
  scan: () => void
  cancelDialog: () => void
  acceptScan: (text: string) => void
  setIncludePhotos: (value: boolean) => void
  setKeepCopy: (value: boolean) => void
  unlink: () => void
  exportCsv: () => void
} {
  const [snap, setSnap] = useState(view)
  useEffect(() => {
    const pull = (next: SyncView) => setSnap(next)
    listeners.add(pull)
    pull({ ...view })
    return () => {
      listeners.delete(pull)
    }
  }, [])
  return {
    ...snap,
    showQr: () => {
      void showDesktopQr().catch(() => undefined)
    },
    scan: beginScan,
    cancelDialog,
    acceptScan: (text: string) => {
      void acceptScannedLink(text).catch((error: unknown) => publish({ error: problem(error), scanning: false }))
    },
    setIncludePhotos,
    setKeepCopy,
    unlink: () => {
      void unlink()
    },
    exportCsv: () => {
      void exportLinkedCsv().catch((error: unknown) => publish({ error: problem(error) }))
    },
  }
}

export async function scanQrCode(video: HTMLVideoElement, signal: AbortSignal): Promise<string> {
  let stream: MediaStream | null = null
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
    if (signal.aborted) throw new Error('canceled')
    video.srcObject = stream
    await video.play()
    return await readQr(video, signal)
  } finally {
    stream?.getTracks().forEach((track) => track.stop())
    video.srcObject = null
  }
}

async function readQr(video: HTMLVideoElement, signal: AbortSignal): Promise<string> {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const Detector = (globalThis as { BarcodeDetector?: new (options: { formats: string[] }) => { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector
  const detector = typeof Detector === 'function' ? new Detector({ formats: ['qr_code'] }) : null
  const started = Date.now()
  while (Date.now() - started < 60000) {
    if (signal.aborted) throw new Error('canceled')
    if (video.readyState >= 2 && ctx) {
      const width = Math.min(640, video.videoWidth || 640)
      const height = Math.max(1, Math.round((video.videoHeight || 480) * (width / (video.videoWidth || width))))
      canvas.width = width
      canvas.height = height
      ctx.drawImage(video, 0, 0, width, height)
      if (detector) {
        try {
          const codes = await detector.detect(canvas)
          if (codes[0]?.rawValue) return codes[0].rawValue
        } catch {
          /* the software decoder below still runs */
        }
      }
      if (typeof window.jsQR === 'function') {
        const image = ctx.getImageData(0, 0, width, height)
        const found = window.jsQR(image.data, image.width, image.height)
        if (found?.data) return found.data
      }
    }
    await new Promise((resolve) => window.setTimeout(resolve, 160))
  }
  throw new Error('No StubJot QR code was found. Hold the code in the frame and try again.')
}
