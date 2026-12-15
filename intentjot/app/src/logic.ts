import { isPadId } from './music'
import { allows } from './tiers'
import type { Area, ListenDay, MusicEnding, PauseChoice, Settings, Statement, StatementVersion } from './types'
import { DEFAULT_SETTINGS, INTENT_PREFIX, MAX_SESSION_SEC } from './types'

export const EMPTY_STATEMENT_LABEL = '(empty, tap to write)'

/** The opening phrase alone is not a statement. Add used to save it before any wording. */
export function isBlankWording(text: string): boolean {
  const trimmed = text.trim().toLowerCase()
  return trimmed.length === 0 || trimmed === INTENT_PREFIX.trim().toLowerCase()
}

export function statementCardText(text: string): string {
  return isBlankWording(text) ? EMPTY_STATEMENT_LABEL : text.trim()
}

export function localDate(time = Date.now()): string {
  const date = new Date(time)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function previousDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  date.setDate(date.getDate() - 1)
  return localDate(date.getTime())
}

export function pauseSeconds(choice: PauseChoice): number {
  switch (choice.kind) {
    case 'off':
      return 0
    case 'short':
      return 3
    case 'medium':
      return 7
    case 'long':
      return 15
    case 'custom':
      return Math.min(120, Math.max(0, Math.round(choice.seconds)))
  }
}

export function pauseLabel(choice: PauseChoice): string {
  switch (choice.kind) {
    case 'off':
      return 'Off'
    case 'short':
      return 'Short · 3s'
    case 'medium':
      return 'Medium · 7s'
    case 'long':
      return 'Long · 15s'
    case 'custom':
      return `Custom · ${pauseSeconds(choice)}s`
  }
}

export function effectivePause(statement: Statement, settings: Settings): PauseChoice {
  return statement.pause ?? settings.pause
}

export function activeRepeats(repeats: number): number {
  const count = Math.round(repeats)
  if (!Number.isFinite(count)) return 1
  return Math.min(5, Math.max(1, count))
}

export function utteranceRepeats(statement: Statement, settings: Settings): number {
  return activeRepeats(statement.repeats == null ? settings.repeats : statement.repeats)
}

export function cleanPlayRounds(value: unknown): number {
  const number = Number(value)
  if (number === 0 || number === 1 || number === 2 || number === 3 || number === 5) return number
  return 1
}

export function streakCount(dates: string[], today = localDate()): number {
  const have = new Set(dates)
  let cursor = have.has(today) ? today : previousDate(today)
  let count = 0
  while (have.has(cursor)) {
    count += 1
    cursor = previousDate(cursor)
  }
  return count
}

export function weekMarks(dates: string[], today = localDate()): { date: string; on: boolean }[] {
  const have = new Set(dates)
  const marks: { date: string; on: boolean }[] = []
  let cursor = today
  for (let i = 0; i < 6; i += 1) cursor = previousDate(cursor)
  for (let i = 0; i < 7; i += 1) {
    marks.push({ date: cursor, on: have.has(cursor) })
    cursor = nextDate(cursor)
  }
  return marks
}

function nextDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  date.setDate(date.getDate() + 1)
  return localDate(date.getTime())
}

export function editStatement(
  previous: Statement,
  patch: { text?: string; voice?: Statement['voice']; pause?: PauseChoice | null; repeats?: number | null },
  now: number,
): Statement {
  let next: Statement = { ...previous, versions: previous.versions.slice() }
  if (patch.text != null && patch.text !== previous.text) {
    const versions: StatementVersion[] = [{ text: previous.text, at: previous.updatedAt }, ...previous.versions].slice(0, 30)
    next = { ...next, text: patch.text, versions, updatedAt: now }
  }
  if (patch.voice) next = { ...next, voice: patch.voice, updatedAt: now }
  if (patch.pause !== undefined) next = { ...next, pause: patch.pause, updatedAt: now }
  if (patch.repeats !== undefined) next = { ...next, repeats: patch.repeats, updatedAt: now }
  return next
}

