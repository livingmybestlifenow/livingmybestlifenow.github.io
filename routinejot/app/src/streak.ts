import { addDays, isStepDone, localDate, plannedDates, routinesForDate } from './logic'
import type { Completion, Routine, Snapshot } from './types'

/** Days since the last open before a welcome-back note. One quiet day is not a gap. */
export const WELCOME_GAP_DAYS = 3

export type StreakCount = {
  current: number
  best: number
  total: number
  /** The latest closed day was a single miss, and the run before it is still counted. */
  slipped: boolean
}

export type DayMark = { done: boolean; open: boolean }

const EMPTY_STREAK: StreakCount = { current: 0, best: 0, total: 0, slipped: false }

/**
 * Count a run of done days. One missed day in a row does not clear the run.
 * Two missed days in a row do. An open day (today, not done yet) is not a miss.
 * The count is done days only. A forgiven miss is not added, and it is not a failure.
 */
export function countStreak(marks: DayMark[]): StreakCount {
  let chain = 0
  let best = 0
  let total = 0
  let prevMiss = false
  let slipped = false
  for (const mark of marks) {
    if (mark.done) {
      total += 1
      chain += 1
      prevMiss = false
      slipped = false
      if (chain > best) best = chain
      continue
    }
    if (mark.open) {
      slipped = prevMiss && chain > 0
      continue
    }
    if (prevMiss) {
      chain = 0
      prevMiss = true
      slipped = false
    } else {
      prevMiss = true
      slipped = chain > 0
    }
  }
  return { current: chain, best, total, slipped }
}

export function habitStreak(routine: Routine, stepId: string, completions: Completion[], today: string): StreakCount {
  const created = localDate(routine.createdAt)
  if (created > today) return { ...EMPTY_STREAK }
  const planned = plannedDates(routine.days, created, today, created)
  return countStreak(
    planned.map((date) => {
      const done = isStepDone(completions, date, routine.id, stepId)
      return { done, open: date === today && !done }
    }),
  )
}

export function activityDates(snapshot: Pick<Snapshot, 'completions' | 'tasks' | 'notes'>): string[] {
  const dates = new Set<string>()
  for (const row of snapshot.completions) if (row.done && row.date) dates.add(row.date)
  for (const task of snapshot.tasks) if (task.status === 'done' && task.date) dates.add(task.date)
  for (const note of snapshot.notes) if (note.date && note.text.trim()) dates.add(note.date)
  return [...dates]
}

export function showingUpStreak(snapshot: Pick<Snapshot, 'completions' | 'tasks' | 'notes'>, today: string): StreakCount {
  const dates = activityDates(snapshot).filter((date) => date <= today).sort()
  if (!dates.length) return { ...EMPTY_STREAK }
  const active = new Set(dates)
  const marks: DayMark[] = []
  let cursor = dates[0]
  while (cursor <= today) {
    const done = active.has(cursor)
    marks.push({ done, open: cursor === today && !done })
    cursor = addDays(cursor, 1)
  }
  return countStreak(marks)
}

export function daysBetween(from: string, to: string): number {
  const [year, month, day] = from.split('-').map(Number)
  const [yearTo, monthTo, dayTo] = to.split('-').map(Number)
  const a = Date.UTC(year, (month || 1) - 1, day || 1)
  const b = Date.UTC(yearTo, (monthTo || 1) - 1, dayTo || 1)
  return Math.round((b - a) / 86400000)
}

function daysWord(count: number): string {
  return count === 1 ? '1 day' : `${count} days`
}

export function streakHeadline(streak: StreakCount): string {
  if (streak.current <= 0 && streak.total <= 0) return 'No days yet'
  if (streak.current <= 0) return 'Ready when you are'
  return daysWord(streak.current)
}

export function streakAside(streak: StreakCount): string {
  return `Best ${daysWord(streak.best)} · ${daysWord(streak.total)} in all`
}

export function habitSlipNote(streak: StreakCount): string | null {
  if (streak.slipped && streak.current > 0) return 'One planned day slipped. The next one keeps this going.'
  return null
}

export function showingSlipNote(streak: StreakCount): string | null {
  if (streak.slipped && streak.current > 0) return 'One day slipped. Showing up today keeps this going.'
  return null
}

export function freshStartNote(streak: StreakCount): string | null {
  if (streak.current <= 0 && streak.total > 0 && !streak.slipped) return 'The count starts again from today. Your best run stays.'
  return null
}

