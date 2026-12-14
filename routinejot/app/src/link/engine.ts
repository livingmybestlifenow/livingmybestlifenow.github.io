import type { Snapshot } from '../types'
import { clearOutbox, clearPairing, emptyOutbox, loadOutbox, loadPairing, loadStamps, loadTombs, saveOutbox, savePairing, saveStamps, saveTombs, type Outbox } from './books'
import { applyOne, diffLocal, mergeSides, snapshotPayload, stampKey, type Change, type Collection, type Role, type StampBook, type Tomb } from './merge'
import { beginSpake } from './pake'
import { qrDataUrl, readQrPixels } from './qr'
import {
  LINK_WAIT_MS,
  MISMATCH_TEXT,
  REACH_TEXT,
  ROOM_TTL_MS,
  STATUS_DESK_AWAY,
  STATUS_PHONE_AWAY,
  STATUS_RECONNECT,
  STATUS_SYNC,
  STATUS_UNLINKED,
  STATUS_WAITING,
  WIFI_TEXT,
  activeRelay,
  createPairing,
  encodePairingQr,
  formatPairCode,
  formatRefreshCountdown,
  importLinkKey,
  isDesktopClient,
  pairingUsable,
  parsePairing,
  parseReason,
  persistentRoom,
  randomPairCode,
  refreshDelay,
  relayWebSocket,
  roomFromCode,
  type Pairing,
  chunkText,
  collectChunk,
  openMessage,
  sealMessage,
} from './protocol'

export type LinkDialog = 'none' | 'code' | 'scan' | 'confirm'

export type LinkView = {
  role: Role
  paired: boolean
  phase: 'idle' | 'code' | 'scan' | 'confirm' | 'connecting' | 'linked' | 'reconnecting'
  dialog: LinkDialog
  status: string
  qrUrl: string
  code: string
  countdown: string
  error: string
  foundEnding: string
  manual: boolean
}

type Signal = { t?: string; sdp?: string; candidate?: RTCIceCandidateInit | null; p?: string; m?: string }

type Hooks = {
  read: () => Snapshot
  applySynced: (job: (local: Snapshot) => Snapshot | null) => Promise<void>
}

const ICE: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }

function detectRole(): Role {
  if (typeof navigator === 'undefined') return 'phone'
  return isDesktopClient({
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    maxTouchPoints: navigator.maxTouchPoints || 0,
  })
    ? 'desktop'
    : 'phone'
}

function changeMessage(change: Change) {
  if (change.op === 'delete') return { kind: 'delete', store: change.store, id: change.id, at: change.at }
  return { kind: 'put', store: change.store, id: change.id, at: change.at, record: change.record }
}

function cameraMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera access is blocked. Allow the camera in the browser’s site settings, or type the code.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'No usable camera was found on this device. Type the code instead.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'The camera is busy in another app. Close it, or type the code.'
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'The camera needs a secure page (https). Type the code, or open the installed app.'
  }
  return 'The camera could not be opened. Type the code instead.'
}

function frameHasDetail(image: ImageData | null): boolean {
  const data = image?.data
  if (!data || data.length < 64) return false
  const base = data[0] ?? 0
  let samples = 0
  let differ = 0
  for (let i = 0; i < data.length; i += 64) {
    samples += 1
    if (Math.abs((data[i] ?? 0) - base) > 18 || Math.abs((data[i + 1] ?? 0) - base) > 18 || Math.abs((data[i + 2] ?? 0) - base) > 18) differ += 1
  }
  return samples > 8 && differ / samples > 0.04
}

export class LinkEngine {
  readonly role: Role
  private pairing: Pairing | null
  private stamps: StampBook
  private tombs: Tomb[]
  private outbox: Outbox
  private baseline: Snapshot | null = null
  private quiet = false
  private hooks: Hooks | null = null
  private started = false
  private generation = 0
  private codeGen = 0
  private ws: WebSocket | null = null
  private pc: RTCPeerConnection | null = null
  private channel: RTCDataChannel | null = null
  private key: CryptoKey | null = null
  private chunks = new Map<string, { n: number; parts: string[] }>()
  private onSignal: ((message: Signal) => void) | null = null
  private candidates: RTCIceCandidateInit[] = []
  private iceQueue: RTCIceCandidateInit[] = []
  private remoteDesc = false
  private answered = false
  private localSdp = ''
  private announced = false
  private born = 0
  private burnNote = ''
  private pendingCode = ''
  private lastPeer = 0
  private backoff = 1000
  private video: HTMLVideoElement | null = null
  private stream: MediaStream | null = null
  private scanStop = false
  private roomTimer = 0
  private offerTimer = 0
  private reconnectTimer = 0
  private pingTimer = 0
  private wsPingTimer = 0
  private doneTimer = 0
  private view: LinkView
  private listeners = new Set<(view: LinkView) => void>()

