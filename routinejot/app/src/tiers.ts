/** Free routine cap. Pro removes it. */
export const FREE_ROUTINE_LIMIT = 3

/** Free tracked-habit cap. A tracked habit is a routine step marked for consistency. Pro removes it. */
export const FREE_HABIT_LIMIT = 5

/** Free length of one day's note. Pro removes it. A note that is already longer is kept whole. */
export const FREE_NOTE_LIMIT = 500

/**
 * What the Pro flag unlocks. One local switch turns all of these on for the sandbox test.
 * Payments are not wired up. Daily tasks, pillars, CSV export, and the calendar file stay free.
 * Notes stay on Free, with FREE_NOTE_LIMIT.
 */
export const PRO_FLAGS = {
  unlimitedRoutines: 'Unlimited routines',
  unlimitedHabits: 'Unlimited tracked habits',
  unlimitedNotes: 'Unlimited notes',
  stepTimers: 'Step timers',
  weeklyPlan: 'Weekly plan and review',
  advancedStats: 'A closer look at the last few weeks',
  themes: 'Light and dark themes',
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

/** Keep a note that is already over the Free cap. Only extra new characters are left off. */
export function boundedNote(pro: boolean, previous: string, next: string): string {
  if (allows(pro, 'unlimitedNotes') || next.length <= previous.length || next.length <= FREE_NOTE_LIMIT) return next
  return next.slice(0, Math.max(FREE_NOTE_LIMIT, previous.length))
}
