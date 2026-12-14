import type { ReactNode } from 'react'
import { formatClock, formatMonthDay, formatWeekdayLong } from '../format'
import { addDays, byOrder, focusFor, identityForToday, identitySentence, isStepDone, localDate, noteFor, priorityCode, routinesForDate, sortTasks, tasksOn, weekDates, weekStart } from '../logic'
import { useStore } from '../store'
import type { Priority, Routine } from '../types'

export type PrintJob =
  | { kind: 'day'; date: string }
  | { kind: 'range'; from: string; to: string }
  | { kind: 'week'; start: string }
  | { kind: 'plan' }
  | { kind: 'routines' }

const PRIORITIES: Priority[] = ['A', 'B', 'C']

export function PrintDocument({ job }: { job: PrintJob }) {
  const store = useStore()
  if (!store.ready || !store.settings.onboarded) return null
  return (
    <div className="print-only" data-testid="print-root" data-print-kind={job.kind}>
      {job.kind === 'day' ? <DaySheet date={job.date || localDate()} /> : null}
      {job.kind === 'range' ? datesInclusive(job.from, job.to).map((date) => <DaySheet key={date} date={date} />) : null}
      {job.kind === 'week' ? <WeekSheet start={job.start || weekStart(localDate())} /> : null}
      {job.kind === 'plan' ? <PlanSheet /> : null}
      {job.kind === 'routines' ? <RoutinesSheet /> : null}
    </div>
  )
}

