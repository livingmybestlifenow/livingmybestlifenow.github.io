import { describe, expect, it } from 'vitest'
import { encodeWav, renderSound, SOUND_RATE, soundSeconds } from './sounds'
import { SOUND_CHOICES, soundFor, soundIsFree } from './tiers'

describe('synthesized sounds', () => {
  it('gives Free one calm sound and one alert sound', () => {
    const free = SOUND_CHOICES.filter((sound) => sound.free)
    expect(free.map((sound) => sound.id)).toEqual(['lumen', 'spark'])
    expect(free.map((sound) => sound.group)).toEqual(['calm', 'alert'])
    expect(soundFor(false, 'vessel', 'calm')).toBe('lumen')
    expect(soundFor(true, 'vessel', 'calm')).toBe('vessel')
    expect(soundIsFree('spark')).toBe(true)
  })

  it('renders a short loopable tone and a small wav', () => {
    for (const sound of SOUND_CHOICES) {
      const samples = renderSound(sound.id, SOUND_RATE)
      const seconds = samples.length / SOUND_RATE
      expect(seconds, sound.id).toBeGreaterThanOrEqual(5)
      expect(seconds, sound.id).toBeLessThanOrEqual(30)
      expect(seconds).toBe(soundSeconds(sound.id))
      let peak = 0
      for (let i = 0; i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i]))
      expect(peak, sound.id).toBeGreaterThan(0.05)
      expect(peak, sound.id).toBeLessThanOrEqual(0.41)
      expect(Math.abs(samples[0]), sound.id).toBeLessThan(0.02)
      expect(Math.abs(samples[samples.length - 1]), sound.id).toBeLessThan(0.02)
      const wav = encodeWav(samples, SOUND_RATE)
      expect(wav.size).toBe(44 + samples.length * 2)
      expect(wav.size).toBeLessThan(500_000)
      expect(wav.type).toBe('audio/wav')
    }
  })
})
