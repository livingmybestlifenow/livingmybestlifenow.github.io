import { canUseSound, FREE_ALERT_SOUND_ID, FREE_CALM_SOUND_ID } from './tiers'

export const SOUND_SAMPLE_RATE = 44100

export type SoundKind = 'calm' | 'alert'
export type TimerVoice = 'calm' | 'alert'

export type SoundSpec = {
  id: string
  kind: SoundKind
  label: string
  detail: string
}

export type SoundPrefs = {
  calmId: string
  alertId: string
  volume: number
  timerUses: TimerVoice
}

const PREF_KEY = 'routinejot-sounds'

export const SOUNDS: SoundSpec[] = [
  { id: 'soft-bell', kind: 'calm', label: 'Soft bell', detail: 'A quiet bell that fades on its own.' },
  { id: 'rain-hush', kind: 'calm', label: 'Rain hush', detail: 'Soft noise, like rain on a window.' },
  { id: 'bowl', kind: 'calm', label: 'Bowl', detail: 'A low tone with a slow beat.' },
  { id: 'night-chime', kind: 'calm', label: 'Night chime', detail: 'Two quiet notes, slow to arrive.' },
  { id: 'clear-ping', kind: 'alert', label: 'Clear ping', detail: 'Three short notes that rise.' },
  { id: 'double-tap', kind: 'alert', label: 'Double tap', detail: 'Two taps, then a higher one.' },
  { id: 'bright-chime', kind: 'alert', label: 'Bright chime', detail: 'A short rising chime.' },
  { id: 'steady-pulse', kind: 'alert', label: 'Steady pulse', detail: 'Three even beeps.' },
]

const DEFAULT_PREFS: SoundPrefs = {
  calmId: FREE_CALM_SOUND_ID,
  alertId: FREE_ALERT_SOUND_ID,
  volume: 0.7,
  timerUses: 'calm',
}

export function soundsOf(kind: SoundKind): SoundSpec[] {
  return SOUNDS.filter((sound) => sound.kind === kind)
}

export function soundById(id: string): SoundSpec | undefined {
  return SOUNDS.find((sound) => sound.id === id)
}

