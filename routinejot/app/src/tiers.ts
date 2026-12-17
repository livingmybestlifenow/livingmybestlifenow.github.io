import type { ThemeName } from './types'

/** Free routine cap. Pro removes it. */
export const FREE_ROUTINE_LIMIT = 3

/** Free tracked-habit cap. A tracked habit is a routine step marked for consistency. Pro removes it. */
export const FREE_HABIT_LIMIT = 5

/** Free length of one note. Pro removes it. A note that is already longer is kept whole. */
export const FREE_NOTE_CHAR_LIMIT = 500

/**
 * What the Pro flag unlocks. One local switch turns all of these on for the sandbox test.
 * Payments are not wired up. Daily tasks, pillars, CSV export, and the calendar file stay free.
 * Notes stay on Free, with FREE_NOTE_CHAR_LIMIT.
 */
export const PRO_FLAGS = {
  unlimitedRoutines: 'Unlimited routines',
  unlimitedHabits: 'Unlimited tracked habits',
  unlimitedNotes: 'Unlimited notes',
  stepTimers: 'Step timers',
  weeklyPlan: 'Weekly plan and review',
  advancedStats: 'A closer look at the last few weeks',
  themes: 'Night themes and the other soft themes',
  sounds: 'The full set of calm and alert tones',
  printing: 'Week, plan, routines, and date-range printing',
} as const

export type ProFlag = keyof typeof PRO_FLAGS

export function allows(pro: boolean, flag: ProFlag): boolean {
  return pro && Object.prototype.hasOwnProperty.call(PRO_FLAGS, flag)
}

/** Paper, plus one theme from each family. Night versions and the other soft themes are not in this list. */
export const FREE_THEME_IDS = ['light', 'floral', 'bold', 'dawn'] as const

/** Needs the Pro sandbox switch. */
export const PRO_THEME_IDS = [
  'dark',
  'floral-dark',
  'bold-dark',
  'dawn-dark',
  'haze',
  'haze-dark',
  'glaze',
  'glaze-dark',
  'candle',
  'candle-dark',
  'pebble',
  'pebble-dark',
] as const

const ALL_THEME_IDS: ReadonlySet<string> = new Set([...FREE_THEME_IDS, ...PRO_THEME_IDS])

export function isKnownThemeId(value: unknown): value is ThemeName {
  return typeof value === 'string' && ALL_THEME_IDS.has(value)
}

export function canUseTheme(pro: boolean, themeId: string): boolean {
  if ((FREE_THEME_IDS as readonly string[]).includes(themeId)) return true
  if (!pro) return false
  return (PRO_THEME_IDS as readonly string[]).includes(themeId)
}

export function canAddRoutine(pro: boolean, routineCount: number): boolean {
  return allows(pro, 'unlimitedRoutines') || routineCount < FREE_ROUTINE_LIMIT
}

export function canTrackHabit(pro: boolean, trackedCount: number): boolean {
  return allows(pro, 'unlimitedHabits') || trackedCount < FREE_HABIT_LIMIT
}

export function routineLimitMessage(): string {
  return `Free includes ${FREE_ROUTINE_LIMIT} routines. Pro removes the cap. Nothing is charged in this test.`
}

export function habitLimitMessage(): string {
  return `Free includes ${FREE_HABIT_LIMIT} tracked habits. Pro removes the cap. Nothing is charged in this test.`
}

/** Block additions past the Free cap. A note that is already longer is not shortened. */
export function boundedNote(pro: boolean, previous: string, next: string): string {
  if (allows(pro, 'unlimitedNotes') || next.length <= FREE_NOTE_CHAR_LIMIT || next.length <= previous.length) return next
  if (previous.length > FREE_NOTE_CHAR_LIMIT) return previous
  return next.slice(0, FREE_NOTE_CHAR_LIMIT)
}

/** Calm tones. The first one is free. */
export const CALM_SOUND_IDS = ['soft-bell', 'rain-hush', 'bowl', 'night-chime'] as const

/** Alert tones. The first one is free. */
export const ALERT_SOUND_IDS = ['clear-ping', 'double-tap', 'bright-chime', 'steady-pulse'] as const

export const FREE_CALM_SOUND_ID = CALM_SOUND_IDS[0]
export const FREE_ALERT_SOUND_ID = ALERT_SOUND_IDS[0]

export function canUseSound(pro: boolean, soundId: string, kind: 'calm' | 'alert'): boolean {
  const allowed = kind === 'calm' ? CALM_SOUND_IDS : ALERT_SOUND_IDS
  const freeId = kind === 'calm' ? FREE_CALM_SOUND_ID : FREE_ALERT_SOUND_ID
  if (!(allowed as readonly string[]).includes(soundId)) return false
  return pro || soundId === freeId
}

/** The day page. Longer printouts are not in this list. */
export const FREE_PRINT_KIND = 'day' as const

/** Needs the Pro sandbox switch. */
export const PRO_PRINT_KINDS = ['week', 'plan', 'routines', 'range'] as const

export type PrintKind = typeof FREE_PRINT_KIND | (typeof PRO_PRINT_KINDS)[number]

export function canPrint(pro: boolean, kind: string): boolean {
  if (kind === FREE_PRINT_KIND) return true
  return pro && (PRO_PRINT_KINDS as readonly string[]).includes(kind)
}
