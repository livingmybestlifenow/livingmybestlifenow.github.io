import type { Completion, DailyNote, Goal, Identity, Pillar, Routine, Snapshot, Task, WeekPlan } from './types'

export type MergeMode = 'fill' | 'newest'

export type MergeSummary = {
  added: number
  replaced: number
  kept: number
}

type Stamped = { updatedAt?: number; createdAt?: number; at?: number }

function newer(item: Stamped): number {
  return item.updatedAt ?? item.createdAt ?? item.at ?? 0
}

function tally(summary: MergeSummary, kind: 'added' | 'replaced' | 'kept') {
  summary[kind] += 1
}

function mergeById<T extends { id: string } & Stamped>(current: T[], incoming: T[], mode: MergeMode, summary: MergeSummary): T[] {
  const map = new Map(current.map((item) => [item.id, item]))
  for (const item of incoming) {
    const prev = map.get(item.id)
    if (!prev) {
      map.set(item.id, item)
      tally(summary, 'added')
      continue
    }
    if (mode === 'newest' && newer(item) > newer(prev)) {
      map.set(item.id, item)
      tally(summary, 'replaced')
      continue
    }
    tally(summary, 'kept')
  }
  return [...map.values()]
}

function mergeNotes(current: DailyNote[], incoming: DailyNote[], mode: MergeMode, summary: MergeSummary): DailyNote[] {
  const map = new Map(current.map((note) => [note.date, note]))
  for (const note of incoming) {
    const prev = map.get(note.date)
    if (!prev) {
      map.set(note.date, note)
      tally(summary, 'added')
      continue
    }
    const blank = !prev.text.trim() && note.text.trim()
    if (mode === 'fill' && blank) {
      map.set(note.date, note)
      tally(summary, 'added')
      continue
    }
    if (mode === 'newest' && note.updatedAt > prev.updatedAt) {
      map.set(note.date, note)
      tally(summary, 'replaced')
      continue
    }
    tally(summary, 'kept')
  }
  return [...map.values()]
}

function mergeWeeks(current: WeekPlan[], incoming: WeekPlan[], mode: MergeMode, summary: MergeSummary): WeekPlan[] {
  const map = new Map(current.map((week) => [week.weekStart, week]))
  for (const week of incoming) {
    const prev = map.get(week.weekStart)
    if (!prev) {
      map.set(week.weekStart, week)
      tally(summary, 'added')
      continue
    }
    if (mode === 'newest' && week.updatedAt > prev.updatedAt) {
      map.set(week.weekStart, week)
      tally(summary, 'replaced')
      continue
    }
    tally(summary, 'kept')
  }
  return [...map.values()]
}

export function mergeSnapshots(current: Snapshot, incoming: Snapshot, mode: MergeMode): { snapshot: Snapshot; summary: MergeSummary } {
  const summary: MergeSummary = { added: 0, replaced: 0, kept: 0 }
  return {
    summary,
    snapshot: {
      pillars: mergeById<Pillar>(current.pillars, incoming.pillars, mode, summary),
      goals: mergeById<Goal>(current.goals, incoming.goals, mode, summary),
      identities: mergeById<Identity>(current.identities, incoming.identities, mode, summary),
      routines: mergeById<Routine>(current.routines, incoming.routines, mode, summary),
      tasks: mergeById<Task>(current.tasks, incoming.tasks, mode, summary),
      notes: mergeNotes(current.notes, incoming.notes, mode, summary),
      completions: mergeById<Completion>(current.completions, incoming.completions, mode, summary),
      weeks: mergeWeeks(current.weeks, incoming.weeks, mode, summary),
      settings: current.settings,
    },
  }
}

export function mergeSummaryText(summary: MergeSummary): string {
  const parts = [`Added ${summary.added}`, `Updated ${summary.replaced}`, `Kept ${summary.kept} already on this device`]
  return `${parts.join('. ')}.`
}

export type GapSource = {
  id: string
  label: string
  snapshot: Snapshot
}

export type SourcePreview = {
  id: string
  label: string
  from: string | null
  to: string | null
  added: number
  updated: number
}

/** Dates that appear on real records. Days with no record are not included. */
export function recordDates(snapshot: Snapshot): string[] {
  const dates = [
    ...snapshot.tasks.map((task) => task.date),
    ...snapshot.notes.filter((note) => note.text.trim()).map((note) => note.date),
    ...snapshot.completions.map((item) => item.date),
    ...snapshot.weeks.map((week) => week.weekStart),
  ].filter((date): date is string => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date))
  return [...new Set(dates)].sort()
}

export function previewGapFill(current: Snapshot, sources: GapSource[]): { lines: SourcePreview[]; snapshot: Snapshot } {
  let acc = current
  const lines = sources.map((source) => {
    const merged = mergeSnapshots(acc, source.snapshot, 'newest')
    acc = merged.snapshot
    const dates = recordDates(source.snapshot)
    return {
      id: source.id,
      label: source.label,
      from: dates[0] ?? null,
      to: dates[dates.length - 1] ?? null,
      added: merged.summary.added,
      updated: merged.summary.replaced,
    }
  })
  return { lines, snapshot: acc }
}
