import { useEffect, useState } from 'react'
import { useNav } from '../App'
import { formatClock, formatMonthDay, formatTimer, formatWeekdayLong } from '../format'
import { addDays, identityForToday, identitySentence, isStepDone, localDate, noteFor, routineProgress, routinesForDate, routineTiming } from '../logic'
import { InstallBanner } from '../install'
import { useStore } from '../store'
import { usePrint } from '../print'
import { canPrint } from '../tiers'
import { rangeTooLong } from './PrintDocument'
import { allows } from '../tiers'
import type { Routine, RoutineStep } from '../types'
import { message, ProNote } from '../ui'
import { TaskBoard } from './TaskBoard'

export function TodayScreen() {
  const store = useStore()
  const nav = useNav()
  const [date, setDate] = useState(() => localDate())
  const today = localDate()
  const routines = routinesForDate(store.routines, date)
  const viewingToday = date === today
  const now = new Date()
  const due = viewingToday
    ? routines.filter((routine) => {
        const progress = routineProgress(routine, store.completions, date)
        return routineTiming(routine.time, now) === 'due' && progress.total > 0 && progress.done < progress.total
      })
    : []
  const line = identityForToday(store.identities, routines, date)

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <InstallBanner onOpen={() => nav.setTab('more')} />
      <div className="flex items-center justify-between gap-2">
        <button type="button" data-testid="day-prev" className="min-h-12 min-w-12 rounded-2xl border border-line bg-paper px-3 font-semibold" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
          ←
        </button>
        <div className="min-w-0 text-center">
          <p className="text-sm font-semibold text-mist">{formatWeekdayLong(date)}</p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight" data-testid="today-date" data-date={date}>
            {formatMonthDay(date)}
          </h1>
          {viewingToday ? <p className="text-sm text-mist">Today</p> : null}
        </div>
        <button type="button" data-testid="day-next" className="min-h-12 min-w-12 rounded-2xl border border-line bg-paper px-3 font-semibold" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}>
          →
        </button>
      </div>
      {!viewingToday ? (
        <button type="button" data-testid="day-today" className="min-h-12 font-semibold text-accenttext" onClick={() => setDate(today)}>
          Back to today
        </button>
      ) : null}
      {line ? (
        <button type="button" data-testid="identity-line" className="page px-4 py-4 text-left" onClick={nav.openIdentity}>
          <span className="text-sm font-semibold text-mist">A note to yourself</span>
          <span className="mt-1 block text-lg leading-snug">{identitySentence(line.text)}</span>
        </button>
      ) : (
        <button type="button" className="min-h-12 text-left font-semibold text-accenttext" onClick={nav.openIdentity}>
          Write an identity line
        </button>
      )}
      {due.length ? (
        <p className="rounded-2xl bg-panel2 px-4 py-3 text-sm leading-relaxed" data-testid="due-now">
          Due: {due.map((routine) => routine.name).join(', ')}. A website cannot ring on its own. What is due shows up here.
        </p>
      ) : null}
      <section className="grid gap-3" aria-label="Routines">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Routines</h2>
          <button type="button" className="min-h-12 font-semibold text-accenttext" onClick={() => nav.setTab('routines')}>
            Edit
          </button>
        </div>
        {routines.length === 0 ? <p className="text-mist">Nothing on the plan for this weekday.</p> : null}
        {routines.map((routine) => (
          <RoutineCard key={routine.id} routine={routine} date={date} viewingToday={viewingToday} />
        ))}
      </section>
      <PrintDayControls date={date} />
      <section className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Tasks</h2>
          <button type="button" data-testid="open-master" className="min-h-12 font-semibold text-accenttext" onClick={nav.openMaster}>
            Master list
          </button>
        </div>
        <TaskBoard date={date} />
      </section>
      <DailyNotes date={date} />
    </div>
  )
}