  constructor() {
    this.role = detectRole()
    const stored = loadPairing()
    this.pairing = stored && (this.role === 'phone' || pairingUsable(stored, Date.now(), true)) ? stored : null
    if (stored && !this.pairing) clearPairing()
    this.stamps = loadStamps()
    this.tombs = loadTombs()
    this.outbox = loadOutbox()
    this.view = {
      role: this.role,
      paired: Boolean(this.pairing),
      phase: this.pairing ? 'reconnecting' : 'idle',
      dialog: 'none',
      status: this.pairing ? STATUS_RECONNECT : '',
      qrUrl: '',
      code: '',
      countdown: '',
      error: '',
      foundEnding: '',
      manual: false,
    }
  }

  subscribe(listener: (view: LinkView) => void): () => void {
    this.listeners.add(listener)
    listener(this.view)
    return () => this.listeners.delete(listener)
  }

  snapshot(): LinkView {
    return this.view
  }

  setHooks(hooks: Hooks) {
    this.hooks = hooks
  }

  setVideo(node: HTMLVideoElement | null) {
    this.video = node
    if (node && this.view.dialog === 'scan' && !this.view.manual && !this.stream) void this.startCamera()
  }

  observe(snapshot: Snapshot) {
    if (this.quiet) {
      this.quiet = false
      this.baseline = snapshot
      return
    }
    const diff = diffLocal(this.baseline, snapshot, this.stamps, this.tombs, Date.now())
    this.baseline = snapshot
    this.stamps = diff.stamps
    this.tombs = diff.tombs
    saveStamps(this.stamps)
    saveTombs(this.tombs)
    if (!diff.changes.length || !this.pairing) return
    if (this.role === 'desktop') {
      for (const change of diff.changes) this.queueOutbox(change)
      void this.flushOutbound()
    } else if (this.channel?.readyState === 'open') {
      for (const change of diff.changes) void this.send(changeMessage(change))
    }
  }

