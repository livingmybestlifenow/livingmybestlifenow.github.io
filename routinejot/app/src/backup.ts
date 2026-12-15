import { cleanDays, cleanSettings, isPriority, isStatus } from './logic'
import { cleanPresence, type Presence } from './streak'
import {
  DEFAULT_SETTINGS,
  type Completion,
  type DailyNote,
  type Goal,
  type Identity,
  type Pillar,
  type Routine,
  type RoutineStep,
  type Snapshot,
  type Task,
  type WeekPlan,
} from './types'

export const BACKUP_KIND = 'routinejot-backup'
export const BACKUP_VERSION = 1

export type BackupFile = Snapshot & {
  kind: typeof BACKUP_KIND
  version: number
  exportedAt: string
  presence?: Presence
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object'
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function pillar(value: unknown): Pillar | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') return null
  return {
    id: value.id,
    name: value.name,
    value: text(value.value),
    order: num(value.order),
    createdAt: num(value.createdAt),
  }
}

function goal(value: unknown): Goal | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.pillarId !== 'string' || typeof value.text !== 'string') return null
  return {
    id: value.id,
    pillarId: value.pillarId,
    text: value.text,
    targetDate: optionalText(value.targetDate),
    order: num(value.order),
    createdAt: num(value.createdAt),
  }
}

function identity(value: unknown): Identity | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.pillarId !== 'string' || typeof value.text !== 'string') return null
  return { id: value.id, pillarId: value.pillarId, text: value.text, order: num(value.order), createdAt: num(value.createdAt) }
}

function step(value: unknown): RoutineStep | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.label !== 'string') return null
  const minutes = typeof value.minutes === 'number' && value.minutes > 0 ? Math.min(180, Math.round(value.minutes)) : null
  return {
    id: value.id,
    label: value.label,
    minutes,
    twoMinute: text(value.twoMinute),
    cue: text(value.cue),
    tracked: value.tracked === true,
  }
}

function routine(value: unknown): Routine | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') return null
  const steps = Array.isArray(value.steps) ? value.steps.map(step).filter((item): item is RoutineStep => item != null) : []
  return {
    id: value.id,
    name: value.name,
    time: optionalText(value.time),
    cue: text(value.cue),
    days: cleanDays(value.days),
    pillarId: optionalText(value.pillarId),
    goalId: optionalText(value.goalId),
    steps,
    order: num(value.order),
    createdAt: num(value.createdAt),
    updatedAt: num(value.updatedAt, num(value.createdAt)),
  }
}

function task(value: unknown): Task | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string') return null
  return {
    id: value.id,
    title: value.title,
    priority: isPriority(value.priority) ? value.priority : 'A',
    rank: Math.max(1, Math.round(num(value.rank, 1))),
    status: isStatus(value.status) ? value.status : 'open',
    date: optionalText(value.date),
    pillarId: optionalText(value.pillarId),
    goalId: optionalText(value.goalId),
    delegate: text(value.delegate),
    forwardedFrom: optionalText(value.forwardedFrom),
    createdAt: num(value.createdAt),
    updatedAt: num(value.updatedAt, num(value.createdAt)),
  }
}

function note(value: unknown): DailyNote | null {
  if (!isRecord(value) || typeof value.date !== 'string') return null
  return { date: value.date, text: text(value.text), updatedAt: num(value.updatedAt) }
}

function completion(value: unknown): Completion | null {
  if (!isRecord(value) || typeof value.date !== 'string' || typeof value.routineId !== 'string' || typeof value.stepId !== 'string') return null
  const id = typeof value.id === 'string' ? value.id : `${value.date}|${value.routineId}|${value.stepId}`
  return { id, date: value.date, routineId: value.routineId, stepId: value.stepId, done: value.done === true, at: num(value.at) }
}

function week(value: unknown): WeekPlan | null {
  if (!isRecord(value) || typeof value.weekStart !== 'string') return null
  const focuses = Array.isArray(value.focuses)
    ? value.focuses
        .filter(isRecord)
        .filter((item) => typeof item.pillarId === 'string' && typeof item.text === 'string')
        .map((item) => ({ pillarId: item.pillarId as string, text: item.text as string }))
    : []
  const review = Array.isArray(value.review)
    ? value.review
        .filter(isRecord)
        .filter((item) => typeof item.promptId === 'string' && typeof item.text === 'string')
        .map((item) => ({ promptId: item.promptId as string, text: item.text as string }))
    : []
  return { weekStart: value.weekStart, focuses, review, updatedAt: num(value.updatedAt) }
}

function list<T>(value: unknown, map: (item: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return []
  return value.map(map).filter((item): item is T => item != null)
}

export function pickSnapshot(value: Snapshot): Snapshot {
  return {
    pillars: value.pillars,
    goals: value.goals,
    identities: value.identities,
    routines: value.routines,
    tasks: value.tasks,
    notes: value.notes,
    completions: value.completions,
    weeks: value.weeks,
    settings: value.settings,
  }
}

export function exportBackup(snapshot: Snapshot, exportedAt = new Date().toISOString(), presence?: Presence | null): string {
  const file: BackupFile = {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt,
    ...snapshot,
    settings: { ...snapshot.settings },
  }
  if (presence && (presence.lastSeen || presence.welcomedOn)) file.presence = { lastSeen: presence.lastSeen, welcomedOn: presence.welcomedOn }
  return JSON.stringify(file, null, 2)
}

export function presenceFromBackup(raw: string): Presence | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed) || !('presence' in parsed)) return null
    const presence = cleanPresence(parsed.presence)
    if (!presence.lastSeen && !presence.welcomedOn) return null
    return presence
  } catch {
    return null
  }
}

export function parseBackup(raw: string): Snapshot {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('That file is not a RoutineJot backup.')
  }
  if (!isRecord(parsed) || parsed.kind !== BACKUP_KIND) throw new Error('That file is not a RoutineJot backup.')
  return {
    pillars: list(parsed.pillars, pillar),
    goals: list(parsed.goals, goal),
    identities: list(parsed.identities, identity),
    routines: list(parsed.routines, routine),
    tasks: list(parsed.tasks, task),
    notes: list(parsed.notes, note),
    completions: list(parsed.completions, completion),
    weeks: list(parsed.weeks, week),
    settings: cleanSettings(parsed.settings ?? DEFAULT_SETTINGS),
  }
}

export function backupFilename(iso: string): string {
  return `routinejot-backup-${iso}.json`
}