function RoutineCard({ routine, date, viewingToday }: { routine: Routine; date: string; viewingToday: boolean }) {
  const store = useStore()
  const progress = routineProgress(routine, store.completions, date)
  const timing = viewingToday ? routineTiming(routine.time, new Date()) : null
  const pillar = store.pillars.find((item) => item.id === routine.pillarId)
  const goal = store.goals.find((item) => item.id === routine.goalId)
  return (
    <article className="page grid gap-3 p-4" data-testid={`routine-${slug(routine.name)}`}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{routine.name}</h3>
          <p className="text-sm text-mist">
            {[routine.time ? formatClock(routine.time) : null, routine.cue || null, timing === 'due' ? 'Due' : timing === 'later' ? 'Later' : null]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {pillar || goal ? (
            <p className="text-sm text-mist">
              {[pillar?.name, goal?.text].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </div>
        <p className="mono text-sm text-mist">
          {progress.done}/{progress.total}
        </p>
      </header>
      {progress.total > 0 && progress.done === progress.total ? <p className="text-sm text-sage">Done for this day.</p> : null}
      <ul className="grid gap-3">
        {routine.steps.map((step) => (
          <StepRow key={step.id} routine={routine} step={step} date={date} />
        ))}
      </ul>
    </article>
  )
}

function StepRow({ routine, step, date }: { routine: Routine; step: RoutineStep; date: string }) {
  const store = useStore()
  const done = isStepDone(store.completions, date, routine.id, step.id)
  const [error, setError] = useState<string | null>(null)
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
      <button
        type="button"
        className="check"
        aria-pressed={done}
        aria-label={`${done ? 'Mark' : 'Mark'} ${step.label} ${done ? 'not done' : 'done'}`}
        onClick={() => {
          void store.toggleStep(date, routine.id, step.id).catch((caught: unknown) => setError(message(caught)))
        }}
      >
        {done ? '✓' : ''}
      </button>
      <div className="grid gap-1">
        <p className={done ? 'text-lg leading-snug line-through decoration-1 opacity-70' : 'text-lg leading-snug'}>{step.label}</p>
        {step.cue ? <p className="text-sm leading-relaxed text-mist">{step.cue}</p> : null}
        {step.twoMinute ? <p className="text-sm leading-relaxed text-sage">2 min: {step.twoMinute}</p> : null}
        {step.minutes ? <p className="text-sm text-faint">About {step.minutes} min</p> : null}
        {step.minutes && allows(store.settings.pro, 'stepTimers') ? <StepTimer minutes={step.minutes} /> : null}
        {error ? (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        ) : null}
      </div>
    </li>
  )
}

function StepTimer({ minutes }: { minutes: number }) {
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    if (left == null || left <= 0) return
    const id = window.setTimeout(() => setLeft(left - 1), 1000)
    return () => window.clearTimeout(id)
  }, [left])
  if (left == null) {
    return (
      <button type="button" data-testid="step-timer" className="min-h-12 justify-self-start rounded-2xl border border-line px-4 text-sm font-semibold" onClick={() => setLeft(minutes * 60)}>
        Start {formatTimer(minutes * 60)}
      </button>
    )
  }
  if (left <= 0) return <p className="text-sm font-semibold text-sage">Time is up. The timer only runs while this page is open.</p>
  return (
    <button type="button" data-testid="step-timer-stop" className="min-h-12 justify-self-start rounded-2xl bg-accent px-4 text-sm font-semibold text-ink" onClick={() => setLeft(null)}>
      Stop {formatTimer(left)}
    </button>
  )
}

function DailyNotes({ date }: { date: string }) {
  const store = useStore()
  const [text, setText] = useState(() => noteFor(store.notes, date))
  const [forDate, setForDate] = useState(date)
  if (forDate !== date) {
    setForDate(date)
    setText(noteFor(store.notes, date))
  }
  useEffect(() => {
    if (noteFor(store.notes, date) === text) return
    const handle = window.setTimeout(() => {
      void store.saveNote(date, text)
    }, 300)
    return () => window.clearTimeout(handle)
  }, [date, store, text])

  return (
    <section className="grid gap-2">
      <h2 className="text-xl font-semibold">Notes</h2>
      <textarea
        data-testid="daily-notes"
        className="field ruled"
        aria-label="Notes for this day"
        placeholder="Notes for this day"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          void store.saveNote(date, text)
        }}
      />
    </section>
  )
}

function PrintDayControls({ date }: { date: string }) {
  const store = useStore()
  const { request } = usePrint()
  const [from, setFrom] = useState(date)
  const [to, setTo] = useState(date)
  const [notice, setNotice] = useState<string | null>(null)
  const range = canPrint(store.settings.pro, 'range')

  return (
    <div className="no-print grid gap-2">
      <button type="button" data-testid="print-day" className="min-h-12 font-semibold text-accenttext" onClick={() => request({ kind: 'day', date })}>
        Print this day
      </button>
      <div className="grid grid-cols-2 gap-2">
        <input data-testid="print-from" className="field" type="date" aria-label="Print from" value={from} onChange={(event) => setFrom(event.target.value)} />
        <input data-testid="print-to" className="field" type="date" aria-label="Print to" value={to} onChange={(event) => setTo(event.target.value)} />
      </div>
      <button
        type="button"
        data-testid="print-range"
        className="min-h-12 font-semibold text-accenttext"
        onClick={() => {
          if (!range) {
            setNotice('Printing a range of days is part of Pro.')
            return
          }
          if (!from || !to) return
          if (rangeTooLong(from, to)) {
            setNotice('Print up to 62 days at a time.')
            return
          }
          setNotice(null)
          request({ kind: 'range', from, to })
        }}
      >
        Print these days
      </button>
      {notice ? <ProNote>{notice}</ProNote> : null}
    </div>
  )
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}
