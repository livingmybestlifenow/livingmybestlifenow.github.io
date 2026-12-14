import type { Snapshot } from '../types'
import { beginSpake } from './pake.js'
import {
  LINK_STORES,
  ROOM_TTL_MS,
  STATUS_DESK_AWAY,
  STATUS_PHONE_AWAY,
  STATUS_RECONNECT,
  STATUS_SAVED,
  STATUS_SYNC,
  STATUS_UNLINKED,
  STATUS_WAITING,
  STUN_URL,
  absorbPhoneSnapshot,
  activeRelay,
  chooseRecord,
  chunkText,
  collectChunk,
  createPairing,
  emptyOutbox,
  encodePairingQr,
  formatPairCode,
  formatRefreshCountdown,
  importLinkKey,
  isDesktopClient,
  openMessage,
  outboxHas,
  pairingUsable,
  parsePairing,
  pendingCount,
  persistentRoom,
  randomPairCode,
  recordId,
  recordTime,
  refreshDelay,
  relayWebSocket,
  removeRow,
  roomFromCode,
  rowsOf,
  sealMessage,
  upsertRow,
  type LinkStore,
  type Outbox,
  type Pairing,
} from './protocol'

const PAIR_KEY = 'routinejot-pairing'
const OUTBOX_KEY = 'routinejot-link-outbox'
const OFFERED_KEY = 'routinejot-link-offered'
const ICE: RTCConfiguration = { iceServers: [{ urls: STUN_URL }] }

type StoreApi = {
  current: () => Snapshot | null
  replace: (snapshot: Snapshot) => Promise<void>
}

export type LinkDialog = 'none' | 'qr' | 'scan' | 'confirm'

export type LinkView = {
  desktop: boolean
  status: string
  paired: boolean
  qr: string
  code: string
  countdown: string
  error: string
  dialog: LinkDialog
  foundCode: string
  pending: number
}

const listeners = new Set<() => void>()
let view: LinkView = {
  desktop: false,
  status: '',
  paired: false,
  qr: '',
  code: '',
  countdown: '',
  error: '',
  dialog: 'none',
  foundCode: '',
  pending: 0,
}

let store: StoreApi | null = null
let role: 'phone' | 'desktop' | '' = ''
let paired = false
let pairing: Pairing | null = null
let key: CryptoKey | null = null
let channel: RTCDataChannel | null = null
let pc: RTCPeerConnection | null = null
let ws: WebSocket | null = null
let seen = new Map<string, number>()
let chunks = new Map<string, { n: number; parts: string[] }>()
let generation = 0
let applying = false
let pushing = false
let pollTimer = 0
let pingTimer = 0
let roomTimer = 0
let lastPeer = 0
let booted = false

function publish(patch: Partial<LinkView> = {}) {
  view = { ...view, desktop: desktopNow(), paired, pending: pendingCount(loadOutbox()), ...patch }
  for (const listener of listeners) listener()
}

export function getLinkView(): LinkView {
  return view
}

export function subscribeLink(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function attachStore(api: StoreApi | null) {
  store = api
}

export function desktopNow(): boolean {
  if (typeof window === 'undefined') return false
  return isDesktopClient({
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    maxTouchPoints: navigator.maxTouchPoints,
  })
}

function loadPairing(): Pairing | null {
  try {
    const raw = localStorage.getItem(PAIR_KEY)
    const record = raw ? (JSON.parse(raw) as Pairing) : null
    return pairingUsable(record) ? record : null
  } catch {
    return null
  }
}

function savePairing(record: Pairing) {
  pairing = record
  paired = true
  try {
    localStorage.setItem(PAIR_KEY, JSON.stringify(record))
  } catch {
    /* private mode */
  }
  publish()
}

function clearPairing() {
  pairing = null
  paired = false
  try {
    localStorage.removeItem(PAIR_KEY)
  } catch {
    /* private mode */
  }
}

function loadOutbox(): Outbox {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY)
    const box = raw ? (JSON.parse(raw) as Outbox) : null
    const empty = emptyOutbox()
    if (!box) return empty
    for (const name of LINK_STORES) {
      if (box.known?.[name]) empty.known[name] = box.known[name]
      if (box.pending?.[name]) empty.pending[name] = box.pending[name]
    }
    return empty
  } catch {
    return emptyOutbox()
  }
}

