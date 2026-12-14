import type { PadId } from './music'

export const APP_NAME = 'IntentJot'
export const INTENT_PREFIX = 'It is my intention to '
export const DISCLAIMER = 'IntentJot is a personal growth tool, not medical or mental-health treatment.'
export const STICK_LINE = 'Hearing your own words, repeated, helps them stick.'
export const METHOD_URL = 'https://joewooten.substack.com/p/intention-statements'
export const SAMPLE_RATE = 22050
export const MAX_SESSION_SEC = 20 * 60
export const ENGINE_BYTES = 18_077_249 + 635_212 + 120_714 + 10_595_041

export const DEFAULT_AREA_NAMES = ['Spiritual', 'Mind', 'Family', 'Health', 'Social', 'Finances'] as const

export type PauseKind = 'off' | 'short' | 'medium' | 'long' | 'custom'

export type PauseChoice =
  | { kind: 'off' }
  | { kind: 'short' }
  | { kind: 'medium' }
  | { kind: 'long' }
  | { kind: 'custom'; seconds: number }

export type NeuralVoiceId =
  | 'en_US-ljspeech-medium'
  | 'en_GB-cori-medium'
  | 'en_US-joe-medium'
  | 'en_GB-northern_english_male-medium'

export type StatementVoice =
  | { kind: 'none' }
  | { kind: 'recording'; blobId: string; durationSec: number }
  | { kind: 'builtin' }
  | { kind: 'piper'; voiceId: NeuralVoiceId }

export type Area = {
  id: string
  name: string
  order: number
  createdAt: number
}

export type StatementVersion = {
  text: string
  at: number
}

export type Statement = {
  id: string
  areaId: string
  text: string
  versions: StatementVersion[]
  voice: StatementVoice
  pause: PauseChoice | null
  repeats: number | null
  order: number
  createdAt: number
  updatedAt: number
}

export type DailyAction = {
  id: string
  date: string
  text: string
  createdAt: number
}

export type ListenDay = {
  date: string
  seconds: number
  at: number
}

export type MusicChoice = { kind: 'pad'; id: PadId } | { kind: 'file'; blobId: string; name: string }

/** How the bed ends after the last statement. Playback rounds replay this whole ending. */
export type MusicEnding = 'fade' | 'finish'

export type Settings = {
  theme: 'dark' | 'light'
  pro: boolean
  voiceVolume: number
  musicVolume: number
  duck: boolean
  fadeSec: number
  musicEnding: MusicEnding
  pause: PauseChoice
  repeats: number
  playRounds: number
  shuffle: boolean
  music: MusicChoice
  pickAll: boolean
  pickedIds: string[]
  reminderHour: number
  reminderMinute: number
}

export type AudioBlob = {
  id: string
  mime: string
  bytes: ArrayBuffer
}

export type Segment = {
  statementId: string
  text: string
  start: number
  voiceEnd: number
  end: number
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  pro: false,
  voiceVolume: 1,
  musicVolume: 0.35,
  duck: true,
  fadeSec: 2,
  musicEnding: 'fade',
  pause: { kind: 'medium' },
  repeats: 1,
  playRounds: 1,
  shuffle: false,
  music: { kind: 'pad', id: 'dawn' },
  pickAll: true,
  pickedIds: [],
  reminderHour: 7,
  reminderMinute: 0,
}
