import { FREE_HABIT_LIMIT, canAddRoutine, canTrackHabit, canUseTheme, habitLimitMessage, isKnownThemeId, routineLimitMessage } from './tiers'
import {
  ALL_DAYS,
  DAY_LABELS,
  DEFAULT_SETTINGS,
  IDENTITY_PREFIX,
  type Completion,
  type Goal,
  type Identity,
  type Pillar,
  type Priority,
  type Routine,
  type RoutineStep,
  type ScreenOverlay,
  type ScreenPlace,
  type ScreenTab,
  type Settings,
  type Snapshot,
  type Task,
  type TaskStatus,
  type WeekPlan,
} from './types'

export function localDate(time: number | Date = Date.now()): string {
  const date = time instanceof Date ? time : new Date(time)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function parseISO(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

export function addDays(iso: string, days: number): string {
  const date = parseISO(iso)
  date.setDate(date.getDate() + days)
  return localDate(date)
}

/** Move by calendar months. Day 31 lands on the last day of a shorter month. */
export function addMonths(iso: string, months: number): string {
  const date = parseISO(iso)
  const day = date.getDate()
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, last))
  return localDate(target)
}

/** Move by calendar years. Feb 29 lands on Feb 28 in a non-leap year. */
export function addYears(iso: string, years: number): string {
  return addMonths(iso, years * 12)
}

/** Accept YYYY-MM-DD or M/D/YYYY. Returns null when the calendar day does not exist. */
export function parseTypedDate(raw: string): string | null {
  const text = raw.trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  let year = 0
  let month = 0
  let day = 0
  if (iso) {
    year = Number(iso[1])
    month = Number(iso[2])
    day = Number(iso[3])
  } else if (slash) {
    month = Number(slash[1])
    day = Number(slash[2])
    year = Number(slash[3])
  } else {
    return null
  }
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return null
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return localDate(date)
}

export function weekday(iso: string): number {
  return parseISO(iso).getDay()
}

/** Monday-start week containing the given day. */
export function weekStart(iso: string): string {
  const date = parseISO(iso)
  const day = date.getDay()
  const diff = day === 0 ? -6 : 1 - day
  date.setDate(date.getDate() + diff)
  return localDate(date)
}

export function weekDates(start: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(start, index))
}

export function byOrder<T extends { order: number; createdAt?: number }>(items: T[]): T[] {
  return items.slice().sort((a, b) => a.order - b.order || (a.createdAt ?? 0) - (b.createdAt ?? 0))
}

export function moveItem<T extends { id: string; order: number; createdAt?: number }>(items: T[], id: string, direction: -1 | 1): T[] {
  const ordered = byOrder(items)
  const index = ordered.findIndex((item) => item.id === id)
  const next = index + direction
  if (index < 0 || next < 0 || next >= ordered.length) return ordered
  const copy = ordered.slice()
  const [item] = copy.splice(index, 1)
  copy.splice(next, 0, item)
  return copy.map((entry, order) => ({ ...entry, order }))
}

export function moveIndex<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const next = index + direction
  if (index < 0 || next < 0 || next >= items.length) return items
  const copy = items.slice()
  const [item] = copy.splice(index, 1)
  copy.splice(next, 0, item)
  return copy
}

export function priorityCode(priority: Priority, rank: number): string {
  return `${priority}${rank}`
}

export function sameDay(task: Task, date: string | null): boolean {
  return task.date === date
}

export function tasksOn(tasks: Task[], date: string | null, priority?: Priority): Task[] {
  return tasks.filter((task) => sameDay(task, date) && (priority == null || task.priority === priority))
}

function byRank(a: Task, b: Task): number {
  return a.rank - b.rank || a.createdAt - b.createdAt
}

export function sortTasks(tasks: Task[]): Task[] {
  const weight: Record<Priority, number> = { A: 0, B: 1, C: 2 }
  return tasks.slice().sort((a, b) => weight[a.priority] - weight[b.priority] || byRank(a, b))
}

export function nextRank(tasks: Task[], date: string | null, priority: Priority): number {
  const ranks = tasksOn(tasks, date, priority).map((task) => task.rank)
  return ranks.length ? Math.max(...ranks) + 1 : 1
}

