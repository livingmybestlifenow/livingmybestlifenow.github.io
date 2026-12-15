export const APP_NAME = 'RoutineJot'
export const IDENTITY_PREFIX = 'I am the kind of person who'
export const DISCLAIMER =
  'RoutineJot is a personal planning notebook on this device. It is not medical, financial, legal, or spiritual advice.'

export const DEFAULT_PILLAR_NAMES = ['Spiritual', 'Mind', 'Family', 'Health', 'Social', 'Finances'] as const

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6] as const

export const REVIEW_PROMPTS = [
  { id: 'went-well', text: 'What went well this week?' },
  { id: 'differently', text: 'What will I do differently?' },
  { id: 'care', text: 'Which part of life needs a little more care?' },
  { id: 'first-step', text: 'What is the first step for next week?' },
] as const

export type Priority = 'A' | 'B' | 'C'
export type TaskStatus = 'open' | 'progress' | 'done' | 'delegated' | 'deleted'
export type ThemeName =
  | 'light'
  | 'dark'
  | 'floral'
  | 'floral-dark'
  | 'bold'
  | 'bold-dark'
  | 'dawn'
  | 'dawn-dark'
  | 'haze'
  | 'haze-dark'
  | 'glaze'
  | 'glaze-dark'
  | 'candle'
  | 'candle-dark'
  | 'pebble'
  | 'pebble-dark'
export type TemplateId = 'morning' | 'evening' | 'weekly'

export type Pillar = {
  id: string
  name: string
  value: string
  order: number
  createdAt: number
}

export type Goal = {
  id: string
  pillarId: string
  text: string
  targetDate: string | null
  order: number
  createdAt: number
}

export type Identity = {
  id: string
  pillarId: string
  text: string
  order: number
  createdAt: number
}

export type RoutineStep = {
  id: string
  label: string
  minutes: number | null
  twoMinute: string
  cue: string
  tracked: boolean
}

export type Routine = {
  id: string
  name: string
  time: string | null
  cue: string
  days: number[]
  pillarId: string | null
  goalId: string | null
  steps: RoutineStep[]
  order: number
  createdAt: number
  updatedAt: number
}

export type Task = {
  id: string
  title: string
  priority: Priority
  rank: number
  status: TaskStatus
  date: string | null
  pillarId: string | null
  goalId: string | null
  delegate: string
  forwardedFrom: string | null
  createdAt: number
  updatedAt: number
}

export type DailyNote = {
  date: string
  text: string
  updatedAt: number
}

export type Completion = {
  id: string
  date: string
  routineId: string
  stepId: string
  done: boolean
  at: number
}

export type WeekPlan = {
  weekStart: string
  focuses: { pillarId: string; text: string }[]
  review: { promptId: string; text: string }[]
  updatedAt: number
}

export type Settings = {
  theme: ThemeName
  pro: boolean
  onboarded: boolean
  /** King James lines on the daily card. On unless the person turns it off. */
  bibleVerses: boolean
}

export type ScreenTab = 'today' | 'routines' | 'plan' | 'progress' | 'more'
export type ScreenOverlay = 'master' | 'identity' | 'about' | 'learn' | 'routine'

/** Where the planner was when it last closed. Stored beside settings, not in a backup file. */
export type ScreenPlace = {
  tab: ScreenTab
  overlay: ScreenOverlay | null
  routineId: string | null
  date: string
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'light',
  pro: false,
  onboarded: false,
  bibleVerses: true,
}

export type Snapshot = {
  pillars: Pillar[]
  goals: Goal[]
  identities: Identity[]
  routines: Routine[]
  tasks: Task[]
  notes: DailyNote[]
  completions: Completion[]
  weeks: WeekPlan[]
  settings: Settings
}

export const PRIORITIES: Priority[] = ['A', 'B', 'C']

export const STATUS_MARK: Record<TaskStatus, string> = {
  open: '○',
  progress: '◐',
  done: '✓',
  delegated: 'D',
  deleted: '✕',
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  open: 'Open',
  progress: 'In progress',
  done: 'Done',
  delegated: 'Delegated',
  deleted: 'Deleted',
}
