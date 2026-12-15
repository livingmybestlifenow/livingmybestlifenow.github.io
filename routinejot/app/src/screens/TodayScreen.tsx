import { useEffect, useRef, useState } from 'react'
import { useNav } from '../App'
import { formatClock, formatMonthDay, formatTimer, formatWeekdayLong, routineClock } from '../format'
import { addDays, identityForToday, identitySentence, isStepDone, localDate, noteFor, routineProgress, routinesForDate, routineTiming } from '../logic'
import { habitSlipNote, habitStreak, streakHeadline } from '../streak'
import { InstallBanner } from '../install'
import { useStore } from '../store'
import { holdAudio, playTimerChime, releaseAudio } from '../sounds'
import { allows, boundedNote, FREE_NOTE_CHAR_LIMIT } from '../tiers'
import { useDueChime } from '../useDueChime'
import type { Routine, RoutineStep } from '../types'
import { readNoteDraft, writeNoteDraft } from '../mirror'
import { message } from '../ui'
import { DayPrintControls } from '../PrintControls'
import { DailyQuote } from './DailyQuote'
import { TaskBoard } from './TaskBoard'

export function TodayScreen() {
  const store = useStore()
  const nav = useNav()
  const date = store.place.date || localDate()
  function setDate(next: string) {
    store.rememberPlace({ ...store.place, date: next })
  }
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
  useDueChime(due.map((routine) => routine.id))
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
      <DailyQuote date={date} />
      <DayPrintControls date={date} />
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
          Due: {due.map((routine) => routine.name).join(', ')}. A short tone plays once while this page is open. A website cannot ring on its own.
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
      <button type="button" data-testid="today-learn" className="min-h-12 justify-self-start text-sm font-semibold text-accenttext" onClick={nav.openLearn}>
        Gas and brakes
      </button>
    </div>
  )
}

function RoutineCard({ routine, date, viewingToday }: { routine: Routine; date: string; viewingToday: boolean }) {
  const store = useStore()
  const progress = routineProgress(routine, store.completions, date)
  const timing = viewingToday ? routineTiming(routine.time, new Date()) : null
  const pillar = store.pillars.find((item) => item.id === routine.pillarId)
  const goal = store.goals.find((item) => item.id === routine.goalId)
  const clock = routineClock(routine.time, routine.steps)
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
          {clock.summary ? <p className="text-sm font-semibold text-mist">{clock.summary}</p> : null}
        </div>
        <p className="mono text-sm text-mist">
          {progress.done}/{progress.total}
        </p>
      </header>
      {progress.total > 0 && progress.done === progress.total ? <p className="text-sm text-sage">Done for this day.</p> : null}
      <ul className="grid gap-3">
        {routine.steps.map((step, index) => (
          <StepRow key={step.id} routine={routine} step={step} date={date} clockLabel={clock.steps[index]?.label ?? ''} />
        ))}
      </ul>
    </article>
  )
}

function StepRow({ routine, step, date, clockLabel }: { routine: Routine; step: RoutineStep; date: string; clockLabel: string }) {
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
        {clockLabel ? <p className="text-sm font-semibold text-mist">{clockLabel}</p> : null}
        {step.tracked ? <StepStreak routine={routine} stepId={step.id} /> : null}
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

function StepStreak({ routine, stepId }: { routine: Routine; stepId: string }) {
  const store = useStore()
  const streak = habitStreak(routine, stepId, store.completions, localDate())
  if (streak.total <= 0 && streak.current <= 0) return null
  const slip = habitSlipNote(streak)
  return (
    <p className="text-sm leading-relaxed text-sage" data-testid="step-streak">
      {streakHeadline(streak)}
      {slip ? ` · ${slip}` : ''}
    </p>
  )
}

function StepTimer({ minutes }: { minutes: number }) {
  const pro = useStore().settings.pro
  const [left, setLeft] = useState<number | null>(null)
  const played = useRef(false)
  const running = left != null && left > 0
  useEffect(() => {
    if (left == null || left <= 0) return
    const id = window.setTimeout(() => setLeft(left - 1), 1000)
    return () => window.clearTimeout(id)
  }, [left])
  useEffect(() => {
    if (!running) return
    holdAudio()
    return () => releaseAudio()
  }, [running])
  useEffect(() => {
    if (left == null || left > 0) {
      played.current = false
      return
    }
    if (played.current) return
    played.current = true
    void playTimerChime(pro)
  }, [left, pro])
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

function noteText(storeNotes: Parameters<typeof noteFor>[0], date: string): string {
  const saved = noteFor(storeNotes, date)
  const draft = readNoteDraft(date)
  return draft != null && draft !== saved ? draft : saved
}

function DailyNotes({ date }: { date: string }) {
  const store = useStore()
  const saved = noteFor(store.notes, date)
  const [text, setText] = useState(() => noteText(store.notes, date))
  const [forDate, setForDate] = useState(date)
  if (forDate !== date) {
    setForDate(date)
    setText(noteText(store.notes, date))
  }
  useEffect(() => {
    const flush = () => {
      void store.saveNote(date, text)
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHide)
    if (noteFor(store.notes, date) === text) {
      return () => {
        window.removeEventListener('pagehide', flush)
        document.removeEventListener('visibilitychange', onHide)
      }
    }
    const handle = window.setTimeout(flush, 300)
    return () => {
      window.clearTimeout(handle)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [date, store, text])
  const near = !store.settings.pro && text.length >= FREE_NOTE_CHAR_LIMIT - 50

  return (
    <section className="grid gap-2">
      <h2 className="text-xl font-semibold">Notes</h2>
      <textarea
        data-testid="daily-notes"
        className="field ruled"
        aria-label="Notes for this day"
        placeholder="Notes for this day"
        value={text}
        onChange={(event) => {
          const next = boundedNote(store.settings.pro, saved, event.target.value)
          setText(next)
          writeNoteDraft(date, next)
        }}
        onBlur={() => {
          void store.saveNote(date, text)
        }}
      />
      {near ? (
        <p className="text-sm text-faint" data-testid="note-limit">
          {text.length > FREE_NOTE_CHAR_LIMIT
            ? `${text.length} characters. Already past ${FREE_NOTE_CHAR_LIMIT}, so it stays. You can shorten it.`
            : `${text.length} of ${FREE_NOTE_CHAR_LIMIT}`}
        </p>
      ) : null}
    </section>
  )
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}