export function reorder<T extends { id: string; order: number }>(items: T[], id: string, direction: -1 | 1): T[] {
  const sorted = [...items].sort((a, b) => a.order - b.order)
  const index = sorted.findIndex((item) => item.id === id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= sorted.length) return sorted.map((item, order) => ({ ...item, order }))
  const next = sorted.slice()
  const [row] = next.splice(index, 1)
  next.splice(target, 0, row)
  return next.map((item, order) => ({ ...item, order }))
}

export function shuffleIds(ids: string[], seed: number): string[] {
  const next = ids.slice()
  let state = seed >>> 0 || 1
  for (let index = next.length - 1; index > 0; index -= 1) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    const swap = state % (index + 1)
    const hold = next[index]
    next[index] = next[swap]
    next[swap] = hold
  }
  return next
}

export type TimelineItem = { id: string; text: string; duration: number; pause: number }

export type TimelineSegment = { statementId: string; text: string; start: number; voiceEnd: number; end: number }

/** A click-free stop when the song is allowed to reach its own end. */
export const CLICK_FADE_SEC = 0.15

export function musicTailSeconds(input: {
  statementsEnd: number
  songLength: number
  ending: MusicEnding
  fadeSec: number
  maxTotal?: number
}): { tail: number; total: number; endFade: number } {
  const maxTotal = input.maxTotal ?? MAX_SESSION_SEC
  const statementsEnd = Math.max(0, input.statementsEnd)
  const room = Math.max(0, maxTotal - statementsEnd)
  const song = Math.max(0, input.songLength)
  if (input.ending !== 'finish' || song <= 0) {
    const wanted = song > 0 ? Math.max(input.fadeSec, 1.2) : 0
    const tail = Math.min(wanted, room)
    return { tail, total: statementsEnd + tail, endFade: Math.min(Math.max(0, input.fadeSec), tail) }
  }
  const into = statementsEnd % song
  const atBoundary = into < 0.05 || song - into < 0.05
  const remaining = atBoundary ? 0 : Math.min(song - into, song)
  let tail = Math.min(remaining, room)
  if (tail < CLICK_FADE_SEC) tail = Math.min(CLICK_FADE_SEC, room)
  return { tail, total: statementsEnd + tail, endFade: Math.min(CLICK_FADE_SEC, tail) }
}

export function buildTimeline(items: TimelineItem[], tail: number): { segments: TimelineSegment[]; total: number } {
  let cursor = 0
  const segments = items.map((item) => {
    const start = cursor
    const voiceEnd = start + Math.max(0, item.duration)
    const end = voiceEnd + Math.max(0, item.pause)
    cursor = end
    return { statementId: item.id, text: item.text, start, voiceEnd, end }
  })
  return { segments, total: cursor + Math.max(0, tail) }
}

export type GainOptions = {
  volume: number
  duck: boolean
  duckLevel: number
  fadeIn: number
  fadeOut: number
  attack: number
  release: number
}

export function musicGainAt(
  time: number,
  total: number,
  spans: { start: number; end: number }[],
  options: GainOptions,
): number {
  if (time < 0 || time > total) return 0
  let level = 1
  if (options.fadeIn > 0 && time < options.fadeIn) level *= time / options.fadeIn
  if (options.fadeOut > 0 && time > total - options.fadeOut) level *= Math.max(0, (total - time) / options.fadeOut)
  if (options.duck) {
    let duck = 1
    for (const span of spans) {
      const attackAt = span.start - options.attack
      const releaseAt = span.end + options.release
      if (time >= attackAt && time < span.start && options.attack > 0) {
        const unit = (time - attackAt) / options.attack
        duck = Math.min(duck, 1 - unit * (1 - options.duckLevel))
      } else if (time >= span.start && time < span.end) {
        duck = Math.min(duck, options.duckLevel)
      } else if (time >= span.end && time < releaseAt && options.release > 0) {
        const unit = (time - span.end) / options.release
        duck = Math.min(duck, options.duckLevel + unit * (1 - options.duckLevel))
      }
    }
    level *= duck
  }
  return level * options.volume
}

export function sessionTooLong(total: number): boolean {
  return total > MAX_SESSION_SEC
}

