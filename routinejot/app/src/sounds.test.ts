import { describe, expect, it } from 'vitest'
import { ALERT_SOUND_IDS, CALM_SOUND_IDS, canUseSound, FREE_ALERT_SOUND_ID, FREE_CALM_SOUND_ID } from './tiers'
import { encodeWav, renderSound, SOUND_SAMPLE_RATE, SOUNDS, soundById } from './sounds'

function rms(samples: Float32Array, start: number, end: number, sampleRate: number): number {
  const from = Math.floor(start * sampleRate)
  const to = Math.floor(end * sampleRate)
  let sum = 0
  for (let i = from; i < to; i += 1) sum += samples[i] * samples[i]
  return Math.sqrt(sum / Math.max(1, to - from))
}

function peak(samples: Float32Array): number {
  let max = 0
  for (let i = 0; i < samples.length; i += 1) max = Math.max(max, Math.abs(samples[i]))
  return max
}

describe('synthesized tones', () => {
  it('keeps one calm tone and one alert tone free', () => {
    expect(FREE_CALM_SOUND_ID).toBe('soft-bell')
    expect(FREE_ALERT_SOUND_ID).toBe('clear-ping')
    expect(SOUNDS.filter((sound) => sound.kind === 'calm').map((sound) => sound.id)).toContain('soft-bell')
    expect(SOUNDS.filter((sound) => sound.kind === 'alert').length).toBeGreaterThan(1)
    expect(canUseSound(false, 'soft-bell', 'calm')).toBe(true)
    expect(canUseSound(false, 'clear-ping', 'alert')).toBe(true)
    expect(canUseSound(false, 'bowl', 'calm')).toBe(false)
    expect(canUseSound(false, 'steady-pulse', 'alert')).toBe(false)
    expect(canUseSound(true, 'bowl', 'calm')).toBe(true)
    expect(canUseSound(true, 'night-chime', 'alert')).toBe(false)
    expect(SOUNDS.filter((sound) => sound.kind === 'calm').map((sound) => sound.id)).toEqual([...CALM_SOUND_IDS])
    expect(SOUNDS.filter((sound) => sound.kind === 'alert').map((sound) => sound.id)).toEqual([...ALERT_SOUND_IDS])
  })

  it('renders original tones that start and end quietly', () => {
    for (const sound of SOUNDS) {
      const samples = renderSound(sound.id)
      expect(soundById(sound.id)?.label).toBe(sound.label)
      expect(samples.length).toBeGreaterThan(SOUND_SAMPLE_RATE * 0.8)
      expect(samples.length).toBeLessThan(SOUND_SAMPLE_RATE * 4)
      expect(Math.abs(samples[0])).toBeLessThan(0.02)
      expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.02)
      expect(peak(samples)).toBeGreaterThan(0.4)
      expect(peak(samples)).toBeLessThanOrEqual(0.851)
    }
  })

  it('lets a calm tone decay and an alert tone leave a gap', () => {
    const bell = renderSound('soft-bell')
    expect(rms(bell, 0.05, 0.35, SOUND_SAMPLE_RATE)).toBeGreaterThan(rms(bell, 1.6, 2.2, SOUND_SAMPLE_RATE) * 2)
    const ping = renderSound('clear-ping')
    expect(rms(ping, 0.04, 0.16, SOUND_SAMPLE_RATE)).toBeGreaterThan(0.15)
    expect(rms(ping, 0.24, 0.3, SOUND_SAMPLE_RATE)).toBeLessThan(0.03)
    const rain = renderSound('rain-hush')
    expect(rms(rain, 1.2, 2, SOUND_SAMPLE_RATE)).toBeGreaterThan(0.05)
  })

  it('writes a mono PCM wav the phone can store', async () => {
    const blob = encodeWav(renderSound('clear-ping'), SOUND_SAMPLE_RATE)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE')
    const view = new DataView(bytes.buffer)
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(SOUND_SAMPLE_RATE)
    expect(view.getUint16(34, true)).toBe(16)
    expect(view.getUint32(40, true)).toBe(bytes.length - 44)
  })
})