  start() {
    if (this.started) return
    this.started = true
    const wake = () => {
      if (document.visibilityState === 'hidden') return
      this.wake()
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', () => this.wake())
    window.addEventListener('pageshow', wake)
    window.addEventListener('focus', wake)
    if (this.pairing) {
      void this.reconnect()
      return
    }
    if (this.role === 'desktop') {
      try {
        if (sessionStorage.getItem('routinejot-link-offered') === '1') return
        sessionStorage.setItem('routinejot-link-offered', '1')
      } catch {
        /* private mode still shows the code once */
      }
      void this.openCode()
    }
  }

  async openCode() {
    if (this.role !== 'desktop') return
    if (this.pairing) {
      this.patch({ dialog: 'none', paired: true, status: this.view.status || STATUS_SYNC })
      return
    }
    if (this.view.dialog === 'code') return
    this.patch({ dialog: 'code', phase: 'code', error: '', manual: false })
    await this.startCodeRoom()
  }

  closeDialog() {
    const linked = Boolean(this.pairing) || this.channel?.readyState === 'open'
    this.scanStop = true
    this.stopCamera()
    this.patch({ dialog: 'none', manual: false, foundEnding: '', code: '', qrUrl: '', countdown: '' })
    if (!linked) this.stopCodeRoom()
  }

  async newCode() {
    if (this.pairing || this.channel?.readyState === 'open') return
    this.burnNote = ''
    await this.startCodeRoom()
  }

  openScan() {
    if (this.role !== 'phone') return
    if (this.pairing) return
    this.scanStop = false
    this.pendingCode = ''
    this.patch({ dialog: 'scan', phase: 'scan', error: '', manual: false, foundEnding: '' })
    void this.startCamera()
  }

  showManual() {
    this.scanStop = true
    this.stopCamera()
    this.patch({ manual: true, dialog: 'scan' })
  }

  submitCode(text: string) {
    const parsed = parsePairing(text)
    if (!parsed.ok) {
      this.patch({ error: parseReason(parsed) })
      return
    }
    this.pendingCode = parsed.code
    this.scanStop = true
    this.stopCamera()
    this.patch({
      dialog: 'confirm',
      phase: 'confirm',
      foundEnding: formatPairCode(parsed.code).replace('-', '').slice(-4),
      error: '',
    })
  }

  cancelConfirm() {
    this.pendingCode = ''
    this.patch({ dialog: 'scan', phase: 'scan', foundEnding: '', manual: true })
  }

  confirmLink() {
    const code = this.pendingCode
    if (!code) return
    this.pendingCode = ''
    this.patch({ dialog: 'none', phase: 'connecting', status: 'Connecting to the computer…', error: '' })
    void this.connectCode(code)
  }

  async unlink() {
    await this.finishUnlink(true)
  }

  private async finishUnlink(tell: boolean) {
    if (tell && this.channel?.readyState === 'open') {
      try {
        await this.send({ kind: 'unlink' })
      } catch {
        /* the other side drops the link when the socket closes */
      }
    }
    this.pairing = null
    clearPairing()
    this.outbox = emptyOutbox()
    clearOutbox()
    this.stopAll()
    this.patch({
      paired: false,
      phase: 'idle',
      dialog: 'none',
      status: STATUS_UNLINKED,
      qrUrl: '',
      code: '',
      countdown: '',
      error: '',
      foundEnding: '',
      manual: false,
    })
  }

  private patch(partial: Partial<LinkView>) {
    this.view = { ...this.view, ...partial }
    for (const listener of this.listeners) listener(this.view)
  }

  private relay(): string {
    let stored = ''
    try {
      stored = localStorage.getItem('routinejot-relay') || ''
    } catch {
      stored = ''
    }
    return activeRelay(location.hostname, stored)
  }

  private ttl(): number {
    if (location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return ROOM_TTL_MS
    let raw = 0
    try {
      raw = Number(localStorage.getItem('routinejot-room-ttl') || '')
    } catch {
      raw = 0
    }
    if (Number.isFinite(raw) && raw >= 1500 && raw <= ROOM_TTL_MS) return raw
    return ROOM_TTL_MS
  }

  private stopAll() {
    this.generation += 1
    this.codeGen += 1
    this.scanStop = true
    window.clearInterval(this.roomTimer)
    window.clearInterval(this.offerTimer)
    window.clearInterval(this.pingTimer)
    window.clearInterval(this.wsPingTimer)
    window.clearTimeout(this.reconnectTimer)
    window.clearTimeout(this.doneTimer)
    this.stopCamera()
    this.dropSocket()
    this.announced = false
    this.key = null
  }

  private stopCodeRoom() {
    this.codeGen += 1
    window.clearInterval(this.roomTimer)
    window.clearInterval(this.offerTimer)
    if (!this.pairing) this.dropSocket()
  }

  private dropSocket() {
    const ws = this.ws
    const pc = this.pc
    const channel = this.channel
    this.ws = null
    this.pc = null
    this.channel = null
    this.onSignal = null
    try { channel?.close() } catch { /* already closed */ }
    try { pc?.close() } catch { /* already closed */ }
    try { ws?.close() } catch { /* already closed */ }
  }

  private stopCamera() {
    this.scanStop = true
    const stream = this.stream
    this.stream = null
    if (this.video) this.video.srcObject = null
    stream?.getTracks().forEach((track) => track.stop())
  }

  private wake() {
    if (!this.pairing) return
    if (this.channel?.readyState === 'open') {
      this.patch({ phase: 'linked', status: STATUS_SYNC, paired: true })
      return
    }
    this.backoff = 1000
    this.patch({ phase: 'reconnecting', status: STATUS_RECONNECT, paired: true })
    this.scheduleReconnect(400)
  }

  private scheduleReconnect(delay: number) {
    if (!this.pairing) return
    window.clearTimeout(this.reconnectTimer)
    this.reconnectTimer = window.setTimeout(() => {
      void this.reconnect()
    }, delay)
    this.backoff = Math.min(30_000, Math.max(1000, this.backoff * 2))
  }

  private async reconnect() {
    const pairing = this.pairing
    if (!pairing) return
    if (this.channel?.readyState === 'open') return
    const gen = ++this.generation
    this.dropSocket()
    this.announced = false
    this.answered = false
    this.candidates = []
    this.iceQueue = []
    this.remoteDesc = false
    this.localSdp = ''
    try {
      const room = await persistentRoom(pairing.secret)
      if (gen !== this.generation || this.pairing !== pairing) return
      const ws = await this.connectSocket(room, true)
      if (gen !== this.generation || this.pairing !== pairing) {
        ws.close()
        return
      }
      this.ws = ws
      this.watchClose(ws, gen)
      const aes = await this.handshake(ws, this.role, pairing.secret, () => gen === this.generation && this.pairing === pairing)
      if (gen !== this.generation || this.pairing !== pairing) return
      this.key = await importLinkKey(aes)
      await this.negotiate(ws, () => gen === this.generation && this.pairing === pairing)
    } catch {
      if (gen === this.generation && this.pairing) {
        this.patch({ phase: 'reconnecting', status: STATUS_RECONNECT, paired: true })
        this.scheduleReconnect(this.backoff)
      }
    }
  }

  private async startCodeRoom() {
    const gen = ++this.codeGen
    this.generation += 1
    const aliveGen = this.generation
    this.dropSocket()
    this.announced = false
    this.key = null
    this.patch({ dialog: 'code', phase: 'code', code: '', qrUrl: '', countdown: 'Preparing a code…', error: '', status: STATUS_WAITING })
    const code = randomPairCode()
    const room = await roomFromCode(code)
    if (gen !== this.codeGen) return
    const expiresAt = Date.now() + this.ttl()
    let qrUrl = ''
    try {
      qrUrl = await qrDataUrl(encodePairingQr(code, expiresAt))
    } catch {
      qrUrl = ''
    }
    if (gen !== this.codeGen) return
    let ws: WebSocket
    try {
      ws = await this.connectSocket(room, false)
    } catch (error) {
      if (gen === this.codeGen) this.patch({ error: error instanceof Error ? error.message : WIFI_TEXT, countdown: '' })
      return
    }
    if (gen !== this.codeGen) {
      ws.close()
      return
    }
    this.ws = ws
    this.watchClose(ws, aliveGen)
    this.born = Date.now()
    this.patch({
      dialog: 'code',
      phase: 'code',
      code: formatPairCode(code),
      qrUrl,
      countdown: formatRefreshCountdown(refreshDelay(this.ttl())),
      error: this.burnNote,
      status: STATUS_WAITING,
    })
    this.burnNote = ''
    this.startCountdown(gen)
    try {
      const aes = await this.handshake(ws, 'desktop', code, () => gen === this.codeGen)
      if (gen !== this.codeGen) return
      this.key = await importLinkKey(aes)
      await this.negotiate(ws, () => gen === this.codeGen)
    } catch (error) {
      if (gen !== this.codeGen) return
      const message = error instanceof Error ? error.message : MISMATCH_TEXT
      if (message === MISMATCH_TEXT) {
        this.burnNote = "That code didn't match. A new code is ready."
        await this.startCodeRoom()
        return
      }
      this.patch({ error: message })
    }
  }

  private startCountdown(gen: number) {
    window.clearInterval(this.roomTimer)
    const delay = refreshDelay(this.ttl())
    const tick = () => {
      if (gen !== this.codeGen || this.pairing) return
      const left = this.born + delay - Date.now()
      this.patch({ countdown: left <= 0 ? 'Refreshing code…' : formatRefreshCountdown(left) })
      if (left <= 0) {
        window.clearInterval(this.roomTimer)
        void this.startCodeRoom()
      }
    }
    tick()
    this.roomTimer = window.setInterval(tick, 250)
  }

  private async connectCode(code: string) {
    const gen = ++this.generation
    this.codeGen += 1
    this.dropSocket()
    this.announced = false
    try {
      const room = await roomFromCode(code)
      const ws = await this.connectSocket(room, false)
      if (gen !== this.generation) {
        ws.close()
        return
      }
      this.ws = ws
      this.watchClose(ws, gen)
      const aes = await this.handshake(ws, 'phone', code, () => gen === this.generation)
      if (gen !== this.generation) return
      this.key = await importLinkKey(aes)
      await this.negotiate(ws, () => gen === this.generation)
      await this.waitForChannel(gen)
    } catch (error) {
      if (gen !== this.generation) return
      const message = error instanceof Error ? error.message : REACH_TEXT
      this.patch({ phase: 'idle', status: message, error: message })
    }
  }

  private waitForChannel(gen: number): Promise<void> {
    if (this.channel?.readyState === 'open') return Promise.resolve()
    return new Promise((resolve, reject) => {
      let settled = false
      const finish = (error: Error | null) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        window.clearInterval(tick)
        if (error) reject(error)
        else resolve()
      }
      const timer = window.setTimeout(() => finish(new Error(REACH_TEXT)), LINK_WAIT_MS)
      const tick = window.setInterval(() => {
        if (gen !== this.generation) finish(new Error('replaced'))
        else if (this.channel?.readyState === 'open') finish(null)
        else if (!this.ws || this.ws.readyState !== WebSocket.OPEN) finish(new Error(REACH_TEXT))
      }, 200)
    })
  }

  private connectSocket(room: string, persist: boolean): Promise<WebSocket> {
    const url = relayWebSocket(this.relay(), room, persist)
    const failText = this.role === 'phone' ? REACH_TEXT : WIFI_TEXT
    if (!url) return Promise.reject(new Error('The link is not set up on this copy yet.'))
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url)
      let settled = false
      const timer = window.setTimeout(() => {
        try { ws.close() } catch { /* closing */ }
        fail()
      }, LINK_WAIT_MS)
      const fail = () => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        reject(new Error(failText))
      }
      ws.onerror = () => fail()
      ws.onopen = () => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        resolve(ws)
      }
      ws.onclose = () => {
        if (!settled) fail()
      }
    })
  }

  private watchClose(ws: WebSocket, gen: number) {
    ws.addEventListener('close', () => {
      if (this.ws !== ws || gen !== this.generation || !this.pairing) return
      this.ws = null
      this.patch({ phase: 'reconnecting', status: STATUS_RECONNECT, paired: true })
      try { this.channel?.close() } catch { /* the channel close schedules the rejoin */ }
      if (!this.channel) this.scheduleReconnect(300)
    })
  }

  private bindMessages(ws: WebSocket) {
    ws.onmessage = (event) => {
      let message: Signal | null = null
      try {
        message = JSON.parse(String(event.data)) as Signal
      } catch {
        return
      }
      if (!message || message.t === 'pong' || message.t === 'ping') return
      this.onSignal?.(message)
    }
  }

  private handshake(ws: WebSocket, role: Role, password: string, alive: () => boolean): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      void beginSpake(role, password).then((spake: { point: string; finish: (peer: string) => Promise<{ confirm: string; aes: Uint8Array; matches: (mac: string) => boolean }> }) => {
        let step: { confirm: string; aes: Uint8Array; matches: (mac: string) => boolean } | null = null
        let queued = ''
        let done = false
        const timer = window.setTimeout(() => finish(new Error(role === 'phone' ? REACH_TEXT : WIFI_TEXT)), LINK_WAIT_MS)
        const sendPoint = () => {
          if (done || !alive() || ws.readyState !== WebSocket.OPEN) return
          ws.send(JSON.stringify({ t: 'pake', p: spake.point }))
          if (step) ws.send(JSON.stringify({ t: 'mac', m: step.confirm }))
        }
        const interval = window.setInterval(sendPoint, 400)
        const finish = (error?: Error, aes?: Uint8Array) => {
          if (done) return
          done = true
          window.clearTimeout(timer)
          window.clearInterval(interval)
          if (!alive()) {
            reject(new Error('replaced'))
            return
          }
          if (error) reject(error)
          else if (aes) resolve(aes)
          else reject(new Error(MISMATCH_TEXT))
        }
        const takeMac = (mac: string) => {
          if (!step || done) return
          if (!step.matches(mac)) {
            finish(new Error(MISMATCH_TEXT))
            return
          }
          finish(undefined, step.aes)
        }
        this.onSignal = (message) => {
          if (done || !alive()) return
          if (message.t === 'offer' || message.t === 'answer' || message.t === 'ice') return
          if (message.t === 'pake' && typeof message.p === 'string' && !step) {
            void spake.finish(message.p).then((next) => {
              step = next
              if (queued) takeMac(queued)
              else sendPoint()
            }).catch(() => finish(new Error(MISMATCH_TEXT)))
            return
          }
          if (message.t === 'mac' && typeof message.m === 'string') {
            if (!step) queued = message.m
            else takeMac(message.m)
          }
        }
        this.bindMessages(ws)
        sendPoint()
      }).catch((error: unknown) => {
        reject(error instanceof Error ? error : new Error(MISMATCH_TEXT))
      })
    })
  }

  private async negotiate(ws: WebSocket, alive: () => boolean) {
    const pc = new RTCPeerConnection(ICE)
    this.pc = pc
    this.answered = false
    this.remoteDesc = false
    this.candidates = []
    this.iceQueue = []
    this.localSdp = ''
    pc.onicecandidate = (event) => {
      if (this.pc !== pc || !event.candidate || !alive()) return
      const json = event.candidate.toJSON()
      if (this.role === 'desktop') this.candidates.push(json)
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'ice', candidate: json }))
    }
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc || !alive()) return
      if (pc.connectionState === 'failed') this.scheduleReconnect(this.backoff)
    }
    this.onSignal = (message) => {
      void this.acceptSignal(pc, ws, message, alive)
    }
    this.bindMessages(ws)
    if (this.role === 'desktop') {
      const channel = pc.createDataChannel('routinejot')
      this.bindChannel(channel)
      const offer = await pc.createOffer()
      if (!alive() || this.pc !== pc) return
      await pc.setLocalDescription(offer)
      this.localSdp = pc.localDescription?.sdp || ''
      this.sendOffer(ws)
      window.clearInterval(this.offerTimer)
      this.offerTimer = window.setInterval(() => {
        if (!alive() || this.answered) {
          window.clearInterval(this.offerTimer)
          return
        }
        this.sendOffer(ws)
      }, 1000)
    } else {
      pc.ondatachannel = (event) => {
        if (this.pc !== pc) return
        this.bindChannel(event.channel)
      }
    }
  }

  private sendOffer(ws: WebSocket) {
    if (!ws || ws.readyState !== WebSocket.OPEN || !this.localSdp || this.answered) return
    ws.send(JSON.stringify({ t: 'offer', sdp: this.localSdp }))
    for (const candidate of this.candidates) ws.send(JSON.stringify({ t: 'ice', candidate }))
  }

  private async acceptSignal(pc: RTCPeerConnection, ws: WebSocket, message: Signal, alive: () => boolean) {
    if (this.pc !== pc || !alive()) return
    try {
      if (message.t === 'offer' && this.role === 'phone' && typeof message.sdp === 'string') {
        if (this.answered) return
        await pc.setRemoteDescription({ type: 'offer', sdp: message.sdp })
        this.remoteDesc = true
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'answer', sdp: pc.localDescription?.sdp || '' }))
        this.answered = true
        await this.flushIce(pc)
      } else if (message.t === 'answer' && this.role === 'desktop' && typeof message.sdp === 'string') {
        if (this.answered) return
        await pc.setRemoteDescription({ type: 'answer', sdp: message.sdp })
        this.remoteDesc = true
        this.answered = true
        window.clearInterval(this.offerTimer)
        await this.flushIce(pc)
      } else if (message.t === 'ice' && message.candidate) {
        this.iceQueue.push(message.candidate)
        await this.flushIce(pc)
      }
    } catch {
      /* a repeated answer can arrive while the first one is applied */
    }
  }

  private async flushIce(pc: RTCPeerConnection) {
    if (!this.remoteDesc) return
    while (this.iceQueue.length) {
      const candidate = this.iceQueue.shift()
      if (!candidate) continue
      try {
        await pc.addIceCandidate(candidate)
      } catch {
        /* a late candidate can miss */
      }
    }
  }

  private bindChannel(channel: RTCDataChannel) {
    this.channel = channel
    let chain = Promise.resolve()
    channel.onmessage = (event) => {
      const data = typeof event.data === 'string' ? event.data : ''
      chain = chain.then(() => this.onChannelData(data)).catch(() => {
        this.patch({ error: 'A sync message could not be read.' })
      })
    }
    channel.onclose = () => {
      if (this.channel !== channel) return
      this.channel = null
      this.stopHeartbeats()
      if (this.pairing) {
        this.patch({ phase: 'reconnecting', status: STATUS_RECONNECT, paired: true })
        this.scheduleReconnect(1000)
      }
    }
    const opened = () => {
      void this.onOpen()
    }
    channel.onopen = opened
    if (channel.readyState === 'open') opened()
  }

  private async onOpen() {
    if (this.announced) return
    this.announced = true
    this.lastPeer = Date.now()
    this.backoff = 1000
    window.clearInterval(this.roomTimer)
    window.clearInterval(this.offerTimer)
    if (this.role === 'phone') {
      if (!this.pairing) {
        this.pairing = createPairing()
        savePairing(this.pairing)
      }
      const snap = this.hooks?.read()
      await this.send({ kind: 'pair', ...this.pairing })
      if (snap) await this.send(snapshotPayload(snap, this.stamps, this.tombs, Date.now()))
      this.markLinked()
      return
    }
    this.markLinked()
  }

  private markLinked() {
    this.patch({
      paired: true,
      phase: 'linked',
      status: STATUS_SYNC,
      error: '',
      countdown: '',
      dialog: this.role === 'desktop' && this.view.dialog === 'code' ? 'code' : 'none',
    })
    this.startHeartbeats()
    if (this.role === 'desktop') {
      window.clearTimeout(this.doneTimer)
      this.doneTimer = window.setTimeout(() => {
        if (this.pairing) this.patch({ dialog: 'none' })
      }, 2000)
    }
  }

  private startHeartbeats() {
    this.stopHeartbeats()
    this.pingTimer = window.setInterval(() => {
      void this.send({ kind: 'ping', at: Date.now() })
      if (this.lastPeer && Date.now() - this.lastPeer > 60_000) {
        this.patch({ status: this.role === 'desktop' ? STATUS_PHONE_AWAY : STATUS_DESK_AWAY, phase: 'linked', paired: true })
      }
    }, 20_000)
    this.wsPingTimer = window.setInterval(() => {
      const ws = this.ws
      if (!ws || ws.readyState !== WebSocket.OPEN) return
      try { ws.send(JSON.stringify({ t: 'ping' })) } catch { /* closed */ }
    }, 20_000)
  }

  private stopHeartbeats() {
    window.clearInterval(this.pingTimer)
    window.clearInterval(this.wsPingTimer)
  }

  private async send(payload: unknown): Promise<boolean> {
    const channel = this.channel
    const key = this.key
    if (!channel || channel.readyState !== 'open' || !key) return false
    const sealed = await sealMessage(key, payload)
    for (const part of chunkText(sealed)) channel.send(part)
    return true
  }

  private async onChannelData(raw: string) {
    if (!raw || !this.key) return
    const sealed = collectChunk(this.chunks, raw)
    if (!sealed) return
    const payload = await openMessage(this.key, sealed)
    await this.applyPayload(payload)
  }

  private async applyPayload(payload: unknown) {
    if (!payload || typeof payload !== 'object') return
    const message = payload as { kind?: string; id?: string; secret?: string; createdAt?: number; until?: number; store?: string; at?: number; record?: unknown; snapshot?: Snapshot; stamps?: StampBook; tombs?: Tomb[] }
    this.lastPeer = Date.now()
    if (this.view.phase === 'linked' || this.view.phase === 'reconnecting') this.patch({ status: STATUS_SYNC, phase: 'linked' })
    if (message.kind === 'ping') return
    if (message.kind === 'unlink') {
      await this.finishUnlink(false)
      return
    }
    if (message.kind === 'pair' && this.role === 'desktop' && typeof message.id === 'string' && typeof message.secret === 'string') {
      const record: Pairing = {
        id: message.id,
        secret: message.secret,
        createdAt: message.createdAt || Date.now(),
        until: message.until || Date.now() + 30 * 24 * 60 * 60 * 1000,
      }
      if (pairingUsable(record)) {
        this.pairing = record
        savePairing(record)
        this.patch({ paired: true })
      }
      return
    }
    if (message.kind === 'saved' && this.role === 'desktop' && typeof message.store === 'string' && typeof message.id === 'string') {
      const key = stampKey(message.store, message.id)
      const put = this.outbox.puts[key]
      const deleted = this.outbox.deletes[key]
      if (put && (message.at == null || put.at <= message.at)) delete this.outbox.puts[key]
      if (deleted && (message.at == null || deleted.at <= message.at)) delete this.outbox.deletes[key]
      saveOutbox(this.outbox)
      return
    }
    if (message.kind === 'snapshot' && this.role === 'desktop' && message.snapshot) {
      await this.ingestSnapshot(message.snapshot, message.stamps || {}, message.tombs || [])
      this.markLinked()
      return
    }
    if ((message.kind === 'put' || message.kind === 'delete') && typeof message.store === 'string' && typeof message.id === 'string') {
      const change = toChange(message)
      if (!change) return
      const took = await this.ingestChange(change)
      if (took && this.role === 'phone') await this.send({ kind: 'saved', store: change.store, id: change.id, at: change.at })
    }
  }

  private async ingestSnapshot(snapshot: Snapshot, stamps: StampBook, tombs: Tomb[]) {
    if (!this.hooks) return
    await this.hooks.applySynced((local) => {
      const merged = mergeSides({
        local,
        remote: snapshot,
        localStamps: this.stamps,
        remoteStamps: stamps,
        localTombs: this.tombs,
        remoteTombs: tombs,
        role: 'desktop',
      })
      this.quiet = true
      this.stamps = merged.stamps
      this.tombs = merged.tombs
      this.baseline = merged.snapshot
      saveStamps(this.stamps)
      saveTombs(this.tombs)
      this.outbox = emptyOutbox()
      for (const change of merged.outbound) this.queueOutbox(change)
      return merged.snapshot
    })
    await this.flushOutbound()
  }

  private async ingestChange(change: Change): Promise<boolean> {
    if (!this.hooks) return false
    let took = false
    await this.hooks.applySynced((local) => {
      const applied = applyOne({ local, stamps: this.stamps, tombs: this.tombs, change, role: this.role })
      if (!applied.take) return null
      this.quiet = true
      this.stamps = applied.stamps
      this.tombs = applied.tombs
      this.baseline = applied.snapshot
      saveStamps(this.stamps)
      saveTombs(this.tombs)
      took = true
      return applied.snapshot
    })
    return took
  }

  private queueOutbox(change: Change) {
    const key = stampKey(change.store, change.id)
    if (change.op === 'delete') {
      delete this.outbox.puts[key]
      this.outbox.deletes[key] = { store: change.store, id: change.id, at: change.at }
    } else {
      delete this.outbox.deletes[key]
      this.outbox.puts[key] = { store: change.store, id: change.id, at: change.at, record: change.record }
    }
    saveOutbox(this.outbox)
  }

  private async flushOutbound() {
    if (this.role !== 'desktop' || this.channel?.readyState !== 'open') return
    for (const row of Object.values(this.outbox.puts)) {
      await this.send({ kind: 'put', store: row.store, id: row.id, at: row.at, record: row.record })
    }
    for (const row of Object.values(this.outbox.deletes)) {
      await this.send({ kind: 'delete', store: row.store, id: row.id, at: row.at })
    }
  }

  private async startCamera() {
    this.stopCamera()
    this.scanStop = false
    const video = this.video
    if (!video) return
    try {
      this.stream = await openCamera()
      if (this.scanStop) {
        this.stopCamera()
        return
      }
      video.srcObject = this.stream
      await video.play()
      void this.scanLoop()
    } catch (error) {
      this.stopCamera()
      this.patch({ manual: true, error: cameraMessage(error) })
    }
  }

  private async scanLoop() {
    const video = this.video
    if (!video) return
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector
    const detector = typeof Detector === 'function' ? new Detector({ formats: ['qr_code'] }) : null
    let last = ''
    let hits = 0
    const started = Date.now()
    while (!this.scanStop && this.view.dialog === 'scan' && Date.now() - started < 60_000) {
      if (video.readyState >= 2 && ctx && video.videoWidth > 0) {
        const width = Math.min(640, video.videoWidth)
        const height = Math.max(1, Math.round(video.videoHeight * (width / video.videoWidth)))
        canvas.width = width
        canvas.height = height
        ctx.drawImage(video, 0, 0, width, height)
        const image = ctx.getImageData(0, 0, width, height)
        const raw = await readFrame(detector, canvas, image)
        const parsed = raw ? parsePairing(raw) : { ok: false as const, reason: 'ignore' as const }
        if (!parsed.ok && (parsed.reason === 'foreign' || parsed.reason === 'expired')) {
          this.patch({ error: parseReason(parsed) })
          last = ''
          hits = 0
        } else if (parsed.ok && parsed.expiresAt > Date.now()) {
          if (raw === last) hits += 1
          else {
            last = raw
            hits = 1
          }
          if (hits >= 2) {
            this.submitCode(parsed.code)
            return
          }
        }
      }
      await new Promise((resolve) => window.setTimeout(resolve, 160))
    }
  }
}

