import { dayNames, goalText, pillarName, priorityCode } from './logic'
import type { Snapshot } from './types'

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
