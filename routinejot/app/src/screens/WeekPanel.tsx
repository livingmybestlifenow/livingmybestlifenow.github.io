import { useState } from 'react'
import { formatShortDate, formatWeekday } from '../format'
import { addDays, byOrder, focusFor, localDate, priorityCode, reviewFor, tasksInWeek, weekDates, weekStart } from '../logic'
import { useStore } from '../store'
import { usePrint } from '../print'
import { allows, canPrint } from '../tiers'
import { REVIEW_PROMPTS } from '../types'
import { message, ProNote } from '../ui'

export function WeekPanel({ part }: { part: 'plan' | 'review' }) {
  const store = useStore()
  const [anchor, setAnchor] = useState(() => localDate())
  const start = weekStart(anchor)
  const { request } = usePrint()
  const [printNotice, setPrintNotice] = useState<string | null>(null)
  const unlocked = allows(store.settings.pro, 'weeklyPlan')
  const dates = weekDates(start)
  const week = store.weeks.find((item) => item.weekStart === start)
  const tasks = tasksInWeek(store.tasks, start)
  const pillars = byOrder(store.pillars)

  return (
    <section className="grid gap-3" data-testid={unlocked ? 'week-open' : 'week-locked'}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="min-h-12 min-w-12 rounded-2xl border border-line bg-paper px-3 font-semibold" aria-label="Previous week" onClick={() => setAnchor(addDays(start, -7))}>
          ←
        </button>
        <h2 className="text-center text-xl font-semibold">
          {formatShortDate(dates[0])} – {formatShortDate(dates[6])}
        </h2>
        <button type="button" className="min-h-12 min-w-12 rounded-2xl border border-line bg-paper px-3 font-semibold" aria-label="Next week" onClick={() => setAnchor(addDays(start, 7))}>
          →
        </button>
      </div>
      <button
        type="button"
        data-testid="print-week"
        className="no-print min-h-12 font-semibold text-accenttext"
        onClick={() => {
          if (!canPrint(store.settings.pro, 'week')) {
            setPrintNotice('Printing the week is part of Pro.')
            return
          }
          setPrintNotice(null)
          request({ kind: 'week', start })
        }}
      >
        Print this week
      </button>
      {printNotice ? <p className="no-print text-sm text-mist">{printNotice} Turn Pro on in More to try it. Nothing is charged.</p> : null}
      {!unlocked ? (
        <ProNote>
          {part === 'plan'
            ? 'The weekly plan is part of Pro. It holds a focus for each pillar and the tasks already on those days.'
            : 'The weekly review is part of Pro. Four short questions, saved on this device.'}
        </ProNote>
      ) : null}
      {unlocked && part === 'plan' ? (
        <div className="grid gap-3">
          {pillars.map((pillar) => (
            <FocusField key={`${start}-${pillar.id}`} weekStart={start} pillarId={pillar.id} name={pillar.name} initial={focusFor(week, pillar.id)} />
          ))}
          <div className="page grid gap-2 p-4">
            <h3 className="font-semibold">Tasks this week</h3>
            {tasks.length === 0 ? <p className="text-sm text-mist">No tasks are dated in this week yet.</p> : null}
            {dates.map((date) => {
              const rows = tasks.filter((task) => task.date === date)
              if (!rows.length) return null
              return (
                <div key={date}>
                  <p className="text-sm font-semibold text-mist">
                    {formatWeekday(date)} {formatShortDate(date)}
                  </p>
                  <ul>
                    {rows.map((task) => (
                      <li key={task.id}>
                        {priorityCode(task.priority, task.rank)} {task.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
      {unlocked && part === 'review' ? (
        <div className="grid gap-3">
          {REVIEW_PROMPTS.map((prompt) => (
            <ReviewField key={`${start}-${prompt.id}`} weekStart={start} promptId={prompt.id} label={prompt.text} initial={reviewFor(week, prompt.id)} />
          ))}
        </div>
      ) : null}
    </section>
  )
}

function FocusField({ weekStart: start, pillarId, name, initial }: { weekStart: string; pillarId: string; name: string; initial: string }) {
  const store = useStore()
  const [text, setText] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  return (
    <label className="page grid gap-2 p-4">
      <span className="font-semibold">{name}</span>
      <textarea
        data-testid={`focus-${name}`}
        className="field min-h-20"
        aria-label={`Focus for ${name}`}
        placeholder="Focus for this week"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          void store.saveFocus(start, pillarId, text).catch((caught: unknown) => setError(message(caught)))
        }}
      />
      {error ? <span className="text-sm text-bad">{error}</span> : null}
    </label>
  )
}

function ReviewField({ weekStart: start, promptId, label, initial }: { weekStart: string; promptId: string; label: string; initial: string }) {
  const store = useStore()
  const [text, setText] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  return (
    <label className="page grid gap-2 p-4">
      <span className="font-semibold">{label}</span>
      <textarea
        data-testid={`review-${promptId}`}
        className="field min-h-20"
        aria-label={label}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          void store.saveReview(start, promptId, text).catch((caught: unknown) => setError(message(caught)))
        }}
      />
      {error ? <span className="text-sm text-bad">{error}</span> : null}
    </label>
  )
}
