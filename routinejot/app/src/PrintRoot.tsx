import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { formatClock, formatMonthDay, formatShortDate, formatWeekday, formatWeekdayLong } from './format'
import {
  byOrder,
  dayNames,
  dayTasks,
  focusFor,
  identityForToday,
  identitySentence,
  isStepDone,
  localDate,
  noteFor,
  priorityCode,
  reviewFor,
  routinesForDate,
  tasksInWeek,
  weekDates,
} from './logic'
import { datesInRange, getPrintRequest, setPrintRequest, subscribePrint, type PrintRequest } from './print'
import { useStore } from './store'
import { DISCLAIMER, REVIEW_PROMPTS, STATUS_LABEL } from './types'

export function PrintRoot() {
  const request = useSyncExternalStore(subscribePrint, getPrintRequest, getPrintRequest)
  useEffect(() => {
    const onBefore = () => {
      if (getPrintRequest()) return
      flushSync(() => setPrintRequest({ kind: 'day', date: localDate() }))
    }
    const onAfter = () => setPrintRequest(null)
    window.addEventListener('beforeprint', onBefore)
    window.addEventListener('afterprint', onAfter)
    return () => {
      window.removeEventListener('beforeprint', onBefore)
      window.removeEventListener('afterprint', onAfter)
    }
  }, [])
  if (!request) return null
  return (
    <div className="print-root" data-testid="print-root">
      <PrintBody request={request} />
    </div>
  )
}

function PrintBody({ request }: { request: PrintRequest }) {
  if (request.kind === 'day') return <DaySheet date={request.date} />
  if (request.kind === 'week') return <WeekSheet weekStart={request.weekStart} />
  if (request.kind === 'plan') return <PlanSheet />
  if (request.kind === 'routines') return <RoutineSheet />
  const dates = datesInRange(request.start, request.end).slice(0, 14)
  return (
    <>
      {dates.map((date) => (
        <div className="print-day" key={date}>
          <DaySheet date={date} />
        </div>
      ))}
    </>
  )
}

