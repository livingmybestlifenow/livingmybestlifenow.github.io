import { soundFor, type SoundId } from './tiers'
import type { Settings } from './types'

/** Generated on demand. Not stored in the app bundle. */
export const SOUND_RATE = 16000

const SECONDS: Record<SoundId, number> = {
  lumen: 8,
  vessel: 12,
  thicket: 10,
  amber: 8,
  spark: 6,
  pulse: 6,
  beacon: 6,
  ascent: 8,
}

export function soundSeconds(id: SoundId): number {
  return SECONDS[id]
}

export function renderSound(id: SoundId, sampleRate = SOUND_RATE): Float32Array {
  const length = Math.floor(sampleRate * SECONDS[id])
  const out = new Float32Array(length)
  if (id === 'lumen') chime(out, sampleRate, [0.2, 2.4], [523.25, 392], 1.4)
  else if (id === 'vessel') bowl(out, sampleRate, 196)
  else if (id === 'thicket') chirps(out, sampleRate)
  else if (id === 'amber') mallets(out, sampleRate)
  else if (id === 'spark') chime(out, sampleRate, [0.15, 0.85, 1.55], [784, 988, 1175], 3.2)
  else if (id === 'pulse') pulses(out, sampleRate)
  else if (id === 'beacon') beeps(out, sampleRate)
  else sweep(out, sampleRate)
  fadeEnds(out, sampleRate)
  normalize(out, 0.4)
  return out
}

function chime(out: Float32Array, rate: number, starts: number[], freqs: number[], decay: number) {
  const partials = [1, 2.01, 2.76, 5.4]
  const amps = [1, 0.35, 0.18, 0.06]
  starts.forEach((start, note) => {
    const from = Math.floor(start * rate)
    for (let i = from; i < out.length; i += 1) {
      const t = (i - from) / rate
      const e = Math.exp(-t * decay)
      let sample = 0
      for (let p = 0; p < partials.length; p += 1) sample += Math.sin(2 * Math.PI * freqs[note] * partials[p] * t) * amps[p]
      out[i] += sample * e
    }
  })
}

function bowl(out: Float32Array, rate: number, freq: number) {
  for (let i = 0; i < out.length; i += 1) {
    const t = i / rate
    const rise = Math.min(1, t / 4.5)
    const tail = Math.exp(-Math.max(0, t - 7) / 2.4)
    const beat = 0.5 + 0.5 * Math.sin(2 * Math.PI * 1.5 * t)
    const tone = Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(2 * Math.PI * freq * 2.003 * t) * beat
    out[i] = tone * rise * tail
  }
}

function chirps(out: Float32Array, rate: number) {
  const notes = [
    [0.4, 1760, 2340],
    [1.3, 1980, 1560],
    [2.5, 2100, 2480],
    [3.8, 1640, 1960],
    [5.2, 2200, 1800],
    [6.6, 1880, 2300],
    [8.1, 1720, 2100],
  ]
  for (const [start, fromFreq, toFreq] of notes) glide(out, rate, start, fromFreq, toFreq, 0.28, 0.55)
}

function mallets(out: Float32Array, rate: number) {
  const notes = [
    [0.2, 262],
    [0.9, 330],
    [1.7, 392],
    [2.6, 330],
    [3.6, 494],
    [4.6, 392],
    [5.6, 330],
    [6.6, 262],
  ]
  for (const [start, freq] of notes) {
    const from = Math.floor(start * rate)
    for (let i = from; i < out.length; i += 1) {
      const t = (i - from) / rate
      const e = Math.exp(-t * 5.5)
      out[i] += (Math.sin(2 * Math.PI * freq * t) + 0.22 * Math.sin(2 * Math.PI * freq * 3 * t)) * e
    }
  }
}