export function readSoundPrefs(): SoundPrefs {
  try {
    const raw = localStorage.getItem(PREF_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>
    const volume = typeof parsed.volume === 'number' && Number.isFinite(parsed.volume) ? parsed.volume : DEFAULT_PREFS.volume
    return {
      calmId: typeof parsed.calmId === 'string' ? parsed.calmId : DEFAULT_PREFS.calmId,
      alertId: typeof parsed.alertId === 'string' ? parsed.alertId : DEFAULT_PREFS.alertId,
      volume: Math.min(1, Math.max(0, volume)),
      timerUses: parsed.timerUses === 'alert' ? 'alert' : 'calm',
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export function updateSoundPrefs(patch: Partial<SoundPrefs>): SoundPrefs {
  const next = { ...readSoundPrefs(), ...patch }
  if (typeof next.volume === 'number') next.volume = Math.min(1, Math.max(0, next.volume))
  next.timerUses = next.timerUses === 'alert' ? 'alert' : 'calm'
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(next))
  } catch {
    /* private mode */
  }
  return next
}

export function effectiveSoundId(pro: boolean, prefs: SoundPrefs, kind: SoundKind): string {
  const chosen = kind === 'calm' ? prefs.calmId : prefs.alertId
  if (canUseSound(pro, chosen, kind) && soundById(chosen)?.kind === kind) return chosen
  return kind === 'calm' ? FREE_CALM_SOUND_ID : FREE_ALERT_SOUND_ID
}

export function renderSound(id: string, sampleRate = SOUND_SAMPLE_RATE): Float32Array {
  const spec = soundById(id)
  if (!spec) throw new Error('That tone is not available.')
  const render = RENDERERS[id]
  if (!render) throw new Error('That tone is not available.')
  const samples = render(sampleRate)
  normalize(samples, 0.85)
  fadeEdges(samples, sampleRate)
  return samples
}

export function soundToWav(id: string): Blob {
  return encodeWav(renderSound(id, SOUND_SAMPLE_RATE), SOUND_SAMPLE_RATE)
}

export function soundFilename(id: string): string {
  return `routinejot-${id}.wav`
}

export function audioRunning(): boolean {
  return ctx?.state === 'running'
}

export function holdAudio(): void {
  holds += 1
  window.clearTimeout(suspendTimer)
}

export function releaseAudio(): void {
  holds = Math.max(0, holds - 1)
  scheduleSuspend()
}

export async function playSound(id: string, volume: number): Promise<void> {
  if (!soundById(id)) throw new Error('That tone is not available.')
  if (volume <= 0) return
  const context = getContext()
  window.clearTimeout(suspendTimer)
  if (context.state === 'suspended') await context.resume()
  const samples = renderSound(id, context.sampleRate)
  busyUntil = Date.now() + (samples.length / context.sampleRate) * 1000 + 250
  const buffer = context.createBuffer(1, samples.length, context.sampleRate)
  buffer.getChannelData(0).set(samples)
  const source = context.createBufferSource()
  const gain = context.createGain()
  source.buffer = buffer
  gain.gain.value = Math.min(1, Math.max(0, volume))
  source.connect(gain)
  gain.connect(context.destination)
  source.start()
  scheduleSuspend()
}

export async function playAlert(pro: boolean): Promise<void> {
  const prefs = readSoundPrefs()
  await playSound(effectiveSoundId(pro, prefs, 'alert'), prefs.volume)
}

export async function playTimerChime(pro: boolean): Promise<void> {
  const prefs = readSoundPrefs()
  const kind = prefs.timerUses
  await playSound(effectiveSoundId(pro, prefs, kind), prefs.volume)
}

const RENDERERS: Record<string, (sampleRate: number) => Float32Array> = {
  'soft-bell': (sampleRate) => {
    const samples = silence(2.4, sampleRate)
    addDecaying(samples, sampleRate, 784, 0.7, 0.02, 0.48)
    addDecaying(samples, sampleRate, 1175, 0.22, 0.02, 0.32)
    return samples
  },
  'rain-hush': (sampleRate) => {
    const samples = silence(3.2, sampleRate)
    let low = 0
    let seed = 17
    for (let i = 0; i < samples.length; i += 1) {
      seed = (seed * 16807) % 2147483647
      const white = (seed / 2147483647) * 2 - 1
      low += 0.045 * (white - low)
      const env = Math.sin((Math.PI * i) / samples.length) ** 2
      samples[i] = low * env
    }
    return samples
  },
  bowl: (sampleRate) => {
    const samples = silence(3.6, sampleRate)
    addDecaying(samples, sampleRate, 196, 0.7, 0.08, 1.15)
    addDecaying(samples, sampleRate, 197.4, 0.45, 0.08, 1.15)
    addDecaying(samples, sampleRate, 294, 0.22, 0.1, 0.9)
    return samples
  },
  'night-chime': (sampleRate) => {
    const samples = silence(2.8, sampleRate)
    addDecaying(samples, sampleRate, 392, 0.45, 0.38, 0.85)
    addDecaying(samples, sampleRate, 494, 0.28, 0.46, 0.75)
    return samples
  },
  'clear-ping': (sampleRate) => {
    const samples = silence(1.5, sampleRate)
    addBurst(samples, sampleRate, 880, 0, 0.22, 0.8)
    addBurst(samples, sampleRate, 1320, 0.32, 0.26, 0.7)
    addBurst(samples, sampleRate, 1760, 0.68, 0.22, 0.45)
    return samples
  },
  'double-tap': (sampleRate) => {
    const samples = silence(1.15, sampleRate)
    addBurst(samples, sampleRate, 660, 0, 0.09, 0.75)
    addBurst(samples, sampleRate, 660, 0.16, 0.09, 0.75)
    addBurst(samples, sampleRate, 990, 0.4, 0.28, 0.7)
    return samples
  },
  'bright-chime': (sampleRate) => {
    const samples = silence(1.35, sampleRate)
    addBurst(samples, sampleRate, 523.25, 0, 0.42, 0.55)
    addBurst(samples, sampleRate, 659.25, 0.16, 0.42, 0.55)
    addBurst(samples, sampleRate, 783.99, 0.32, 0.48, 0.6)
    return samples
  },
  'steady-pulse': (sampleRate) => {
    const samples = silence(1.2, sampleRate)
    addBurst(samples, sampleRate, 1046, 0, 0.14, 0.7)
    addBurst(samples, sampleRate, 1046, 0.28, 0.14, 0.7)
    addBurst(samples, sampleRate, 1046, 0.56, 0.14, 0.7)
    return samples
  },
}

let ctx: AudioContext | null = null
let holds = 0
let busyUntil = 0
let suspendTimer = 0

function getContext(): AudioContext {
  if (!ctx) ctx = new AudioContext()
  return ctx
}

function scheduleSuspend() {
  window.clearTimeout(suspendTimer)
  const wait = Math.max(0, busyUntil - Date.now()) + 700
  suspendTimer = window.setTimeout(() => {
    if (holds > 0 || Date.now() < busyUntil) return
    void ctx?.suspend()
  }, wait)
}

function silence(seconds: number, sampleRate: number): Float32Array {
  return new Float32Array(Math.max(1, Math.floor(seconds * sampleRate)))
}

function addDecaying(samples: Float32Array, sampleRate: number, freq: number, amp: number, attack: number, decay: number) {
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / sampleRate
    const a = attack <= 0 ? 1 : Math.min(1, t / attack)
    const smooth = a * a * (3 - 2 * a)
    samples[i] += Math.sin(2 * Math.PI * freq * t) * smooth * Math.exp(-t / decay) * amp
  }
}

function addBurst(samples: Float32Array, sampleRate: number, freq: number, start: number, dur: number, amp: number) {
  const from = Math.max(0, Math.floor(start * sampleRate))
  const to = Math.min(samples.length, Math.floor((start + dur) * sampleRate))
  for (let i = from; i < to; i += 1) {
    const u = (i - from) / sampleRate
    const window = Math.sin((Math.PI * u) / dur) ** 2
    samples[i] += Math.sin(2 * Math.PI * freq * u) * window * amp
  }
}

function normalize(samples: Float32Array, peak: number) {
  let max = 0
  for (let i = 0; i < samples.length; i += 1) max = Math.max(max, Math.abs(samples[i]))
  if (max < 1e-5) return
  const gain = peak / max
  for (let i = 0; i < samples.length; i += 1) samples[i] *= gain
}

function fadeEdges(samples: Float32Array, sampleRate: number) {
  const n = Math.min(Math.floor(sampleRate * 0.015), Math.floor(samples.length / 8))
  for (let i = 0; i < n; i += 1) {
    const gain = i / n
    samples[i] *= gain
    samples[samples.length - 1 - i] *= gain
  }
}

export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const dataBytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataBytes, true)
  let offset = 44
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i))
}
