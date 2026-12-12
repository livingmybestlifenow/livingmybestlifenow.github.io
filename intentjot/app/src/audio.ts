export function mixToMono(buffer: AudioBuffer): Float32Array {
  const out = new Float32Array(buffer.length)
  const channels = buffer.numberOfChannels
  for (let channel = 0; channel < channels; channel += 1) {
    const data = buffer.getChannelData(channel)
    for (let index = 0; index < data.length; index += 1) out[index] += data[index] / channels
  }
  return out
}

export function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) return input
  const outLength = Math.max(1, Math.round((input.length * toRate) / fromRate))
  const out = new Float32Array(outLength)
  const scale = fromRate / toRate
  const last = input.length - 1
  for (let index = 0; index < outLength; index += 1) {
    const position = index * scale
    const left = Math.min(last, Math.floor(position))
    const right = Math.min(last, left + 1)
    const fraction = position - left
    out[index] = input[left] * (1 - fraction) + input[right] * fraction
  }
  return out
}

export function normalizePeak(samples: Float32Array, peak = 0.85): Float32Array {
  let max = 0
  for (let index = 0; index < samples.length; index += 1) max = Math.max(max, Math.abs(samples[index]))
  if (max < 0.0001 || max <= peak) return samples
  const gain = peak / max
  const out = new Float32Array(samples.length)
  for (let index = 0; index < samples.length; index += 1) out[index] = samples[index] * gain
  return out
}

export function trimSilenceRange(samples: Float32Array, sampleRate: number, threshold = 0.012): { start: number; end: number } {
  const window = Math.max(1, Math.floor(sampleRate * 0.02))
  const loud = (index: number) => {
    const end = Math.min(samples.length, index + window)
    let sum = 0
    for (let cursor = index; cursor < end; cursor += 1) sum += samples[cursor] * samples[cursor]
    return Math.sqrt(sum / (end - index)) > threshold
  }
  let start = 0
  for (; start < samples.length; start += window) if (loud(start)) break
  let end = samples.length
  for (; end > start + window; end -= window) {
    if (loud(Math.max(start, end - window))) break
  }
  const pad = Math.floor(sampleRate * 0.03)
  return {
    start: Math.max(0, start - pad),
    end: Math.min(samples.length, end + pad),
  }
}

export function sliceSamples(samples: Float32Array, start: number, end: number): Float32Array {
  return samples.subarray(Math.max(0, start), Math.min(samples.length, end))
}

export function rms(samples: Float32Array): number {
  if (!samples.length) return 0
  let sum = 0
  for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index]
  return Math.sqrt(sum / samples.length)
}
