import { musicGainAt, type GainOptions, type TimelineSegment } from './logic'
import { buildTimeline, type TimelineItem } from './logic'
import { normalizePeak } from './audio'
import { crossfadeLoop } from './music'
import { wavBlob } from './wav'

export type RenderedMix = {
  wav: Blob
  samples: Float32Array
  sampleRate: number
  segments: TimelineSegment[]
  duration: number
}

export async function renderMix(input: {
  voices: Float32Array[]
  items: TimelineItem[]
  music: Float32Array | null
  sampleRate: number
  voiceVolume: number
  musicVolume: number
  duck: boolean
  fadeSec: number
}): Promise<RenderedMix> {
  const tail = input.music ? Math.max(input.fadeSec, 1.2) : 0
  const timeline = buildTimeline(input.items, tail)
  if (timeline.total < 0.05) throw new Error('Nothing to play yet.')
  const length = Math.ceil(timeline.total * input.sampleRate)
  const context = new OfflineAudioContext(1, length, input.sampleRate)
  const voiceGain = context.createGain()
  voiceGain.gain.value = input.voiceVolume
  voiceGain.connect(context.destination)
  input.voices.forEach((samples, index) => {
    const segment = timeline.segments[index]
    if (!segment || !samples.length) return
    const buffer = context.createBuffer(1, samples.length, input.sampleRate)
    buffer.getChannelData(0).set(normalizePeak(samples, 0.8))
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(voiceGain)
    source.start(segment.start)
  })
  if (input.music && input.music.length) {
    const looped = crossfadeLoop(input.music, Math.floor(input.sampleRate * 0.06))
    const musicBuffer = context.createBuffer(1, looped.length, input.sampleRate)
    musicBuffer.getChannelData(0).set(looped)
    const source = context.createBufferSource()
    source.buffer = musicBuffer
    source.loop = true
    const gain = context.createGain()
    const spans = timeline.segments.map((segment) => ({ start: segment.start, end: segment.voiceEnd }))
    const options: GainOptions = {
      volume: input.musicVolume,
      duck: input.duck,
      duckLevel: 0.22,
      fadeIn: input.fadeSec,
      fadeOut: input.fadeSec,
      attack: 0.12,
      release: 0.45,
    }
    const steps = Math.max(2, Math.ceil(timeline.total * 40))
    const curve = new Float32Array(steps)
    for (let index = 0; index < steps; index += 1) {
      const time = (index / (steps - 1)) * timeline.total
      curve[index] = Math.max(0.0001, musicGainAt(time, timeline.total, spans, options))
    }
    gain.gain.setValueAtTime(curve[0], 0)
    gain.gain.setValueCurveAtTime(curve, 0, timeline.total)
    source.connect(gain)
    gain.connect(context.destination)
    source.start(0)
    source.stop(timeline.total)
  }
  const rendered = await context.startRendering()
  const samples = rendered.getChannelData(0).slice()
  return {
    wav: wavBlob(samples, input.sampleRate),
    samples,
    sampleRate: input.sampleRate,
    segments: timeline.segments,
    duration: timeline.total,
  }
}
