import { consistency, consistencyLabel, localDate, missCopy, missState, recentDots, todayIsPlanned } from '../logic'
import { useStore } from '../store'
import { allows } from '../tiers'
import { WeekPanel } from './WeekPanel'

export function ProgressScreen() {
  const store = useStore()
  const today = localDate()
  const advanced = allows(store.settings.pro, 'advancedStats')
  const habits = store.routines.flatMap((routine) =>
    routine.steps
      .filter((step) => step.tracked)
      .map((step) => ({ routine, step })),
  )

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">Progress</h1>
      <p className="leading-relaxed text-mist">A calm count of planned days. Missing once is part of the practice. The aim is not to miss the next one.</p>
      {habits.length === 0 ? <p>Mark a step as a tracked habit in a routine. A short checklist is enough.</p> : null}
      <ul className="grid gap-3">
        {habits.map(({ routine, step }) => {
          const stat = consistency(routine, step.id, store.completions, today)
          const state = missState(routine, step.id, store.completions, today)
          const copy = missCopy(state, todayIsPlanned(routine, today))
          const dots = recentDots(routine, step.id, store.completions, today)
          return (
            <li key={step.id} className="page grid gap-2 p-4">
              <h2 className="text-lg font-semibold">
                {routine.name} · {step.label}
              </h2>
              <p data-testid="progress-stat">{consistencyLabel(stat)}</p>
              {copy ? (
                <p data-testid="never-miss" className="text-sm leading-relaxed text-accenttext">
                  {copy}
                </p>
              ) : null}
              {advanced ? (
                <div className="flex gap-2" aria-label={`Last 7 days for ${step.label}`}>
                  {dots.map((dot) => (
                    <span
                      key={dot.date}
                      title={dot.date}
                      className={
                        dot.state === 'done'
                          ? 'inline-flex size-8 items-center justify-center rounded-full bg-goodbg text-good'
                          : dot.state === 'missed'
                            ? 'inline-flex size-8 items-center justify-center rounded-full border border-line text-mist'
                            : 'inline-flex size-8 items-center justify-center rounded-full text-faint'
                      }
                    >
                      {dot.state === 'done' ? '●' : dot.state === 'missed' ? '○' : '·'}
                    </span>
                  ))}
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
      <WeekPanel part="review" />
    </div>
  )
}
