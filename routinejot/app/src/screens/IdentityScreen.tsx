import { useState } from 'react'
import { useNav } from '../App'
import { byOrder, identitySentence } from '../logic'
import { useStore } from '../store'
import { Button, message } from '../ui'

export function IdentityScreen() {
  const store = useStore()
  const nav = useNav()
  const pillars = byOrder(store.pillars)
  const [pillarId, setPillarId] = useState(pillars[0]?.id ?? '')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <button type="button" data-testid="screen-back" className="min-h-12 justify-self-start font-semibold text-accenttext" onClick={nav.back}>
        Back
      </button>
      <h1 className="text-3xl font-semibold tracking-tight">Identity</h1>
      <p className="leading-relaxed text-mist">A gentle line for who you are becoming. One shows on Today.</p>
      {pillars.map((pillar) => {
        const lines = byOrder(store.identities.filter((item) => item.pillarId === pillar.id))
        return (
          <section key={pillar.id} className="page grid gap-2 p-4">
            <h2 className="text-lg font-semibold">{pillar.name}</h2>
            {lines.length === 0 ? <p className="text-sm text-mist">None yet.</p> : null}
            {lines.map((line, index) => (
              <div key={line.id} className="grid gap-2 rounded-2xl bg-panel2 px-3 py-3">
                <p>{identitySentence(line.text)}</p>
                <div className="grid grid-cols-3 gap-2">
                  <Button variant="secondary" aria-label={`Move identity ${line.text} up`} disabled={index === 0} onClick={() => void store.moveIdentity(line.id, -1)}>
                    Up
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={`Move identity ${line.text} down`}
                    disabled={index === lines.length - 1}
                    onClick={() => void store.moveIdentity(line.id, 1)}
                  >
                    Down
                  </Button>
                  <Button variant="quiet" aria-label={`Delete identity ${line.text}`} onClick={() => void store.removeIdentity(line.id)}>
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </section>
        )
      })}
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Pillar</span>
        <select data-testid="identity-pillar" className="field" value={pillarId} onChange={(event) => setPillarId(event.target.value)}>
          {pillars.map((pillar) => (
            <option key={pillar.id} value={pillar.id}>
              {pillar.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">I am the kind of person who</span>
        <input data-testid="identity-text" className="field" placeholder="makes the bed before the day starts" value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <Button
        data-testid="identity-add"
        onClick={() => {
          setError(null)
          void store
            .addIdentity(pillarId, text)
            .then(() => setText(''))
            .catch((caught: unknown) => setError(message(caught)))
        }}
      >
        Add line
      </Button>
      {error ? (
        <p role="alert" className="text-bad">
          {error}
        </p>
      ) : null}
    </div>
  )
}