function saveOutbox(box: Outbox) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(box))
  } catch {
    /* private mode */
  }
  publish()
}

function rememberSeen(snapshot: Snapshot) {
  seen = new Map()
  for (const name of LINK_STORES) {
    for (const row of rowsOf(snapshot, name)) {
      const id = recordId(name, row)
      if (id) seen.set(`${name}:${id}`, recordTime(row))
    }
  }
}

async function writeSnapshot(next: Snapshot) {
  if (!store) return
  applying = true
  try {
    await store.replace(next)
    rememberSeen(next)
  } finally {
    applying = false
  }
}

function snapshot(): Snapshot | null {
  return store?.current() ?? null
}

async function send(payload: unknown) {
  if (!channel || channel.readyState !== 'open' || !key) return
  const sealed = await sealMessage(key, payload)
  for (const part of chunkText(sealed)) channel.send(part)
}

async function pushOutbox() {
  if (pushing || role !== 'desktop' || !channel || channel.readyState !== 'open' || !key) return
  const box = loadOutbox()
  if (!outboxHas(box)) return
  pushing = true
  publish({ status: `Sending ${pendingCount(box)} ${pendingCount(box) === 1 ? 'change' : 'changes'} to your phone…` })
  try {
    for (const name of LINK_STORES) {
      for (const row of Object.values(box.pending[name])) {
        await send({ kind: 'put', store: name, record: row })
        const id = recordId(name, row)
        seen.set(`${name}:${id}`, recordTime(row))
      }
    }
  } finally {
    pushing = false
  }
}

function queueLocal(current: Snapshot) {
  if (role !== 'desktop' || !paired) return
  const box = loadOutbox()
  let changed = false
  for (const name of LINK_STORES) {
    for (const row of rowsOf(current, name)) {
      const id = recordId(name, row)
      if (!id) continue
      const time = recordTime(row)
      if (seen.get(`${name}:${id}`) === time) continue
      box.pending[name][id] = row
      changed = true
    }
  }
  if (!changed) return
  saveOutbox(box)
  void pushOutbox()
}

export function noteLocalSnapshot(current: Snapshot) {
  if (applying) return
  maybeOffer(current)
  queueLocal(current)
}

function maybeOffer(current?: Snapshot | null) {
  if (paired || !desktopNow()) return
  const onboarded = (current ?? snapshot())?.settings.onboarded
  if (!onboarded) return
  try {
    if (sessionStorage.getItem(OFFERED_KEY) === '1') return
    sessionStorage.setItem(OFFERED_KEY, '1')
  } catch {
    /* private mode */
  }
  void openDesktopQr()
}

async function applyPayload(payload: unknown) {
  if (!payload || typeof payload !== 'object') return
  const message = payload as { kind?: string; store?: string; id?: string; record?: Record<string, unknown>; updatedAt?: number; at?: number }
  lastPeer = Date.now()
  if (message.kind === 'ping') {
    if (!view.status.startsWith('Sending')) publish({ status: STATUS_SYNC })
    return
  }
  if (message.kind === 'saved' && role === 'desktop' && message.store && message.id) {
    const name = message.store as LinkStore
    if (!LINK_STORES.includes(name)) return
    const box = loadOutbox()
    if (box.pending[name][message.id]) {
      box.known[name][message.id] = 1
      delete box.pending[name][message.id]
      saveOutbox(box)
    }
    publish({ status: outboxHas(loadOutbox()) ? view.status : STATUS_SAVED })
    if (!outboxHas(loadOutbox())) publish({ status: STATUS_SYNC })
    return
  }
  if (message.kind === 'pair' && pairingUsable(message as Pairing)) {
    savePairing(message as Pairing)
    return
  }
  if (message.kind === 'unlink') {
    await unlink(false)
    return
  }
  if (message.kind === 'snapshot' && role === 'desktop') {
    const phone = message as unknown as Snapshot
    const local = snapshot()
    if (!local || !Array.isArray(phone.pillars) || !Array.isArray(phone.tasks)) return
    const merged = absorbPhoneSnapshot(local, phone, loadOutbox())
    saveOutbox(merged.box)
    await writeSnapshot(merged.snapshot)
    publish({ status: outboxHas(merged.box) ? `Sending ${pendingCount(merged.box)} changes to your phone…` : STATUS_SYNC, dialog: 'none' })
    void pushOutbox()
    return
  }
  if ((message.kind === 'put' || message.kind === 'delete') && message.store && LINK_STORES.includes(message.store as LinkStore)) {
    await applyRecord(message.kind, message.store as LinkStore, message.record, message.id, message.updatedAt)
  }
}