export function resequence(tasks: Task[], date: string | null, priority: Priority): Task[] {
  const group = tasksOn(tasks, date, priority).sort(byRank)
  const rankOf = new Map(group.map((task, index) => [task.id, index + 1]))
  return tasks.map((task) => (rankOf.has(task.id) ? { ...task, rank: rankOf.get(task.id) ?? task.rank } : task))
}

export function withTask(tasks: Task[], task: Task): Task[] {
  const exists = tasks.some((item) => item.id === task.id)
  const next = exists ? tasks.map((item) => (item.id === task.id ? task : item)) : [...tasks, task]
  return resequence(next, task.date, task.priority)
}

export function changePriority(tasks: Task[], id: string, priority: Priority): Task[] {
  const task = tasks.find((item) => item.id === id)
  if (!task || task.priority === priority) return tasks
  const previous = task.priority
  const date = task.date
  const moved = tasks.map((item) =>
    item.id === id ? { ...item, priority, rank: nextRank(tasks, date, priority), updatedAt: Date.now() } : item,
  )
  return resequence(resequence(moved, date, previous), date, priority)
}

export function moveRank(tasks: Task[], id: string, direction: -1 | 1): Task[] {
  const task = tasks.find((item) => item.id === id)
  if (!task) return tasks
  const group = tasksOn(tasks, task.date, task.priority).sort(byRank)
  const index = group.findIndex((item) => item.id === id)
  const next = index + direction
  if (index < 0 || next < 0 || next >= group.length) return tasks
  const ordered = group.slice()
  const [item] = ordered.splice(index, 1)
  ordered.splice(next, 0, item)
  const rankOf = new Map(ordered.map((entry, order) => [entry.id, order + 1]))
  return tasks.map((entry) => (rankOf.has(entry.id) ? { ...entry, rank: rankOf.get(entry.id) ?? entry.rank, updatedAt: Date.now() } : entry))
}

export function moveTaskToDate(tasks: Task[], id: string, toDate: string, now = Date.now()): Task[] {
  const task = tasks.find((item) => item.id === id)
  if (!task || !toDate || task.date === toDate) return tasks
  const from = task.date
  const relocated: Task = {
    ...task,
    date: toDate,
    rank: nextRank(
      tasks.filter((item) => item.id !== id),
      toDate,
      task.priority,
    ),
    status: task.status === 'deleted' || task.status === 'done' ? 'open' : task.status,
    forwardedFrom: from,
    updatedAt: now,
  }
  const replaced = tasks.map((item) => (item.id === id ? relocated : item))
  const sequenced = resequence(replaced, toDate, task.priority)
  return from == null ? sequenced : resequence(sequenced, from, task.priority)
}

export function setStatus(tasks: Task[], id: string, status: TaskStatus, now = Date.now()): Task[] {
  return tasks.map((task) => (task.id === id ? { ...task, status, updatedAt: now } : task))
}

export function dayTasks(tasks: Task[], date: string): Task[] {
  return sortTasks(tasks.filter((task) => task.date === date))
}

export function masterTasks(tasks: Task[]): Task[] {
  return sortTasks(tasks.filter((task) => task.date == null && task.status !== 'deleted'))
}

export function tasksInWeek(tasks: Task[], start: string): Task[] {
  const dates = new Set(weekDates(start))
  return sortTasks(tasks.filter((task) => task.date != null && dates.has(task.date) && task.status !== 'deleted'))
}

export function routinesForDate(routines: Routine[], iso: string): Routine[] {
  const day = weekday(iso)
  return byOrder(routines)
    .filter((routine) => routine.days.includes(day))
    .sort((a, b) => {
      if (a.time && b.time) return a.time.localeCompare(b.time)
      if (a.time) return -1
      if (b.time) return 1
      return a.order - b.order
    })
}

export type Timing = 'due' | 'later' | 'anytime'

export function routineTiming(time: string | null, now: Date): Timing {
  if (!time) return 'anytime'
  const [hour, minute] = time.split(':').map(Number)
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 'anytime'
  const current = now.getHours() * 60 + now.getMinutes()
  return current >= hour * 60 + minute ? 'due' : 'later'
}

export function completionId(date: string, routineId: string, stepId: string): string {
  return `${date}|${routineId}|${stepId}`
}

export function isStepDone(completions: Completion[], date: string, routineId: string, stepId: string): boolean {
  return completions.some((row) => row.date === date && row.routineId === routineId && row.stepId === stepId && row.done)
}

