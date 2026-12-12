import type { NeuralVoiceId } from '../types'
import { ENGINE_BYTES } from '../types'

export type NeuralVoice = {
  id: NeuralVoiceId
  label: string
  detail: string
  bytes: number
  license: string
}

export const NEURAL_VOICES: NeuralVoice[] = [
  {
    id: 'en_US-ljspeech-medium',
    label: 'LJ',
    detail: 'Clear, female, American',
    bytes: 63_531_379,
    license: 'Public domain (LJ Speech)',
  },
  {
    id: 'en_GB-cori-medium',
    label: 'Cori',
    detail: 'Steady, female, British',
    bytes: 63_531_379,
    license: 'Public domain (LibriVox)',
  },
  {
    id: 'en_US-joe-medium',
    label: 'Joe',
    detail: 'Steady, male, American. A Piper voice, not a recording of a person you know.',
    bytes: 63_201_294,
    license: 'CC0',
  },
  {
    id: 'en_GB-northern_english_male-medium',
    label: 'Northern',
    detail: 'Male, British',
    bytes: 63_201_294,
    license: 'CC BY-SA 4.0',
  },
]

export function neuralVoice(id: string): NeuralVoice | undefined {
  return NEURAL_VOICES.find((voice) => voice.id === id)
}

export const ENGINE_NOTE = `The first natural voice also downloads a shared speech engine (${formatRough(ENGINE_BYTES)}). After that, each voice is its own download. Words are spoken on this device. They are not sent anywhere.`

function formatRough(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`
}

export function isNeuralId(id: string): id is NeuralVoiceId {
  return NEURAL_VOICES.some((voice) => voice.id === id)
}
