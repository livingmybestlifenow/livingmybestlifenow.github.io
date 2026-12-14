import { useState } from 'react'
import { useNav } from '../App'
import { formatClock } from '../format'
import { byOrder, dayNames, trackedSteps } from '../logic'
import { useStore } from '../store'
import { canAddRoutine, FREE_HABIT_LIMIT, FREE_ROUTINE_LIMIT, routineLimitMessage } from '../tiers'
import { PrintButton } from '../PrintControls'
import { Button } from '../ui'

export function RoutinesScreen() {
  const store = useStore()
  const nav = useNav()
  const routines = byOrder(store.routines)
  const tracked = trackedSteps(routines)
  const room = canAddRoutine(store.settings.pro, routines.length)
  const [notice, setNotice] = useState<string | null>(null)

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">Routines</h1>
      <p className="leading-relaxed text-mist">
        A routine is an ordered checklist. Chain a step onto the one before it, and mark the ones you want to track.
      </p>
      <PrintButton kind="routines" label="Print routines" testId="print-routines" request={{ kind: 'routines' }} />
      <p className="text-sm leading-relaxed text-mist" data-testid="routine-count">
        {store.settings.pro
          ? `${routines.length} routines · ${tracked} tracked habits`
          : `${routines.length} of ${FREE_ROUTINE_LIMIT} routines · ${tracked} of ${FREE_HABIT_LIMIT} tracked habits`}
      </p>
      {routines.length === 0 ? <p>No routines yet.</p> : null}
      <ul className="grid gap-3">
        {routines.map((routine) => {
          const pillar = store.pillars.find((item) => item.id === routine.pillarId)
          return (
            <li key={routine.id}>
              <button type="button" className="page w-full px-4 py-4 text-left" onClick={() => nav.openRoutine(routine.id)}>
                <span className="block text-lg font-semibold">{routine.name}</span>
                <span className="mt-1 block text-sm leading-relaxed text-mist">
                  {[routine.time ? formatClock(routine.time) : routine.cue || 'No cue yet', dayNames(routine.days), pillar?.name]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span className="mt-1 block text-sm text-faint">
                  {routine.steps.length} steps · {routine.steps.filter((step) => step.tracked).length} tracked
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <Button
        data-testid="add-routine"
        disabled={!room}
        onClick={() => {
          if (!room) {
            setNotice(routineLimitMessage())
            return
          }
          nav.openRoutine(null)
        }}
      >
        New routine
      </Button>
      {!room ? (
        <p data-testid="limit-message" className="text-sm leading-relaxed text-mist">
          {routineLimitMessage()}
        </p>
      ) : null}
      {notice ? (
        <p role="alert" className="text-bad">
          {notice}
        </p>
      ) : null}
    </div>
  )
}