export type Presence = {
  lastSeen: string | null
  welcomedOn: string | null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function dateOrNull(value: unknown): string | null {
  return typeof value === 'string' && ISO_DATE.test(value) ? value : null
}

export function cleanPresence(value: unknown): Presence {
  const row = value && typeof value === 'object' ? (value as Partial<Presence>) : {}
  return { lastSeen: dateOrNull(row.lastSeen), welcomedOn: dateOrNull(row.welcomedOn) }
}

export function samePresence(a: Presence, b: Presence): boolean {
  return a.lastSeen === b.lastSeen && a.welcomedOn === b.welcomedOn
}

export function latestActivity(snapshot: Pick<Snapshot, 'completions' | 'tasks' | 'notes'>, today: string): string | null {
  const dates = activityDates(snapshot).filter((date) => date <= today).sort()
  return dates.at(-1) ?? null
}

export const WELCOME_LINES = [
  'Good to see you. The page is where you left it.',
  'Welcome back. Today can be a small one.',
  'You came back. That is the part that counts.',
  'Hello again. Nothing here needs an apology.',
  'Glad you opened this. Pick up wherever you like.',
  'The notebook held your place.',
  'It has been a few days. A short version of one habit is enough.',
] as const

export function welcomeLine(iso: string): string {
  const key = Number(iso.replaceAll('-', ''))
  if (!Number.isFinite(key)) return WELCOME_LINES[0]
  return WELCOME_LINES[Math.abs(key) % WELCOME_LINES.length] ?? WELCOME_LINES[0]
}

export function awayLabel(days: number): string {
  return days === 1 ? 'It has been 1 day.' : `It has been ${days} days.`
}

export type TwoMinuteOffer = {
  routineName: string
  stepLabel: string
  twoMinute: string
}

export function twoMinuteOffer(snapshot: Pick<Snapshot, 'routines'>, today: string): TwoMinuteOffer | null {
  const ordered = snapshot.routines.slice().sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
  const todayRoutines = routinesForDate(ordered, today)
  const pools = [todayRoutines, ordered]
  const seen = new Set<string>()
  for (const pool of pools) {
    for (const routine of pool) {
      if (seen.has(routine.id)) continue
      seen.add(routine.id)
      for (const step of routine.steps) {
        const twoMinute = step.twoMinute.trim()
        if (step.tracked && twoMinute) return { routineName: routine.name, stepLabel: step.label, twoMinute }
      }
    }
  }
  return null
}

export function welcomeKept(snapshot: Snapshot, today: string): string {
  const show = showingUpStreak(snapshot, today)
  let best: { label: string; days: number } | null = null
  for (const routine of snapshot.routines) {
    for (const step of routine.steps) {
      if (!step.tracked) continue
      const streak = habitStreak(routine, step.id, snapshot.completions, today)
      if (!best || streak.best > best.days) best = { label: step.label, days: streak.best }
    }
  }
  const sentences: string[] = []
  if (show.total > 0) {
    sentences.push(show.total === 1 ? 'You already have 1 day on these pages.' : `You already have ${show.total} days on these pages.`)
    if (show.best > 0) sentences.push(`Your best run of showing up is ${daysWord(show.best)}.`)
  }
  if (best && best.days > 0) {
    sentences.push(`${best.label} still has a best of ${daysWord(best.days)}.`)
  }
  if (!sentences.length) return 'The page is ready when you are.'
  return sentences.join(' ')
}

export type WelcomeOffer = {
  awayDays: number
  line: string
  kept: string
  away: string
  suggestion: TwoMinuteOffer | null
}

export function welcomeOffer(presence: Presence, snapshot: Snapshot, today: string): WelcomeOffer | null {
  if (presence.welcomedOn === today) return null
  const last = presence.lastSeen ?? latestActivity(snapshot, today)
  if (!last || last >= today) return null
  const awayDays = daysBetween(last, today)
  if (awayDays < WELCOME_GAP_DAYS) return null
  return {
    awayDays,
    line: welcomeLine(today),
    kept: welcomeKept(snapshot, today),
    away: awayLabel(awayDays),
    suggestion: twoMinuteOffer(snapshot, today),
  }
}

export function presenceAfterOpen(presence: Presence, snapshot: Snapshot, today: string, onboarded: boolean): { presence: Presence; offer: WelcomeOffer | null } {
  if (!onboarded) return { presence: { ...presence, lastSeen: today }, offer: null }
  const offer = welcomeOffer(presence, snapshot, today)
  if (!offer) return { presence: { ...presence, lastSeen: today }, offer: null }
  const last = presence.lastSeen ?? latestActivity(snapshot, today)
  return { presence: { lastSeen: last, welcomedOn: presence.welcomedOn }, offer }
}
