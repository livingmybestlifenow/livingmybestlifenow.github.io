import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNav } from '../App'
import { routineClock } from '../format'
import { byOrder, chainCue, cueBrackets, cueForSave, cuePicks, editorCue, editorRoutineCue, fillCueBlank, habitRoom, moveIndex, nextBracket, type CuePick, STEP_CUE_TEMPLATE } from '../logic'
import { useStore } from '../store'
import { ALL_DAYS, DAY_LABELS, type Pillar, type Routine, type RoutineStep } from '../types'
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
  const [addingGoal, setAddingGoal] = useState(false)
  const pillars = byOrder(store.pillars)
  const goals = byOrder(store.goals.filter((goal) => goal.pillarId === draft.pillarId))
  const clock = routineClock(draft.time, draft.steps)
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
          cue: cueForSave(draft.cue),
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
      {clock.summary ? (
        <p className="text-sm font-semibold text-mist" data-testid="routine-clock">
          {clock.summary}
        </p>
      ) : null}
      <CueField
        stepNumber={0}
        testId="routine-cue"
        ariaLabel="Cue"
        value={draft.cue}
        picks={cuePicks(draft.steps, draft.steps.length, trackedHabits(store.routines, draft.id))}
        onChange={(cue) => patch({ cue })}
      />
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
                className={on ? 'min-h-12 rounded-2xl fill-accent font-semibold' : 'min-h-12 rounded-2xl border border-line bg-paper font-semibold text-cream'}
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
      <div className="grid gap-2">
        <label className="grid gap-2">
          <span className="text-sm font-semibold text-mist">Goal</span>
          <select
            data-testid="routine-goal"
            className="field"
            value={draft.goalId ?? ''}
            onChange={(event) => {
              if (event.target.value === 'new') {
                setAddingGoal(true)
                return
              }
              setAddingGoal(false)
              patch({ goalId: event.target.value || null })
            }}
          >
            <option value="">None</option>
            {goals.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.text}
              </option>
            ))}
            <option value="new">+ New goal</option>
          </select>
        </label>
        {addingGoal ? (
          <NewGoalForm
            pillars={pillars}
            initialPillarId={draft.pillarId}
            onCancel={() => setAddingGoal(false)}
            onCreated={(pillarId, goalId) => {
              patch({ pillarId, goalId })
              setAddingGoal(false)
            }}
          />
        ) : null}
      </div>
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
            {clock.steps[index]?.label ? (
              <p className="text-sm font-semibold text-mist" data-testid={`step-clock-${index}`}>
                {clock.steps[index].label}
              </p>
            ) : null}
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
              picks={cuePicks(draft.steps, index, trackedHabits(store.routines, draft.id))}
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
              <Button
                variant="secondary"
                className="min-h-12 gap-1.5 px-2 text-sm"
                aria-label={`Move step ${index + 1} earlier`}
                data-testid={`step-earlier-${index}`}
                disabled={index === 0}
                onClick={() => patch({ steps: moveIndex(draft.steps, index, -1) })}
              >
                <StepArrow direction="up" />
                Move earlier
              </Button>
              <Button
                variant="secondary"
                className="min-h-12 gap-1.5 px-2 text-sm"
                aria-label={`Move step ${index + 1} later`}
                data-testid={`step-later-${index}`}
                disabled={index === draft.steps.length - 1}
                onClick={() => patch({ steps: moveIndex(draft.steps, index, 1) })}
              >
                <StepArrow direction="down" />
                Move later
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

