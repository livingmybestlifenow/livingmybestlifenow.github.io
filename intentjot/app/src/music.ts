export const PAD_SECONDS = 8

export const PADS = [
  { id: 'dawn', label: 'Dawn', detail: 'Warm and slow' },
  { id: 'hearth', label: 'Hearth', detail: 'Low and steady' },
  { id: 'still', label: 'Still', detail: 'Soft and spare' },
  { id: 'window', label: 'Window', detail: 'Light and airy' },
] as const

export type PadId = (typeof PADS)[number]['id']

const PARTS: Record<PadId, { freq: number; amp: number }[]> = {
  dawn: [
    { freq: 110, amp: 0.16 },
    { freq: 165, amp: 0.08 },
    { freq: 220, amp: 0.05 },
    { freq: 330, amp: 0.03 },
  ],
  hearth: [
    { freq: 82, amp: 0.18 },
    { freq: 123, amp: 0.07 },
    { freq: 164, amp: 0.04 },
  ],
  still: [
    { freq: 196, amp: 0.07 },
    { freq: 247, amp: 0.035 },
    { freq: 294, amp: 0.02 },
  ],
  window: [
    { freq: 330, amp: 0.05 },
    { freq: 440, amp: 0.03 },
    { freq: 554, amp: 0.018 },
  ],
}

export function isPadId(value: string): value is PadId {
  return PADS.some((pad) => pad.id === value)
}

/** Original ambient bed. Frequencies are whole numbers so an 8 second loop closes on a cycle. */
export function renderPad(id: PadId, sampleRate: number, seconds = PAD_SECONDS): Float32Array {
  const length = Math.max(1, Math.floor(sampleRate * seconds))
  const out = new Float32Array(length)
  const parts = PARTS[id]
  const noise = noiseTable()
  const noiseAmp = id === 'window' ? 0.012 : 0.006
  for (let index = 0; index < length; index += 1) {
    const time = index / sampleRate
    const breath = 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.125 * time)
    let sample = noise[index % noise.length] * noiseAmp
    for (const part of parts) sample += Math.sin(2 * Math.PI * part.freq * time) * part.amp
    out[index] = sample * breath
  }
  return out
}

/** Overlap the end of a loop onto its start so the join does not click. */
export function crossfadeLoop(samples: Float32Array, fadeSamples: number): Float32Array {
  const fade = Math.min(Math.max(0, Math.floor(fadeSamples)), Math.floor(samples.length / 3))
  if (fade < 8) return samples
  const outLength = samples.length - fade
  const out = samples.slice(0, outLength)
  for (let index = 0; index < fade; index += 1) {
    const mix = index / fade
    out[index] = samples[index] * mix + samples[outLength + index] * (1 - mix)
  }
  return out
}

function noiseTable(): Float32Array {
  const table = new Float32Array(2205)
  let seed = 99
  for (let index = 0; index < table.length; index += 1) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    table[index] = seed / 0xffffffff * 2 - 1
  }
  return table
}
