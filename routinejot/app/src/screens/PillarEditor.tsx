import { useEffect, useState } from 'react'
import { byOrder } from '../logic'
import { useStore } from '../store'
import { Button, message } from '../ui'
import type { Pillar } from '../types'

export function PillarEditor({ showPlan }: { showPlan: boolean }) {
  const store = useStore()
  const pillars = byOrder(store.pillars)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function add() {
    setError(null)
    try {
      await store.addPillar(name)
      setName('')
    } catch (caught) {
      setError(message(caught))
    }
  }

  return (
    <div className="grid gap-3">
      {pillars.map((pillar, index) => (
        <PillarCard key={pillar.id} pillar={pillar} index={index} count={pillars.length} showPlan={showPlan} />
      ))}
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <input
          data-testid="add-pillar-name"
          className="field"
          placeholder="Add a pillar"
          aria-label="New pillar name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button data-testid="add-pillar" className="sm:w-auto" variant="secondary" onClick={() => void add()}>
          Add pillar
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-bad">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function PillarCard({ pillar, index, count, showPlan }: { pillar: Pillar; index: number; count: number; showPlan: boolean }) {
  const store = useStore()
  const [name, setName] = useState(pillar.name)
  const [value, setValue] = useState(pillar.value)
  const [goal, setGoal] = useState('')
  const [target, setTarget] = useState('')
  const [error, setError] = useState<string | null>(null)
  const goals = byOrder(store.goals.filter((item) => item.pillarId === pillar.id))

  useEffect(() => {
    setName(pillar.name)
    setValue(pillar.value)
  }, [pillar.name, pillar.value])

  useEffect(() => {
    if (name === pillar.name) return
    const save = () => {
      void store.renamePillar(pillar.id, name).catch((caught: unknown) => setError(message(caught)))
    }
    const timer = window.setTimeout(save, 250)
    const onHide = () => {
      if (document.visibilityState === 'hidden') save()
    }
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [name, pillar.id, pillar.name, store])

  useEffect(() => {
    if (!showPlan || value === pillar.value) return
    const save = () => {
      void store.setPillarValue(pillar.id, value).catch((caught: unknown) => setError(message(caught)))
    }
    const timer = window.setTimeout(save, 250)
    const onHide = () => {
      if (document.visibilityState === 'hidden') save()
    }
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [showPlan, value, pillar.id, pillar.value, store])

  return (
    <section className="page grid gap-3 p-4">
      <input
        className="field text-lg font-semibold"
        aria-label={`Rename ${pillar.name}`}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => {
          void store.renamePillar(pillar.id, name).catch((caught: unknown) => setError(message(caught)))
        }}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={index === 0} aria-label={`Move ${pillar.name} up`} onClick={() => void store.movePillar(pillar.id, -1)}>
          Move up
        </Button>
        <Button
          variant="secondary"
          disabled={index === count - 1}
          aria-label={`Move ${pillar.name} down`}
          onClick={() => void store.movePillar(pillar.id, 1)}
        >
          Move down
        </Button>
      </div>
      <Button
        variant="quiet"
        disabled={count <= 1}
        aria-label={`Delete ${pillar.name}`}
        onClick={() => {
          void store.removePillar(pillar.id).catch((caught: unknown) => setError(message(caught)))
        }}
      >
        Delete pillar
      </Button>
      {showPlan ? (
        <>
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-mist">Value</span>
            <textarea
              data-testid={`value-${pillar.name}`}
              className="field min-h-24"
              aria-label={`Value for ${pillar.name}`}
              placeholder="A governing value, or a short mission, for this part of life."
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onBlur={() => {
                void store.setPillarValue(pillar.id, value).catch((caught: unknown) => setError(message(caught)))
              }}
            />
          </label>
          <div className="grid gap-2">
            <h3 className="font-semibold">Goals</h3>
            {goals.length === 0 ? <p className="text-sm text-mist">No goal yet.</p> : null}
            {goals.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 rounded-2xl bg-panel2 px-3 py-3">
                <div>
                  <p>{item.text}</p>
                  {item.targetDate ? <p className="text-sm text-mist">By {item.targetDate}</p> : null}
                </div>
                <button type="button" className="min-h-12 shrink-0 px-2 text-sm font-semibold text-mist" aria-label={`Delete goal ${item.text}`} onClick={() => void store.removeGoal(item.id)}>
                  Delete
                </button>
              </div>
            ))}
            <input data-testid={`goal-${pillar.name}`} className="field" aria-label={`Goal for ${pillar.name}`} placeholder="A goal" value={goal} onChange={(event) => setGoal(event.target.value)} />
            <input data-testid={`goal-date-${pillar.name}`} className="field" aria-label={`Target date for ${pillar.name}`} type="date" value={target} onChange={(event) => setTarget(event.target.value)} />
            <Button
              variant="secondary"
              data-testid={`add-goal-${pillar.name}`}
              onClick={() => {
                void store.addGoal(pillar.id, goal, target || null).then(() => {
                  setGoal('')
                  setTarget('')
                })
              }}
            >
              Add goal
            </Button>
          </div>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
    </section>
  )
}