function Sheet({ kicker, title, children }: { kicker: string; title: string; children: ReactNode }) {
  return (
    <table className="print-sheet">
      <thead>
        <tr>
          <td>
            <p className="print-kicker">{kicker}</p>
            <h1>{title}</h1>
          </td>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

function Row({ children, keep = true }: { children: ReactNode; keep?: boolean }) {
  return (
    <tr className={keep ? 'print-row' : undefined}>
      <td>{children}</td>
    </tr>
  )
}

function DaySheet({ date }: { date: string }) {
  const store = useStore()
  const routines = routinesForDate(store.routines, date)
  const tasks = dayTasks(store.tasks, date).filter((task) => task.status !== 'deleted')
  const notes = noteFor(store.notes, date)
  const line = identityForToday(store.identities, routines, date)
  return (
    <Sheet kicker="RoutineJot" title={`${formatWeekdayLong(date)}, ${formatMonthDay(date)}`}>
      {line ? (
        <Row>
          <section className="print-card">
            <h2>A note to yourself</h2>
            <p>{identitySentence(line.text)}</p>
          </section>
        </Row>
      ) : null}
      <Row>
        <h2>Routines</h2>
      </Row>
      {routines.length === 0 ? (
        <Row>
          <p className="print-muted">Nothing on the plan for this weekday.</p>
        </Row>
      ) : null}
      {routines.map((routine) => (
        <Row key={routine.id}>
          <section className="print-card">
            <h2>{routine.name}</h2>
            <p className="print-muted">
              {[routine.time ? formatClock(routine.time) : null, routine.cue || null].filter(Boolean).join(' · ') || 'No time set'}
            </p>
            {routine.steps.length === 0 ? <p>No steps.</p> : null}
            {routine.steps.map((step) => {
              const done = isStepDone(store.completions, date, routine.id, step.id)
              return (
                <p key={step.id}>
                  {done ? '✓' : '○'} {step.label}
                  {step.minutes ? ` · ${step.minutes} min` : ''}
                </p>
              )
            })}
          </section>
        </Row>
      ))}
      <Row>
        <h2>Tasks</h2>
      </Row>
      {tasks.length === 0 ? (
        <Row>
          <p className="print-muted">No tasks on this page.</p>
        </Row>
      ) : (
        tasks.map((task) => (
          <Row key={task.id}>
            <p>
              {priorityCode(task.priority, task.rank)} {task.title}
              <span className="print-muted"> · {STATUS_LABEL[task.status]}</span>
            </p>
          </Row>
        ))
      )}
      <Row keep={false}>
        <h2>Notes</h2>
        <p className="print-notes">{notes.trim() ? notes : 'No notes for this day.'}</p>
      </Row>
      <Row keep={false}>
        <p className="print-foot">{DISCLAIMER}</p>
      </Row>
    </Sheet>
  )
}

function WeekSheet({ weekStart }: { weekStart: string }) {
  const store = useStore()
  const dates = weekDates(weekStart)
  const week = store.weeks.find((item) => item.weekStart === weekStart)
  const tasks = tasksInWeek(store.tasks, weekStart)
  const pillars = byOrder(store.pillars)
  return (
    <Sheet kicker="RoutineJot · Week" title={`${formatShortDate(dates[0] ?? weekStart)} – ${formatShortDate(dates[6] ?? weekStart)}`}>
      {pillars.map((pillar) => (
        <Row key={pillar.id}>
          <section className="print-card">
            <h2>{pillar.name}</h2>
            <p>{focusFor(week, pillar.id) || 'No focus this week.'}</p>
          </section>
        </Row>
      ))}
      <Row>
        <h2>Tasks this week</h2>
      </Row>
      {dates.map((date) => {
        const rows = tasks.filter((task) => task.date === date)
        if (!rows.length) return null
        return (
          <Row key={date}>
            <section className="print-card">
              <h2>
                {formatWeekday(date)} {formatShortDate(date)}
              </h2>
              {rows.map((task) => (
                <p key={task.id}>
                  {priorityCode(task.priority, task.rank)} {task.title}
                </p>
              ))}
            </section>
          </Row>
        )
      })}
      {REVIEW_PROMPTS.map((prompt) => {
        const text = reviewFor(week, prompt.id)
        if (!text) return null
        return (
          <Row key={prompt.id}>
            <section className="print-card">
              <h2>{prompt.text}</h2>
              <p className="print-notes">{text}</p>
            </section>
          </Row>
        )
      })}
      <Row keep={false}>
        <p className="print-foot">{DISCLAIMER}</p>
      </Row>
    </Sheet>
  )
}

function PlanSheet() {
  const store = useStore()
  const pillars = byOrder(store.pillars)
  return (
    <Sheet kicker="RoutineJot · Plan" title="Values and goals">
      {pillars.map((pillar) => {
        const goals = byOrder(store.goals.filter((goal) => goal.pillarId === pillar.id))
        return (
          <Row key={pillar.id}>
            <section className="print-card">
              <h2>{pillar.name}</h2>
              <p>{pillar.value.trim() || 'No value yet.'}</p>
              {goals.length === 0 ? <p className="print-muted">No goals yet.</p> : null}
              {goals.map((goal) => (
                <p key={goal.id}>
                  {goal.text}
                  {goal.targetDate ? <span className="print-muted"> · {formatShortDate(goal.targetDate)}</span> : null}
                </p>
              ))}
            </section>
          </Row>
        )
      })}
      <Row keep={false}>
        <p className="print-foot">{DISCLAIMER}</p>
      </Row>
    </Sheet>
  )
}

function RoutineSheet() {
  const store = useStore()
  const routines = byOrder(store.routines)
  return (
    <Sheet kicker="RoutineJot · Routines" title="Routines">
      {routines.length === 0 ? (
        <Row>
          <p>No routines yet.</p>
        </Row>
      ) : null}
      {routines.map((routine) => {
        const pillar = store.pillars.find((item) => item.id === routine.pillarId)
        return (
          <Row key={routine.id}>
            <section className="print-card">
              <h2>{routine.name}</h2>
              <p className="print-muted">
                {[routine.time ? formatClock(routine.time) : routine.cue || 'No cue yet', dayNames(routine.days), pillar?.name]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {routine.steps.map((step, index) => (
                <p key={step.id}>
                  {index + 1}. {step.label}
                  {step.minutes ? ` · ${step.minutes} min` : ''}
                  {step.tracked ? ' · Tracked' : ''}
                  {step.cue ? <span className="print-muted"> — {step.cue}</span> : null}
                </p>
              ))}
            </section>
          </Row>
        )
      })}
      <Row keep={false}>
        <p className="print-foot">{DISCLAIMER}</p>
      </Row>
    </Sheet>
  )
}