async function applyRecord(kind: 'put' | 'delete', name: LinkStore, record: Record<string, unknown> | undefined, id: string | undefined, deletedAt?: number) {
  const localSnap = snapshot()
  if (!localSnap || !role) return
  const next: Snapshot = {
    ...localSnap,
    pillars: localSnap.pillars.map((row) => ({ ...row })),
    goals: localSnap.goals.map((row) => ({ ...row })),
    identities: localSnap.identities.map((row) => ({ ...row })),
    routines: localSnap.routines.map((row) => ({ ...row, steps: row.steps.map((step) => ({ ...step })) })),
    tasks: localSnap.tasks.map((row) => ({ ...row })),
    notes: localSnap.notes.map((row) => ({ ...row })),
    completions: localSnap.completions.map((row) => ({ ...row })),
    weeks: localSnap.weeks.map((row) => ({ ...row })),
    settings: { ...localSnap.settings },
  }
  if (kind === 'delete') {
    const key = String(id ?? '')
    const local = rowsOf(next, name).find((row) => recordId(name, row) === key) ?? null
    if (!shouldDeleteLocal(local, deletedAt ?? Date.now())) return
    removeRow(next, name, key)
    seen.delete(`${name}:${key}`)
    await writeSnapshot(next)
    return
  }
  if (!record) return
  const key = recordId(name, record)
  const local = rowsOf(next, name).find((row) => recordId(name, row) === key) ?? null
  const choice = chooseRecord(local, record, role)
  if (role === 'phone') {
    if (choice.take && choice.record) {
      upsertRow(next, name, choice.record)
      seen.set(`${name}:${key}`, recordTime(choice.record))
      await writeSnapshot(next)
      await send({ kind: 'saved', store: name, id: key })
    } else if (local) {
      await send({ kind: 'put', store: name, record: local })
    }
    return
  }
  if (!choice.take || !choice.record) return
  upsertRow(next, name, choice.record)
  seen.set(`${name}:${key}`, recordTime(choice.record))
  const box = loadOutbox()
  if (box.pending[name][key]) {
    delete box.pending[name][key]
    box.known[name][key] = 1
    saveOutbox(box)
  }
  await writeSnapshot(next)
}

function shouldDeleteLocal(local: Record<string, unknown> | null, deletedAt: number): boolean {
  if (!role) return false
  return role === 'desktop' ? deletedAt >= recordTime(local) : deletedAt > recordTime(local)
}

async function onChannelData(raw: unknown) {
  const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw as ArrayBuffer)
  const sealed = collectChunk(chunks, text)
  if (!sealed || !key) return
  await applyPayload(await openMessage(key, sealed))
}

function stopTimers() {
  window.clearInterval(pollTimer)
  window.clearInterval(pingTimer)
  pollTimer = 0
  pingTimer = 0
}

function startTimers() {
  stopTimers()
  lastPeer = Date.now()
  pollTimer = window.setInterval(() => void poll(), 1200)
  pingTimer = window.setInterval(() => void heartbeat(), 20000)
}

async function poll() {
  const current = snapshot()
  if (!current || !channel || channel.readyState !== 'open' || !role) return
  for (const name of LINK_STORES) {
    const present = new Set<string>()
    for (const row of rowsOf(current, name)) {
      const id = recordId(name, row)
      if (!id) continue
      present.add(id)
      const stamp = recordTime(row)
      const keyName = `${name}:${id}`
      if (seen.get(keyName) === stamp) continue
      seen.set(keyName, stamp)
      if (role === 'desktop') {
        const box = loadOutbox()
        box.pending[name][id] = row
        saveOutbox(box)
      }
      await send({ kind: 'put', store: name, record: row })
    }
    for (const keyName of [...seen.keys()]) {
      if (!keyName.startsWith(`${name}:`)) continue
      const id = keyName.slice(name.length + 1)
      if (present.has(id)) continue
      seen.delete(keyName)
      await send({ kind: 'delete', store: name, id, updatedAt: Date.now() })
    }
  }
  if (role === 'desktop') await pushOutbox()
}