export function routineProgress(routine: Routine, completions: Completion[], date: string): { done: number; total: number } {
  const total = routine.steps.length
  const done = routine.steps.filter((step) => isStepDone(completions, date, routine.id, step.id)).length
  return { done, total }
}

export const STEP_CUE_TEMPLATE = 'After I [current habit], I will [this] at [time] in [place]'
export const ROUTINE_CUE_TEMPLATE = 'After I [current habit], I will [this routine] at [time or place]'

const CUE_TEMPLATES = new Set([STEP_CUE_TEMPLATE, ROUTINE_CUE_TEMPLATE])

const CUE_BRACKET = /\[[^[\]]+\]/g

export function cueBrackets(cue: string): { start: number; end: number; label: string }[] {
  return [...cue.matchAll(CUE_BRACKET)].map((match) => {
    const start = match.index ?? 0
    return { start, end: start + match[0].length, label: match[0].slice(1, -1) }
  })
}

export function nextBracket(cue: string, cursor: number): { start: number; end: number } | null {
  const brackets = cueBrackets(cue)
  if (!brackets.length) return null
  const inside = brackets.find((item) => cursor > item.start && cursor < item.end)
  const chosen = inside ?? brackets.find((item) => item.start >= cursor) ?? brackets[0]
  return chosen ? { start: chosen.start, end: chosen.end } : null
}

export function cueForSave(cue: string): string {
  const trimmed = cue.trim()
  return CUE_TEMPLATES.has(trimmed) ? '' : trimmed
}

export function editorCue(saved: string): string {
  return saved.trim() ? saved : STEP_CUE_TEMPLATE
}

export function editorRoutineCue(saved: string): string {
  return saved.trim() ? saved : ROUTINE_CUE_TEMPLATE
}

export type CuePick = {
  id: string
  name: string
  phrase: string
  group: 'suggestion' | 'earlier' | 'other'
}

const OTHER_HABIT_LIMIT = 6

export function cuePhrase(label: string): string {
  const trimmed = label.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1)
}

export function fillCueBlank(cue: string, blank: string, phrase: string): string {
  const target = cueBrackets(cue).find((item) => item.label === blank)
  if (!target || !phrase) return cue
  return `${cue.slice(0, target.start)}${phrase}${cue.slice(target.end)}`
}

export function cuePicks(
  steps: { id: string; label: string }[],
  index: number,
  otherHabits: { id: string; label: string }[],
): CuePick[] {
  const earlier = steps.slice(0, index).filter((step) => step.label.trim())
  const picks: CuePick[] = []
  const seen = new Set<string>()
  function add(step: { id: string; label: string }, group: CuePick['group']) {
    const phrase = cuePhrase(step.label)
    if (!phrase || seen.has(phrase.toLowerCase())) return
    seen.add(phrase.toLowerCase())
    picks.push({ id: step.id, name: step.label.trim(), phrase, group })
  }
  const previous = earlier.at(-1)
  if (previous) add(previous, 'suggestion')
  for (const step of earlier.slice(0, -1).reverse()) add(step, 'earlier')
  for (const habit of otherHabits) {
    if (picks.filter((item) => item.group === 'other').length >= OTHER_HABIT_LIMIT) break
    add(habit, 'other')
  }
  return picks
}

export function chainCue(previousLabel: string, label: string): string {
  const previous = previousLabel.trim() || 'the previous step'
  const next = label.trim() || 'this'
  return `After I ${previous}, I will ${next}`
}

export function trackedSteps(routines: Routine[], exceptId?: string): number {
  return routines
    .filter((routine) => routine.id !== exceptId)
    .reduce((sum, routine) => sum + routine.steps.filter((step) => step.tracked).length, 0)
}

export function habitRoom(pro: boolean, routines: Routine[], exceptId?: string): number {
  if (canTrackHabit(pro, FREE_HABIT_LIMIT)) return Number.MAX_SAFE_INTEGER
  return Math.max(0, FREE_HABIT_LIMIT - trackedSteps(routines, exceptId))
}

export function assertRoutineSave(pro: boolean, routines: Routine[], routine: Routine, isNew: boolean): void {
  if (isNew && !canAddRoutine(pro, routines.length)) throw new Error(routineLimitMessage())
  const used = trackedSteps(routines, routine.id) + routine.steps.filter((step) => step.tracked).length
  if (used > 0 && !canTrackHabit(pro, used - 1)) throw new Error(habitLimitMessage())
}

