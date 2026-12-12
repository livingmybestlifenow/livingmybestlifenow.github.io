import { Mp3Encoder } from '@breezystack/lamejs'

export function encodeMp3(samples: Float32Array, sampleRate: number): Blob {
  const encoder = new Mp3Encoder(1, sampleRate, 96)
  const pcm = new Int16Array(samples.length)
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]))
    pcm[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  const parts: Uint8Array[] = []
  const block = 1152
  for (let index = 0; index < pcm.length; index += block) {
    const slice = pcm.subarray(index, Math.min(pcm.length, index + block))
    const encoded = encoder.encodeBuffer(slice)
    if (encoded.length) parts.push(new Uint8Array(encoded))
  }
  const end = encoder.flush()
  if (end.length) parts.push(new Uint8Array(end))
  const copy = parts.map((part) => {
    const buffer = new ArrayBuffer(part.byteLength)
    new Uint8Array(buffer).set(part)
    return buffer
  })
  return new Blob(copy, { type: 'audio/mpeg' })
}
