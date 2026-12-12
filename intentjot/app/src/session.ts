import { mixToMono, resampleLinear } from './audio'
import { getBlob, putBlob } from './db'
import { cacheKey } from './logic'
import { SAMPLE_RATE, type Statement } from './types'
import { speak } from './voice/builtin'
import { synthesize, type VoiceProgress } from './voice/piper'

export async function samplesForStatement(statement: Statement, onProgress?: (progress: VoiceProgress) => void): Promise<Float32Array> {
  if (statement.voice.kind === 'builtin') return speak(statement.text, SAMPLE_RATE)
  if (statement.voice.kind === 'recording') {
    const stored = await getBlob(statement.voice.blobId)
    if (!stored) throw new Error('The recording for this statement is missing on this device.')
    return decodeToRate(new Blob([stored.bytes], { type: stored.mime }), SAMPLE_RATE)
  }
  if (statement.voice.kind === 'piper') {
    const key = cacheKey(statement.voice.voiceId, statement.text)
    const cached = await getBlob(key)
    if (cached) return decodeToRate(new Blob([cached.bytes], { type: cached.mime || 'audio/wav' }), SAMPLE_RATE)
    const wav = await synthesize(statement.voice.voiceId, statement.text, onProgress)
    const bytes = await wav.arrayBuffer()
    await putBlob({ id: key, mime: 'audio/wav', bytes })
    return decodeToRate(new Blob([bytes], { type: 'audio/wav' }), SAMPLE_RATE)
  }
  throw new Error('This statement has no voice yet.')
}

export async function decodeToRate(blob: Blob, sampleRate: number): Promise<Float32Array> {
  const context = new AudioContext()
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer())
    return resampleLinear(mixToMono(buffer), buffer.sampleRate, sampleRate)
  } catch {
    throw new Error('This audio could not be read on this device.')
  } finally {
    await context.close()
  }
}

export async function fileToSamples(file: Blob, sampleRate: number): Promise<Float32Array> {
  return decodeToRate(file, sampleRate)
}