async function heartbeat() {
  await send({ kind: 'ping', at: Date.now() })
  if (Date.now() - lastPeer > 60000) publish({ status: role === 'desktop' ? STATUS_PHONE_AWAY : STATUS_DESK_AWAY })
}

function closePeer() {
  generation += 1
  stopTimers()
  window.clearInterval(roomTimer)
  roomTimer = 0
  const socket = ws
  const data = channel
  const peer = pc
  ws = null
  channel = null
  pc = null
  key = null
  role = ''
  chunks = new Map()
  try { data?.close() } catch { /* closed */ }
  try { peer?.close() } catch { /* closed */ }
  try { socket?.close() } catch { /* closed */ }
}

function bindChannel(next: RTCDataChannel, nextRole: 'phone' | 'desktop', cryptoKey: CryptoKey) {
  channel = next
  role = nextRole
  key = cryptoKey
  let inbound = Promise.resolve()
  next.onmessage = (event) => {
    inbound = inbound.then(() => onChannelData(event.data)).catch(() => publish({ error: 'A sync message could not be read.' }))
  }
  next.onclose = () => {
    if (channel !== next) return
    stopTimers()
    channel = null
    try { pc?.close() } catch { /* closed */ }
    pc = null
    if (paired && pairing) {
      publish({ status: STATUS_RECONNECT })
      window.setTimeout(() => void reconnect(), 800)
      return
    }
    role = ''
    publish({ status: STATUS_UNLINKED })
  }
  const opened = () => {
    if (channel !== next) return
    lastPeer = Date.now()
    if (nextRole === 'phone') {
      void (async () => {
        if (!pairing) savePairing(createPairing())
        if (pairing) await send({ kind: 'pair', ...pairing })
        const current = snapshot()
        if (current) {
          rememberSeen(current)
          await send({ kind: 'snapshot', ...current })
        }
        startTimers()
        publish({ status: STATUS_SYNC, dialog: 'none', error: '' })
      })()
      return
    }
    startTimers()
    publish({ status: STATUS_SYNC, dialog: 'none', error: '' })
  }
  next.onopen = opened
  if (next.readyState === 'open') opened()
}

function wirePeer(peer: RTCPeerConnection, socket: WebSocket, nextRole: 'phone' | 'desktop') {
  const pending: RTCIceCandidateInit[] = []
  let remote = false
  const flush = async () => {
    if (!remote) return
    while (pending.length) {
      const candidate = pending.shift()
      if (candidate) {
        try { await peer.addIceCandidate(candidate) } catch { /* late candidate */ }
      }
    }
  }
  peer.onicecandidate = (event) => {
    if (!event.candidate || socket.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify({ t: 'ice', candidate: event.candidate.toJSON() }))
  }
  socket.addEventListener('message', (event) => {
    void (async () => {
      let message: { t?: string; sdp?: string; candidate?: RTCIceCandidateInit | null }
      try { message = JSON.parse(String(event.data)) } catch { return }
      if (message.t === 'offer' && nextRole === 'phone' && message.sdp) {
        await peer.setRemoteDescription({ type: 'offer', sdp: message.sdp })
        remote = true
        const answer = await peer.createAnswer()
        await peer.setLocalDescription(answer)
        if (socket.readyState === WebSocket.OPEN && peer.localDescription) {
          socket.send(JSON.stringify({ t: 'answer', sdp: peer.localDescription.sdp }))
        }
        await flush()
      } else if (message.t === 'answer' && nextRole === 'desktop' && message.sdp) {
        await peer.setRemoteDescription({ type: 'answer', sdp: message.sdp })
        remote = true
        await flush()
      } else if (message.t === 'ice' && message.candidate) {
        pending.push(message.candidate)
        await flush()
      }
    })()
  })
}