function NewGoalForm({
  pillars,
  initialPillarId,
  onCancel,
  onCreated,
}: {
  pillars: Pillar[]
  initialPillarId: string | null
  onCancel: () => void
  onCreated: (pillarId: string, goalId: string) => void
}) {
  const store = useStore()
  const [pillarId, setPillarId] = useState(initialPillarId && pillars.some((pillar) => pillar.id === initialPillarId) ? initialPillarId : (pillars[0]?.id ?? ''))
  const [text, setText] = useState('')
  const [target, setTarget] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    setError(null)
    if (!pillarId) {
      setError('Choose a pillar for this goal.')
      return
    }
    if (!text.trim()) {
      setError('Write the goal.')
      return
    }
    setBusy(true)
    try {
      const id = await store.addGoal(pillarId, text, target || null)
      if (!id) {
        setError('Write the goal.')
        setBusy(false)
        return
      }
      onCreated(pillarId, id)
    } catch (caught) {
      setError(message(caught))
      setBusy(false)
    }
  }

  return (
    <div className="page grid gap-3 p-4" data-testid="new-goal-form">
      <p className="font-semibold">New goal</p>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Pillar</span>
        <select data-testid="new-goal-pillar" className="field" value={pillarId} onChange={(event) => setPillarId(event.target.value)}>
          {pillars.map((pillar) => (
            <option key={pillar.id} value={pillar.id}>
              {pillar.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Goal</span>
        <input data-testid="new-goal-text" className="field" value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Target date</span>
        <input data-testid="new-goal-date" className="field" type="date" value={target} onChange={(event) => setTarget(event.target.value)} />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" data-testid="new-goal-cancel" onClick={onCancel}>
          Cancel
        </Button>
        <Button data-testid="new-goal-save" disabled={busy} onClick={() => void save()}>
          Save goal
        </Button>
      </div>
    </div>
  )
}

function StepArrow({ direction }: { direction: 'up' | 'down' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {direction === 'up' ? <path d="M8 13V3M4 6.5 8 3l4 3.5" /> : <path d="M8 3v10M4 9.5 8 13l4-3.5" />}
    </svg>
  )
}

function editorDraft(routine: Routine): Routine {
  const copy = structuredClone(routine)
  return {
    ...copy,
    cue: editorRoutineCue(copy.cue),
    steps: copy.steps.map((step) => ({ ...step, cue: editorCue(step.cue) })),
  }
}

function fitCue(input: HTMLTextAreaElement) {
  input.style.height = 'auto'
  input.style.height = `${input.scrollHeight}px`
}

function focusBracket(input: HTMLTextAreaElement, cursor = input.selectionStart ?? 0): string | null {
  const span = nextBracket(input.value, cursor)
  if (!span) return null
  input.setSelectionRange(span.start, span.end)
  return input.value.slice(span.start, span.end)
}

function trackedHabits(routines: Routine[], currentId: string): { id: string; label: string }[] {
  return byOrder(routines)
    .filter((routine) => routine.id !== currentId)
    .flatMap((routine) => routine.steps.filter((step) => step.tracked))
}

function CueField({
  stepNumber,
  value,
  picks,
  onChange,
  testId,
  ariaLabel,
}: {
  stepNumber: number
  value: string
  picks: CuePick[]
  onChange: (cue: string) => void
  testId?: string
  ariaLabel?: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const picksRef = useRef<HTMLDivElement>(null)
  const advance = useRef(false)
  const [picking, setPicking] = useState(false)
  const blanks = cueBrackets(value)
  const showPicks = picking && blanks.some((blank) => blank.label === 'current habit') && picks.length > 0

  useLayoutEffect(() => {
    if (ref.current) fitCue(ref.current)
  }, [value])

  useEffect(() => {
    if (!advance.current) return
    advance.current = false
    const input = ref.current
    if (!input) return
    input.focus()
    focusBracket(input, 0)
  }, [value])

  useEffect(() => {
    if (!showPicks) return
    picksRef.current?.scrollIntoView({ block: 'nearest' })
  }, [showPicks])

  function choose(phrase: string) {
    advance.current = true
    setPicking(false)
    onChange(fillCueBlank(value, 'current habit', phrase))
  }

  function selectBlank(input: HTMLTextAreaElement, cursor?: number) {
    const selected = focusBracket(input, cursor)
    setPicking(selected === '[current habit]')
  }

  const suggestion = picks.find((pick) => pick.group === 'suggestion')
  const earlier = picks.filter((pick) => pick.group === 'earlier')
  const others = picks.filter((pick) => pick.group === 'other')

  return (
    <div className="grid gap-2">
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Cue</span>
        <textarea
          ref={ref}
          rows={2}
          className="field cue-field"
          aria-label={ariaLabel ?? `Cue for step ${stepNumber}`}
          data-testid={testId ?? `step-cue-${stepNumber}`}
          value={value}
          onChange={(event) => {
            onChange(event.target.value)
            fitCue(event.currentTarget)
          }}
          onFocus={(event) => {
            const input = event.currentTarget
            window.requestAnimationFrame(() => selectBlank(input))
          }}
          onClick={(event) => {
            const input = event.currentTarget
            window.requestAnimationFrame(() => selectBlank(input, input.selectionStart ?? 0))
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
              className="min-h-12 rounded-full border border-line bg-paper px-3 text-sm font-semibold text-cream"
              onClick={() => {
                const input = ref.current
                if (!input) return
                input.focus()
                input.setSelectionRange(blank.start, blank.end)
                setPicking(blank.label === 'current habit')
              }}
            >
              {blank.label}
            </button>
          ))}
        </div>
      ) : null}
      {showPicks ? (
        <div ref={picksRef} className="grid gap-2" data-testid={`cue-picks-${stepNumber}`}>
          {suggestion ? <PickButton pick={suggestion} suggested onChoose={choose} /> : null}
          {earlier.length ? <p className="text-sm font-semibold text-mist">Earlier in this routine</p> : null}
          {earlier.map((pick) => (
            <PickButton key={pick.id} pick={pick} onChoose={choose} />
          ))}
          {others.length ? <p className="text-sm font-semibold text-mist">Other habits</p> : null}
          {others.map((pick) => (
            <PickButton key={pick.id} pick={pick} onChoose={choose} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function PickButton({ pick, suggested, onChoose }: { pick: CuePick; suggested?: boolean; onChoose: (phrase: string) => void }) {
  return (
    <button
      type="button"
      data-testid={suggested ? 'cue-pick-suggestion' : `cue-pick-${pick.id}`}
      className={
        suggested
          ? 'min-h-12 rounded-2xl border-2 border-accent bg-paper px-4 py-3 text-left text-cream'
          : 'min-h-12 rounded-2xl border border-line bg-paper px-4 py-3 text-left text-cream'
      }
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onChoose(pick.phrase)}
    >
      {suggested ? <span className="block text-xs font-semibold uppercase tracking-wide text-mist">Suggestion</span> : null}
      <span className="block font-semibold">{pick.name}</span>
    </button>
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
