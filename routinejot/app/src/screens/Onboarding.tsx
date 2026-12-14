import { useState } from 'react'
import { byOrder } from '../logic'
import { readSetup, writeSetup } from '../mirror'
import { useStore } from '../store'
import { TEMPLATE_CHOICES } from '../templates'
import type { TemplateId } from '../types'
import { Button, message, Wordmark } from '../ui'
import { PillarEditor } from './PillarEditor'

type Step = 'pillars' | 'aim' | 'routine'

export function Onboarding() {
  const store = useStore()
  const saved = readSetup()
  const [step, setStep] = useState<Step>(saved.step)
  const [pillarId, setPillarId] = useState(() => saved.pillarId || byOrder(store.pillars)[0]?.id || '')
  const [value, setValue] = useState(saved.value)
  const [goal, setGoal] = useState(saved.goal)
  const [target, setTarget] = useState(saved.target)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pillars = byOrder(store.pillars)

  function remember(patch: Partial<{ step: Step; pillarId: string; value: string; goal: string; target: string }>) {
    writeSetup({ step, pillarId, value, goal, target, ...patch })
  }

  async function saveAim() {
    setError(null)
    setBusy(true)
    try {
      if (value.trim()) await store.setPillarValue(pillarId, value)
      if (goal.trim()) await store.addGoal(pillarId, goal, target || null)
      remember({ step: 'routine' })
      setStep('routine')
    } catch (caught) {
      setError(message(caught))
    } finally {
      setBusy(false)
    }
  }

  async function choose(template: TemplateId) {
    setError(null)
    setBusy(true)
    try {
      await store.finishOnboarding(template)
    } catch (caught) {
      setError(message(caught))
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-xl gap-4 px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-16">
      <Wordmark className="text-3xl" />
      <p className="leading-relaxed text-mist">Routines, tasks, and notes stay on this device. No account.</p>
      {step === 'pillars' ? (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">Life pillars</h1>
          <p className="leading-relaxed">Keep these six, or rename, reorder, add, and delete until they match your life.</p>
          <PillarEditor showPlan={false} />
          <Button
            data-testid="onboard-next"
            disabled={!pillars.length}
            onClick={() => {
              const nextPillar = pillars.some((pillar) => pillar.id === pillarId) ? pillarId : (pillars[0]?.id ?? '')
              setPillarId(nextPillar)
              remember({ step: 'aim', pillarId: nextPillar })
              setStep('aim')
            }}
          >
            Continue
          </Button>
        </>
      ) : null}
      {step === 'aim' ? (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">One value or goal</h1>
          <p className="leading-relaxed">Optional. A single line is enough. You can add the rest later.</p>
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-mist">Pillar</span>
            <select
              data-testid="onboard-pillar"
              className="field"
              value={pillarId}
              onChange={(event) => {
                setPillarId(event.target.value)
                remember({ pillarId: event.target.value })
              }}
            >
              {pillars.map((pillar) => (
                <option key={pillar.id} value={pillar.id}>
                  {pillar.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-mist">Value</span>
            <textarea
              data-testid="onboard-value"
              className="field min-h-24"
              placeholder="What matters in this part of life"
              value={value}
              onChange={(event) => {
                setValue(event.target.value)
                remember({ value: event.target.value })
              }}
            />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-mist">Goal</span>
            <input
              data-testid="onboard-goal"
              className="field"
              placeholder="One goal"
              value={goal}
              onChange={(event) => {
                setGoal(event.target.value)
                remember({ goal: event.target.value })
              }}
            />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-mist">Target date</span>
            <input
              data-testid="onboard-goal-date"
              className="field"
              type="date"
              value={target}
              onChange={(event) => {
                setTarget(event.target.value)
                remember({ target: event.target.value })
              }}
            />
          </label>
          <Button data-testid="onboard-save" disabled={busy} onClick={() => void saveAim()}>
            Save and continue
          </Button>
          <Button
            data-testid="onboard-skip"
            variant="quiet"
            disabled={busy}
            onClick={() => {
              remember({ step: 'routine' })
              setStep('routine')
            }}
          >
            Skip for now
          </Button>
        </>
      ) : null}
      {step === 'routine' ? (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">A first routine</h1>
          <p className="leading-relaxed">Start from a short template. You can rename every step.</p>
          <div className="grid gap-3">
            {TEMPLATE_CHOICES.map((choice) => (
              <button
                key={choice.id}
                type="button"
                data-testid={`template-${choice.id}`}
                disabled={busy}
                className="page min-h-20 px-4 py-4 text-left disabled:opacity-45"
                onClick={() => void choose(choice.id)}
              >
                <span className="block text-lg font-semibold">{choice.name}</span>
                <span className="mt-1 block text-sm leading-relaxed text-mist">{choice.detail}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-bad">
          {error}
        </p>
      ) : null}
    </div>
  )
}