function connectSocket(room: string, persist: boolean): Promise<WebSocket> {
  const url = relayWebSocket(activeRelay(), room, persist)
  if (!url) return Promise.reject(new Error('Linking is not set up on this copy yet.'))
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    const fail = () => reject(new Error('Could not connect directly. Put the phone and this computer on the same Wi-Fi, then try again.'))
    const timer = window.setTimeout(() => {
      try { socket.close() } catch { /* closing */ }
      fail()
    }, 20000)
    socket.onerror = () => fail()
    socket.onopen = () => {
      window.clearTimeout(timer)
      resolve(socket)
    }
    socket.onclose = () => {
      window.clearTimeout(timer)
      if (ws === socket && paired && pairing) {
        ws = null
        publish({ status: STATUS_RECONNECT })
        window.setTimeout(() => void reconnect(), 800)
      }
    }
    ws = socket
  })
}

async function handshake(socket: WebSocket, nextRole: 'phone' | 'desktop', password: string, gen: number): Promise<CryptoKey> {
  const spake = await beginSpake(nextRole, password)
  let step: Awaited<ReturnType<typeof spake.finish>> | null = null
  let queued = ''
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => finish(new Error('The phone and computer did not finish linking. Try a new code.')), 20000)
    const sendPoint = () => {
      if (socket.readyState !== WebSocket.OPEN) return
      socket.send(JSON.stringify({ t: 'pake', p: spake.point }))
      if (step) socket.send(JSON.stringify({ t: 'mac', m: step.confirm }))
    }
    const timerPoint = window.setInterval(sendPoint, 400)
    function finish(error: Error | null, result?: CryptoKey) {
      window.clearTimeout(timer)
      window.clearInterval(timerPoint)
      socket.removeEventListener('message', onMessage)
      if (gen !== generation) reject(new Error('replaced'))
      else if (error) reject(error)
      else if (result) resolve(result)
    }
    async function takeMac(mac: string) {
      if (!step || !step.matches(mac)) throw new Error("That code didn't match. Look at the computer for a new one.")
      finish(null, await importLinkKey(step.aes))
    }
    function onMessage(event: MessageEvent) {
      void (async () => {
        if (gen !== generation) return
        let message: { t?: string; p?: string; m?: string }
        try { message = JSON.parse(String(event.data)) } catch { return }
        try {
          if (message.t === 'pake' && message.p && !step) {
            step = await spake.finish(message.p)
            if (queued) await takeMac(queued)
            else sendPoint()
          } else if (message.t === 'mac' && message.m) {
            if (!step) queued = message.m
            else await takeMac(message.m)
          }
        } catch (error) {
          finish(error instanceof Error ? error : new Error("That code didn't match. Look at the computer for a new one."))
        }
      })()
    }
    socket.addEventListener('message', onMessage)
    sendPoint()
  })
}

async function openDesktopChannel(socket: WebSocket, cryptoKey: CryptoKey, gen: number) {
  const peer = new RTCPeerConnection(ICE)
  pc = peer
  const data = peer.createDataChannel('routinejot')
  bindChannel(data, 'desktop', cryptoKey)
  wirePeer(peer, socket, 'desktop')
  const offer = await peer.createOffer()
  if (gen !== generation) return
  await peer.setLocalDescription(offer)
  const sendOffer = () => {
    if (socket.readyState !== WebSocket.OPEN || !peer.localDescription) return
    socket.send(JSON.stringify({ t: 'offer', sdp: peer.localDescription.sdp }))
  }
  sendOffer()
  const repeat = window.setInterval(sendOffer, 1000)
  data.addEventListener('open', () => window.clearInterval(repeat))
  window.setTimeout(() => window.clearInterval(repeat), 20000)
}

export async function openDesktopQr() {
  if (paired) {
    publish({ error: 'This computer is already linked to the phone.' })
    return
  }
  publish({ dialog: 'qr', error: '', countdown: 'Connecting…' })
  await rotateDesktop()
}

