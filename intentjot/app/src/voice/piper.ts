import type { NeuralVoiceId } from '../types'

export type VoiceProgress = { loaded: number; total: number; phase: 'download' | 'speak' }

type PiperModule = {
  TtsSession: {
    _instance: { voiceId: string } | null
    create(options: {
      voiceId: string
      progress?: (progress: { url: string; loaded: number; total: number }) => void
    }): Promise<{ predict(text: string): Promise<Blob> }>
  }
  download(voiceId: string, progress?: (progress: { url: string; loaded: number; total: number }) => void): Promise<void>
  stored(): Promise<string[]>
  remove(voiceId: string): Promise<void>
  flush(): Promise<void>
}

let loading: Promise<PiperModule> | null = null

function loadPiper(): Promise<PiperModule> {
  if (!loading) {
    loading = import('@mintplex-labs/piper-tts-web').then((mod) => mod as unknown as PiperModule)
  }
  return loading
}

export async function storedVoices(): Promise<string[]> {
  try {
    const piper = await loadPiper()
    return await piper.stored()
  } catch {
    return []
  }
}

export async function downloadVoice(voiceId: NeuralVoiceId, onProgress?: (progress: VoiceProgress) => void): Promise<void> {
  const piper = await loadPiper()
  await piper.download(voiceId, (progress) => {
    onProgress?.({ loaded: progress.loaded, total: progress.total, phase: 'download' })
  })
  const ready = await waitUntilStored(piper, voiceId)
  if (!ready) throw new Error('The voice downloaded, but this device did not keep the file. Try again.')
}

async function waitUntilStored(piper: PiperModule, voiceId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const stored = await piper.stored()
    if (stored.includes(voiceId)) return true
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return false
}

export async function removeVoice(voiceId: NeuralVoiceId): Promise<void> {
  const piper = await loadPiper()
  if (piper.TtsSession._instance?.voiceId === voiceId) piper.TtsSession._instance = null
  await piper.remove(voiceId)
}

export async function flushVoices(): Promise<void> {
  try {
    const piper = await loadPiper()
    piper.TtsSession._instance = null
    await piper.flush()
  } catch {
    /* nothing stored yet */
  }
}

export async function synthesize(voiceId: NeuralVoiceId, text: string, onProgress?: (progress: VoiceProgress) => void): Promise<Blob> {
  const piper = await loadPiper()
  if (piper.TtsSession._instance && piper.TtsSession._instance.voiceId !== voiceId) piper.TtsSession._instance = null
  const session = await piper.TtsSession.create({
    voiceId,
    progress: (progress) => {
      const phase = progress.url.startsWith('tts:') ? 'speak' : 'download'
      onProgress?.({ loaded: progress.loaded, total: progress.total, phase })
    },
  })
  const spoken = text.trim()
  if (!spoken) throw new Error('There is no wording to speak.')
  return session.predict(spoken)
}