export function plannedDates(days: number[], from: string, to: string, createdOn: string): string[] {
  if (from > to) return []
  const allowed = new Set(days)
  const dates: string[] = []
  let cursor = from < createdOn ? createdOn : from
  while (cursor <= to) {
    if (cursor >= createdOn && allowed.has(weekday(cursor))) dates.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return dates
}

export type Consistency = { done: number; planned: number; daily: boolean }

export function consistency(
  routine: Routine,
  stepId: string,
  completions: Completion[],
  today: string,
): Consistency {
  const start = addDays(today, -29)
  const planned = plannedDates(routine.days, start, today, localDate(routine.createdAt))
  const done = planned.filter((date) => isStepDone(completions, date, routine.id, stepId)).length
  return { done, planned: planned.length, daily: routine.days.length >= 7 }
}

export function consistencyLabel(stat: Consistency): string {
  if (stat.planned === 0) return 'No planned days in this window yet.'
  if (stat.daily) return `Done ${stat.done} of the last ${stat.planned} days`
  return `Done ${stat.done} of the last ${stat.planned} days it was planned`
}

export type MissState = 'clear' | 'once' | 'twice' | 'recovered'

export function missState(routine: Routine, stepId: string, completions: Completion[], today: string): MissState {
  const created = localDate(routine.createdAt)
  const yesterday = addDays(today, -1)
  const history = plannedDates(routine.days, addDays(today, -60), yesterday, created)
  const last = history.slice(-2)
  const missed = (date: string) => !isStepDone(completions, date, routine.id, stepId)
  const todayDone = isStepDone(completions, today, routine.id, stepId)
  const lastMissed = last.length > 0 && missed(last[last.length - 1])
  if (todayDone && lastMissed) return 'recovered'
  if (todayDone || last.length === 0) return 'clear'
  if (last.length >= 2 && missed(last[last.length - 1]) && missed(last[last.length - 2])) return 'twice'
  if (lastMissed) return 'once'
  return 'clear'
}

export function missCopy(state: MissState, todayPlanned = true): string | null {
  switch (state) {
    case 'once':
      return todayPlanned
        ? 'Yesterday slipped. Today still counts. A two-minute start is enough.'
        : 'The last planned day slipped. The next one still counts.'
    case 'twice':
      return todayPlanned
        ? 'Two planned days slipped. Start with the small version today.'
        : 'Two planned days slipped. The next planned day is a fresh start.'
    case 'recovered':
      return 'You came back today.'
    case 'clear':
      return null
  }
}

export function identityRest(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  const prefix = IDENTITY_PREFIX.toLowerCase()
  if (trimmed.toLowerCase().startsWith(prefix)) return trimmed.slice(IDENTITY_PREFIX.length).trim()
  return trimmed
}

export function identitySentence(text: string): string {
  const rest = identityRest(text)
  return rest ? `${IDENTITY_PREFIX} ${rest}` : IDENTITY_PREFIX
}

export function identityForToday(identities: Identity[], routinesToday: Routine[], iso: string): Identity | null {
  const pillarIds = new Set(routinesToday.map((routine) => routine.pillarId).filter((id): id is string => Boolean(id)))
  const matched = identities.filter((item) => pillarIds.has(item.pillarId))
  const list = byOrder(matched.length ? matched : identities)
  if (!list.length) return null
  const day = Number(iso.slice(-2)) || 1
  return list[day % list.length] ?? list[0]
}

export function cleanDays(value: unknown): number[] {
  if (!Array.isArray(value)) return [...ALL_DAYS]
  const days = [...new Set(value.filter((day) => typeof day === 'number' && day >= 0 && day <= 6))].sort((a, b) => a - b)
  return days
}

const SCREEN_TABS: ScreenTab[] = ['today', 'routines', 'plan', 'progress', 'more']
const SCREEN_OVERLAYS: ScreenOverlay[] = ['master', 'identity', 'about', 'learn', 'routine']

export function cleanPlace(value: unknown, today: string): ScreenPlace {
  const row = value && typeof value === 'object' ? (value as Partial<ScreenPlace>) : {}
  const tab = SCREEN_TABS.includes(row.tab as ScreenTab) ? (row.tab as ScreenTab) : 'today'
  const overlay = SCREEN_OVERLAYS.includes(row.overlay as ScreenOverlay) ? (row.overlay as ScreenOverlay) : null
  const routineId = overlay === 'routine' && typeof row.routineId === 'string' && row.routineId ? row.routineId : null
  const date = typeof row.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : today
  return { tab, overlay, routineId, date }
}

export function routineFromDraft(value: unknown): Routine | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Partial<Routine>
  if (typeof row.id !== 'string' || !row.id || typeof row.name !== 'string' || !Array.isArray(row.steps)) return null
  return row as Routine
}