async function rotateDesktop() {
  const gen = ++generation
  closePeer()
  generation = gen
  const code = randomPairCode()
  const room = await roomFromCode(code)
  const expiresAt = Date.now() + ROOM_TTL_MS
  const QRCode = (await import('qrcode')).default as { toDataURL: (text: string, opts: object) => Promise<string> }
  const qr = await QRCode.toDataURL(encodePairingQr(code, expiresAt), { margin: 1, width: 320, errorCorrectionLevel: 'M' })
  if (gen !== generation) return
  publish({ qr, code: formatPairCode(code), dialog: 'qr', error: '' })
  window.clearInterval(roomTimer)
  const born = Date.now()
  const delay = refreshDelay(ROOM_TTL_MS)
  const tick = () => {
    if (gen !== generation || paired) return
    const left = born + delay - Date.now()
    publish({ countdown: left <= 0 ? 'Refreshing code…' : formatRefreshCountdown(left) })
    if (left <= 0) {
      window.clearInterval(roomTimer)
      void rotateDesktop()
    }
  }
  tick()
  roomTimer = window.setInterval(tick, 250)
  let socket: WebSocket
  try {
    socket = await connectSocket(room, false)
  } catch (error) {
    if (gen === generation) publish({ error: error instanceof Error ? error.message : 'Could not open the link.' })
    return
  }
  if (gen !== generation) {
    try { socket.close() } catch { /* replaced */ }
    return
  }
  try {
    const cryptoKey = await handshake(socket, 'desktop', code, gen)
    if (gen !== generation) return
    await openDesktopChannel(socket, cryptoKey, gen)
    publish({ status: STATUS_WAITING })
  } catch (error) {
    if (gen === generation) publish({ error: error instanceof Error ? error.message : "That code didn't match." })
  }
}

export function openPhoneLink() {
  publish({ dialog: 'scan', error: '', foundCode: '' })
}

export function showManualEntry() {
  publish({ dialog: 'scan', error: '' })
}

export async function usePairCode(text: string) {
  const parsed = parsePairing(text)
  if (!parsed.ok) {
    const reason = parsed.reason === 'expired' ? 'That code expired. Look at the computer for a new one.' : parsed.reason === 'old' ? 'That code is from a different app.' : 'That is not a RoutineJot code.'
    publish({ error: reason })
    return
  }
  publish({ dialog: 'confirm', foundCode: parsed.code, error: '' })
}

export async function confirmPhoneLink() {
  const code = view.foundCode
  publish({ dialog: 'none', status: 'Connecting to the computer…' })
  await connectPhone(code)
}

async function connectPhone(code: string) {
  const gen = ++generation
  closePeer()
  generation = gen
  role = 'phone'
  try {
    const room = await roomFromCode(code)
    const socket = await connectSocket(room, false)
    if (gen !== generation) return
    const cryptoKey = await handshake(socket, 'phone', code, gen)
    if (gen !== generation) return
    const peer = new RTCPeerConnection(ICE)
    pc = peer
    peer.ondatachannel = (event) => bindChannel(event.channel, 'phone', cryptoKey)
    wirePeer(peer, socket, 'phone')
  } catch (error) {
    publish({ error: error instanceof Error ? error.message : 'Could not connect to the computer.', status: '' })
  }
}

async function reconnect() {
  if (!pairing || !paired) return
  const gen = ++generation
  const nextRole = desktopNow() ? 'desktop' : 'phone'
  try {
    const room = await persistentRoom(pairing.secret)
    const socket = await connectSocket(room, true)
    if (gen !== generation) return
    const cryptoKey = await handshake(socket, nextRole, pairing.secret, gen)
    if (gen !== generation) return
    if (nextRole === 'desktop') await openDesktopChannel(socket, cryptoKey, gen)
    else {
      const peer = new RTCPeerConnection(ICE)
      pc = peer
      peer.ondatachannel = (event) => bindChannel(event.channel, 'phone', cryptoKey)
      wirePeer(peer, socket, 'phone')
    }
  } catch {
    if (gen === generation && paired) {
      publish({ status: STATUS_RECONNECT })
      window.setTimeout(() => void reconnect(), 1500)
    }
  }
}

export async function unlink(tellPeer = true) {
  if (tellPeer) {
    try { await send({ kind: 'unlink' }) } catch { /* already closed */ }
  }
  clearPairing()
  closePeer()
  publish({ status: STATUS_UNLINKED, dialog: 'none', error: '', qr: '', code: '' })
}

export function closeLinkDialog() {
  if (!paired && view.dialog === 'qr') {
    closePeer()
  }
  publish({ dialog: 'none' })
}

export function bootLink() {
  if (booted) return
  booted = true
  publish({ desktop: desktopNow() })
  const record = loadPairing()
  if (record) {
    savePairing(record)
    publish({ status: STATUS_RECONNECT })
    void reconnect()
    return
  }
  maybeOffer()
}

export function refreshDesktopCode() {
  if (view.dialog === 'qr' && !paired) void rotateDesktop()
}