function isCollection(store: string): store is Collection {
  return ['pillars', 'goals', 'identities', 'routines', 'tasks', 'notes', 'completions', 'weeks'].includes(store)
}

function toChange(message: { kind?: string; store?: string; id?: string; at?: number; record?: unknown }): Change | null {
  if (!message.store || !message.id) return null
  const at = typeof message.at === 'number' ? message.at : Date.now()
  if (message.kind === 'delete') {
    if (!isCollection(message.store)) return null
    return { op: 'delete', store: message.store, id: message.id, at }
  }
  if (message.kind !== 'put' || !message.record || typeof message.record !== 'object') return null
  if (message.store !== 'settings' && !isCollection(message.store)) return null
  return { op: 'put', store: message.store, id: message.id, at, record: message.record }
}

async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('Camera API missing', 'NotFoundError')
  const attempts: MediaStreamConstraints[] = [
    { audio: false, video: { facingMode: { ideal: 'environment' } } },
    { audio: false, video: true },
  ]
  let last: unknown
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints)
    } catch (error) {
      last = error
      const name = error instanceof DOMException ? error.name : ''
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') throw error
    }
  }
  throw last instanceof Error ? last : new Error('No camera available')
}

async function readFrame(
  detector: { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>> } | null,
  canvas: HTMLCanvasElement,
  image: ImageData,
): Promise<string> {
  if (!frameHasDetail(image)) return ''
  if (detector) {
    try {
      const codes = await detector.detect(canvas)
      const raw = codes[0]?.rawValue
      if (raw) return String(raw)
    } catch {
      /* the local decoder still looks at this frame */
    }
  }
  return readQrPixels(image.data, image.width, image.height)
}

let singleton: LinkEngine | null = null

export function linkEngine(): LinkEngine {
  if (!singleton) singleton = new LinkEngine()
  return singleton
}
