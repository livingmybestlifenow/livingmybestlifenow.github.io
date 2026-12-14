import { useRef, useState } from 'react'
import { useNav } from '../App'
import { byOrder, chainCue, cueBrackets, cueForSave, editorCue, habitRoom, moveIndex, nextBracket, STEP_CUE_TEMPLATE } from '../logic'
import { useStore } from '../store'
import { ALL_DAYS, DAY_LABELS, type Routine, type RoutineStep } from '../types'
import { Button, message, ProNote } from '../ui'
import { allows } from '../tiers'

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]

export function RoutineEditor({ routineId }: { routineId: string | null }) {
  const store = useStore()
  const nav = useNav()
  const existing = routineId ? store.routines.find((routine) => routine.id === routineId) : null
  const [draft, setDraft] = useState<Routine>(() => {
    const stored = store.routineDraft
    if (stored && routineId && stored.id === routineId) return editorDraft(stored)
    if (stored && !routineId && !store.routines.some((routine) => routine.id === stored.id)) return editorDraft(stored)
    return editorDraft(existing ?? blankRoutine(store.routines.length, store.pillars[0]?.id ?? null))
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pillars = byOrder(store.pillars)
  const goals = byOrder(store.goals.filter((goal) => goal.pillarId === draft.pillarId))
  const room = habitRoom(store.settings.pro, store.routines, draft.id)
  const trackedHere = draft.steps.filter((step) => step.tracked).length

  function commitDraft(next: Routine) {
    setDraft(next)
    store.rememberRoutineDraft(next)
  }

  function patch(partial: Partial<Routine>) {
    commitDraft({ ...draft, ...partial })
  }

  function patchStep(id: string, partial: Partial<RoutineStep>) {
    commitDraft({
      ...draft,
      steps: draft.steps.map((step) => (step.id === id ? { ...step, ...partial } : step)),
    })
  }

  async function save() {
    setError(null)
    setBusy(true)
    try {
      await store.saveRoutine(
        {
          ...draft,
          steps: draft.steps.filter((step) => step.label.trim()).map((step) => ({ ...step, cue: cueForSave(step.cue) })),
        },
        existing == null,
      )
      nav.back()
    } catch (caught) {
      setError(message(caught))
      setBusy(false)
    }
  }

  if (routineId && !existing) {
    return (
      <div className="mx-auto grid max-w-xl gap-4">
        <p>That routine is no longer on this device.</p>
        <Button variant="secondary" data-testid="screen-back" onClick={nav.back}>
          Back
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <button type="button" data-testid="screen-back" className="min-h-12 justify-self-start font-semibold text-accenttext" onClick={nav.back}>
        Back
      </button>
      <h1 className="text-3xl font-semibold tracking-tight">{existing ? 'Edit routine' : 'New routine'}</h1>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Name</span>
        <input data-testid="routine-name" className="field" value={draft.name} onChange={(event) => patch({ name: event.target.value })} />
      </label>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Time of day</span>
        <input
          data-testid="routine-time"
          className="field"
          type="time"
          value={draft.time ?? ''}
          onChange={(event) => patch({ time: event.target.value || null })}
        />
      </label>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Cue</span>
        <input
          data-testid="routine-cue"
          className="field"
          placeholder="After I [current habit], I will [this routine] at [time or place]"
          value={draft.cue}
          onChange={(event) => patch({ cue: event.target.value })}
        />
      </label>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-semibold text-mist">Days</legend>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {DAY_ORDER.map((day) => {
            const on = draft.days.includes(day)
            return (
              <button
                key={day}
                type="button"
                data-testid={`day-${DAY_LABELS[day].toLowerCase()}`}
                aria-pressed={on}
                className={on ? 'min-h-12 rounded-2xl bg-accent font-semibold text-ink' : 'min-h-12 rounded-2xl border border-line bg-paper font-semibold'}
                onClick={() => {
                  const days = on ? draft.days.filter((item) => item !== day) : [...draft.days, day].sort((a, b) => a - b)
                  patch({ days })
                }}
              >
                {DAY_LABELS[day]}
              </button>
            )
          })}
        </div>
      </fieldset>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Pillar</span>
        <select
          data-testid="routine-pillar"
          className="field"
          value={draft.pillarId ?? ''}
          onChange={(event) => patch({ pillarId: event.target.value || null, goalId: null })}
        >
          <option value="">None</option>
          {pillars.map((pillar) => (
            <option key={pillar.id} value={pillar.id}>
              {pillar.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Goal</span>
        <select data-testid="routine-goal" className="field" value={draft.goalId ?? ''} onChange={(event) => patch({ goalId: event.target.value || null })}>
          <option value="">None</option>
          {goals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.text}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3">
        <h2 className="text-xl font-semibold">Steps</h2>
        <p className="text-sm leading-relaxed text-mist">
          Tracked habits in this routine: {trackedHere}. Room for {store.settings.pro ? 'as many as you want' : `${Math.max(0, room - trackedHere)} more`}.
        </p>
        {draft.steps.map((step, index) => (
          <div key={step.id} className="page grid gap-2 p-4">
            <label className="grid gap-2">
              <span className="text-sm font-semibold text-mist">Step</span>
              <input
                className="field"
                placeholder="Step name"
                aria-label={`Step ${index + 1} name`}
                value={step.label}
                onChange={(event) => patchStep(step.id, { label: event.target.value })}
              />
            </label>
            <input
              className="field"
              aria-label={`Minutes for step ${index + 1}`}
              inputMode="numeric"
              placeholder="Minutes, optional"
              value={step.minutes ?? ''}
              onChange={(event) => {
                const raw = event.target.value.trim()
                const minutes = raw ? Math.min(180, Math.max(1, Math.round(Number(raw) || 0))) : null
                patchStep(step.id, { minutes: raw && minutes ? minutes : null })
              }}
            />
            <input
              className="field"
              aria-label={`Two-minute version for step ${index + 1}`}
              placeholder="Two-minute version"
              value={step.twoMinute}
              onChange={(event) => patchStep(step.id, { twoMinute: event.target.value })}
            />
            <CueField
              stepNumber={index + 1}
              value={step.cue}
              onChange={(cue) => patchStep(step.id, { cue })}
            />
            <label className="flex min-h-12 items-center gap-3">
              <input
                type="checkbox"
                className="size-6"
                checked={step.tracked}
                onChange={(event) => {
                  if (event.target.checked && !step.tracked && trackedHere >= room) {
                    setError('Free includes 5 tracked habits. Pro removes the cap. Nothing is charged in this test.')
                    return
                  }
                  setError(null)
                  patchStep(step.id, { tracked: event.target.checked })
                }}
              />
              <span>Track as a habit</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" aria-label={`Move step ${index + 1} up`} onClick={() => patch({ steps: moveIndex(draft.steps, index, -1) })}>
                Up
              </Button>
              <Button variant="secondary" aria-label={`Move step ${index + 1} down`} onClick={() => patch({ steps: moveIndex(draft.steps, index, 1) })}>
                Down
              </Button>
            </div>
            {index > 0 ? (
              <Button
                variant="quiet"
                data-testid={`step-chain-${index}`}
                onClick={() => patchStep(step.id, { cue: chainCue(draft.steps[index - 1]?.label ?? '', step.label) })}
              >
                Chain after previous
              </Button>
            ) : null}
            <Button
              variant="quiet"
              aria-label={`Delete step ${index + 1}`}
              onClick={() => patch({ steps: draft.steps.filter((item) => item.id !== step.id) })}
            >
              Delete step
            </Button>
          </div>
        ))}
        <Button
          data-testid="add-step"
          variant="secondary"
          onClick={() =>
            patch({
              steps: [
                ...draft.steps,
                { id: crypto.randomUUID(), label: '', minutes: null, twoMinute: '', cue: STEP_CUE_TEMPLATE, tracked: false },
              ],
            })
          }
        >
          Add step
        </Button>
      </div>
      {allows(store.settings.pro, 'stepTimers') ? (
        <p className="text-sm leading-relaxed text-mist">A step with minutes gets a timer on Today. It runs only while the page is open.</p>
      ) : (
        <ProNote>Step timers are part of Pro.</ProNote>
      )}
      {error ? (
        <p role="alert" data-testid="limit-message" className="text-bad">
          {error}
        </p>
      ) : null}
      <Button data-testid="routine-save" disabled={busy} onClick={() => void save()}>
        Save routine
      </Button>
      {existing ? (
        <Button
          data-testid="routine-delete"
          variant="danger"
          onClick={() => {
            void store
              .removeRoutine(existing.id)
              .then(() => nav.back())
              .catch((caught: unknown) => setError(message(caught)))
          }}
        >
          Delete routine
        </Button>
      ) : null}
    </div>
  )
}

function editorDraft(routine: Routine): Routine {
  const copy = structuredClone(routine)
  return { ...copy, steps: copy.steps.map((step) => ({ ...step, cue: editorCue(step.cue) })) }
}

function focusBracket(input: HTMLTextAreaElement, cursor = input.selectionStart ?? 0) {
  const span = nextBracket(input.value, cursor)
  if (!span) return
  input.setSelectionRange(span.start, span.end)
}

function CueField({ stepNumber, value, onChange }: { stepNumber: number; value: string; onChange: (cue: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const blanks = cueBrackets(value)
  return (
    <div className="grid gap-2">
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Cue</span>
        <textarea
          ref={ref}
          className="field min-h-24"
          aria-label={`Cue for step ${stepNumber}`}
          data-testid={`step-cue-${stepNumber}`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={(event) => {
            const input = event.currentTarget
            window.requestAnimationFrame(() => focusBracket(input))
          }}
          onClick={(event) => {
            const input = event.currentTarget
            window.requestAnimationFrame(() => focusBracket(input, input.selectionStart ?? 0))
          }}
        />
      </label>
      {blanks.length ? (
        <div className="flex flex-wrap gap-2">
          {blanks.map((blank) => (
            <button
              key={`${blank.label}-${blank.start}`}
              type="button"
              data-testid={`cue-blank-${blank.label}`}
              className="min-h-12 rounded-full border border-line bg-paper px-3 text-sm font-semibold"
              onClick={() => {
                const input = ref.current
                if (!input) return
                input.focus()
                input.setSelectionRange(blank.start, blank.end)
              }}
            >
              {blank.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function blankRoutine(order: number, pillarId: string | null): Routine {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    name: '',
    time: null,
    cue: '',
    days: [...ALL_DAYS],
    pillarId,
    goalId: null,
    steps: [],
    order,
    createdAt: now,
    updatedAt: now,
  }
}