function datesInclusive(from: string, to: string): string[] {
  const start = from <= to ? from : to
  const end = from <= to ? to : from
  const dates: string[] = []
  let cursor = start
  while (cursor <= end && dates.length < 62) {
    dates.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return dates
}

export function rangeTooLong(from: string, to: string): boolean {
  const start = from <= to ? from : to
  const end = from <= to ? to : from
  return addDays(start, 62) <= end
}

function Sheet({ title, rows }: { title: string; rows: ReactNode[] }) {
  return (
    <table className="print-sheet">
      <thead>
        <tr>
          <td>
            <p className="print-running">{title}</p>
          </td>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            <td>{row}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function noteChunks(text: string): string[] {
  const clean = text.replace(/\s+$/g, '')
  if (!clean) return []
  const chunks: string[] = []
  let rest = clean
  while (rest.length > 700) {
    let cut = rest.lastIndexOf(' ', 700)
    if (cut < 200) cut = 700
    chunks.push(rest.slice(0, cut))
    rest = rest.slice(cut).trimStart()
  }
  chunks.push(rest)
  return chunks
}

function DaySheet({ date }: { date: string }) {
  const store = useStore()
  const routines = routinesForDate(store.routines, date)
  const timed = routines.filter((routine) => routine.time).slice().sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''))
  const tasks = sortTasks(tasksOn(store.tasks, date).filter((task) => task.status !== 'deleted'))
  const note = noteFor(store.notes, date)
  const line = identityForToday(store.identities, routines, date)
  const title = `${formatWeekdayLong(date)}, ${formatMonthDay(date)}`
  const rows: ReactNode[] = [
    <header key="head" className="print-dayhead">
      <p className="print-kicker">RoutineJot</p>
      <h1>{title}</h1>
    </header>,
  ]
  if (line) rows.push(<p key="identity" className="print-identity">{identitySentence(line.text)}</p>)
  rows.push(
    <section key="appt">
      <h2>Appointments</h2>
      {timed.length === 0 ? <p className="print-empty">No timed routines this day.</p> : null}
      <ul className="print-list">
        {timed.map((routine) => (
          <li key={routine.id} className="keep">
            <span className="print-time">{formatClock(routine.time ?? '')}</span> {routine.name}
            {routine.cue ? <span className="print-meta"> · {routine.cue}</span> : null}
          </li>
        ))}
      </ul>
    </section>,
  )
  rows.push(
    <section key="routines">
      <h2>Routines</h2>
      {routines.length === 0 ? <p className="print-empty">No routines on this weekday.</p> : null}
    </section>,
  )
  for (const routine of routines) rows.push(<RoutineBlock key={routine.id} routine={routine} date={date} />)
  rows.push(
    <section key="tasks">
      <h2>Tasks</h2>
      {tasks.length === 0 ? <p className="print-empty">No tasks.</p> : null}
      {PRIORITIES.map((priority) => {
        const group = tasks.filter((task) => task.priority === priority)
        if (!group.length) return null
        return (
          <div key={priority}>
            <h3>{priority}</h3>
            <ul className="print-list">
              {group.map((task) => (
                <li key={task.id} className="keep">
                  <span className={task.status === 'done' ? 'box done' : 'box'} /> {priorityCode(task.priority, task.rank)} {task.title}
                  {task.status === 'delegated' && task.delegate ? <span className="print-meta"> · {task.delegate}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>,
  )
  rows.push(<h2 key="notes-h">Notes</h2>)
  const chunks = noteChunks(note)
  if (!chunks.length) rows.push(<p key="notes-empty" className="print-empty">No notes.</p>)
  chunks.forEach((chunk, index) => {
    rows.push(
      <p key={`note-${index}`} className="print-notes">
        {chunk}
      </p>,
    )
  })
  return <Sheet title={`RoutineJot · ${title}`} rows={rows} />
}

function RoutineBlock({ routine, date }: { routine: Routine; date: string }) {
  const store = useStore()
  return (
    <div className="print-routine">
      <h3 className="keep">
        {routine.name}
        {routine.time ? <span className="print-meta"> · {formatClock(routine.time)}</span> : null}
      </h3>
      <ul className="print-list">
        {routine.steps.map((step) => {
          const done = isStepDone(store.completions, date, routine.id, step.id)
          return (
            <li key={step.id} className="keep">
              <span className={done ? 'box done' : 'box'} /> {step.label}
              {step.cue ? <span className="print-meta"> · {step.cue}</span> : null}
              {step.twoMinute ? <span className="print-meta"> · 2 min: {step.twoMinute}</span> : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function WeekSheet({ start }: { start: string }) {
  const store = useStore()
  const dates = weekDates(start)
  const week = store.weeks.find((item) => item.weekStart === start)
  const pillars = byOrder(store.pillars)
  const title = `Week of ${formatMonthDay(dates[0])}`
  const rows: ReactNode[] = [
    <header key="head" className="print-dayhead">
      <p className="print-kicker">RoutineJot</p>
      <h1>{title}</h1>
    </header>,
  ]
  for (const pillar of pillars) {
    const focus = focusFor(week, pillar.id)
    if (!focus) continue
    rows.push(
      <p key={pillar.id} className="keep">
        <strong>{pillar.name}.</strong> {focus}
      </p>,
    )
  }
  for (const date of dates) {
    const tasks = sortTasks(tasksOn(store.tasks, date).filter((task) => task.status !== 'deleted'))
    const routines = routinesForDate(store.routines, date)
    rows.push(
      <section key={date} className="keep">
        <h2>
          {formatWeekdayLong(date)} {formatMonthDay(date)}
        </h2>
        <p>{routines.map((routine) => routine.name).join(', ') || 'No routines.'}</p>
        <ul className="print-list">
          {tasks.map((task) => (
            <li key={task.id}>
              {priorityCode(task.priority, task.rank)} {task.title}
            </li>
          ))}
        </ul>
      </section>,
    )
  }
  return <Sheet title={`RoutineJot · ${title}`} rows={rows} />
}

function PlanSheet() {
  const store = useStore()
  const pillars = byOrder(store.pillars)
  const rows: ReactNode[] = [
    <header key="head" className="print-dayhead">
      <p className="print-kicker">RoutineJot</p>
      <h1>Plan</h1>
    </header>,
  ]
  for (const pillar of pillars) {
    const goals = byOrder(store.goals.filter((goal) => goal.pillarId === pillar.id))
    rows.push(
      <section key={pillar.id} className="keep">
        <h2>{pillar.name}</h2>
        <p>{pillar.value || 'No value written.'}</p>
        <ul className="print-list">
          {goals.map((goal) => (
            <li key={goal.id}>
              {goal.text}
              {goal.targetDate ? <span className="print-meta"> · {formatMonthDay(goal.targetDate)}</span> : null}
            </li>
          ))}
        </ul>
      </section>,
    )
  }
  return <Sheet title="RoutineJot · Plan" rows={rows} />
}

function RoutinesSheet() {
  const store = useStore()
  const routines = byOrder(store.routines)
  const rows: ReactNode[] = [
    <header key="head" className="print-dayhead">
      <p className="print-kicker">RoutineJot</p>
      <h1>Routines</h1>
    </header>,
  ]
  for (const routine of routines) {
    rows.push(
      <section key={routine.id}>
        <h2>
          {routine.name}
          {routine.time ? <span className="print-meta"> · {formatClock(routine.time)}</span> : null}
        </h2>
        {routine.cue ? <p>{routine.cue}</p> : null}
        <ul className="print-list">
          {routine.steps.map((step) => (
            <li key={step.id} className="keep">
              {step.label}
              {step.cue ? <span className="print-meta"> · {step.cue}</span> : null}
              {step.twoMinute ? <span className="print-meta"> · 2 min: {step.twoMinute}</span> : null}
            </li>
          ))}
        </ul>
      </section>,
    )
  }
  return <Sheet title="RoutineJot · Routines" rows={rows} />
}