function pulses(out: Float32Array, rate: number) {
  for (let n = 0; n < 10; n += 1) {
    const start = 0.15 + n * 0.55
    const from = Math.floor(start * rate)
    const len = Math.floor(0.07 * rate)
    for (let i = 0; i < len && from + i < out.length; i += 1) {
      const t = i / rate
      const e = Math.sin(Math.PI * (i / len))
      out[from + i] += Math.sin(2 * Math.PI * 196 * t) * e
    }
  }
}

function beeps(out: Float32Array, rate: number) {
  for (let n = 0; n < 6; n += 1) {
    const start = 0.2 + n * 0.9
    const from = Math.floor(start * rate)
    const len = Math.floor(0.16 * rate)
    for (let i = 0; i < len && from + i < out.length; i += 1) {
      const t = i / rate
      const e = Math.sin(Math.PI * (i / len))
      out[from + i] += (Math.sin(2 * Math.PI * 880 * t) + 0.18 * Math.sin(2 * Math.PI * 1760 * t)) * e
    }
  }
}

function sweep(out: Float32Array, rate: number) {
  for (const start of [0.2, 4.1]) glide(out, rate, start, 520, 1040, 2.6, 0.9)
}

function glide(out: Float32Array, rate: number, start: number, fromFreq: number, toFreq: number, dur: number, amp: number) {
  const from = Math.floor(start * rate)
  const len = Math.floor(dur * rate)
  let phase = 0
  for (let i = 0; i < len && from + i < out.length; i += 1) {
    const p = i / len
    const freq = fromFreq + (toFreq - fromFreq) * p
    phase += (2 * Math.PI * freq) / rate
    const e = Math.sin(Math.PI * p)
    out[from + i] += Math.sin(phase) * e * amp
  }
}

function fadeEnds(out: Float32Array, rate: number) {
  const n = Math.min(out.length >> 1, Math.floor(rate * 0.03))
  for (let i = 0; i < n; i += 1) {
    const g = i / n
    out[i] *= g
    out[out.length - 1 - i] *= g
  }
}

function normalize(out: Float32Array, peak: number) {
  let max = 0
  for (let i = 0; i < out.length; i += 1) max = Math.max(max, Math.abs(out[i]))
  if (max === 0) return
  const gain = peak / max
  for (let i = 0; i < out.length; i += 1) out[i] *= gain
}

export function encodeWav(samples: Float32Array, sampleRate = SOUND_RATE): Blob {
  const bytes = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(bytes)
  writeText(view, 0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  writeText(view, 8, 'WAVE')
  writeText(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeText(view, 36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i += 1) {
    const clipped = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff, true)
  }
  return new Blob([bytes], { type: 'audio/wav' })
}

function writeText(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i))
}

let context: AudioContext | null = null
const cache = new Map<string, AudioBuffer>()

export async function playCue(kind: 'calm' | 'alert', settings: Settings): Promise<void> {
  if (!settings.soundOn) return
  const id = soundFor(settings.pro, kind === 'calm' ? settings.calmSound : settings.alertSound, kind)
  await playSound(id, settings.soundVolume)
}

export async function playSound(id: SoundId, volume: number): Promise<void> {
  const audio = context ?? new AudioContext()
  context = audio
  if (audio.state === 'suspended') await audio.resume()
  const key = `${id}:${audio.sampleRate}`
  let buffer = cache.get(key)
  if (!buffer) {
    const samples = renderSound(id, audio.sampleRate)
    buffer = audio.createBuffer(1, samples.length, audio.sampleRate)
    buffer.getChannelData(0).set(samples)
    cache.set(key, buffer)
  }
  const source = audio.createBufferSource()
  const gain = audio.createGain()
  gain.gain.value = Math.max(0, Math.min(1, volume))
  source.buffer = buffer
  source.connect(gain)
  gain.connect(audio.destination)
  source.start()
}

export function soundFile(id: SoundId): { name: string; blob: Blob } {
  const samples = renderSound(id, SOUND_RATE)
  return { name: `routinejot-${id}.wav`, blob: encodeWav(samples, SOUND_RATE) }
}