export function cleanPause(value: unknown): PauseChoice {
  if (!value || typeof value !== 'object') return { kind: 'medium' }
  const kind = (value as { kind?: unknown }).kind
  if (kind === 'off' || kind === 'short' || kind === 'medium' || kind === 'long') return { kind }
  if (kind === 'custom') {
    const seconds = Number((value as { seconds?: unknown }).seconds)
    return { kind: 'custom', seconds: Number.isFinite(seconds) ? Math.min(120, Math.max(0, Math.round(seconds))) : 7 }
  }
  return { kind: 'medium' }
}

export function cleanSettings(value: Partial<Settings> | null | undefined): Settings {
  const base = { ...DEFAULT_SETTINGS }
  if (!value) return base
  return {
    theme: value.theme === 'light' ? 'light' : 'dark',
    pro: value.pro === true,
    voiceVolume: clampUnit(value.voiceVolume, 1),
    musicVolume: clampUnit(value.musicVolume, 0.35),
    duck: value.duck !== false,
    fadeSec: clampNumber(value.fadeSec, 0, 8, 2),
    musicEnding: value.musicEnding === 'finish' ? 'finish' : 'fade',
    pause: cleanPause(value.pause),
    repeats: clampNumber(value.repeats, 1, 5, 1),
    playRounds: cleanPlayRounds(value.playRounds),
    shuffle: value.shuffle === true,
    music:
      value.music?.kind === 'file' && typeof value.music.blobId === 'string'
        ? { kind: 'file', blobId: value.music.blobId, name: value.music.name || 'Music' }
        : value.music?.kind === 'pad' && typeof value.music.id === 'string' && isPadId(value.music.id)
          ? { kind: 'pad', id: value.music.id }
          : base.music,
    pickAll: value.pickAll !== false,
    pickedIds: Array.isArray(value.pickedIds) ? value.pickedIds.filter((id) => typeof id === 'string') : [],
    reminderHour: clampNumber(value.reminderHour, 0, 23, 7),
    reminderMinute: clampNumber(value.reminderMinute, 0, 59, 0),
  }
}

function clampUnit(value: unknown, fallback: number): number {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(1, Math.max(0, number))
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

export function cacheKey(voiceId: string, text: string): string {
  let hash = 5381
  const source = `${voiceId}\n${text.trim()}`
  for (let index = 0; index < source.length; index += 1) hash = (Math.imul(hash, 33) ^ source.charCodeAt(index)) >>> 0
  return `tts-${voiceId}-${hash.toString(16)}`
}

export function voiceLabel(statement: Statement): string {
  switch (statement.voice.kind) {
    case 'none':
      return 'No voice yet'
    case 'recording':
      return 'Your voice'
    case 'builtin':
      return 'Warm tone'
    case 'piper':
      return 'Natural voice'
  }
}

export function hasVoice(statement: Statement): boolean {
  return statement.voice.kind !== 'none'
}

export function selectedStatements(areas: Area[], statements: Statement[], settings: Settings): Statement[] {
  const areaOrder = new Map(areas.map((area) => [area.id, area.order]))
  const voiced = statements.filter(hasVoice)
  const picked = settings.pickAll ? voiced : voiced.filter((statement) => settings.pickedIds.includes(statement.id))
  return picked.slice().sort((a, b) => {
    const area = (areaOrder.get(a.areaId) ?? 0) - (areaOrder.get(b.areaId) ?? 0)
    if (area !== 0) return area
    return a.order - b.order
  })
}

export function orderedForSession(statements: Statement[], settings: Settings, seed = 1): Statement[] {
  if (!settings.shuffle) return statements
  const byId = new Map(statements.map((statement) => [statement.id, statement]))
  return shuffleIds(
    statements.map((item) => item.id),
    seed,
  ).flatMap((id) => {
    const statement = byId.get(id)
    return statement ? [statement] : []
  })
}

export function musicForSession(settings: Settings): Settings['music'] {
  if (settings.music.kind === 'file' && !allows(settings.pro, 'importMusic')) return { kind: 'pad', id: 'dawn' }
  return settings.music
}

export function listenSeconds(days: ListenDay[]): number {
  return days.reduce((sum, day) => sum + day.seconds, 0)
}

export function reminderClock(settings: Settings): string {
  return `${String(settings.reminderHour).padStart(2, '0')}:${String(settings.reminderMinute).padStart(2, '0')}`
}

export function parseClock(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}
