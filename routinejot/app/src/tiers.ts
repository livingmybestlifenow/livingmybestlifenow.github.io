/** Free routine cap. Pro removes it. */
export const FREE_ROUTINE_LIMIT = 3

/** Free tracked-habit cap. A tracked habit is a routine step marked for consistency. Pro removes it. */
export const FREE_HABIT_LIMIT = 5

/**
 * Original tones synthesized in the app. Free includes one calm and one alert.
 * Change `free` here to move a sound between Free and Pro.
 */
export const SOUND_CHOICES = [
  { id: 'lumen', name: 'Lumen', group: 'calm', free: true, detail: 'Soft chime' },
  { id: 'vessel', name: 'Vessel', group: 'calm', free: false, detail: 'Slow singing bowl' },
  { id: 'thicket', name: 'Thicket', group: 'calm', free: false, detail: 'Gentle high notes' },
  { id: 'amber', name: 'Amber', group: 'calm', free: false, detail: 'Warm mallet tones' },
  { id: 'spark', name: 'Spark', group: 'alert', free: true, detail: 'Bright bells' },
  { id: 'pulse', name: 'Pulse', group: 'alert', free: false, detail: 'Quick pulse' },
  { id: 'beacon', name: 'Beacon', group: 'alert', free: false, detail: 'Firm beep' },
  { id: 'ascent', name: 'Ascent', group: 'alert', free: false, detail: 'Rising tone' },
] as const

export type SoundId = (typeof SOUND_CHOICES)[number]['id']

export function soundIsFree(id: string): boolean {
  return SOUND_CHOICES.some((sound) => sound.id === id && sound.free)
}

export function isSoundId(value: unknown): value is SoundId {
  return typeof value === 'string' && SOUND_CHOICES.some((sound) => sound.id === value)
}

export function soundFor(pro: boolean, id: string, group: 'calm' | 'alert'): SoundId {
  if (isSoundId(id) && (pro || soundIsFree(id))) return id
  return group === 'calm' ? 'lumen' : 'spark'
}

/**
 * What the Pro flag unlocks. One local switch turns all of these on for the sandbox test.
 * Payments are not wired up. Daily tasks, notes, pillars, and CSV export stay free.
 */
export const PRO_FLAGS = {
  unlimitedRoutines: 'Unlimited routines',
  unlimitedHabits: 'Unlimited tracked habits',
  stepTimers: 'Step timers',
  weeklyPlan: 'Weekly plan and review',
  advancedStats: 'A closer look at the last few weeks',
  themes: 'Light and dark themes',
  calendarExport: 'Calendar file for routine reminders',
  sounds: 'The other calm and alert sounds',
} as const

export type ProFlag = keyof typeof PRO_FLAGS

export function allows(pro: boolean, flag: ProFlag): boolean {
  return pro && Object.prototype.hasOwnProperty.call(PRO_FLAGS, flag)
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