export function cleanSettings(value: unknown): Settings {
  const row = value && typeof value === 'object' ? (value as Partial<Settings>) : {}
  return {
    theme: isKnownThemeId(row.theme) ? row.theme : 'light',
    pro: row.pro === true,
    onboarded: row.onboarded === true,
    bibleVerses: row.bibleVerses !== false,
  }
}

export function pillarName(pillars: Pillar[], id: string | null): string {
  if (!id) return ''
  return pillars.find((pillar) => pillar.id === id)?.name ?? ''
}

export function goalText(goals: Goal[], id: string | null): string {
  if (!id) return ''
  return goals.find((goal) => goal.id === id)?.text ?? ''
}

export function focusFor(week: WeekPlan | undefined, pillarId: string): string {
  return week?.focuses.find((focus) => focus.pillarId === pillarId)?.text ?? ''
}

export function reviewFor(week: WeekPlan | undefined, promptId: string): string {
  return week?.review.find((row) => row.promptId === promptId)?.text ?? ''
}

export function emptyWeek(start: string, now = Date.now()): WeekPlan {
  return { weekStart: start, focuses: [], review: [], updatedAt: now }
}

export function withFocus(week: WeekPlan, pillarId: string, text: string, now = Date.now()): WeekPlan {
  const focuses = week.focuses.filter((focus) => focus.pillarId !== pillarId)
  if (text.trim()) focuses.push({ pillarId, text: text.trim() })
  return { ...week, focuses, updatedAt: now }
}

export function withReview(week: WeekPlan, promptId: string, text: string, now = Date.now()): WeekPlan {
  const review = week.review.filter((row) => row.promptId !== promptId)
  if (text.trim()) review.push({ promptId, text: text.trim() })
  return { ...week, review, updatedAt: now }
}

export function dayNames(days: number[]): string {
  if (days.length >= 7) return 'Every day'
  if (!days.length) return 'No days'
  return [...days].sort((a, b) => a - b).map((day) => DAY_LABELS[day] ?? '').filter(Boolean).join(' ')
}

export function defaultSnapshot(): Snapshot {
  return {
    pillars: [],
    goals: [],
    identities: [],
    routines: [],
    tasks: [],
    notes: [],
    completions: [],
    weeks: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

export function isPriority(value: unknown): value is Priority {
  return value === 'A' || value === 'B' || value === 'C'
}

export function isStatus(value: unknown): value is TaskStatus {
  return value === 'open' || value === 'progress' || value === 'done' || value === 'delegated' || value === 'deleted'
}

export function blankStep(label = ''): RoutineStep {
  return { id: crypto.randomUUID(), label, minutes: null, twoMinute: '', cue: '', tracked: false }
}

export function noteFor(notes: Snapshot['notes'], date: string): string {
  return notes.find((note) => note.date === date)?.text ?? ''
}

export function todayIsPlanned(routine: Routine, today: string): boolean {
  return today >= localDate(routine.createdAt) && routine.days.includes(weekday(today))
}

export function recentDots(routine: Routine, stepId: string, completions: Completion[], today: string): { date: string; state: 'done' | 'missed' | 'off' }[] {
  const created = localDate(routine.createdAt)
  return Array.from({ length: 7 }, (_, index) => addDays(today, index - 6)).map((date) => {
    const planned = date >= created && routine.days.includes(weekday(date))
    if (!planned) return { date, state: 'off' as const }
    return { date, state: isStepDone(completions, date, routine.id, stepId) ? 'done' as const : 'missed' as const }
  })
}

export function effectiveTheme(settings: Settings): Settings['theme'] {
  return canUseTheme(settings.pro, settings.theme) ? settings.theme : 'light'
}
