/** Free routine cap. Pro removes it. */
export const FREE_ROUTINE_LIMIT = 3

/** Free tracked-habit cap. A tracked habit is a routine step marked for consistency. Pro removes it. */
export const FREE_HABIT_LIMIT = 5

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
  printExtras: 'Print the week, the plan, routines, and a date range',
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

/** Daily page printing is Free. The other print views are Pro. */
export const PRINT_VIEWS = {
  day: { label: 'Daily page', free: true },
  week: { label: 'Week', free: false },
  plan: { label: 'Plan', free: false },
  routines: { label: 'Routines', free: false },
  range: { label: 'Date range', free: false },
} as const

export type PrintView = keyof typeof PRINT_VIEWS

export function canPrint(pro: boolean, view: PrintView): boolean {
  return PRINT_VIEWS[view].free || pro
}
