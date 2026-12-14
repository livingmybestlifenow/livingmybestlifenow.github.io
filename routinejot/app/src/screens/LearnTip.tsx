import { useState } from 'react'
import { useNav } from '../App'
import { LEARN_DISMISS_KEY, LEARN_LINK, LEARN_TIP } from '../learn'
import { LearnNote } from './LearnScreen'

export function LearnTip() {
  const nav = useNav()
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(LEARN_DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })
  if (hidden) return null
  return (
    <section className="page grid gap-2 p-4" data-testid="learn-tip">
      <p className="text-sm font-semibold text-mist">{LEARN_LINK}</p>
      <p className="leading-relaxed">{LEARN_TIP}</p>
      <LearnNote />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" data-testid="learn-open" className="min-h-12 rounded-2xl bg-accent font-semibold text-ink" onClick={nav.openLearn}>
          Read
        </button>
        <button
          type="button"
          data-testid="learn-dismiss"
          className="min-h-12 rounded-2xl border border-line font-semibold"
          onClick={() => {
            try {
              localStorage.setItem(LEARN_DISMISS_KEY, '1')
            } catch {
              /* the note stays if storage is blocked */
            }
            setHidden(true)
          }}
        >
          Hide this note
        </button>
      </div>
    </section>
  )
}
