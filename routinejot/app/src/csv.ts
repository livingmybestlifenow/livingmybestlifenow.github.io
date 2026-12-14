import { dayNames, defaultSnapshot, goalText, isStatus, pillarName, priorityCode } from './logic'
import { ALL_DAYS, DAY_LABELS, type Priority, type Routine, type RoutineStep, type Snapshot, type Task } from './types'

const HEADERS = [
  'kind',
  'id',
  'date',
  'title',
  'priority',
  'rank',
  'status',
  'pillar',
  'goal',
  'routine',
  'step',
  'time',
  'days',
  'cue',
  'two_minute',
  'tracked',
  'done',
  'delegate',
]

function cell(value: string | number | boolean | null | undefined): string {
  const text = value == null ? '' : String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`
  return text
}

function row(values: Array<string | number | boolean | null | undefined>): string {
  return values.map(cell).join(',')
}

export function snapshotToCsv(snapshot: Snapshot): string {
  const lines = [row(HEADERS)]
  for (const task of snapshot.tasks) {
    lines.push(
      row([
        'task',
        task.id,
        task.date,
        task.title,
        priorityCode(task.priority, task.rank),
        task.rank,
        task.status,
        pillarName(snapshot.pillars, task.pillarId),
        goalText(snapshot.goals, task.goalId),
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        task.status === 'done',
        task.delegate,
      ]),
    )
  }
  for (const routine of snapshot.routines) {
    lines.push(
      row([
        'routine',
        routine.id,
        '',
        routine.name,
        '',
        '',
        '',
        pillarName(snapshot.pillars, routine.pillarId),
        goalText(snapshot.goals, routine.goalId),
        routine.name,
        '',
        routine.time,
        dayNames(routine.days),
        routine.cue,
        '',
        '',
        '',
        '',
      ]),
    )
    for (const step of routine.steps) {
      lines.push(
        row([
          'step',
          step.id,
          '',
          step.label,
          '',
          '',
          '',
          pillarName(snapshot.pillars, routine.pillarId),
          goalText(snapshot.goals, routine.goalId),
          routine.name,
          step.label,
          step.minutes ?? '',
          dayNames(routine.days),
          step.cue,
          step.twoMinute,
          step.tracked,
          '',
          '',
        ]),
      )
    }
  }
  for (const note of snapshot.notes) {
    lines.push(row(['note', note.date, note.date, note.text, '', '', '', '', '', '', '', '', '', '', '', '', '', '']))
  }
  for (const completion of snapshot.completions) {
    const routine = snapshot.routines.find((item) => item.id === completion.routineId)
    const step = routine?.steps.find((item) => item.id === completion.stepId)
    lines.push(
      row([
        'completion',
        completion.id,
        completion.date,
        step?.label ?? '',
        '',
        '',
        '',
        pillarName(snapshot.pillars, routine?.pillarId ?? null),
        goalText(snapshot.goals, routine?.goalId ?? null),
        routine?.name ?? '',
        step?.label ?? '',
        '',
        '',
        step?.cue ?? '',
        step?.twoMinute ?? '',
        step?.tracked ?? '',
        completion.done,
        '',
      ]),
    )
  }
  return `${lines.join('\r\n')}\r\n`
}

export function csvFilename(iso: string): string {
  return `routinejot-${iso}.csv`
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i += 1
        } else quoted = false
      } else cell += char
      continue
    }
    if (char === '"') quoted = true
    else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (char !== '\r') cell += char
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((item) => item.some((value) => value.trim()))
}

function daysFrom(text: string): number[] {
  if (!text || text === 'Every day') return [...ALL_DAYS]
  const days = text
    .split(/\s+/)
    .map((label) => DAY_LABELS.indexOf(label as (typeof DAY_LABELS)[number]))
    .filter((day) => day >= 0)
  return days.length ? days : [...ALL_DAYS]
}

function priorityFrom(code: string): { priority: Priority; rank: number } {
  const match = /^([ABC])(\d+)$/.exec(code.trim())
  if (!match) return { priority: 'B', rank: 1 }
  return { priority: match[1] as Priority, rank: Number(match[2]) }
}

/** Read a RoutineJot CSV export back into a snapshot. Rows have no timestamps, so a merge can tell them from newer on-device records. */
export function csvToSnapshot(text: string): Snapshot {
  const rows = parseCsv(text)
  const header = rows[0] ?? []
  const index = new Map(header.map((name, at) => [name, at]))
  const cell = (row: string[], name: string) => row[index.get(name) ?? -1] ?? ''
  const snapshot = defaultSnapshot()
  const routines = new Map<string, Routine>()
  for (const row of rows.slice(1)) {
    const kind = cell(row, 'kind')
    const id = cell(row, 'id')
    if (!id) continue
    if (kind === 'task') {
      const coded = priorityFrom(cell(row, 'priority'))
      const status = cell(row, 'status')
      const task: Task = {
        id,
        title: cell(row, 'title'),
        priority: coded.priority,
        rank: coded.rank,
        status: isStatus(status) ? status : 'open',
        date: cell(row, 'date') || null,
        pillarId: null,
        goalId: null,
        delegate: cell(row, 'delegate'),
        forwardedFrom: null,
        createdAt: 0,
        updatedAt: 0,
      }
      snapshot.tasks.push(task)
    } else if (kind === 'routine') {
      const routine: Routine = {
        id,
        name: cell(row, 'title') || cell(row, 'routine'),
        time: cell(row, 'time') || null,
        cue: cell(row, 'cue'),
        days: daysFrom(cell(row, 'days')),
        pillarId: null,
        goalId: null,
        steps: [],
        order: routines.size,
        createdAt: 0,
        updatedAt: 0,
      }
      routines.set(routine.name, routine)
      snapshot.routines.push(routine)
    } else if (kind === 'step') {
      const routine = routines.get(cell(row, 'routine'))
      if (!routine) continue
      const minutes = Number(cell(row, 'time'))
      const step: RoutineStep = {
        id,
        label: cell(row, 'step') || cell(row, 'title'),
        minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
        twoMinute: cell(row, 'two_minute'),
        cue: cell(row, 'cue'),
        tracked: cell(row, 'tracked') === 'true',
      }
      routine.steps.push(step)
    } else if (kind === 'completion') {
      const routine = routines.get(cell(row, 'routine'))
      const step = routine?.steps.find((item) => item.label === cell(row, 'step'))
      snapshot.completions.push({
        id,
        date: cell(row, 'date'),
        routineId: routine?.id ?? '',
        stepId: step?.id ?? '',
        done: cell(row, 'done') === 'true',
        at: 0,
      })
    }
  }
  return snapshot
}
